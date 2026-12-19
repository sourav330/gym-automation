import { Users, UserCheck, Wallet, Clock } from "lucide-react";

export default function Dashboard({ members }) {
  const paid = members.filter(m => m.status === "Paid");
  const pending = members.filter(m => m.status !== "Paid");

  const revenue = paid.reduce(
    (total, member) => total + Number(member.fee), 0
  );

  const cards = [
    { title: "Total Members", value: members.length, Icon: Users },
    { title: "Paid Members", value: paid.length, Icon: UserCheck },
    { title: "Pending Payments", value: pending.length, Icon: Clock },
    { title: "Total Fees Collected", value: `₹${revenue}`, Icon: Wallet }
  ];

  return (
    <div>
      <h1 className="text-3xl font-bold mb-6">Dashboard</h1>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
        {cards.map(({ title, value, Icon }) => (
          <div key={title} className="card">
            <Icon className="text-lime-400 mb-4" size={30} />
            <p className="text-gray-400">{title}</p>
            <h2 className="text-3xl font-bold mt-2">{value}</h2>
          </div>
        ))}
      </div>

      <div className="card mt-8">
        <h2 className="text-xl font-bold mb-4">
          Recent Members
        </h2>

        <div className="overflow-x-auto">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Plan</th>
                <th>Fee</th>
                <th>Status</th>
              </tr>
            </thead>

            <tbody>
              {members.slice(-5).reverse().map(member => (
                <tr key={member.id}>
                  <td>{member.name}</td>
                  <td>{member.plan}</td>
                  <td>₹{member.fee}</td>
                  <td className={
                    member.status === "Paid"
                      ? "text-green-400"
                      : "text-red-400"
                  }>
                    {member.status}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}