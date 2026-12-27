import { useState, useEffect } from "react";

const API = (import.meta.env.VITE_API_URL?.replace(/\/+$/, ' ').VITE_API_URL || "https://student-management-system-srhf.onrender.com") + "/api";

const EMPTY = {
  first_name: "",
  last_name: "",
  date_of_birth: "",
  gender: "",
  guardian_name: "",
  guardian_phone: "",
  class_id: "",
};

export default function Students({ token, user, onUnauthorised }) {
  const [students, setStudents] = useState([]);
  const [classes, setClasses] = useState([]);
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [genderFilter, setGenderFilter] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const isAdmin = user.role === "admin";
  const headers = { Authorization: "Bearer " + token };

  function setField(name, value) {
    setForm({ ...form, [name]: value });
  }

  async function loadClasses() {
    const response = await fetch(API + "/classes", { headers });
    if (response.status === 401) {
      onUnauthorised();
      return;
    }
    const data = await response.json();
    setClasses(Array.isArray(data) ? data : []);
  }

  async function load() {
    const query =
      "?search=" + encodeURIComponent(search) +
      "&class_id=" + encodeURIComponent(classFilter) +
      "&gender=" + encodeURIComponent(genderFilter) +
      "&page=" + page;
    const response = await fetch(API + "/students" + query, { headers });
    if (response.status === 401) {
      onUnauthorised();
      return;
    }
    const data = await response.json();
    if (!response.ok) {
      setError(data.message || "Could not load students");
      setLoading(false);
      return;
    }
    setStudents(data.students);
    setTotal(data.total);
    setPages(data.pages);
    if (data.page !== page) setPage(data.page);
    setLoading(false);
  }

  function changeFilter(setter, value) {
    setter(value);
    setPage(1);
  }

  function clearFilters() {
    setSearch("");
    setClassFilter("");
    setGenderFilter("");
    setPage(1);
  }

  useEffect(() => {
    loadClasses();
  }, []);

  // Wait 300 ms after the last keystroke or change before asking the server
  useEffect(() => {
    const timer = setTimeout(load, 300);
    return () => clearTimeout(timer);
  }, [search, classFilter, genderFilter, page]);

  function clearForm() {
    setForm(EMPTY);
    setEditingId(null);
    setError("");
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setMessage("");

    const url = editingId ? API + "/students/" + editingId : API + "/students";
    const method = editingId ? "PUT" : "POST";

    const response = await fetch(url, {
      method,
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const data = await response.json();

    if (response.status === 401) {
      onUnauthorised();
      return;
    }
    if (!response.ok) {
      setError(data.message);
      return;
    }

    setMessage(editingId ? "Student updated" : "Student registered: " + data.student_number);
    clearForm();
    load();
  }

  function startEdit(s) {
    setEditingId(s.id);
    setMessage("");
    setError("");
    setForm({
      first_name: s.first_name,
      last_name: s.last_name,
      date_of_birth: s.date_of_birth || "",
      gender: s.gender || "",
      guardian_name: s.guardian_name || "",
      guardian_phone: s.guardian_phone || "",
      class_id: s.class_id || "",
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function deleteStudent(s) {
    const ok = window.confirm(
      "Delete " + s.first_name + " " + s.last_name + "? Their attendance and scores will also be deleted."
    );
    if (!ok) return;

    const response = await fetch(API + "/students/" + s.id, {
      method: "DELETE",
      headers,
    });
    if (response.status === 401) {
      onUnauthorised();
      return;
    }
    if (!response.ok) {
      const data = await response.json();
      setError(data.message);
      return;
    }
    setMessage("Student deleted");
    load();
  }

  return (
    <>
      {isAdmin && (
        <form onSubmit={handleSubmit}>
          <h2>{editingId ? "Edit student" : "Register a student"}</h2>
          <p className="note">Use invented data only.</p>

          <div className="grid2">
            <input
              placeholder="First name"
              value={form.first_name}
              onChange={(e) => setField("first_name", e.target.value)}
            />
            <input
              placeholder="Last name"
              value={form.last_name}
              onChange={(e) => setField("last_name", e.target.value)}
            />
          </div>

          <label>Date of birth</label>
          <input
            type="date"
            value={form.date_of_birth}
            onChange={(e) => setField("date_of_birth", e.target.value)}
          />

          <div className="grid2">
            <select value={form.gender} onChange={(e) => setField("gender", e.target.value)}>
              <option value="">Gender (optional)</option>
              <option value="female">female</option>
              <option value="male">male</option>
              <option value="other">other</option>
            </select>
            <select value={form.class_id} onChange={(e) => setField("class_id", e.target.value)}>
              <option value="">No class yet</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.academic_year})
                </option>
              ))}
            </select>
          </div>

          <div className="grid2">
            <input
              placeholder="Guardian name (optional)"
              value={form.guardian_name}
              onChange={(e) => setField("guardian_name", e.target.value)}
            />
            <input
              placeholder="Guardian phone (optional)"
              value={form.guardian_phone}
              onChange={(e) => setField("guardian_phone", e.target.value)}
            />
          </div>

          {error && <p className="error">{error}</p>}
          <button type="submit">{editingId ? "Save changes" : "Register student"}</button>
          {editingId && (
            <button type="button" className="ghost" onClick={clearForm}>
              Cancel
            </button>
          )}
        </form>
      )}

      <section>
        <h2>Students ({total})</h2>
        {message && <p className="success">{message}</p>}
        {!isAdmin && error && <p className="error">{error}</p>}

        <div className="filters-bar">
          <input
            placeholder="Search by name or number"
            value={search}
            onChange={(e) => changeFilter(setSearch, e.target.value)}
          />
          <select value={classFilter} onChange={(e) => changeFilter(setClassFilter, e.target.value)}>
            <option value="">All classes</option>
            <option value="none">No class</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.academic_year})
              </option>
            ))}
          </select>
          <select value={genderFilter} onChange={(e) => changeFilter(setGenderFilter, e.target.value)}>
            <option value="">Any gender</option>
            <option value="female">female</option>
            <option value="male">male</option>
            <option value="other">other</option>
          </select>
          <button className="ghost" onClick={clearFilters}>
            Clear
          </button>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>No.</th>
                <th>Name</th>
                <th>Class</th>
                {isAdmin && <th>Date of birth</th>}
                {isAdmin && <th></th>}
              </tr>
            </thead>
            <tbody>
              {students.map((s) => (
                <tr key={s.id}>
                  <td>{s.student_number}</td>
                  <td>
                    {s.first_name} {s.last_name}
                  </td>
                  <td>{s.class_name || "Unassigned"}</td>
                  {isAdmin && <td>{s.date_of_birth}</td>}
                  {isAdmin && (
                    <td>
                      <button className="ghost small" onClick={() => startEdit(s)}>
                        Edit
                      </button>{" "}
                      <button className="danger small" onClick={() => deleteStudent(s)}>
                        Delete
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {loading && <p>Loading...</p>}
        {!loading && students.length === 0 && <p>No students match.</p>}

        {pages > 1 && (
          <p className="pager">
            <button className="ghost small" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Previous
            </button>{" "}
            Page {page} of {pages}{" "}
            <button className="ghost small" disabled={page >= pages} onClick={() => setPage(page + 1)}>
              Next
            </button>
          </p>
        )}
      </section>
    </>
  );
}