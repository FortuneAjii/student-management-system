import { useState, useEffect } from "react";

const API = (import.meta.env.VITE_API_URL?.replace(/\/+$/, ' ').VITE_API_URL || "https://student-management-system-srhf.onrender.com") + "/api";

const TYPES = ["test", "quiz", "exam", "assignment"];

function todayLocal() {
  const d = new Date();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return d.getFullYear() + "-" + month + "-" + day;
}

function blankForm() {
  return { title: "", type: "test", term: "1", max_score: "", assessed_on: todayLocal() };
}

export default function Assessments({ token, onUnauthorised }) {
  const [options, setOptions] = useState([]);
  const [csId, setCsId] = useState("");
  const [items, setItems] = useState([]);
  const [form, setForm] = useState(blankForm());
  const [editingId, setEditingId] = useState(null);
  const [scoring, setScoring] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function call(path, method = "GET", body) {
    const response = await fetch(API + path, {
      method,
      headers: {
        Authorization: "Bearer " + token,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (response.status === 401) onUnauthorised();
    let data = null;
    try {
      data = await response.json();
    } catch (err) {
      data = null;
    }
    return { ok: response.ok, data };
  }

  useEffect(() => {
    async function loadOptions() {
      const result = await call("/assessments/options");
      const list = Array.isArray(result.data) ? result.data : [];
      setOptions(list);
      if (list.length > 0) setCsId(String(list[0].id));
      setLoaded(true);
    }
    loadOptions();
  }, []);

  async function loadItems() {
    if (!csId) return;
    const result = await call("/assessments?class_subject_id=" + csId);
    setItems(Array.isArray(result.data) ? result.data : []);
  }

  useEffect(() => {
    setScoring(null);
    setEditingId(null);
    setForm(blankForm());
    setError("");
    setMessage("");
    loadItems();
  }, [csId]);

  function clearForm() {
    setForm(blankForm());
    setEditingId(null);
    setError("");
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    const result = await call(
      editingId ? "/assessments/" + editingId : "/assessments",
      editingId ? "PUT" : "POST",
      { ...form, class_subject_id: csId }
    );
    if (!result.ok) {
      setError(result.data?.message || "Could not save the assessment");
      return;
    }
    setMessage(editingId ? "Assessment updated" : "Assessment created");
    clearForm();
    loadItems();
  }

  function startEdit(a) {
    setEditingId(a.id);
    setMessage("");
    setError("");
    setForm({
      title: a.title,
      type: a.type,
      term: String(a.term),
      max_score: String(a.max_score),
      assessed_on: a.assessed_on,
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function remove(a) {
    const ok = window.confirm(
      "Delete " + a.title + "? All " + a.scored + " saved scores for it will be deleted."
    );
    if (!ok) return;
    const result = await call("/assessments/" + a.id, "DELETE");
    if (!result.ok) {
      setError(result.data?.message || "Could not delete");
      return;
    }
    if (scoring && scoring.id === a.id) setScoring(null);
    setMessage("Assessment deleted");
    loadItems();
  }

  if (loaded && options.length === 0) {
    return (
      <section>
        <h2>Assessments</h2>
        <p>
          You are not assigned to teach any class and subject yet. Ask an admin to link your
          account to a teacher record and assign you in Classes &amp; subjects.
        </p>
      </section>
    );
  }

  return (
    <>
      <section>
        <h2>Assessments</h2>
        <label>Class and subject</label>
        <select value={csId} onChange={(e) => setCsId(e.target.value)}>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.class_name} ({o.academic_year}) - {o.subject}
            </option>
          ))}
        </select>
      </section>

      <form onSubmit={handleSubmit}>
        <h2>{editingId ? "Edit assessment" : "Add an assessment"}</h2>
        <input
          placeholder="Title (for example Term 1 Test)"
          value={form.title}
          onChange={(e) => setForm({ ...form, title: e.target.value })}
        />
        <div className="grid2">
          <div>
            <label>Type</label>
            <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              {TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label>Term</label>
            <select value={form.term} onChange={(e) => setForm({ ...form, term: e.target.value })}>
              <option value="1">Term 1</option>
              <option value="2">Term 2</option>
              <option value="3">Term 3</option>
            </select>
          </div>
        </div>
        <div className="grid2">
          <div>
            <label>Maximum score</label>
            <input
              type="number"
              min="1"
              max="999"
              step="1"
              placeholder="For example 100"
              value={form.max_score}
              onChange={(e) => setForm({ ...form, max_score: e.target.value })}
            />
          </div>
          <div>
            <label>Date</label>
            <input
              type="date"
              max={todayLocal()}
              value={form.assessed_on}
              onChange={(e) => setForm({ ...form, assessed_on: e.target.value })}
            />
          </div>
        </div>
        {error && <p className="error">{error}</p>}
        <button type="submit">{editingId ? "Save changes" : "Add assessment"}</button>
        {editingId && (
          <button type="button" className="ghost" onClick={clearForm}>
            Cancel
          </button>
        )}
      </form>

      <section>
        <h2>Assessments ({items.length})</h2>
        {message && <p className="success">{message}</p>}
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Title</th>
                <th>Type</th>
                <th>Term</th>
                <th>Max</th>
                <th>Date</th>
                <th>Scored</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {items.map((a) => (
                <tr key={a.id}>
                  <td>{a.title}</td>
                  <td>{a.type}</td>
                  <td>{a.term}</td>
                  <td>{a.max_score}</td>
                  <td>{a.assessed_on}</td>
                  <td>
                    {a.scored}/{a.students}
                  </td>
                  <td>
                    <button className="small" onClick={() => setScoring(a)}>
                      Scores
                    </button>{" "}
                    <button className="ghost small" onClick={() => startEdit(a)}>
                      Edit
                    </button>{" "}
                    <button className="danger small" onClick={() => remove(a)}>
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {items.length === 0 && <p>No assessments yet for this subject.</p>}
      </section>

      {scoring && (
        <ScoreSheet
          key={scoring.id}
          assessment={scoring}
          call={call}
          onSaved={loadItems}
        />
      )}
    </>
  );
}

function ScoreSheet({ assessment, call, onSaved }) {
  const [rows, setRows] = useState([]);
  const [values, setValues] = useState({});
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    async function load() {
      const result = await call("/assessments/" + assessment.id + "/scores");
      const list = Array.isArray(result.data) ? result.data : [];
      const map = {};
      list.forEach((r) => {
        map[r.id] = r.score === null ? "" : String(Number(r.score));
      });
      setRows(list);
      setValues(map);
    }
    load();
  }, []);

  async function save() {
    setError("");
    setMessage("");
    const result = await call("/assessments/" + assessment.id + "/scores", "PUT", {
      records: rows.map((r) => ({ student_id: r.id, score: values[r.id] })),
    });
    if (!result.ok) {
      setError(result.data?.message || "Could not save the scores");
      return;
    }
    setMessage("Scores saved");
    onSaved();
  }

  const entered = rows.filter((r) => values[r.id] !== "" && values[r.id] !== undefined).length;

  return (
    <section>
      <h2>
        Scores: {assessment.title} (out of {assessment.max_score})
      </h2>
      <p className="note">
        Leave a box empty if the student has no score yet. That is different from a score of 0.
        Entered: {entered} of {rows.length}.
      </p>

      {error && <p className="error">{error}</p>}
      {message && <p className="success">{message}</p>}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>No.</th>
              <th>Name</th>
              <th>Score</th>
              <th>%</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const v = values[r.id];
              const percent =
                v === "" || v === undefined || Number.isNaN(Number(v))
                  ? "-"
                  : Math.round((Number(v) / assessment.max_score) * 100) + "%";
              return (
                <tr key={r.id}>
                  <td>{r.student_number}</td>
                  <td>
                    {r.first_name} {r.last_name}
                  </td>
                  <td>
                    <input
                      className="score"
                      type="number"
                      min="0"
                      max={assessment.max_score}
                      step="0.01"
                      value={v ?? ""}
                      onChange={(e) => setValues({ ...values, [r.id]: e.target.value })}
                    />
                  </td>
                  <td>{percent}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length === 0 && <p>There are no students in this class yet.</p>}
      {rows.length > 0 && <button onClick={save}>Save scores</button>}
    </section>
  );
}