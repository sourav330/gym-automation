import { useEffect, useState } from "react";
import { Trash2, Search, X } from "lucide-react";
import ProfileFields, { ageFromDob } from "./ProfileFields";
import { MemberAvatar, PhotoPicker, useMemberPhoto } from "./MemberPhoto";

const isLeft = (member) => member.membership === "Left";

const isoDate = (date) => date.toLocaleDateString("en-CA"); // YYYY-MM-DD

const isValidDate = (text) =>
  /^\d{4}-\d{2}-\d{2}$/.test(text) &&
  !Number.isNaN(new Date(`${text}T00:00:00`).getTime());

const prettyDate = (text) =>
  text
    ? new Date(`${text}T00:00:00`).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : "";

const heightText = (member) =>
  member.heightFeet
    ? `${member.heightFeet} ft ${member.heightInches ?? 0} in`
    : "";

const weightText = (member) => (member.weightKg ? `${member.weightKg} kg` : "");

const ageText = (member) => {
  const age = member.dob ? ageFromDob(member.dob) : -1;
  if (age >= 0) return `${age} years`;
  return member.age ? `${member.age} years` : "";
};

function Detail({ label, value }) {
  return (
    <div>
      <p className="text-gray-400 text-sm">{label}</p>
      <p className="mt-1 break-words">{value || "-"}</p>
    </div>
  );
}

/* ---------- Popup with the full details of one member ---------- */

function MemberProfile({ member, request, updateProfile, onClose }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({});
  // undefined = keep the current photo, "" = remove it, text = new photo
  const [newPhoto, setNewPhoto] = useState(undefined);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const currentPhoto = useMemberPhoto(member, request);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const startEdit = () => {
    setForm({
      dob: member.dob || "",
      weightKg: member.weightKg ?? "",
      heightFeet: member.heightFeet ?? "",
      heightInches: member.heightInches ?? "",
      address: member.address || "",
      city: member.city || "",
      state: member.state || "",
    });
    setNewPhoto(undefined);
    setError("");
    setEditing(true);
  };

  const handleChange = (e) =>
    setForm((previous) => ({ ...previous, [e.target.name]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");

    try {
      const body = { ...form };
      if (newPhoto !== undefined) body.photo = newPhoto;
      await updateProfile(member.id, body);
      setEditing(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const photoPreview = newPhoto === undefined ? currentPhoto : newPhoto;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${member.name} details`}
        className="card w-full max-w-2xl max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-start gap-4 mb-6">
          <div className="flex items-center gap-4 min-w-0">
            <MemberAvatar member={member} request={request} size={88} />
            <div className="min-w-0">
              <h2 className="text-2xl font-bold break-words">{member.name}</h2>
              <p className="text-gray-400">{member.phone}</p>
              <p className="text-gray-400 text-sm mt-1">
                {isLeft(member)
                  ? `Left on ${prettyDate(member.leftDate) || "-"}`
                  : `${member.plan} - ${member.status}`}
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Close"
            className="text-gray-400 hover:text-white shrink-0"
            onClick={onClose}
          >
            <X size={24} />
          </button>
        </div>

        {editing ? (
          <form onSubmit={save}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <ProfileFields form={form} onChange={handleChange} />

              <PhotoPicker
                preview={photoPreview}
                onPick={setNewPhoto}
                onClear={() => setNewPhoto("")}
              />
            </div>

            {error && (
              <div
                role="alert"
                className="bg-red-500/10 border border-red-500/30 text-red-400 p-3 rounded-lg mt-5 text-sm"
              >
                {error}
              </div>
            )}

            <div className="flex gap-3 mt-6">
              <button
                type="submit"
                className="primary-btn disabled:opacity-50"
                disabled={saving}
              >
                {saving ? "Saving..." : "Save Details"}
              </button>
              <button
                type="button"
                className="text-gray-400"
                onClick={() => setEditing(false)}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-5">
              <Detail label="Age" value={ageText(member)} />
              <Detail label="Date of Birth" value={prettyDate(member.dob)} />
              <Detail label="Gender" value={member.gender} />
              <Detail label="Height" value={heightText(member)} />
              <Detail label="Weight" value={weightText(member)} />
              <Detail label="Email" value={member.email} />
              <div className="col-span-2 md:col-span-3">
                <Detail label="Address" value={member.address} />
              </div>
              <Detail label="City" value={member.city} />
              <Detail label="State" value={member.state} />
              <Detail label="Joined" value={prettyDate(member.joiningDate)} />
              <Detail
                label={isLeft(member) ? "Last Due Date" : "Fee Due Date"}
                value={prettyDate(member.dueDate)}
              />
              <Detail label="Fee" value={`₹${member.fee}`} />
            </div>

            <div className="flex gap-3 mt-6">
              <button type="button" className="primary-btn" onClick={startEdit}>
                Edit Details
              </button>
              <button type="button" className="text-gray-400" onClick={onClose}>
                Close
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/* ---------- Member list ---------- */

export default function MemberDetails({
  members,
  deleteMember,
  markLeft,
  rejoinMember,
  updateProfile,
  request,
}) {
  const [search, setSearch] = useState("");
  const [view, setView] = useState("Active"); // "Active" | "Left"
  const [openId, setOpenId] = useState(null);

  const openMember = members.find((member) => member.id === openId);

  const activeCount = members.filter((m) => !isLeft(m)).length;
  const leftCount = members.filter(isLeft).length;

  const filtered = members.filter(
    (member) =>
      isLeft(member) === (view === "Left") &&
      (member.name.toLowerCase().includes(search.toLowerCase()) ||
        member.phone.includes(search))
  );

  const handleLeave = (member) => {
    const today = isoDate(new Date());
    const input = prompt(
      `${member.name} left the gym on which date? (YYYY-MM-DD)`,
      today
    );
    if (input === null) return;

    const leftDate = input.trim() || today;
    if (!isValidDate(leftDate)) {
      alert("Please enter the date like 2025-03-31.");
      return;
    }
    markLeft(member.id, leftDate);
  };

  const handleRejoin = (member) => {
    const nextMonth = isoDate(new Date(Date.now() + 30 * 86400000));
    const input = prompt(
      `${member.name} is joining again. New fee due date? (YYYY-MM-DD)`,
      nextMonth
    );
    if (input === null) return;

    const dueDate = input.trim();
    if (!isValidDate(dueDate)) {
      alert("Please enter the date like 2026-12-31.");
      return;
    }
    rejoinMember(member.id, dueDate);
  };

  const tabClass = (name) =>
    `px-4 py-2 rounded-lg font-semibold ${
      view === name ? "bg-lime-400 text-black" : "bg-zinc-800 text-gray-300"
    }`;

  const nameCell = (member) => (
    <td>
      <div className="flex items-center gap-3">
        <MemberAvatar member={member} request={request} size={40} />
        {member.name}
      </div>
    </td>
  );

  const viewButton = (member) => (
    <button className="text-sky-400" onClick={() => setOpenId(member.id)}>
      View
    </button>
  );

  const deleteButton = (member, message) => (
    <button
      className="text-red-400"
      aria-label={`Delete ${member.name}`}
      title="Delete (also removes payment history and photo)"
      onClick={() => {
        if (confirm(message)) deleteMember(member.id);
      }}
    >
      <Trash2 size={20} />
    </button>
  );

  return (
    <div>
      <h1 className="text-3xl font-bold mb-6">
        Member Details
      </h1>

      <div className="flex gap-3 mb-5">
        <button className={tabClass("Active")} onClick={() => setView("Active")}>
          Active ({activeCount})
        </button>
        <button className={tabClass("Left")} onClick={() => setView("Left")}>
          Left ({leftCount})
        </button>
      </div>

      <div className="card">
        <div className="flex items-center gap-3 mb-6">
          <Search />

          <input
            placeholder="Search by name or mobile number..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>

        <div className="overflow-x-auto">
          {view === "Active" ? (
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Mobile</th>
                  <th>Membership</th>
                  <th>Due Date</th>
                  <th>Fee</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>

              <tbody>
                {filtered.map(member => (
                  <tr key={member.id}>
                    {nameCell(member)}
                    <td>{member.phone}</td>
                    <td>{member.plan}</td>
                    <td>{member.dueDate}</td>
                    <td>₹{member.fee}</td>

                    <td className={
                      member.status === "Paid"
                        ? "text-green-400"
                        : "text-red-400"
                    }>
                      {member.status}
                    </td>

                    <td>
                      <div className="flex items-center gap-4">
                        {viewButton(member)}

                        <button
                          className="text-yellow-400"
                          onClick={() => handleLeave(member)}
                        >
                          Left Gym
                        </button>

                        {deleteButton(
                          member,
                          "Delete this member and their payment history? " +
                            "If they only stopped coming, use 'Left Gym' instead."
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Mobile</th>
                  <th>Membership</th>
                  <th>Joined</th>
                  <th>Left On</th>
                  <th>Action</th>
                </tr>
              </thead>

              <tbody>
                {filtered.map(member => (
                  <tr key={member.id}>
                    {nameCell(member)}
                    <td>{member.phone}</td>
                    <td>{member.plan}</td>
                    <td>{member.joiningDate}</td>
                    <td>{member.leftDate || "-"}</td>

                    <td>
                      <div className="flex items-center gap-4">
                        {viewButton(member)}

                        <button
                          className="text-lime-400"
                          onClick={() => handleRejoin(member)}
                        >
                          Rejoin
                        </button>

                        {deleteButton(
                          member,
                          "Delete this old member and their payment history for good?"
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {filtered.length === 0 && (
            <p className="text-gray-400 mt-5">
              {view === "Left"
                ? "No old members yet. Add them from Member Registration with a Left Gym Date."
                : "No members found."}
            </p>
          )}
        </div>
      </div>

      {openMember && (
        <MemberProfile
          key={openMember.id}
          member={openMember}
          request={request}
          updateProfile={updateProfile}
          onClose={() => setOpenId(null)}
        />
      )}
    </div>
  );
}
