import { useState } from "react";
import ProfileFields, { ageFromDob } from "./ProfileFields";
import { PhotoPicker } from "./MemberPhoto";

export default function MemberRegistration({ addMember, plans }) {
  const initialForm = {
    name: "",
    phone: "",
    email: "",
    age: "",
    gender: "",
    plan: "",
    joiningDate: "",
    dueDate: "",
    leftDate: "",
    dob: "",
    weightKg: "",
    heightFeet: "",
    heightInches: "",
    address: "",
    city: "",
    state: "",
    photo: ""
  };

  const [form, setForm] = useState(initialForm);
  const [saving, setSaving] = useState(false);

  const handleChange = (e) => {
    const { name, value } = e.target;
    const next = { ...form, [name]: value };

    // Date of birth fills the age automatically
    if (name === "dob" && value) {
      const age = ageFromDob(value);
      if (age >= 1) next.age = String(age);
    }

    setForm(next);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    const selectedPlan = plans.find(
      p => p.name === form.plan
    );

    if (!selectedPlan) return;

    if (form.dueDate < form.joiningDate) {
      alert("Due date cannot be before joining date.");
      return;
    }

    if (form.leftDate && form.leftDate < form.joiningDate) {
      alert("Left date cannot be before joining date.");
      return;
    }

    setSaving(true);

    try {
      // Saves the member in the database (gym.db) through the backend
      await addMember({
        ...form,
        fee: selectedPlan.price
      });

      alert(
        form.leftDate
          ? "Old member saved in the Left list."
          : "Member registered successfully!"
      );
      setForm(initialForm);
    } catch (err) {
      alert(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <h1 className="text-3xl font-bold mb-6">
        Member Registration
      </h1>

      <form onSubmit={handleSubmit} className="card">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

          <input
            name="name"
            placeholder="Full Name"
            value={form.name}
            onChange={handleChange}
            required
          />

          <input
            name="phone"
            type="tel"
            placeholder="Mobile Number"
            pattern="[0-9]{10}"
            value={form.phone}
            onChange={handleChange}
            required
          />

          <input
            name="email"
            type="email"
            placeholder="Email Address"
            value={form.email}
            onChange={handleChange}
          />

          <input
            name="age"
            type="number"
            min="1"
            placeholder="Age"
            value={form.age}
            onChange={handleChange}
            required
          />

          <select
            name="gender"
            value={form.gender}
            onChange={handleChange}
            required
          >
            <option value="">Select Gender</option>
            <option>Male</option>
            <option>Female</option>
            <option>Other</option>
          </select>

          <select
            name="plan"
            value={form.plan}
            onChange={handleChange}
            required
          >
            <option value="">Select Membership</option>

            {plans.map(plan => (
              <option key={plan.id} value={plan.name}>
                {plan.name} - ₹{plan.price}
              </option>
            ))}
          </select>

          <div>
            <label>Joining Date</label>
            <input
              type="date"
              name="joiningDate"
              value={form.joiningDate}
              onChange={handleChange}
              required
            />
          </div>

          <div>
            <label>Payment Due Date</label>
            <input
              type="date"
              name="dueDate"
              value={form.dueDate}
              onChange={handleChange}
              required
            />
          </div>

          <ProfileFields form={form} onChange={handleChange} />

          <PhotoPicker
            preview={form.photo}
            onPick={(photo) => setForm((previous) => ({ ...previous, photo }))}
            onClear={() => setForm((previous) => ({ ...previous, photo: "" }))}
          />

          <div className="md:col-span-2">
            <label>Left Gym Date (optional)</label>
            <input
              type="date"
              name="leftDate"
              value={form.leftDate}
              onChange={handleChange}
            />
            <p className="text-gray-400 text-sm mt-2">
              Fill this only for old members who already left the gym. They are
              saved in the Left list and never get reminders.
            </p>
          </div>

        </div>

        <button
          className="primary-btn mt-6 disabled:opacity-50"
          type="submit"
          disabled={saving}
        >
          {saving ? "Saving..." : "Register Member"}
        </button>
      </form>
    </div>
  );
}
