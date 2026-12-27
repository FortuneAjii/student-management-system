import { useState, useEffect } from "react";
import StaffAccounts from "./StaffAccounts";
import Students from "./Students";
import Academics from "./Academics";
import Attendance from "./Attendance";
import Assessments from "./Assessments";
import Results from "./Results";
import Dashboard from "./Dashboard";

const API = (import.meta.env.VITE_API_URL?.replace(/\/+$/, ' ').VITE_API_URL || "https://student-management-system-srhf.onrender.com") + "/api";

function loadSavedUser() {
  try {
    return JSON.parse(localStorage.getItem("user"));
  } catch (error) {
    return null;
  }
}

export default function App() {
  const [token, setToken] = useState(localStorage.getItem("token"));
  const [user, setUser] = useState(loadSavedUser());
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [view, setView] = useState("dashboard");

  function logout() {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    setToken(null);
    setUser(null);
    setView("dashboard");
  }

  async function handleLogin(event) {
    event.preventDefault();
    setAuthError("");
    try {
      const response = await fetch(API + "/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await response.json();
      if (!response.ok) {
        setAuthError(data.message || "Login failed");
        return;
      }
      localStorage.setItem("token", data.token);
      localStorage.setItem("user", JSON.stringify(data.user));
      setToken(data.token);
      setUser(data.user);
      setEmail("");
      setPassword("");
    } catch (err) {
      setAuthError("Cannot reach the server. Is the backend running?");
    }
  }

  // Refresh the user's current role on page load
  useEffect(() => {
    if (!token) return;
    async function refresh() {
      const response = await fetch(API + "/auth/me", {
        headers: { Authorization: "Bearer " + token },
      });
      if (response.status === 401) {
        logout();
        return;
      }
      if (response.ok) {
        const data = await response.json();
        setUser(data);
        localStorage.setItem("user", JSON.stringify(data));
      }
    }
    refresh();
  }, []);

  if (!user) {
    return (
      <main>
        <h1>School Management System</h1>
        <form onSubmit={handleLogin}>
          <h2>Staff login</h2>
          <input type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <input type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
          {authError && <p className="error">{authError}</p>}
          <button type="submit">Log in</button>
        </form>
      </main>
    );
  }

  const isAdmin = user.role === "admin";

  const pages = [
    { id: "dashboard", label: "Dashboard" },
    { id: "students", label: "Students" },
    { id: "academics", label: "Classes & subjects" },
    { id: "attendance", label: "Attendance" },
    { id: "assessments", label: "Assessments" },
    { id: "results", label: "Results" },
    ...(isAdmin ? [{ id: "staff", label: "Staff accounts" }] : []),
  ];

  return (
    <main>
      <h1>School Management System</h1>
      <p>
        Logged in as <strong>{user.name}</strong> ({user.role}){" "}
        <button className="ghost" onClick={logout}>Log out</button>
      </p>

      <div className="tabs">
        {pages.map((p) => (
          <button
            key={p.id}
            className={view === p.id ? "" : "ghost"}
            onClick={() => setView(p.id)}
          >
            {p.label}
          </button>
        ))}
      </div>

      {view === "dashboard" && (
        <Dashboard token={token} onUnauthorised={logout} onNavigate={setView} />
      )}
      {view === "students" && (
        <Students token={token} user={user} onUnauthorised={logout} />
      )}
      {view === "academics" && (
        <Academics token={token} user={user} onUnauthorised={logout} />
      )}
      {view === "attendance" && (
        <Attendance token={token} onUnauthorised={logout} />
      )}
      {view === "assessments" && (
        <Assessments token={token} onUnauthorised={logout} />
      )}
      {view === "results" && (
        <Results token={token} onUnauthorised={logout} />
      )}
      {view === "staff" && isAdmin && <StaffAccounts token={token} />}
    </main>
  );
}