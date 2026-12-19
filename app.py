import base64
import hmac
import os
import re
import secrets
import sqlite3
from datetime import date, datetime, timedelta, timezone
from functools import wraps

import jwt
from dotenv import load_dotenv
from flask import Flask, g, jsonify, request
from flask_cors import CORS
from werkzeug.security import check_password_hash, generate_password_hash

import notification as notifications

load_dotenv()

# Set JWT_SECRET in .env so logins survive a server restart
JWT_SECRET = os.getenv("JWT_SECRET") or secrets.token_hex(32)
# Optional protection for creating additional admins.
# When unset, additional admins can register normally.
ADMIN_SIGNUP_CODE = os.getenv("ADMIN_SIGNUP_CODE", "")
DB_PATH = os.path.join(os.path.dirname(__file__), "gym.db")
# Member photos are saved as files here (only the file name goes in gym.db)
PHOTO_DIR = os.path.join(os.path.dirname(__file__), "member_photos")
os.makedirs(PHOTO_DIR, exist_ok=True)
MAX_PHOTO_BYTES = 1_500_000

GENDERS = {"Male", "Female", "Other"}

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 3 * 1024 * 1024  # photos are sent inside the request
CORS(app)


@app.errorhandler(413)
def too_large(_):
    return jsonify(message="That file is too large."), 413


# ---------- Database ----------

def db():
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH)
        g.db.row_factory = sqlite3.Row
    return g.db


@app.teardown_appcontext
def close_db(_):
    conn = g.pop("db", None)
    if conn:
        conn.close()


# Columns added to the members table for the registration form.
# They are added with ALTER TABLE, so your existing gym.db keeps its data.
MEMBER_COLUMNS = {
    "email": "TEXT NOT NULL DEFAULT ''",
    "age": "INTEGER",
    "gender": "TEXT NOT NULL DEFAULT ''",
    "plan": "TEXT NOT NULL DEFAULT ''",
    "fee": "REAL NOT NULL DEFAULT 0",
    "status": "TEXT NOT NULL DEFAULT 'Unpaid'",
    # 'Active' or 'Left'. Members who left the gym stay in the database.
    "membership": "TEXT NOT NULL DEFAULT 'Active'",
    "left_date": "TEXT",
    # Extra member details (all optional)
    "dob": "TEXT NOT NULL DEFAULT ''",
    "height_ft": "INTEGER",
    "height_in": "INTEGER",
    "weight_kg": "REAL",
    "address": "TEXT NOT NULL DEFAULT ''",
    "city": "TEXT NOT NULL DEFAULT ''",
    "state": "TEXT NOT NULL DEFAULT ''",
    "photo": "TEXT NOT NULL DEFAULT ''",
}


def init_db():
    with sqlite3.connect(DB_PATH) as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS admins (
                id INTEGER PRIMARY KEY,
                username TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS members (
                id INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                phone TEXT NOT NULL,
                plan_months INTEGER NOT NULL,
                join_date TEXT NOT NULL,
                expiry_date TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS payments (
                id INTEGER PRIMARY KEY,
                member_id INTEGER NOT NULL REFERENCES members(id),
                amount REAL NOT NULL,
                paid_on TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS payment_links (
                id INTEGER PRIMARY KEY,
                member_id INTEGER NOT NULL REFERENCES members(id),
                link_id TEXT UNIQUE NOT NULL,
                short_url TEXT NOT NULL,
                amount REAL NOT NULL,
                status TEXT NOT NULL DEFAULT 'created',
                created_on TEXT NOT NULL,
                expires_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS message_log (
                id INTEGER PRIMARY KEY,
                member_id INTEGER,
                kind TEXT NOT NULL,
                sent_on TEXT NOT NULL,
                ok INTEGER NOT NULL,
                detail TEXT
            );
            """
        )

        existing = {row[1] for row in conn.execute("PRAGMA table_info(members)")}
        is_old_db = "status" not in existing

        for column, definition in MEMBER_COLUMNS.items():
            if column not in existing:
                conn.execute(f"ALTER TABLE members ADD COLUMN {column} {definition}")

        if is_old_db:
            # Members saved by the old version paid at joining time,
            # so mark them Paid and copy the amount they paid.
            conn.execute(
                """
                UPDATE members
                SET status = 'Paid',
                    fee = (SELECT amount FROM payments
                           WHERE member_id = members.id ORDER BY id LIMIT 1)
                WHERE EXISTS (SELECT 1 FROM payments WHERE member_id = members.id)
                """
            )


init_db()


def member_to_dict(row):
    """Same field names the React pages already use."""
    return {
        "id": row["id"],
        "name": row["name"],
        "phone": row["phone"],
        "email": row["email"],
        "age": row["age"],
        "gender": row["gender"],
        "plan": row["plan"],
        "joiningDate": row["join_date"],
        "dueDate": row["expiry_date"],
        "fee": row["fee"],
        "status": row["status"],
        "membership": row["membership"],
        "leftDate": row["left_date"],
        "dob": row["dob"],
        "heightFeet": row["height_ft"],
        "heightInches": row["height_in"],
        "weightKg": row["weight_kg"],
        "address": row["address"],
        "city": row["city"],
        "state": row["state"],
        "photoKey": row["photo"] or None,  # random file name, used by the app as a cache key
    }


def get_member(member_id):
    return db().execute("SELECT * FROM members WHERE id = ?", (member_id,)).fetchone()


# ---------- Member details (DOB, height, weight, address, photo) ----------

def optional_number(data, key, cast, low, high, label):
    raw = data.get(key)
    if raw is None or str(raw).strip() == "":
        return None
    try:
        value = cast(str(raw).strip())
    except ValueError:
        raise ValueError(f"{label} is not valid.")
    if not low <= value <= high:
        raise ValueError(f"{label} must be between {low} and {high}.")
    return value


def age_from_dob(dob):
    today = date.today()
    return today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))


def parse_profile(data):
    """Reads and checks the optional member details. Raises ValueError with a
    message the admin can read."""
    address = str(data.get("address") or "").strip()
    city = str(data.get("city") or "").strip()
    state = str(data.get("state") or "").strip()
    if len(address) > 200 or len(city) > 60 or len(state) > 60:
        raise ValueError("Address, city or state is too long.")

    dob = ""
    raw_dob = str(data.get("dob") or "").strip()
    if raw_dob:
        try:
            dob_date = date.fromisoformat(raw_dob)
        except ValueError:
            raise ValueError("Date of birth is not valid.")
        if not date(1900, 1, 1) <= dob_date <= date.today():
            raise ValueError("Date of birth is not valid.")
        dob = dob_date.isoformat()

    feet = optional_number(data, "heightFeet", int, 1, 8, "Height (feet)")
    inches = optional_number(data, "heightInches", int, 0, 11, "Height (inches)")
    if feet is None and inches is not None:
        raise ValueError("Please enter the height in feet too.")
    if feet is not None and inches is None:
        inches = 0

    weight = optional_number(data, "weightKg", float, 10, 400, "Weight")
    if weight is not None:
        weight = round(weight, 1)

    return {
        "dob": dob,
        "height_ft": feet,
        "height_in": inches,
        "weight_kg": weight,
        "address": address,
        "city": city,
        "state": state,
    }


PHOTO_TYPES = {".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}
PHOTO_HEADERS = {
    "data:image/jpeg;base64": ".jpg",
    "data:image/png;base64": ".png",
    "data:image/webp;base64": ".webp",
}


def save_photo(data_url):
    """Saves a photo sent by the app as a data URL. Returns the new file name."""
    header, _, payload = str(data_url).partition(",")
    ext = PHOTO_HEADERS.get(header)
    if not ext:
        raise ValueError("Photo must be a JPG, PNG or WEBP image.")

    try:
        raw = base64.b64decode(payload, validate=True)
    except ValueError:
        raise ValueError("Photo could not be read.")
    if len(raw) > MAX_PHOTO_BYTES:
        raise ValueError("Photo is too large.")

    # Check the real file type, not only what the app says it is
    if ext == ".jpg":
        valid = raw.startswith(b"\xff\xd8\xff")
    elif ext == ".png":
        valid = raw.startswith(b"\x89PNG\r\n\x1a\n")
    else:
        valid = raw[:4] == b"RIFF" and raw[8:12] == b"WEBP"
    if not valid:
        raise ValueError("Photo is not a valid image.")

    name = secrets.token_hex(16) + ext
    with open(os.path.join(PHOTO_DIR, name), "wb") as photo_file:
        photo_file.write(raw)
    return name


def remove_photo_file(name):
    if name:
        try:
            os.remove(os.path.join(PHOTO_DIR, os.path.basename(name)))
        except OSError:
            pass


# ---------- Auth ----------

def admin_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        token = request.headers.get("Authorization", "").removeprefix("Bearer ")
        try:
            jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
        except jwt.PyJWTError:
            return jsonify(message="Session expired. Please log in again."), 401
        return fn(*args, **kwargs)

    return wrapper


@app.post("/api/register")
def register():
    data = request.get_json(silent=True) or {}
    username = str(data.get("username", "")).strip()
    password = str(data.get("password", ""))

    if len(username) < 3 or len(password) < 6:
        return jsonify(message="Username needs 3+ characters, password 6+."), 400

    is_first_admin = db().execute("SELECT COUNT(*) FROM admins").fetchone()[0] == 0
    code_ok = ADMIN_SIGNUP_CODE and hmac.compare_digest(
        str(data.get("code", "")), ADMIN_SIGNUP_CODE
    )
    if not is_first_admin and ADMIN_SIGNUP_CODE and not code_ok:
        return jsonify(message="Wrong admin code."), 403

    try:
        db().execute(
            "INSERT INTO admins (username, password_hash) VALUES (?, ?)",
            (username, generate_password_hash(password)),
        )
        db().commit()
    except sqlite3.IntegrityError:
        return jsonify(message="This username is already taken."), 409

    return jsonify(message="Admin created. You can log in now."), 201


@app.post("/api/login")
def login():
    data = request.get_json(silent=True) or {}
    admin = db().execute(
        "SELECT * FROM admins WHERE username = ?",
        (str(data.get("username", "")).strip(),),
    ).fetchone()

    if not admin or not check_password_hash(
        admin["password_hash"], str(data.get("password", ""))
    ):
        return jsonify(message="Invalid username or password"), 401

    token = jwt.encode(
        {
            "sub": admin["username"],
            "exp": datetime.now(timezone.utc) + timedelta(hours=12),
        },
        JWT_SECRET,
        algorithm="HS256",
    )
    return jsonify(token=token)


# ---------- Dashboard ----------

@app.get("/api/dashboard")
@admin_required
def dashboard():
    today = date.today()
    stats = {"total": 0, "active": 0, "expiring": 0, "expired": 0}
    members = []

    for row in db().execute(
        "SELECT * FROM members WHERE membership = 'Active' ORDER BY id DESC"
    ):
        days_left = (date.fromisoformat(row["expiry_date"]) - today).days
        status = (
            "expired" if days_left < 0 else "expiring" if days_left <= 7 else "active"
        )
        stats["total"] += 1
        stats[status] += 1
        members.append(
            {
                "id": row["id"],
                "name": row["name"],
                "phone": row["phone"],
                "plan_months": row["plan_months"],
                "expiry_date": row["expiry_date"],
                "status": status,
            }
        )

    revenue = db().execute(
        "SELECT COALESCE(SUM(amount), 0) FROM payments WHERE paid_on >= ?",
        (today.replace(day=1).isoformat(),),
    ).fetchone()[0]

    return jsonify(stats={**stats, "revenue": revenue}, members=members)


# ---------- Members ----------

@app.get("/api/members")
@admin_required
def list_members():
    rows = db().execute("SELECT * FROM members ORDER BY id").fetchall()
    return jsonify(members=[member_to_dict(r) for r in rows])


@app.post("/api/members")
@admin_required
def add_member():
    data = request.get_json(silent=True) or {}
    try:
        name = str(data["name"]).strip()
        phone = str(data["phone"]).strip()
        email = str(data.get("email", "")).strip()
        age = int(data["age"])
        gender = str(data["gender"]).strip()
        plan = str(data["plan"]).strip()
        joined = date.fromisoformat(str(data["joiningDate"]))
        due = date.fromisoformat(str(data["dueDate"]))
        fee = float(data["fee"])
    except (KeyError, ValueError, TypeError):
        return jsonify(message="Please fill all fields correctly."), 400

    if (
        not name
        or not re.fullmatch(r"\d{10}", phone)
        or (email and "@" not in email)
        or not 1 <= age <= 120
        or gender not in GENDERS
        or not plan
        or not 0 <= fee <= 1_000_000
    ):
        return jsonify(message="Please fill all fields correctly."), 400

    if due < joined:
        return jsonify(message="Due date cannot be before joining date."), 400

    # Optional: only for old members who already left the gym.
    left_raw = str(data.get("leftDate") or "").strip()
    left_on = None
    if left_raw:
        try:
            left_on = date.fromisoformat(left_raw)
        except ValueError:
            return jsonify(message="Left date is not valid."), 400
        if left_on < joined:
            return jsonify(message="Left date cannot be before joining date."), 400

    try:
        profile = parse_profile(data)
        if profile["dob"]:
            # Date of birth is the true source of age
            dob_age = age_from_dob(date.fromisoformat(profile["dob"]))
            if 1 <= dob_age <= 120:
                age = dob_age
        photo_name = save_photo(data["photo"]) if data.get("photo") else ""
    except ValueError as err:
        return jsonify(message=str(err)), 400

    cur = db().execute(
        "INSERT INTO members "
        "(name, phone, email, age, gender, plan, plan_months, "
        " join_date, expiry_date, fee, status, membership, left_date, "
        " dob, height_ft, height_in, weight_kg, address, city, state, photo) "
        "VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 'Unpaid', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (
            name,
            phone,
            email,
            age,
            gender,
            plan,
            joined.isoformat(),
            due.isoformat(),
            fee,
            "Left" if left_on else "Active",
            left_on.isoformat() if left_on else None,
            profile["dob"],
            profile["height_ft"],
            profile["height_in"],
            profile["weight_kg"],
            profile["address"],
            profile["city"],
            profile["state"],
            photo_name,
        ),
    )
    db().commit()
    return jsonify(member=member_to_dict(get_member(cur.lastrowid))), 201


@app.patch("/api/members/<int:member_id>/pay")
@admin_required
def mark_paid(member_id):
    member = get_member(member_id)
    if not member:
        return jsonify(message="Member not found."), 404

    if member["membership"] == "Left":
        return jsonify(message="This member has left the gym."), 400

    if member["status"] != "Paid":
        db().execute("UPDATE members SET status = 'Paid' WHERE id = ?", (member_id,))
        db().execute(
            "INSERT INTO payments (member_id, amount, paid_on) VALUES (?, ?, ?)",
            (member_id, member["fee"], date.today().isoformat()),
        )
        db().commit()
        # Closes any open payment link and sends the "payment received" WhatsApp
        notifications.on_manual_payment(member_id)

    return jsonify(member=member_to_dict(get_member(member_id)))


@app.patch("/api/members/<int:member_id>/profile")
@admin_required
def update_profile(member_id):
    """Edit DOB, height, weight, address, city, state and photo of one member.
    "photo" missing = keep the old photo, "" = remove it, a data URL = replace it."""
    member = get_member(member_id)
    if not member:
        return jsonify(message="Member not found."), 404

    data = request.get_json(silent=True) or {}
    old_photo = member["photo"]
    new_photo = old_photo
    # Anything the app did not send stays as it is
    current = member_to_dict(member)
    keep = {k: current[k] for k in ("dob", "heightFeet", "heightInches", "weightKg", "address", "city", "state")}
    try:
        profile = parse_profile({**keep, **data})
        if "photo" in data:
            new_photo = save_photo(data["photo"]) if data["photo"] else ""
    except ValueError as err:
        return jsonify(message=str(err)), 400

    age = member["age"]
    if profile["dob"]:
        dob_age = age_from_dob(date.fromisoformat(profile["dob"]))
        if 1 <= dob_age <= 120:
            age = dob_age

    db().execute(
        "UPDATE members SET dob = ?, height_ft = ?, height_in = ?, weight_kg = ?, "
        "address = ?, city = ?, state = ?, photo = ?, age = ? WHERE id = ?",
        (
            profile["dob"],
            profile["height_ft"],
            profile["height_in"],
            profile["weight_kg"],
            profile["address"],
            profile["city"],
            profile["state"],
            new_photo,
            age,
            member_id,
        ),
    )
    db().commit()
    if new_photo != old_photo:
        remove_photo_file(old_photo)
    return jsonify(member=member_to_dict(get_member(member_id)))


@app.get("/api/members/<int:member_id>/photo")
@admin_required
def member_photo(member_id):
    """Photos are only given to a logged-in admin (no public image links)."""
    member = get_member(member_id)
    if not member or not member["photo"]:
        return jsonify(message="No photo."), 404

    path = os.path.join(PHOTO_DIR, os.path.basename(member["photo"]))
    mime = PHOTO_TYPES.get(os.path.splitext(path)[1].lower())
    if not mime or not os.path.isfile(path):
        return jsonify(message="No photo."), 404

    with open(path, "rb") as photo_file:
        encoded = base64.b64encode(photo_file.read()).decode()
    return jsonify(photo=f"data:{mime};base64,{encoded}")


@app.patch("/api/members/<int:member_id>/leave")
@admin_required
def mark_left(member_id):
    """Member stopped coming: keep the record and payment history, stop all messages."""
    member = get_member(member_id)
    if not member:
        return jsonify(message="Member not found."), 404

    data = request.get_json(silent=True) or {}
    try:
        left_on = date.fromisoformat(str(data.get("leftDate") or date.today()))
    except ValueError:
        return jsonify(message="Left date is not valid."), 400

    if left_on.isoformat() < member["join_date"]:
        return jsonify(message="Left date cannot be before joining date."), 400

    db().execute(
        "UPDATE members SET membership = 'Left', left_date = ? WHERE id = ?",
        (left_on.isoformat(), member_id),
    )
    db().commit()
    # Closes any open payment link, so a member who left cannot be charged
    notifications.cancel_open_links(db(), member_id)
    return jsonify(member=member_to_dict(get_member(member_id)))


@app.patch("/api/members/<int:member_id>/rejoin")
@admin_required
def rejoin_member(member_id):
    """An old member came back: make them Active again with a new due date."""
    if not get_member(member_id):
        return jsonify(message="Member not found."), 404

    data = request.get_json(silent=True) or {}
    try:
        due = date.fromisoformat(str(data["dueDate"]))
    except (KeyError, ValueError, TypeError):
        return jsonify(message="Please give a valid new due date."), 400

    if due < date.today():
        return jsonify(message="New due date cannot be in the past."), 400

    db().execute(
        "UPDATE members SET membership = 'Active', left_date = NULL, "
        "status = 'Unpaid', expiry_date = ? WHERE id = ?",
        (due.isoformat(), member_id),
    )
    db().commit()
    return jsonify(member=member_to_dict(get_member(member_id)))


@app.delete("/api/members/<int:member_id>")
@admin_required
def delete_member(member_id):
    member = get_member(member_id)
    if not member:
        return jsonify(message="Member not found."), 404

    db().execute("DELETE FROM payments WHERE member_id = ?", (member_id,))
    db().execute("DELETE FROM members WHERE id = ?", (member_id,))
    db().commit()
    remove_photo_file(member["photo"])
    return jsonify(message="Member deleted")


# ---------- Automation: WhatsApp messages, payment links, daily report ----------

@app.get("/api/automation/status")
@admin_required
def automation_status():
    return jsonify(notifications.automation_status())


@app.post("/api/automation/send-reminders")
@admin_required
def automation_send_reminders():
    return jsonify(summary=notifications.run_reminders())


@app.post("/api/automation/send-report")
@admin_required
def automation_send_report():
    return jsonify(report=notifications.send_admin_report())


@app.post("/api/webhooks/razorpay")
def razorpay_webhook():
    # Public URL, so every call is checked with Razorpay's signature.
    if not notifications.verify_razorpay_signature(
        request.get_data(), request.headers.get("X-Razorpay-Signature", "")
    ):
        return jsonify(message="Invalid signature."), 400

    # force=True: the signature was already checked, so read the body whatever the content-type says
    event = request.get_json(silent=True, force=True) or {}
    if event.get("event") == "payment_link.paid":
        link = event.get("payload", {}).get("payment_link", {}).get("entity", {})
        if link.get("id"):
            notifications.mark_link_paid(link["id"], (link.get("amount_paid") or 0) / 100)
    return jsonify(ok=True)


if __name__ == "__main__":
    # Starts the daily reminders, the admin report and the payment-link check.
    # Keep debug mode off (or the jobs would start twice).
    notifications.start_scheduler()
    # 0.0.0.0 lets your phone (same Wi-Fi) reach the backend
    app.run(host="0.0.0.0", port=5000)
