import { useState, useEffect } from "react";

const API = (import.meta.env.VITE_API_URL?.replace(/\/+$/, ' ').VITE_API_URL || "https://student-management-system-srhf.onrender.com") + "/api";

export default function Results({ token, onUnauthorised }) {
  const [classes, setClasses] = useState([]);
  const [classId, setClassId] = useState("");
  const [term, setTerm] = useState("1");
  const [data, setData] = useState(null);
  const [reportFor, setReportFor] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");

  async function get(path) {
    const response = await fetch(API + path, {
      headers: { Authorization: "Bearer " + token },
    });
    if (response.status === 401) {
      onUnauthorised();
      return { ok: false, data: null };
    }
    let body = null;
    try {
      body = await response.json();
    } catch (err) {
      body = null;
    }
    return { ok: response.ok, data: body };
  }

  useEffect(() => {
    async function loadClasses() {
      const result = await get("/results/classes");
      const list = Array.isArray(result.data) ? result.data : [];
      setClasses(list);
      if (list.length > 0) setClassId(String(list[0].id));
      setLoaded(true);
    }
    loadClasses();
  }, []);

  useEffect(() => {
    if (!classId) return;
    async function loadResults() {
      setError("");
      setReportFor(null);
      const result = await get("/results/class?class_id=" + classId + "&term=" + term);
      if (!result.ok) {
        setData(null);
        setError(result.data?.message || "Could not load the results");
        return;
      }
      setData(result.data);
    }
    loadResults();
  }, [classId, term]);

  if (loaded && classes.length === 0) {
    return (
      <section>
        <h2>Results</h2>
        <p>
          You are not the form teacher of any class yet. Ask an admin to link your account to a
          teacher record and set you as a class's form teacher.
        </p>
      </section>
    );
  }

  return (
    <>
      <section className="no-print">
        <h2>Results</h2>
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
            <label>Term</label>
            <select value={term} onChange={(e) => setTerm(e.target.value)}>
              <option value="1">Term 1</option>
              <option value="2">Term 2</option>
              <option value="3">Term 3</option>
            </select>
          </div>
        </div>
        {error && <p className="error">{error}</p>}
      </section>

      {data && (
        <section className="no-print">
          <h2>
            {data.class.name} - Term {data.term}
          </h2>
          <p className="note">
            Averages are the mean of each assessment's percentage. A missing score is left out,
            not counted as 0. Compare positions carefully when a student has fewer subjects
            scored (the "Scored" column).
          </p>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Pos.</th>
                  <th>Name</th>
                  {data.subjects.map((s) => (
                    <th key={s.id} title={s.name}>
                      {s.code}
                    </th>
                  ))}
                  <th>Overall</th>
                  <th>Grade</th>
                  <th>Scored</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {data.students.map((s) => (
                  <tr key={s.id}>
                    <td>{s.position ?? "-"}</td>
                    <td>
                      {s.first_name} {s.last_name}
                    </td>
                    {data.subjects.map((sub) => (
                      <td key={sub.id}>
                        {s.subjects[sub.id] ? s.subjects[sub.id].average : "-"}
                      </td>
                    ))}
                    <td>
                      <strong>{s.overall ?? "-"}</strong>
                    </td>
                    <td>{s.grade}</td>
                    <td>
                      {s.subjects_scored}/{data.subjects.length}
                    </td>
                    <td>
                      <button className="small" onClick={() => setReportFor(s.id)}>
                        Report
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.students.length === 0 && <p>There are no students in this class yet.</p>}
          {data.subjects.length === 0 && (
            <p>No subjects are assigned to this class yet, so there is nothing to summarise.</p>
          )}
        </section>
      )}

      {reportFor && (
        <ReportCard
          key={reportFor + "-" + term}
          studentId={reportFor}
          term={term}
          get={get}
          onClose={() => setReportFor(null)}
        />
      )}
    </>
  );
}

function ReportCard({ studentId, term, get, onClose }) {
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    async function load() {
      const result = await get("/results/student/" + studentId + "?term=" + term);
      if (!result.ok) {
        setError(result.data?.message || "Could not load the report");
        return;
      }
      setReport(result.data);
    }
    load();
  }, []);

  if (error) return <section className="no-print"><p className="error">{error}</p></section>;
  if (!report) return <section className="no-print"><p>Loading report...</p></section>;

  const s = report.student;

  return (
    <section className="report">
      <div className="no-print">
        <button onClick={() => window.print()}>Print report</button>{" "}
        <button className="ghost" onClick={onClose}>
          Close
        </button>
      </div>

      <h2>Student report card</h2>
      <p>
        <strong>
          {s.first_name} {s.last_name}
        </strong>{" "}
        ({s.student_number})
        <br />
        {s.class_name}, {s.academic_year} - Term {report.term}
      </p>

      <table>
        <thead>
          <tr>
            <th>Subject</th>
            <th>Average %</th>
            <th>Grade</th>
          </tr>
        </thead>
        <tbody>
          {report.subjects.map((sub) => (
            <tr key={sub.id}>
              <td>{sub.name}</td>
              <td>{sub.average ?? "-"}</td>
              <td>{sub.grade}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <p>
        <strong>Overall average:</strong> {report.overall ?? "-"}% &nbsp;
        <strong>Grade:</strong> {report.grade} &nbsp;
        <strong>Position:</strong>{" "}
        {report.position ? report.position + " of " + report.class_size : "-"}
      </p>

      <h3>Assessment details</h3>
      <table>
        <thead>
          <tr>
            <th>Subject</th>
            <th>Assessment</th>
            <th>Date</th>
            <th>Score</th>
            <th>%</th>
          </tr>
        </thead>
        <tbody>
          {report.subjects.flatMap((sub) =>
            sub.assessments.map((a) => (
              <tr key={sub.id + "-" + a.id}>
                <td>{sub.name}</td>
                <td>
                  {a.title} ({a.type})
                </td>
                <td>{a.assessed_on}</td>
                <td>{a.score === null ? "-" : a.score + " / " + a.max_score}</td>
                <td>
                  {a.score === null ? "-" : Math.round((a.score / a.max_score) * 100) + "%"}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>

      <p className="note">
        Printed on {new Date().toLocaleDateString()}. Averages count every assessment equally.
        A dash means no score was recorded.
      </p>
    </section>
  );
}