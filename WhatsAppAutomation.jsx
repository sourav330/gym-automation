import { useCallback, useEffect, useState } from "react";
import { MessageCircle } from "lucide-react";

const KIND_LABELS = {
  reminder: "Fee reminder",
  overdue: "Overdue notice",
  paid: "Payment received",
  admin_report: "Daily report",
};

function AutomationPanel({ request }) {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(
    () => request("/automation/status").then(setStatus).catch(() => {}),
    [request]
  );

  useEffect(() => {
    load();
  }, [load]);

  const run = async (key, path, describe) => {
    setBusy(key);
    setNotice("");
    try {
      setNotice(describe(await request(path, { method: "POST" })));
      await load();
    } catch (err) {
      setNotice(err.message);
    } finally {
      setBusy("");
    }
  };

  const describeReminders = ({ summary }) =>
    `${summary.sent} sent, ${summary.dry_run} test only, ` +
    `${summary.failed} failed, ${summary.skipped} skipped.`;

  const describeReport = ({ report }) => {
    if (report.status === "sent") return "Daily report sent to the admin.";
    if (report.status === "dry_run")
      return "Test mode: WhatsApp is not connected, so nothing was sent.";
    if (report.status === "skipped") return report.reason;
    return "Sending failed. See the message log below.";
  };

  const badge = (ok, onText, offText) => (
    <span className={ok ? "text-green-400" : "text-yellow-400"}>
      {ok ? onText : offText}
    </span>
  );

  return (
    <div className="card mb-6">
      <h2 className="text-xl font-bold mb-4">Automatic messages</h2>

      {status && (
        <div className="space-y-1 text-sm">
          <p>
            WhatsApp:{" "}
            {badge(status.whatsapp, "connected", "not connected (test mode)")}
          </p>
          <p>
            Payment links:{" "}
            {badge(status.razorpay, "Razorpay connected", "Razorpay not connected")}
          </p>
          <p className="text-gray-400">
            Reminders go out daily at {status.reminderTime}. The admin report goes
            out daily at {status.reportTime}.
          </p>
        </div>
      )}

      <div className="flex flex-wrap gap-3 mt-5">
        <button
          className="primary-btn disabled:opacity-50"
          disabled={!!busy}
          onClick={() =>
            run("reminders", "/automation/send-reminders", describeReminders)
          }
        >
          {busy === "reminders" ? "Sending..." : "Send reminders now"}
        </button>
        <button
          className="primary-btn disabled:opacity-50"
          disabled={!!busy}
          onClick={() => run("report", "/automation/send-report", describeReport)}
        >
          {busy === "report" ? "Sending..." : "Send admin report now"}
        </button>
      </div>

      {notice && (
        <p role="status" className="text-lime-400 text-sm mt-4">
          {notice}
        </p>
      )}

      {status && status.log?.length > 0 && (
        <div className="overflow-x-auto mt-6">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Member</th>
                <th>Message</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {status.log.map((row, index) => {
                const detail = row.detail || "";
                const testOnly = !row.ok && detail.startsWith("dry-run");
                return (
                  <tr key={index}>
                    <td>
                      {new Date(row.sentOn).toLocaleString("en-IN", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </td>
                    <td>{row.member || "Admin"}</td>
                    <td>{KIND_LABELS[row.kind] || row.kind}</td>
                    <td
                      title={detail}
                      className={
                        row.ok
                          ? "text-green-400"
                          : testOnly
                          ? "text-yellow-400"
                          : "text-red-400"
                      }
                    >
                      {row.ok ? "Sent" : testOnly ? "Test only" : "Failed"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="text-gray-400 text-xs mt-3">
            Hover over a failed row to see the reason.
          </p>
        </div>
      )}
    </div>
  );
}


export default function WhatsAppAutomation({ members, request }) {
  const today = new Date().toLocaleDateString("en-CA");

  const getDaysRemaining = (dueDate) => {
    const due = new Date(`${dueDate}T00:00:00`);
    const current = new Date(`${today}T00:00:00`);
    if (Number.isNaN(due.getTime()) || Number.isNaN(current.getTime())) return 0;
    return Math.round((due - current) / 86400000);
  };

  const reminders = members.filter(member =>
    member.status !== "Paid" &&
    getDaysRemaining(member.dueDate) <= 3
  );

  const sendWhatsApp = (member) => {
    const days = getDaysRemaining(member.dueDate);

    const message = days < 0
      ? `Hello ${member.name}, your gym fee of ₹${member.fee} is overdue. Please complete your payment.`
      : `Hello ${member.name}, your gym membership fee of ₹${member.fee} is due on ${member.dueDate}. Please complete your payment. Thank you!`;

    const url =
      `https://wa.me/91${member.phone}?text=${encodeURIComponent(message)}`;

    window.open(url, "_blank", "noopener,noreferrer");
  };

  const sendConfirmation = (member) => {
    const message =
      `Hello ${member.name}, your gym membership payment of ₹${member.fee} has been received successfully. Thank you!`;

    window.open(
      `https://wa.me/91${member.phone}?text=${encodeURIComponent(message)}`,
      "_blank",
      "noopener,noreferrer"
    );
  };

  return (
    <div>
      <h1 className="text-3xl font-bold mb-6">
        WhatsApp Automation
      </h1>

      <AutomationPanel request={request} />

      <div className="card mb-6">
        <MessageCircle
          size={35}
          className="text-green-400 mb-3"
        />

        <h2 className="text-xl font-bold">
          Payment Reminder System
        </h2>

        <p className="text-gray-400 mt-2">
          Members with overdue fees or payments due within 3 days.
        </p>

        <p className="text-yellow-400 mt-3">
          Manual backup: opens WhatsApp on this device so you can send by hand.
        </p>
      </div>

      <div className="card overflow-x-auto">

        <h2 className="text-xl font-bold mb-5">
          Pending Reminders ({reminders.length})
        </h2>

        <table>
          <thead>
            <tr>
              <th>Member</th>
              <th>Mobile</th>
              <th>Due Date</th>
              <th>Days Left</th>
              <th>Action</th>
            </tr>
          </thead>

          <tbody>
            {reminders.map(member => (
              <tr key={member.id}>

                <td>{member.name}</td>
                <td>{member.phone}</td>
                <td>{member.dueDate}</td>
                <td>{getDaysRemaining(member.dueDate)}</td>

                <td>
                  <button
                    className="primary-btn"
                    onClick={() => sendWhatsApp(member)}
                  >
                    Send Reminder
                  </button>
                </td>

              </tr>
            ))}
          </tbody>
        </table>

      </div>

      <div className="card mt-6">

        <h2 className="text-xl font-bold mb-5">
          Payment Confirmations
        </h2>

        {members.filter(m => m.status === "Paid").map(member => (
          <div
            key={member.id}
            className="flex justify-between items-center gap-4 py-4 border-b border-zinc-700"
          >
            <span>{member.name} — ₹{member.fee}</span>

            <button
              className="primary-btn"
              onClick={() => sendConfirmation(member)}
            >
              Send Confirmation
            </button>
          </div>
        ))}

      </div>
    </div>
  );
}