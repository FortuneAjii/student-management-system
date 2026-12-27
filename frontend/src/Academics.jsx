import { useState, useEffect } from "react";

const API = (import.meta.env.VITE_API_URL?.replace(/\/+$/, ' ').VITE_API_URL || "https://student-management-system-srhf.onrender.com") + "/api";

async function request(token, path, method = "GET", body) {
  const response = await fetch(API + path, {
    method,
    headers: {
      Authorization: "Bearer " + token,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await response.json();
  } catch (error) {
    data = null;
  }
  return { ok: response.ok, status: response.status, data };
}

export default function Academics({ token, user, onUnauthorised }) {
  const [tab, setTab] = useState("classes");
  const isAdmin = user.role === "admin";

  async function call(path, method, body) {
    const result = await request(token, path, method, body);
    if (result.status === 401) onUnauthorised();
    return result;
  }

  return (
    <>
      <div className="tabs">
        {["classes", "subjects", "teachers"].map((name) => (
          <button
            key={name}
            className={tab === name ? "" : "ghost"}
            onClick={() => setTab(name)}
          >
            {name[0].toUpperCase() + name.slice(1)}
          </button>
        ))}
      </div>

      {tab === "classes" && <ClassesPanel call={call} isAdmin={isAdmin} />}
      {tab === "subjects" && <SubjectsPanel call={call} isAdmin={isAdmin} />}
      {tab === "teachers" && <TeachersPanel call={call} isAdmin={isAdmin} />}
    </>
  );
}

/* ---------------- Classes ---------------- */

const EMPTY_CLASS = { name: "", academic_year: "", form_teacher_id: "" };

function ClassesPanel({ call, isAdmin }) {
  const [classes, setClasses] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [form, setForm] = useState(EMPTY_CLASS);
  const [editingId, setEditingId] = useState(null);
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function load() {
    const c = await call("/classes");
    const t = await call("/teachers");
    setClasses(Array.isArray(c.data) ? c.data : []);
    setTeachers(Array.isArray(t.data) ? t.data : []);
  }

  useEffect(() => {
    load();
  }, []);

  function clearForm() {
    setForm(EMPTY_CLASS);
    setEditingId(null);
    setError("");
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    const result = await call(
      editingId ? "/classes/" + editingId : "/classes",
      editingId ? "PUT" : "POST",
      form
    );
    if (!result.ok) {
      setError(result.data?.message || "Could not save the class");
      return;
    }
    setMessage(editingId ? "Class updated" : "Class created");
    clearForm();
    load();
  }

  function startEdit(c) {
    setEditingId(c.id);
    setMessage("");
    setForm({
      name: c.name,
      academic_year: c.academic_year,
      form_teacher_id: c.form_teacher_id || "",
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function remove(c) {
    const ok = window.confirm(
      "Delete " + c.name + "? Students stay but lose their class. " +
        "Subject assignments and attendance for this class are deleted."
    );
    if (!ok) return;
    const result = await call("/classes/" + c.id, "DELETE");
    if (!result.ok) {
      setError(result.data?.message || "Could not delete");
      return;
    }
    if (selected && selected.id === c.id) setSelected(null);
    setMessage("Class deleted");
    load();
  }

  return (
    <>
      {isAdmin && (
        <form onSubmit={handleSubmit}>
          <h2>{editingId ? "Edit class" : "Add a class"}</h2>
          <div className="grid2">
            <input
              placeholder="Class name (for example Class 4A)"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <input
              placeholder="Academic year (2026/2027)"
              value={form.academic_year}
              onChange={(e) => setForm({ ...form, academic_year: e.target.value })}
            />
          </div>
          <select
            value={form.form_teacher_id}
            onChange={(e) => setForm({ ...form, form_teacher_id: e.target.value })}
          >
            <option value="">No form teacher yet</option>
            {teachers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.full_name}
              </option>
            ))}
          </select>
          {error && <p className="error">{error}</p>}
          <button type="submit">{editingId ? "Save changes" : "Add class"}</button>
          {editingId && (
            <button type="button" className="ghost" onClick={clearForm}>
              Cancel
            </button>
          )}
        </form>
      )}

      <section>
        <h2>Classes ({classes.length})</h2>
        {message && <p className="success">{message}</p>}
        {!isAdmin && error && <p className="error">{error}</p>}
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Class</th>
                <th>Year</th>
                <th>Form teacher</th>
                <th>Students</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {classes.map((c) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td>{c.academic_year}</td>
                  <td>{c.form_teacher || "-"}</td>
                  <td>{c.student_count}</td>
                  <td>
                    <button className="ghost small" onClick={() => setSelected(c)}>
                      Subjects
                    </button>{" "}
                    {isAdmin && (
                      <>
                        <button className="ghost small" onClick={() => startEdit(c)}>
                          Edit
                        </button>{" "}
                        <button className="danger small" onClick={() => remove(c)}>
                          Delete
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {classes.length === 0 && <p>No classes yet.</p>}
      </section>

      {selected && (
        <ClassSubjects
          key={selected.id}
          cls={selected}
          call={call}
          isAdmin={isAdmin}
          teachers={teachers}
        />
      )}
    </>
  );
}

function ClassSubjects({ cls, call, isAdmin, teachers }) {
  const [rows, setRows] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [subjectId, setSubjectId] = useState("");
  const [teacherId, setTeacherId] = useState("");
  const [error, setError] = useState("");

  async function load() {
    const r = await call("/classes/" + cls.id + "/subjects");
    const s = await call("/subjects");
    setRows(Array.isArray(r.data) ? r.data : []);
    setSubjects(Array.isArray(s.data) ? s.data : []);
  }

  useEffect(() => {
    load();
  }, []);

  const available = subjects.filter(
    (s) => !rows.some((r) => r.subject_id === s.id)
  );

  async function add(event) {
    event.preventDefault();
    setError("");
    const result = await call("/classes/" + cls.id + "/subjects", "POST", {
      subject_id: subjectId,
      teacher_id: teacherId,
    });
    if (!result.ok) {
      setError(result.data?.message || "Could not add the subject");
      return;
    }
    setSubjectId("");
    setTeacherId("");
    load();
  }

  async function changeTeacher(id, value) {
    setError("");
    const result = await call("/class-subjects/" + id, "PUT", { teacher_id: value });
    if (!result.ok) setError(result.data?.message || "Could not change the teacher");
    load();
  }

  async function remove(row) {
    const ok = window.confirm(
      "Remove " + row.name + " from " + cls.name + "? Its assessments and scores will be deleted."
    );
    if (!ok) return;
    const result = await call("/class-subjects/" + row.id, "DELETE");
    if (!result.ok) setError(result.data?.message || "Could not remove");
    load();
  }

  return (
    <section>
      <h2>
        Subjects in {cls.name} ({cls.academic_year})
      </h2>

      {isAdmin && (
        <form onSubmit={add} className="inline-form">
          <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
            <option value="">Choose a subject</option>
            {available.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.code})
              </option>
            ))}
          </select>
          <select value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
            <option value="">No teacher yet</option>
            {teachers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.full_name}
              </option>
            ))}
          </select>
          <button type="submit">Add subject</button>
        </form>
      )}

      {error && <p className="error">{error}</p>}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Subject</th>
              <th>Code</th>
              <th>Teacher</th>
              {isAdmin && <th></th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.name}</td>
                <td>{r.code}</td>
                <td>
                  {isAdmin ? (
                    <select
                      className="inline"
                      value={r.teacher_id || ""}
                      onChange={(e) => changeTeacher(r.id, e.target.value)}
                    >
                      <option value="">No teacher</option>
                      {teachers.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.full_name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    r.teacher || "-"
                  )}
                </td>
                {isAdmin && (
                  <td>
                    <button className="danger small" onClick={() => remove(r)}>
                      Remove
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length === 0 && <p>No subjects assigned yet.</p>}
    </section>
  );
}

/* ---------------- Subjects ---------------- */

const EMPTY_SUBJECT = { name: "", code: "" };

function SubjectsPanel({ call, isAdmin }) {
  const [subjects, setSubjects] = useState([]);
  const [form, setForm] = useState(EMPTY_SUBJECT);
  const [editingId, setEditingId] = useState(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function load() {
    const result = await call("/subjects");
    setSubjects(Array.isArray(result.data) ? result.data : []);
  }

  useEffect(() => {
    load();
  }, []);

  function clearForm() {
    setForm(EMPTY_SUBJECT);
    setEditingId(null);
    setError("");
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    const result = await call(
      editingId ? "/subjects/" + editingId : "/subjects",
      editingId ? "PUT" : "POST",
      form
    );
    if (!result.ok) {
      setError(result.data?.message || "Could not save the subject");
      return;
    }
    setMessage(editingId ? "Subject updated" : "Subject added");
    clearForm();
    load();
  }

  async function remove(s) {
    const ok = window.confirm(
      "Delete " + s.name + "? It is removed from every class, with its assessments and scores."
    );
    if (!ok) return;
    const result = await call("/subjects/" + s.id, "DELETE");
    if (!result.ok) {
      setError(result.data?.message || "Could not delete");
      return;
    }
    setMessage("Subject deleted");
    load();
  }

  return (
    <>
      {isAdmin && (
        <form onSubmit={handleSubmit}>
          <h2>{editingId ? "Edit subject" : "Add a subject"}</h2>
          <div className="grid2">
            <input
              placeholder="Subject name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <input
              placeholder="Code (for example MTH)"
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value })}
            />
          </div>
          {error && <p className="error">{error}</p>}
          <button type="submit">{editingId ? "Save changes" : "Add subject"}</button>
          {editingId && (
            <button type="button" className="ghost" onClick={clearForm}>
              Cancel
            </button>
          )}
        </form>
      )}

      <section>
        <h2>Subjects ({subjects.length})</h2>
        {message && <p className="success">{message}</p>}
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Code</th>
                {isAdmin && <th></th>}
              </tr>
            </thead>
            <tbody>
              {subjects.map((s) => (
                <tr key={s.id}>
                  <td>{s.name}</td>
                  <td>{s.code}</td>
                  {isAdmin && (
                    <td>
                      <button
                        className="ghost small"
                        onClick={() => {
                          setEditingId(s.id);
                          setForm({ name: s.name, code: s.code });
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        }}
                      >
                        Edit
                      </button>{" "}
                      <button className="danger small" onClick={() => remove(s)}>
                        Delete
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

/* ---------------- Teachers ---------------- */

const EMPTY_TEACHER = { full_name: "", email: "", phone: "" };

function TeachersPanel({ call, isAdmin }) {
  const [teachers, setTeachers] = useState([]);
  const [form, setForm] = useState(EMPTY_TEACHER);
  const [editingId, setEditingId] = useState(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function load() {
    const result = await call("/teachers");
    setTeachers(Array.isArray(result.data) ? result.data : []);
  }

  useEffect(() => {
    load();
  }, []);

  function clearForm() {
    setForm(EMPTY_TEACHER);
    setEditingId(null);
    setError("");
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    const result = await call(
      editingId ? "/teachers/" + editingId : "/teachers",
      editingId ? "PUT" : "POST",
      form
    );
    if (!result.ok) {
      setError(result.data?.message || "Could not save the teacher");
      return;
    }
    setMessage(editingId ? "Teacher updated" : "Teacher added");
    clearForm();
    load();
  }

  async function remove(t) {
    const ok = window.confirm(
      "Delete " + t.full_name + "? Their classes and subjects will have no teacher."
    );
    if (!ok) return;
    const result = await call("/teachers/" + t.id, "DELETE");
    if (!result.ok) {
      setError(result.data?.message || "Could not delete");
      return;
    }
    setMessage("Teacher deleted");
    load();
  }

  return (
    <>
      {isAdmin && (
        <form onSubmit={handleSubmit}>
          <h2>{editingId ? "Edit teacher" : "Add a teacher record"}</h2>
          <p className="note">Use invented data only. A login account is created separately under Staff accounts.</p>
          <input
            placeholder="Full name"
            value={form.full_name}
            onChange={(e) => setForm({ ...form, full_name: e.target.value })}
          />
          <div className="grid2">
            <input
              type="email"
              placeholder="Email (optional)"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
            <input
              placeholder="Phone (optional)"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
          </div>
          {error && <p className="error">{error}</p>}
          <button type="submit">{editingId ? "Save changes" : "Add teacher"}</button>
          {editingId && (
            <button type="button" className="ghost" onClick={clearForm}>
              Cancel
            </button>
          )}
        </form>
      )}

      <section>
        <h2>Teachers ({teachers.length})</h2>
        {message && <p className="success">{message}</p>}
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                {isAdmin && <th>Email</th>}
                {isAdmin && <th>Phone</th>}
                {isAdmin && <th>Login</th>}
                {isAdmin && <th></th>}
              </tr>
            </thead>
            <tbody>
              {teachers.map((t) => (
                <tr key={t.id}>
                  <td>{t.full_name}</td>
                  {isAdmin && <td>{t.email || "-"}</td>}
                  {isAdmin && <td>{t.phone || "-"}</td>}
                  {isAdmin && <td>{t.user_id ? "Yes" : "No"}</td>}
                  {isAdmin && (
                    <td>
                      <button
                        className="ghost small"
                        onClick={() => {
                          setEditingId(t.id);
                          setForm({
                            full_name: t.full_name,
                            email: t.email || "",
                            phone: t.phone || "",
                          });
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        }}
                      >
                        Edit
                      </button>{" "}
                      <button className="danger small" onClick={() => remove(t)}>
                        Delete
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}