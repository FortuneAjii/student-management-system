import { useState, useEffect } from "react";

const API = (import.meta.env.VITE_API_URL?.replace(/\/+$/, ' ').VITE_API_URL || "https://student-management-system-srhf.onrender.com") + "/api";

function todayLocal() {
  const d = new Date();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return d.getFullYear() + "-" + month + "-" + day;
}

function Bar({ value }) {
  const width = value === null || value === undefined ? 0 : Math.max(0, Math.min(100, value));
  return (
    <div className="bar" title={value === null ? "No data" : value + "%"}>
      <div className="bar-fill" style={{ width: width + "%" }} />
    </div>
  );
}

export default function Dashboard({ token, onUnauthorised, onNavigate }) {
  const [data, setData] = useState(null);
  const [term, setTerm] = useState("1");
  const [error, setError] = useState("");

  useEffect(() => {
    async function load() {
      setError("");
      const response = await fetch(
        API + "/dashboard?date=" + todayLocal() + "&term=" + term,
        { headers: { Authorization: "Bearer " + token } }
      );
      if (response.status === 401) {
        onUnauthorised();
        return;
      }
      let body = null;
      try {
        body = await response.json();
      } catch (err) {
        body = null;
      }
      if (!response.ok) {
        setError(body?.message || "Could not load the dashboard");
        return;
      }
      setData(body);
    }
    load();
  }, [term]);

  if (error) {
    return (
      <section>
        <p className="error">{error}</p>
      </section>
    );
  }
  if (!data) {
    return (
      <section>
        <p>Loading dashboard...</p>
      </section>
    );
  }

  if (data.role === "teacher") {
    return <TeacherDashboard data={data} onNavigate={onNavigate} />;
  }

  const t = data.today;
  const marked = t.present + t.late + t.absent;
  const attendedPercent = marked === 0 ? null : Math.round(((t.present + t.late) / marked) * 100);

  return (
    <>
      <div className="cards">
        <div className="stat">
          <span className="stat-number">{data.totals.students}</span>
          <span className="stat-label">Students</span>
        </div>
        <div className="stat">
          <span className="stat-number">{data.totals.teachers}</span>
          <span className="stat-label">Teachers</span>
        </div>
        <div className="stat">
          <span className="stat-number">{data.totals.classes}</span>
          <span className="stat-label">Classes</span>
        </div>
        <div className="stat">
          <span className="stat-number">{data.totals.subjects}</span>
          <span className="stat-label">Subjects</span>
        </div>
      </div>

      <section>
        <h2>Attendance today ({data.date})</h2>
        {marked === 0 ? (
          <p>No registers have been taken today.</p>
        ) : (
          <>
            <div className="stack" title="present / late / absent">
              <div className="stack-present" style={{ width: (t.present / marked) * 100 + "%" }} />
              <div className="stack-late" style={{ width: (t.late / marked) * 100 + "%" }} />
              <div className="stack-absent" style={{ width: (t.absent / marked) * 100 + "%" }} />
            </div>
            <p>
              Present: <strong>{t.present}</strong> · Late: <strong>{t.late}</strong> · Absent:{" "}
              <strong>{t.absent}</strong> · Attended: <strong>{attendedPercent}%</strong>
            </p>
          </>
        )}
      </section>

      <section>
        <h2>Classes</h2>
        <label>Term for averages</label>
        <select className="inline" value={term} onChange={(e) => setTerm(e.target.value)}>
          <option value="1">Term 1</option>
          <option value="2">Term 2</option>
          <option value="3">Term 3</option>
        </select>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Class</th>
                <th>Students</th>
                <th>Register today</th>
                <th>Attendance (30 days)</th>
                <th>Average (term {data.term})</th>
              </tr>
            </thead>
            <tbody>
              {data.classes.map((c) => (
                <tr key={c.id}>
                  <td>
                    {c.name} <span className="note">{c.academic_year}</span>
                  </td>
                  <td>{c.students}</td>
                  <td>
                    {c.students === 0 ? "-" : c.marked_today > 0 ? "Taken" : <span className="warn">Not taken</span>}
                  </td>
                  <td>
                    <Bar value={c.attendance_rate} /> {c.attendance_rate ?? "-"}
                    {c.attendance_rate !== null && "%"}
                  </td>
                  <td>
                    <Bar value={c.average} /> {c.average ?? "-"}
                    {c.average !== null && "%"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2>Assessments waiting for scores</h2>
        <PendingTable rows={data.pending} />
      </section>

      <section>
        <h2>Low attendance (last 30 days)</h2>
        <p className="note">
          Students below {data.low_attendance_percent}% with at least 5 days recorded. Visible to
          admins only.
        </p>
        {data.low_attendance.length === 0 ? (
          <p>No students are below the threshold.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>No.</th>
                  <th>Name</th>
                  <th>Class</th>
                  <th>Days</th>
                  <th>Attendance</th>
                </tr>
              </thead>
              <tbody>
                {data.low_attendance.map((s) => (
                  <tr key={s.id}>
                    <td>{s.student_number}</td>
                    <td>
                      {s.first_name} {s.last_name}
                    </td>
                    <td>{s.class_name || "-"}</td>
                    <td>{s.days}</td>
                    <td>
                      <strong className="warn">{s.rate}%</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

function PendingTable({ rows }) {
  if (rows.length === 0) return <p>Every assessment has a score for each student.</p>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Assessment</th>
            <th>Class</th>
            <th>Subject</th>
            <th>Date</th>
            <th>Scored</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => (
            <tr key={a.id}>
              <td>{a.title}</td>
              <td>{a.class_name}</td>
              <td>{a.subject}</td>
              <td>{a.assessed_on}</td>
              <td>
                {a.scored}/{a.students}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TeacherDashboard({ data, onNavigate }) {
  return (
    <>
      <section>
        <h2>My classes</h2>
        {data.my_classes.length === 0 ? (
          <p>You are not the form teacher of any class.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Class</th>
                  <th>Students</th>
                  <th>Register today</th>
                </tr>
              </thead>
              <tbody>
                {data.my_classes.map((c) => (
                  <tr key={c.id}>
                    <td>
                      {c.name} <span className="note">{c.academic_year}</span>
                    </td>
                    <td>{c.students}</td>
                    <td>
                      {c.students === 0 ? (
                        "-"
                      ) : c.marked_today > 0 ? (
                        "Taken"
                      ) : (
                        <>
                          <span className="warn">Not taken</span>{" "}
                          <button className="small" onClick={() => onNavigate("attendance")}>
                            Take register
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section>
        <h2>My assessments waiting for scores</h2>
        <PendingTable rows={data.pending} />
        {data.pending.length > 0 && (
          <button onClick={() => onNavigate("assessments")}>Enter scores</button>
        )}
      </section>
    </>
  );
}