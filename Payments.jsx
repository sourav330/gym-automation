export default function Payments({ members, updatePayment }) {
  const today = new Date().toLocaleDateString("en-CA");

  const getStatus = (member) => {
    if (member.status === "Paid") return "Paid";
    if (member.dueDate < today) return "Overdue";
    return "Unpaid";
  };

  return (
    <div>
      <h1 className="text-3xl font-bold mb-6">
        Payment Management
      </h1>

      <div className="card overflow-x-auto">

        <table>
          <thead>
            <tr>
              <th>Member Name</th>
              <th>Membership</th>
              <th>Amount</th>
              <th>Due Date</th>
              <th>Status</th>
              <th>Payment Action</th>
            </tr>
          </thead>

          <tbody>
            {members.map(member => (
              <tr key={member.id}>

                <td>{member.name}</td>
                <td>{member.plan}</td>
                <td>₹{member.fee}</td>
                <td>{member.dueDate}</td>

                <td className={
                  member.status === "Paid"
                    ? "text-green-400"
                    : "text-red-400"
                }>
                  {getStatus(member)}
                </td>

                <td>
                  {member.status === "Paid" ? (
                    <span className="text-green-400">
                      Payment Successful
                    </span>
                  ) : (
                    <button
                      className="primary-btn"
                      onClick={() => {
                        if (confirm("Confirm fee received?")) {
                          updatePayment(member.id, "Paid");
                        }
                      }}
                    >
                      Mark as Paid
                    </button>
                  )}
                </td>

              </tr>
            ))}
          </tbody>
        </table>

      </div>
    </div>
  );
}