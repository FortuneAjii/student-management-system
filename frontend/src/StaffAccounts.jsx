import { useState, useEffect } from "react";

const API = (import.meta.env.VITE_API_URL?.replace(/\/+$/, ' ').VITE_API_URL || "https://student-management-system-srhf.onrender.com") + "/api";

export default function StaffAccounts({ token }) {
  const [users, setUsers] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("teacher");
  const [teacherId, setTeacherId] = useState("");
  const [message, setMessage] = useState("");

  const headers = { Authorization: "Bearer " + token };

  async function load() {
    const [u, t] = await Promise.all([
      fetch(API + "/admin/users", { headers }),
      fetch(API + "/teachers", { headers }),
    ]);
    const usersData = await u.json();
    const teachersData = await t.json();
    setUsers(Array.isArray(usersData) ? usersData : []);
    setTeachers(Array.isArray(teachersData) ? teachersData : []);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();
    setMessage("");

    const response = await fetch(API + "/admin/users", {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, password, role, teacher_id: teacherId }),
    });
    const data = await response.json();

    if (!response.ok) {
      setMessage(data.message);
      return;
    }

    setName("");
    setEmail("");
    setPassword("");
    setTeacherId("");
    setMessage("Account created");
    load();
  }

  const freeTeachers = teachers.filter((t) => !t.user_id);

  return (
    <section>
      <h2>Staff accounts</h2>

      <form onSubmit={handleSubmit}>
        <input placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} />
        <input type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <input type="password" placeholder="Temporary password (8+ characters)" value={password} onChange={(e) => setPassword(e.target.value)} />
        <select value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="teacher">teacher</option>
          <option value="admin">admin</option>
        </select>
        {role === "teacher" && (
          <select value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
            <option value="">Link to a teacher record (optional)</option>
            {freeTeachers.map((t) => (
              <option key={t.id} value={t.id}>{t.full_name}</option>
            ))}
          </select>
        )}
        {message && <p>{message}</p>}
        <button type="submit">Create account</button>
      </form>

      <table>
        <thead>
          <tr><th>Name</th><th>Email</th><th>Role</th><th>Teacher record</th></tr>
        </thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id}>
              <td>{u.name}</td>
              <td>{u.email}</td>
              <td>{u.role}</td>
              <td>{u.teacher_record || "-"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}