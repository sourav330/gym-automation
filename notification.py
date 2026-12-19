"""
Automatic WhatsApp messages, Razorpay payment links and the daily admin report.

What runs by itself (while the Flask server is running):
  * Every morning  - fee reminders (with a payment link) to unpaid / overdue members
  * Every evening  - a daily report to the admin's WhatsApp
  * Every 10 min   - checks Razorpay and marks a member "Paid" once the link is paid
                     (a webhook does the same instantly if you set one up)
  * On payment     - a "payment received" message to the member

Nothing is really sent until WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID are set
in .env. Until then everything runs in TEST MODE: messages are only written to
the message_log table, so you can try the whole flow safely.
"""

import hashlib
import hmac
import logging
import os
import sqlite3
import threading
import time
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import requests
from dotenv import load_dotenv

load_dotenv()

log = logging.getLogger("gym.automation")

DB_PATH = os.path.join(os.path.dirname(__file__), "gym.db")

GYM_NAME = os.getenv("GYM_NAME", "The Lucky's Gymnasium")
TIMEZONE = os.getenv("TIMEZONE", "Asia/Kolkata")
TZ = ZoneInfo(TIMEZONE)

# WhatsApp Cloud API (Meta)
WHATSAPP_TOKEN = os.getenv("WHATSAPP_TOKEN", "")
WHATSAPP_PHONE_NUMBER_ID = os.getenv("WHATSAPP_PHONE_NUMBER_ID", "")
WHATSAPP_API_VERSION = os.getenv("WHATSAPP_API_VERSION", "v25.0")
WHATSAPP_LANG = os.getenv("WHATSAPP_TEMPLATE_LANG", "en")
ADMIN_PHONE = os.getenv("ADMIN_PHONE", "")

# Razorpay
RAZORPAY_KEY_ID = os.getenv("RAZORPAY_KEY_ID", "")
RAZORPAY_KEY_SECRET = os.getenv("RAZORPAY_KEY_SECRET", "")
RAZORPAY_WEBHOOK_SECRET = os.getenv("RAZORPAY_WEBHOOK_SECRET", "")

# Schedule / rules
REMINDER_TIME = os.getenv("REMINDER_TIME", "09:00")
REPORT_TIME = os.getenv("REPORT_TIME", "20:00")
REMINDER_DAYS_BEFORE = int(os.getenv("REMINDER_DAYS_BEFORE", "3"))
REMINDER_GAP_DAYS = int(os.getenv("REMINDER_GAP_DAYS", "3"))
LINK_VALID_DAYS = 14

# Template names - create these exactly in WhatsApp Manager (see SETUP.md)
T_REMINDER = "fee_reminder"
T_OVERDUE = "fee_overdue"
T_RECEIVED = "payment_received"
T_REPORT = "admin_daily_report"

SENT, DRY_RUN, FAILED = "sent", "dry_run", "failed"


# ---------- Small helpers ----------

def now():
    return datetime.now(TZ)


def today():
    return now().date()


def connect():
    """Own connection, because the scheduler runs outside a Flask request."""
    conn = sqlite3.connect(DB_PATH, timeout=15)
    conn.row_factory = sqlite3.Row
    return conn


def whatsapp_configured():
    return bool(WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID)


def razorpay_configured():
    return bool(RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET)


def money(value):
    return f"{float(value):g}"  # 500.0 -> "500"


def pretty_date(iso):
    return date.fromisoformat(iso).strftime("%d %b %Y")


def clean(text, limit=900):
    # Template parameters cannot hold new lines, tabs or long runs of spaces.
    return " ".join(str(text).split())[:limit] or "-"


def to_wa_number(phone):
    digits = "".join(ch for ch in str(phone) if ch.isdigit())
    return digits if len(digits) > 10 else "91" + digits


def _parse_time(value, default):
    try:
        hour, minute = (int(part) for part in value.split(":"))
        if 0 <= hour < 24 and 0 <= minute < 60:
            return hour, minute
    except ValueError:
        pass
    return default


# ---------- Message log ----------

def log_message(conn, member_id, kind, ok, detail=""):
    conn.execute(
        "INSERT INTO message_log (member_id, kind, sent_on, ok, detail) "
        "VALUES (?, ?, ?, ?, ?)",
        (member_id, kind, now().isoformat(timespec="seconds"), int(ok), detail[:300]),
    )
    conn.commit()


def already_sent_today(conn, member_id, kind):
    return (
        conn.execute(
            "SELECT 1 FROM message_log "
            "WHERE member_id IS ? AND kind = ? AND ok = 1 "
            "AND substr(sent_on, 1, 10) = ? LIMIT 1",
            (member_id, kind, today().isoformat()),
        ).fetchone()
        is not None
    )


def recently_reminded(conn, member_id):
    """True if this member already got a reminder in the last few days."""
    cutoff = (today() - timedelta(days=REMINDER_GAP_DAYS)).isoformat()
    return (
        conn.execute(
            "SELECT 1 FROM message_log "
            "WHERE member_id = ? AND kind IN ('reminder', 'overdue') AND ok = 1 "
            "AND substr(sent_on, 1, 10) > ? LIMIT 1",
            (member_id, cutoff),
        ).fetchone()
        is not None
    )


# ---------- WhatsApp ----------

def send_template(conn, to_phone, template, params, member_id=None, kind=None):
    """Send one approved template message. Returns SENT, DRY_RUN or FAILED."""
    kind = kind or template
    text_params = [{"type": "text", "text": clean(p)} for p in params]

    if not whatsapp_configured():
        log.info("[test mode] %s -> %s %s", template, to_phone, [clean(p) for p in params])
        log_message(conn, member_id, kind, False, "dry-run: WhatsApp not connected yet")
        return DRY_RUN

    url = (
        f"https://graph.facebook.com/{WHATSAPP_API_VERSION}/"
        f"{WHATSAPP_PHONE_NUMBER_ID}/messages"
    )
    payload = {
        "messaging_product": "whatsapp",
        "to": to_phone,
        "type": "template",
        "template": {
            "name": template,
            "language": {"code": WHATSAPP_LANG},
            "components": [{"type": "body", "parameters": text_params}],
        },
    }

    try:
        res = requests.post(
            url,
            headers={"Authorization": f"Bearer {WHATSAPP_TOKEN}"},
            json=payload,
            timeout=20,
        )
        data = res.json() if res.content else {}
    except (requests.RequestException, ValueError) as exc:
        log_message(conn, member_id, kind, False, f"network error: {exc}")
        return FAILED

    if res.ok and data.get("messages"):
        log_message(conn, member_id, kind, True, data["messages"][0].get("id", "sent"))
        return SENT

    error = (data.get("error") or {}).get("message") or res.text
    log_message(conn, member_id, kind, False, f"WhatsApp error {res.status_code}: {error}")
    return FAILED


# ---------- Razorpay payment links ----------

def _razorpay(method, path, **kwargs):
    return requests.request(
        method,
        f"https://api.razorpay.com/v1{path}",
        auth=(RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET),
        timeout=20,
        **kwargs,
    )


def get_payment_link(conn, member):
    """Return a payment URL for this member (reuses an open link when possible)."""
    now_ts = int(time.time())

    open_link = conn.execute(
        "SELECT short_url FROM payment_links "
        "WHERE member_id = ? AND status = 'created' AND expires_at > ? "
        "ORDER BY id DESC LIMIT 1",
        (member["id"], now_ts + 86400),
    ).fetchone()
    if open_link:
        return open_link["short_url"]

    fee = float(member["fee"])
    if not razorpay_configured() or fee < 1:
        return None

    expires_at = now_ts + LINK_VALID_DAYS * 86400
    body = {
        "amount": int(round(fee * 100)),  # Razorpay wants paise
        "currency": "INR",
        "accept_partial": False,
        "reference_id": f"member{member['id']}-{now_ts}",
        "description": f"{member['plan'] or 'Gym'} membership fee - {GYM_NAME}",
        "customer": {
            "name": member["name"],
            "contact": "+" + to_wa_number(member["phone"]),
        },
        # We send the link on WhatsApp ourselves, so Razorpay stays quiet.
        "notify": {"sms": False, "email": False},
        "reminder_enable": False,
        "expire_by": expires_at,
        "notes": {"member_id": str(member["id"])},
    }
    if member["email"]:
        body["customer"]["email"] = member["email"]

    try:
        res = _razorpay("POST", "/payment_links", json=body)
        data = res.json()
    except (requests.RequestException, ValueError) as exc:
        log.error("Razorpay link for member %s failed: %s", member["id"], exc)
        return None

    if not res.ok or not data.get("short_url"):
        log.error("Razorpay link for member %s failed: %s", member["id"], res.text[:300])
        return None

    conn.execute(
        "INSERT INTO payment_links "
        "(member_id, link_id, short_url, amount, status, created_on, expires_at) "
        "VALUES (?, ?, ?, ?, 'created', ?, ?)",
        (member["id"], data["id"], data["short_url"], fee, today().isoformat(), expires_at),
    )
    conn.commit()
    return data["short_url"]


def cancel_open_links(conn, member_id):
    """Cancel unpaid links so nobody can pay twice (e.g. after a cash payment)."""
    rows = conn.execute(
        "SELECT link_id FROM payment_links WHERE member_id = ? AND status = 'created'",
        (member_id,),
    ).fetchall()
    for row in rows:
        if razorpay_configured():
            try:
                res = _razorpay("POST", f"/payment_links/{row['link_id']}/cancel")
                if not res.ok:
                    log.warning("Could not cancel link %s: %s", row["link_id"], res.text[:200])
                    continue
            except requests.RequestException as exc:
                log.warning("Could not cancel link %s: %s", row["link_id"], exc)
                continue
        conn.execute(
            "UPDATE payment_links SET status = 'cancelled' WHERE link_id = ?",
            (row["link_id"],),
        )
    conn.commit()


def mark_link_paid(link_id, amount_paid=None):
    """A payment link was paid: mark the member Paid and send the confirmation."""
    conn = connect()
    try:
        # Only one caller (webhook or the 10-minute check) can flip this to 'paid'.
        changed = conn.execute(
            "UPDATE payment_links SET status = 'paid' WHERE link_id = ? AND status != 'paid'",
            (link_id,),
        ).rowcount
        conn.commit()
        if not changed:
            return False

        link = conn.execute(
            "SELECT * FROM payment_links WHERE link_id = ?", (link_id,)
        ).fetchone()
        member = conn.execute(
            "SELECT * FROM members WHERE id = ?", (link["member_id"],)
        ).fetchone()
        if not member:
            return False

        if member["status"] == "Paid":
            log.warning(
                "Link %s was paid but member %s was already Paid - check for a double payment",
                link_id,
                member["id"],
            )
            return True

        conn.execute("UPDATE members SET status = 'Paid' WHERE id = ?", (member["id"],))
        conn.execute(
            "INSERT INTO payments (member_id, amount, paid_on) VALUES (?, ?, ?)",
            (member["id"], amount_paid or link["amount"], today().isoformat()),
        )
        conn.commit()

        cancel_open_links(conn, member["id"])
        send_payment_confirmation(conn, member["id"])
        return True
    finally:
        conn.close()


def sync_payment_links():
    """Ask Razorpay about every open link. Works even without a public webhook URL."""
    if not razorpay_configured():
        return 0

    paid_count = 0
    conn = connect()
    try:
        open_links = conn.execute(
            "SELECT link_id FROM payment_links WHERE status = 'created'"
        ).fetchall()

        for row in open_links:
            try:
                res = _razorpay("GET", f"/payment_links/{row['link_id']}")
                data = res.json()
            except (requests.RequestException, ValueError):
                continue
            if not res.ok:
                continue

            status = data.get("status")
            if status == "paid":
                if mark_link_paid(row["link_id"], (data.get("amount_paid") or 0) / 100):
                    paid_count += 1
            elif status in ("expired", "cancelled"):
                conn.execute(
                    "UPDATE payment_links SET status = ? WHERE link_id = ?",
                    (status, row["link_id"]),
                )
                conn.commit()
    finally:
        conn.close()
    return paid_count


def verify_razorpay_signature(raw_body, signature):
    if not RAZORPAY_WEBHOOK_SECRET:
        return False
    expected = hmac.new(
        RAZORPAY_WEBHOOK_SECRET.encode(), raw_body, hashlib.sha256
    ).hexdigest()
    return hmac.compare_digest(expected, signature or "")


# ---------- Messages to members ----------

def send_payment_confirmation(conn, member_id):
    member = conn.execute("SELECT * FROM members WHERE id = ?", (member_id,)).fetchone()
    if not member or already_sent_today(conn, member_id, "paid"):
        return None
    return send_template(
        conn,
        to_wa_number(member["phone"]),
        T_RECEIVED,
        [member["name"], GYM_NAME, money(member["fee"]), member["plan"] or "gym"],
        member_id,
        "paid",
    )


def on_manual_payment(member_id):
    """The admin pressed 'Mark as Paid': close open links and thank the member."""

    def work():
        conn = connect()
        try:
            cancel_open_links(conn, member_id)
            send_payment_confirmation(conn, member_id)
        except Exception:  # never let a messaging problem break the app
            log.exception("After-payment tasks failed for member %s", member_id)
        finally:
            conn.close()

    threading.Thread(target=work, daemon=True).start()


def run_reminders():
    """Message every unpaid member whose fee is due soon or overdue."""
    summary = {SENT: 0, DRY_RUN: 0, FAILED: 0, "skipped": 0}
    conn = connect()
    try:
        members = conn.execute(
            "SELECT * FROM members WHERE status != 'Paid' AND membership = 'Active'"
        ).fetchall()

        for member in members:
            try:
                days_left = (date.fromisoformat(member["expiry_date"]) - today()).days
            except ValueError:
                summary["skipped"] += 1
                continue

            if days_left > REMINDER_DAYS_BEFORE or recently_reminded(conn, member["id"]):
                summary["skipped"] += 1
                continue

            link = get_payment_link(conn, member) or "please pay at the gym desk"
            to = to_wa_number(member["phone"])
            plan = member["plan"] or "gym"
            due = pretty_date(member["expiry_date"])

            if days_left >= 0:
                result = send_template(
                    conn, to, T_REMINDER,
                    [member["name"], GYM_NAME, plan, money(member["fee"]), due, link],
                    member["id"], "reminder",
                )
            else:
                result = send_template(
                    conn, to, T_OVERDUE,
                    [member["name"], plan, money(member["fee"]), GYM_NAME, due, link],
                    member["id"], "overdue",
                )
            summary[result] += 1
    finally:
        conn.close()

    log.info("Reminders finished: %s", summary)
    return summary


# ---------- Daily report to the admin ----------

def build_report(conn):
    t = today()
    rows = conn.execute(
        "SELECT name, fee, status, expiry_date FROM members WHERE membership = 'Active'"
    ).fetchall()

    paid = unpaid = overdue = 0
    pending = []
    for row in rows:
        if row["status"] == "Paid":
            paid += 1
            continue
        if row["expiry_date"] < t.isoformat():
            overdue += 1
        else:
            unpaid += 1
        pending.append(f"{row['name']} (Rs {money(row['fee'])})")

    def collected(since):
        return conn.execute(
            "SELECT COALESCE(SUM(amount), 0) FROM payments WHERE paid_on >= ?", (since,)
        ).fetchone()[0]

    shown = ", ".join(pending[:8])
    if len(pending) > 8:
        shown += f" +{len(pending) - 8} more"

    return {
        "date": t.strftime("%d %b %Y"),
        "total": len(rows),
        "paid": paid,
        "unpaid": unpaid,
        "overdue": overdue,
        "today": collected(t.isoformat()),
        "month": collected(t.replace(day=1).isoformat()),
        "pending": shown or "none",
    }


def send_admin_report():
    report_info = {}
    if not ADMIN_PHONE:
        return {"status": "skipped", "reason": "Set ADMIN_PHONE in .env first."}

    conn = connect()
    try:
        report_info = build_report(conn)
        status = send_template(
            conn,
            to_wa_number(ADMIN_PHONE),
            T_REPORT,
            [
                report_info["date"], report_info["total"], report_info["paid"],
                report_info["unpaid"], report_info["overdue"],
                money(report_info["today"]), money(report_info["month"]),
                report_info["pending"],
            ],
            None,
            "admin_report",
        )
    finally:
        conn.close()
    return {"status": status, **report_info}


# ---------- Status for the admin screen ----------

def automation_status():
    conn = connect()
    try:
        rows = conn.execute(
            "SELECT l.kind, l.sent_on, l.ok, l.detail, m.name "
            "FROM message_log l LEFT JOIN members m ON m.id = l.member_id "
            "ORDER BY l.id DESC LIMIT 15"
        ).fetchall()
    finally:
        conn.close()

    return {
        "whatsapp": whatsapp_configured(),
        "razorpay": razorpay_configured(),
        "webhook": bool(RAZORPAY_WEBHOOK_SECRET),
        "adminPhoneSet": bool(ADMIN_PHONE),
        "reminderTime": REMINDER_TIME,
        "reportTime": REPORT_TIME,
        "log": [
            {
                "kind": r["kind"],
                "sentOn": r["sent_on"],
                "ok": bool(r["ok"]),
                "detail": r["detail"] or "",
                "member": r["name"] or "",
            }
            for r in rows
        ],
    }


# ---------- Scheduler ----------

def start_scheduler():
    """Call once when the server starts. Jobs only run while the server is running."""
    from apscheduler.schedulers.background import BackgroundScheduler

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s: %(message)s")

    reminder_h, reminder_m = _parse_time(REMINDER_TIME, (9, 0))
    report_h, report_m = _parse_time(REPORT_TIME, (20, 0))

    scheduler = BackgroundScheduler(timezone=TIMEZONE)
    scheduler.add_job(
        run_reminders, "cron", hour=reminder_h, minute=reminder_m,
        id="reminders", coalesce=True, misfire_grace_time=3600,
    )
    scheduler.add_job(
        send_admin_report, "cron", hour=report_h, minute=report_m,
        id="admin-report", coalesce=True, misfire_grace_time=3600,
    )
    if razorpay_configured():
        scheduler.add_job(
            sync_payment_links, "interval", minutes=10,
            id="sync-links", coalesce=True, max_instances=1,
        )

    scheduler.start()
    log.info(
        "Automation on: reminders %02d:%02d, admin report %02d:%02d (%s) | WhatsApp %s | Razorpay %s",
        reminder_h, reminder_m, report_h, report_m, TIMEZONE,
        "connected" if whatsapp_configured() else "TEST MODE",
        "connected" if razorpay_configured() else "not connected",
    )
    return scheduler
