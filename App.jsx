import { useCallback, useEffect, useState } from "react";

import { BrowserRouter, Routes, Route, NavLink } from "react-router-dom";

import {
  LayoutDashboard,
  UserPlus,
  Users,
  Dumbbell,
  CreditCard,
  MessageCircle,
  LogOut,
} from "lucide-react";

import SplashScreen from "./SplashScreen";
import Login from "./Login";
import Dashboard from "./Dashboard";
import MemberRegistration from "./MemberRegistration";
import MemberDetails from "./MemberDetails";
import MembershipPlans from "./MembershipPlans";
import Payments from "./Payments";
import WhatsAppAutomation from "./WhatsAppAutomation";
import { api } from "./api";

const gym_strengthPlans = [
  { id: 1, name: "Monthly gym membership", price: 800 },
  { id: 2, name: "3-Month Plan", price: 2050 },
  { id: 3, name: "6-Month Plan", price: 3660 },
  { id: 4, name: "12-Month Plan", price: 6000 },
];

const gym_cardioPlans = [
  { id: 5, name: "Monthly cardio membership", price: 1240 },
  { id: 6, name: "3-Month Plan", price: 3660 },
  { id: 7, name: "6-Month Plan", price: 6070 },
  { id: 8, name: "12-Month Plan", price: 9600 },
];

// Both lists have plans with the same name (like "3-Month Plan"), and a member
// is saved with the plan name. So the type goes in front of the name:
// "Strength - 3-Month Plan" and "Cardio - 3-Month Plan" stay different.
const defaultPlans = [
  ...gym_strengthPlans.map((plan) => ({ ...plan, name: `Strength - ${plan.name}` })),
  ...gym_cardioPlans.map((plan) => ({ ...plan, name: `Cardio - ${plan.name}` })),
];

// New key, so the old plans saved in the browser do not hide these new ones.
const PLANS_KEY = "gymPlansV2";

const menu = [
  { path: "/", name: "Dashboard", Icon: LayoutDashboard },
  { path: "/register", name: "Member Registration", Icon: UserPlus },
  { path: "/members", name: "Member Details", Icon: Users },
  { path: "/plans", name: "Membership Plans", Icon: Dumbbell },
  { path: "/payments", name: "Payments", Icon: CreditCard },
  { path: "/whatsapp", name: "WhatsApp Automation", Icon: MessageCircle },
];

// Reads saved data safely (a broken value will not crash the app)
function loadSaved(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) || fallback;
  } catch {
    return fallback;
  }
}

/* ---------- Admin panel ---------- */

function AdminPanel({ token, onLogout }) {
  // Members now live in the database (gym.db), not in the browser.
  const [members, setMembers] = useState([]);
  const [loadError, setLoadError] = useState("");
  // Plans are still saved in the browser for now.
  const [plans, setPlans] = useState(() => loadSaved(PLANS_KEY, defaultPlans));

  useEffect(() => {
    localStorage.setItem(PLANS_KEY, JSON.stringify(plans));
  }, [plans]);

  // Calls the backend with the admin token.
  // If the token has expired (401), the admin is logged out.
  const request = useCallback(
    async (path, options = {}) => {
      try {
        return await api(path, { ...options, token });
      } catch (err) {
        if (err.status === 401) onLogout();
        throw err;
      }
    },
    [token, onLogout]
  );

  useEffect(() => {
    let cancelled = false;

    request("/members")
      .then(({ members }) => {
        if (!cancelled) {
          setMembers(members);
          setLoadError("");
        }
      })
      .catch((err) => {
        if (!cancelled && err.status !== 401) setLoadError(err.message);
      });

    return () => {
      cancelled = true;
    };
  }, [request]);

  // Throws on failure, so the registration form can show the error.
  const addMember = async (member) => {
    const { member: saved } = await request("/members", {
      method: "POST",
      body: member,
    });
    setMembers((previous) => [...previous, saved]);
  };

  const deleteMember = async (id) => {
    try {
      await request(`/members/${id}`, { method: "DELETE" });
      setMembers((previous) => previous.filter((member) => member.id !== id));
    } catch (err) {
      if (err.status !== 401) alert(err.message);
    }
  };

  const updatePayment = async (id) => {
    try {
      const { member: updated } = await request(`/members/${id}/pay`, {
        method: "PATCH",
      });
      setMembers((previous) =>
        previous.map((member) => (member.id === id ? updated : member))
      );
    } catch (err) {
      if (err.status !== 401) alert(err.message);
    }
  };

  const addPlan = (plan) => setPlans((previous) => [...previous, plan]);

  // Members who left stay in the database, but are kept out of the dashboard,
  // payments and WhatsApp reminders.
  const activeMembers = members.filter((member) => member.membership !== "Left");

  const changeMembership = async (id, action, body) => {
    try {
      const { member: updated } = await request(`/members/${id}/${action}`, {
        method: "PATCH",
        body,
      });
      setMembers((previous) =>
        previous.map((member) => (member.id === id ? updated : member))
      );
    } catch (err) {
      if (err.status !== 401) alert(err.message);
    }
  };

  // Throws on failure, so the edit form can show the error.
  const updateProfile = async (id, profile) => {
    const { member: updated } = await request(`/members/${id}/profile`, {
      method: "PATCH",
      body: profile,
    });
    setMembers((previous) =>
      previous.map((member) => (member.id === id ? updated : member))
    );
  };

  const markLeft = (id, leftDate) => changeMembership(id, "leave", { leftDate });
  const rejoinMember = (id, dueDate) =>
    changeMembership(id, "rejoin", { dueDate });

  return (
    <BrowserRouter>
      <div className="min-h-screen flex flex-col md:flex-row">
        <aside className="sidebar">
          <h1 className="text-xl font-black text-lime-400 mb-10">
            The Lucky's <span className="text-white">Gymnasium</span>
          </h1>

          <p className="text-gray-500 text-xs mb-5">GYM MANAGEMENT SYSTEM</p>

          {menu.map(({ path, name, Icon }) => (
            <NavLink
              key={path}
              to={path}
              end={path === "/"}
              className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
            >
              <Icon size={20} />
              {name}
            </NavLink>
          ))}
        </aside>

        <main className="flex-1 min-w-0 p-6 md:p-8">
          <header className="flex justify-between items-center mb-8">
            <p className="text-gray-400">Gym Admin Panel</p>

            <div className="flex items-center gap-4">
              <span className="text-lime-400">● Admin</span>
              <button
                onClick={onLogout}
                aria-label="Log out"
                className="flex items-center gap-1.5 text-gray-400 hover:text-white"
              >
                <LogOut size={18} />
                Logout
              </button>
            </div>
          </header>

          {loadError && (
            <div
              role="alert"
              className="bg-red-500/10 border border-red-500/30 text-red-400 p-3 rounded-lg mb-6 text-sm"
            >
              Could not load members: {loadError}
            </div>
          )}

          <Routes>
            <Route path="/" element={<Dashboard members={activeMembers} />} />

            <Route
              path="/register"
              element={<MemberRegistration addMember={addMember} plans={plans} />}
            />

            <Route
              path="/members"
              element={
                <MemberDetails
                  members={members}
                  deleteMember={deleteMember}
                  markLeft={markLeft}
                  rejoinMember={rejoinMember}
                  updateProfile={updateProfile}
                  request={request}
                />
              }
            />

            <Route
              path="/plans"
              element={<MembershipPlans plans={plans} addPlan={addPlan} />}
            />

            <Route
              path="/payments"
              element={
                <Payments members={activeMembers} updatePayment={updatePayment} />
              }
            />

            <Route
              path="/whatsapp"
              element={
                <WhatsAppAutomation members={activeMembers} request={request} />
              }
            />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}

/* ---------- App flow: logo -> admin login -> admin panel ---------- */

export default function App() {
  const [showSplash, setShowSplash] = useState(true);
  const [token, setToken] = useState(() => localStorage.getItem("gym_token"));

  const handleLogin = useCallback((newToken) => {
    localStorage.setItem("gym_token", newToken);
    setToken(newToken);
  }, []);

  const handleLogout = useCallback(() => {
    localStorage.removeItem("gym_token");
    setToken(null);
  }, []);

  if (showSplash) return <SplashScreen onFinish={() => setShowSplash(false)} />;
  if (!token) return <Login onLogin={handleLogin} />;
  return <AdminPanel token={token} onLogout={handleLogout} />;
}
