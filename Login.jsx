import { useState } from "react";
import {
  User,
  LockKeyhole,
  KeyRound,
  Eye,
  EyeOff,
  LogIn,
  UserPlus,
  ShieldCheck,
} from "lucide-react";
import gymLogo from "./gymlogo.svg";
import { api } from "./api";

/* Input with a left icon and an optional right-side element */
function Field({ icon: Icon, right, ...props }) {
  return (
    <div className="relative">
      <Icon
        size={20}
        className="absolute left-3 top-1/2 -translate-y-1/2 text-lime-400 pointer-events-none"
      />
      <input
        {...props}
        className={`w-full bg-zinc-800 border border-zinc-700 text-white text-base
                    placeholder-gray-500 rounded-xl py-3.5 pl-11 ${right ? "pr-12" : "pr-4"}
                    focus:outline-none focus:border-lime-400 focus:ring-1 focus:ring-lime-400`}
      />
      {right}
    </div>
  );
}

export default function Login({ onLogin }) {
  const [mode, setMode] = useState("login"); // "login" | "register"
  const [form, setForm] = useState({ username: "", password: "", code: "" });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [loading, setLoading] = useState(false);

  const isLogin = mode === "login";
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const switchMode = () => {
    setMode(isLogin ? "register" : "login");
    setError("");
    setInfo("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setInfo("");
    setLoading(true);

    try {
      const { username, password, code } = form;
      if (isLogin) {
        const { token } = await api("/login", {
          method: "POST",
          body: { username, password },
        });
        onLogin(token);
      } else {
        const { message } = await api("/register", {
          method: "POST",
          body: { username, password, code },
        });
        setMode("login");
        setInfo(message);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh w-full flex items-center justify-center bg-black px-5 py-8">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md bg-zinc-900 border border-zinc-800 rounded-3xl shadow-2xl p-6 sm:p-8"
      >
        <div className="flex justify-center">
          <img
            src={gymLogo}
            alt="The Lucky's Gymnasium"
            className="w-40 h-40 sm:w-48 sm:h-48 object-contain rounded-2xl bg-white"
          />
        </div>

        <div className="text-center mt-5 mb-7">
          <ShieldCheck size={32} className="text-lime-400 mx-auto mb-2" />
          <h1 className="text-2xl font-bold text-white">
            {isLogin ? "Admin login" : "Create admin account"}
          </h1>
          <p className="text-gray-400 text-sm mt-1">
            Welcome to The Lucky's Gymnasium
          </p>
        </div>

        <div className="space-y-4">
          <Field
            icon={User}
            type="text"
            placeholder="Admin username"
            aria-label="Admin username"
            value={form.username}
            onChange={set("username")}
            autoComplete="username"
            required
          />

          <Field
            icon={LockKeyhole}
            type={showPassword ? "text" : "password"}
            placeholder="Password"
            aria-label="Password"
            value={form.password}
            onChange={set("password")}
            autoComplete={isLogin ? "current-password" : "new-password"}
            required
            right={
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-1 top-1/2 -translate-y-1/2 p-3 text-gray-400"
              >
                {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            }
          />

          {!isLogin && (
            <Field
              icon={KeyRound}
              type="password"
              placeholder="Admin code (optional)"
              aria-label="Admin code"
              value={form.code}
              onChange={set("code")}
              autoComplete="off"
            />
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="bg-red-500/10 border border-red-500/30 text-red-400 p-3 rounded-lg mt-4 text-sm"
          >
            {error}
          </div>
        )}
        {info && (
          <div
            role="status"
            className="bg-lime-400/10 border border-lime-400/30 text-lime-400 p-3 rounded-lg mt-4 text-sm"
          >
            {info}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full mt-6 bg-lime-400 active:bg-lime-500 text-black font-bold py-3.5 rounded-xl
                     flex justify-center items-center gap-2 transition disabled:opacity-50"
        >
          {isLogin ? <LogIn size={20} /> : <UserPlus size={20} />}
          {loading
            ? "Please wait..."
            : isLogin
            ? "Log in"
            : "Create admin account"}
        </button>

        <button
          type="button"
          onClick={switchMode}
          className="w-full mt-3 py-3 text-sm text-gray-400 active:text-white"
        >
          {isLogin ? "Need a new admin account? Register" : "Back to login"}
        </button>
      </form>
    </div>
  );
}
