import express from "express";
import pool from "./db.js";
import { requireAuth, requireRole } from "./auth.js";

const router = express.Router();
const adminOnly = [requireAuth, requireRole("admin")];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[0-9+()\-\s]{6,20}$/;
const PERSON_RE = /^[\p{L}][\p{L}\s'.-]*$/u;
const LABEL_RE = /^[\p{L}\p{N}][\p{L}\p{N}\s&'().-]*$/u;
const CODE_RE = /^[A-Z0-9]{2,10}$/;

// Turn a value into a positive whole number, or null if it isn't one
function toId(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// Turn database errors into clear messages
function sendError(res, error, duplicateMessage = "That record already exists") {
  if (error.code === "23505") {
    return res.status(409).json({ message: duplicateMessage });
  }
  if (error.code === "23503") {
    return res.status(400).json({ message: "A linked record does not exist" });
  }
  console.error(error);
  res.status(500).json({ message: "Server error" });
}

// Delete one row by id. The table name is always written by me, never by the user.
async function removeRow(req, res, table, label) {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ message: "Invalid id" });
  try {
    const result = await pool.query(
      `DELETE FROM ${table} WHERE id = $1 RETURNING id`,
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ message: label + " not found" });
    }
    res.json({ message: label + " deleted" });
  } catch (error) {
    sendError(res, error);
  }
}

// ---------- Teachers ----------
function validateTeacher(body) {
  const fullName = String(body.full_name || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const phone = String(body.phone || "").trim();

  if (!fullName) return { error: "Teacher name is required" };
  if (fullName.length > 100) return { error: "Name must be 100 characters or fewer" };
  if (!PERSON_RE.test(fullName)) {
    return { error: "Names may only contain letters, spaces, dots, hyphens and apostrophes" };
  }
  if (email && (email.length > 255 || !EMAIL_RE.test(email))) {
    return { error: "Please enter a valid email" };
  }
  if (phone && !PHONE_RE.test(phone)) {
    return { error: "Phone must be 6 to 20 characters: digits, spaces, + - ( )" };
  }
  return { data: { fullName, email: email || null, phone: phone || null } };
}

// Admins see contact details. Everyone else sees names only.
router.get("/teachers", requireAuth, async (req, res) => {
  try {
    const columns =
      req.user.role === "admin"
        ? "id, full_name, email, phone, user_id"
        : "id, full_name";
    const result = await pool.query(
      `SELECT ${columns} FROM teachers ORDER BY full_name`
    );
    res.json(result.rows);
  } catch (error) {
    sendError(res, error);
  }
});

router.post("/teachers", ...adminOnly, async (req, res) => {
  const { error, data } = validateTeacher(req.body);
  if (error) return res.status(400).json({ message: error });
  try {
    const result = await pool.query(
      "INSERT INTO teachers (full_name, email, phone) VALUES ($1, $2, $3) RETURNING id",
      [data.fullName, data.email, data.phone]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    sendError(res, err, "A teacher with that email already exists");
  }
});

router.put("/teachers/:id", ...adminOnly, async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ message: "Invalid id" });
  const { error, data } = validateTeacher(req.body);
  if (error) return res.status(400).json({ message: error });
  try {
    const result = await pool.query(
      "UPDATE teachers SET full_name = $1, email = $2, phone = $3 WHERE id = $4 RETURNING id",
      [data.fullName, data.email, data.phone, id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Teacher not found" });
    }
    res.json({ message: "Teacher updated" });
  } catch (err) {
    sendError(res, err, "A teacher with that email already exists");
  }
});

router.delete("/teachers/:id", ...adminOnly, (req, res) =>
  removeRow(req, res, "teachers", "Teacher")
);

// ---------- Subjects ----------
function validateSubject(body) {
  const name = String(body.name || "").trim();
  const code = String(body.code || "").trim().toUpperCase();

  if (!name) return { error: "Subject name is required" };
  if (name.length > 80) return { error: "Name must be 80 characters or fewer" };
  if (!LABEL_RE.test(name)) return { error: "Subject name contains invalid characters" };
  if (!CODE_RE.test(code)) {
    return { error: "Code must be 2 to 10 letters or numbers, for example MTH" };
  }
  return { data: { name, code } };
}

router.get("/subjects", requireAuth, async (req, res) => {
  try {
    const result = await pool.query("SELECT id, name, code FROM subjects ORDER BY name");
    res.json(result.rows);
  } catch (error) {
    sendError(res, error);
  }
});

router.post("/subjects", ...adminOnly, async (req, res) => {
  const { error, data } = validateSubject(req.body);
  if (error) return res.status(400).json({ message: error });
  try {
    const result = await pool.query(
      "INSERT INTO subjects (name, code) VALUES ($1, $2) RETURNING id",
      [data.name, data.code]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    sendError(res, err, "A subject with that code already exists");
  }
});

router.put("/subjects/:id", ...adminOnly, async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ message: "Invalid id" });
  const { error, data } = validateSubject(req.body);
  if (error) return res.status(400).json({ message: error });
  try {
    const result = await pool.query(
      "UPDATE subjects SET name = $1, code = $2 WHERE id = $3 RETURNING id",
      [data.name, data.code, id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Subject not found" });
    }
    res.json({ message: "Subject updated" });
  } catch (err) {
    sendError(res, err, "A subject with that code already exists");
  }
});

router.delete("/subjects/:id", ...adminOnly, (req, res) =>
  removeRow(req, res, "subjects", "Subject")
);

// ---------- Classes ----------
function validateClass(body) {
  const name = String(body.name || "").trim();
  const year = String(body.academic_year || "").trim();

  if (!name) return { error: "Class name is required" };
  if (name.length > 50) return { error: "Class name must be 50 characters or fewer" };
  if (!LABEL_RE.test(name)) return { error: "Class name contains invalid characters" };

  const match = year.match(/^(\d{4})\/(\d{4})$/);
  if (!match || Number(match[2]) !== Number(match[1]) + 1) {
    return { error: "Academic year must look like 2026/2027" };
  }

  let formTeacherId = null;
  if (body.form_teacher_id) {
    formTeacherId = toId(body.form_teacher_id);
    if (!formTeacherId) return { error: "Invalid form teacher" };
  }
  return { data: { name, year, formTeacherId } };
}

router.get("/classes", requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT classes.id, classes.name, classes.academic_year,
              classes.form_teacher_id, teachers.full_name AS form_teacher,
              (SELECT COUNT(*) FROM students WHERE students.class_id = classes.id)::int
                AS student_count
       FROM classes
       LEFT JOIN teachers ON classes.form_teacher_id = teachers.id
       ORDER BY classes.academic_year DESC, classes.name`
    );
    res.json(result.rows);
  } catch (error) {
    sendError(res, error);
  }
});

router.post("/classes", ...adminOnly, async (req, res) => {
  const { error, data } = validateClass(req.body);
  if (error) return res.status(400).json({ message: error });
  try {
    const result = await pool.query(
      `INSERT INTO classes (name, academic_year, form_teacher_id)
       VALUES ($1, $2, $3) RETURNING id`,
      [data.name, data.year, data.formTeacherId]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    sendError(res, err, "That class already exists for that academic year");
  }
});

router.put("/classes/:id", ...adminOnly, async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ message: "Invalid id" });
  const { error, data } = validateClass(req.body);
  if (error) return res.status(400).json({ message: error });
  try {
    const result = await pool.query(
      `UPDATE classes SET name = $1, academic_year = $2, form_teacher_id = $3
       WHERE id = $4 RETURNING id`,
      [data.name, data.year, data.formTeacherId, id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Class not found" });
    }
    res.json({ message: "Class updated" });
  } catch (err) {
    sendError(res, err, "That class already exists for that academic year");
  }
});

router.delete("/classes/:id", ...adminOnly, (req, res) =>
  removeRow(req, res, "classes", "Class")
);

// ---------- Subjects taught in a class ----------
router.get("/classes/:id/subjects", requireAuth, async (req, res) => {
  const classId = toId(req.params.id);
  if (!classId) return res.status(400).json({ message: "Invalid id" });
  try {
    const result = await pool.query(
      `SELECT cs.id, cs.subject_id, subjects.name, subjects.code,
              cs.teacher_id, teachers.full_name AS teacher
       FROM class_subjects cs
       JOIN subjects ON subjects.id = cs.subject_id
       LEFT JOIN teachers ON teachers.id = cs.teacher_id
       WHERE cs.class_id = $1
       ORDER BY subjects.name`,
      [classId]
    );
    res.json(result.rows);
  } catch (error) {
    sendError(res, error);
  }
});

router.post("/classes/:id/subjects", ...adminOnly, async (req, res) => {
  const classId = toId(req.params.id);
  const subjectId = toId(req.body.subject_id);
  if (!classId) return res.status(400).json({ message: "Invalid class" });
  if (!subjectId) return res.status(400).json({ message: "Choose a subject" });

  let teacherId = null;
  if (req.body.teacher_id) {
    teacherId = toId(req.body.teacher_id);
    if (!teacherId) return res.status(400).json({ message: "Invalid teacher" });
  }

  try {
    const result = await pool.query(
      `INSERT INTO class_subjects (class_id, subject_id, teacher_id)
       VALUES ($1, $2, $3) RETURNING id`,
      [classId, subjectId, teacherId]
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    sendError(res, error, "That subject is already in this class");
  }
});

router.put("/class-subjects/:id", ...adminOnly, async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ message: "Invalid id" });

  let teacherId = null;
  if (req.body.teacher_id) {
    teacherId = toId(req.body.teacher_id);
    if (!teacherId) return res.status(400).json({ message: "Invalid teacher" });
  }

  try {
    const result = await pool.query(
      "UPDATE class_subjects SET teacher_id = $1 WHERE id = $2 RETURNING id",
      [teacherId, id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Assignment not found" });
    }
    res.json({ message: "Teacher updated" });
  } catch (error) {
    sendError(res, error);
  }
});

router.delete("/class-subjects/:id", ...adminOnly, (req, res) =>
  removeRow(req, res, "class_subjects", "Assignment")
);

export default router;