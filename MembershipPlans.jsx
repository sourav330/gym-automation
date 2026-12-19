import { useState } from "react";
import { Dumbbell } from "lucide-react";

export default function MembershipPlans({ plans, addPlan }) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");

  const handleSubmit = (e) => {
    e.preventDefault();

    if (plans.some(p =>
      p.name.toLowerCase() === name.trim().toLowerCase()
    )) {
      alert("Plan already exists.");
      return;
    }

    addPlan({
      id: crypto.randomUUID(),
      name: name.trim(),
      price: Number(price)
    });

    setName("");
    setPrice("");
  };

  return (
    <div>
      <h1 className="text-3xl font-bold mb-6">
        Membership Plans
      </h1>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">

        {plans.map(plan => (
          <div className="card text-center" key={plan.id}>

            <Dumbbell
              className="mx-auto text-lime-400 mb-4"
              size={40}
            />

            <h2 className="text-xl font-bold">
              {plan.name}
            </h2>

            <h3 className="text-4xl text-lime-400 my-5">
              ₹{plan.price}
            </h3>

            <p className="text-gray-400">Per Month</p>

          </div>
        ))}

      </div>

      <form onSubmit={handleSubmit} className="card mt-8">
        <h2 className="text-xl font-bold mb-5">
          Add New Membership Plan
        </h2>

        <div className="grid md:grid-cols-2 gap-4">

          <input
            placeholder="Plan Name"
            value={name}
            onChange={e => setName(e.target.value)}
            required
          />

          <input
            type="number"
            min="1"
            placeholder="Monthly Price"
            value={price}
            onChange={e => setPrice(e.target.value)}
            required
          />

        </div>

        <button className="primary-btn mt-5">
          Add Plan
        </button>
      </form>
    </div>
  );
}