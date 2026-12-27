import { useState, useEffect } from "react";

const API = (import.meta.env.VITE_API_URL?.replace(/\/+$/, ' ').VITE_API_URL || "https://student-management-system-srhf.onrender.com") + "/api";

// Today's date in the browser's own time zone, as YYYY-MM-DD
function todayLocal(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return d.getFullYear() + "-" + month + "-" + day;
}

const STATUSES = ["present", "late", "absent"];

export default function Attendance({ token, onUnauthorised }) {
  const [classes, setClasses] = useState([]);
  const [classId, setClassId] = useState("");
  const [date, setDate] = useState(todayLocal());
  const [rows, setRows] = useState([]);
  const [statuses, setStatuses] = useState({});
  const [taken, setTaken] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const [from, setFrom] = useState(todayLocal(-30));
  const [to, setTo] = useState(todayLocal());
  const [summary, setSummary] = useState(null);

  const headers = { Authorization: "Bearer " + token };

  async function get(path) {
    const response = await fetch(API + path, { headers });
    if (response.status === 401) {
      onUnauthorised();
      return { ok: false, data: null };
    }
    const data = await response.json();
    return { ok: response.ok, data };
  }

  // Load the classes this user may take the register for
  useEffect(() => {
    async function loadClasses() {
      const result = await get("/attendance/classes");
      const list = Array.isArray(result.data) ? result.data : [];
      setClasses(list);
      if (list.length > 0) setClassId(String(list[0].id));
    }
    loadClasses();
  }, []);

  // Load the register whenever the class or date changes
  useEffect(() => {
    if (!classId || !date) return;
    async function loadRegister() {
      setError("");
      setMessage("");
      setSummary(null);
      const result = await get(
        "/attendance?class_id=" + classId + "&date=" + encodeURIComponent(date)
      );
      if (!result.ok) {
        setRows([]);
        setError(result.data?.message || "Could not load the register");
        return;
      }
      const list = Array.isArray(result.data) ? result.data : [];
      const map = {};
      list.forEach((r) => {
        map[r.id] = r.status || "present";
      });
      setRows(list);
      setStatuses(map);
      setTaken(list.some((r) => r.status));
    }
    loadRegister();
  }, [classId, date]);

  function markAll(status) {
    const map = {};
    rows.forEach((r) => {
      map[r.id] = status;
    });
    setStatuses(map);
  }

  async function save() {
    setError("");
    setMessage("");
    const response = await fetch(API + "/attendance", {
      method: "PUT",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        class_id: classId,
        date,
        records: rows.map((r) => ({ student_id: r.id, status: statuses[r.id] })),
      }),
    });
    if (response.status === 401) {
      onUnauthorised();
      return;
    }
    const data = await response.json();
    if (!response.ok) {
      setError(data.message || "Could not save the register");
      return;
    }
    setTaken(true);
    setMessage("Register saved for " + date);
  }

  async function loadSummary() {
    setError("");
    const result = await get(
      "/attendance/summary?class_id=" + classId + "&from=" + from + "&to=" + to
    );
    if (!result.ok) {
      setError(result.data?.message || "Could not load the summary");
      return;
    }
    setSummary(Array.isArray(result.data) ? result.data : []);
  }

  const counts = { present: 0, late: 0, absent: 0 };
  rows.forEach((r) => {
    counts[statuses[r.id]] += 1;
  });

  if (classes.length === 0) {
    return (
      <section>
        <h2>Attendance</h2>
        <p>
          You are not the form teacher of any class yet. Ask an admin to link your account
          to a teacher record and set you as a class's form teacher.
        </p>
      </section>
    );
  }

  return (
    <>
      <section>
        <h2>Daily register</h2>
        <div className="grid2">
          <div>
            <label>Class</label>
            <select value={classId} onChange={(e) => setClassId(e.target.value)}>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.academic_year})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label>Date</label>
            <input
              type="date"
              value={date}
              max={todayLocal()}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
        </div>

        {error && <p className="error">{error}</p>}
        {message && <p className="success">{message}</p>}
        {rows.length > 0 && !taken && (
          <p className="note">The register has not been taken for this date yet.</p>
        )}

        {rows.length > 0 && (
          <>
            <p>
              <button className="ghost small" onClick={() => markAll("present")}>
                Mark all present
              </button>{" "}
              Present: {counts.present} · Late: {counts.late} · Absent: {counts.absent}
            </p>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>No.</th>
                    <th>Name</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>{r.student_number}</td>
                      <td>
                        {r.first_name} {r.last_name}
                      </td>
                      <td>
                        <div className="seg">
                          {STATUSES.map((s) => (
                            <button
                              key={s}
                              type="button"
                              className={
                                "small " +
                                (statuses[r.id] === s ? "on-" + s : "ghost")
                              }
                              onClick={() => setStatuses({ ...statuses, [r.id]: s })}
                            >
                              {s}
                            </button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <p>
              <button onClick={save}>Save register</button>
            </p>
          </>
        )}
        {rows.length === 0 && !error && <p>There are no students in this class yet.</p>}
      </section>

      <section>
        <h2>Attendance summary</h2>
        <div className="grid2">
          <div>
            <label>From</label>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div>
            <label>To</label>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        </div>
        <button onClick={loadSummary}>Show summary</button>

        {summary && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Present</th>
                  <th>Late</th>
                  <th>Absent</th>
                  <th>Days recorded</th>
                  <th>Attendance</th>
                </tr>
              </thead>
              <tbody>
                {summary.map((s) => (
                  <tr key={s.id}>
                    <td>
                      {s.first_name} {s.last_name}
                    </td>
                    <td>{s.present}</td>
                    <td>{s.late}</td>
                    <td>{s.absent}</td>
                    <td>{s.total}</td>
                    <td>
                      {s.total === 0
                        ? "-"
                        : Math.round(((s.present + s.late) / s.total) * 100) + "%"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="note">Attendance % counts present and late as attended.</p>
      </section>
    </>
  );
}