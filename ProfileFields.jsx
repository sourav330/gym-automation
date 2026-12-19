// Extra member details used by both Member Registration and the Edit form.
// Put it inside a two-column grid. All fields are optional.

export const STATES = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh",
  "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka",
  "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram",
  "Nagaland", "Odisha", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu",
  "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal",
  "Andaman and Nicobar Islands", "Chandigarh",
  "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Jammu and Kashmir",
  "Ladakh", "Lakshadweep", "Puducherry",
];

// "2000-05-17" -> age in years (or -1 if the date is not usable)
export function ageFromDob(dob) {
  const born = new Date(`${dob}T00:00:00`);
  if (Number.isNaN(born.getTime())) return -1;

  const now = new Date();
  let age = now.getFullYear() - born.getFullYear();
  const hadBirthday =
    now.getMonth() > born.getMonth() ||
    (now.getMonth() === born.getMonth() && now.getDate() >= born.getDate());
  if (!hadBirthday) age -= 1;
  return age;
}

export default function ProfileFields({ form, onChange }) {
  const today = new Date().toLocaleDateString("en-CA");

  return (
    <>
      <div>
        <label htmlFor="dob">Date of Birth</label>
        <input
          id="dob"
          type="date"
          name="dob"
          max={today}
          value={form.dob}
          onChange={onChange}
        />
      </div>

      <div>
        <label htmlFor="weightKg">Weight (kg)</label>
        <input
          id="weightKg"
          name="weightKg"
          type="number"
          min="10"
          max="400"
          step="0.1"
          placeholder="e.g. 72.5"
          value={form.weightKg}
          onChange={onChange}
        />
      </div>

      <div>
        <label htmlFor="heightFeet">Height (feet)</label>
        <input
          id="heightFeet"
          name="heightFeet"
          type="number"
          min="1"
          max="8"
          step="1"
          placeholder="e.g. 5"
          value={form.heightFeet}
          onChange={onChange}
        />
      </div>

      <div>
        <label htmlFor="heightInches">Height (inches)</label>
        <input
          id="heightInches"
          name="heightInches"
          type="number"
          min="0"
          max="11"
          step="1"
          placeholder="0 to 11"
          value={form.heightInches}
          onChange={onChange}
        />
      </div>

      <div className="md:col-span-2">
        <label htmlFor="address">Address</label>
        <input
          id="address"
          name="address"
          maxLength={200}
          placeholder="House no., street, area"
          value={form.address}
          onChange={onChange}
        />
      </div>

      <div>
        <label htmlFor="city">City</label>
        <input
          id="city"
          name="city"
          maxLength={60}
          placeholder="City"
          value={form.city}
          onChange={onChange}
        />
      </div>

      <div>
        <label htmlFor="state">State</label>
        <select
          id="state"
          name="state"
          value={form.state}
          onChange={onChange}
        >
          <option value="">Select State</option>
          {STATES.map(state => (
            <option key={state} value={state}>
              {state}
            </option>
          ))}
        </select>
      </div>
    </>
  );
}
