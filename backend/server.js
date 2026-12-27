import express from "express";
import cors from "cors";
import helmet from "helmet";
import bcrypt from "bcryptjs";
import pool from "./db.js";
import authRoutes, { requireAuth, requireRole } from "./auth.js";
import academicRoutes from "./academics.js";
import attendanceRoutes from "./attendance.js";
import assessmentRoutes from "./assessments.js";
import resultRoutes from "./results.js";
import dashboardRoutes from "./dashboard.js";

const app = express();

// Behind Render's proxy, trust the first hop so rate limiting sees real client addresses
app.set("trust proxy", 1);

app.use(helmet());
app.use(cors({ origin: process.env.FRONTEND_URL || "http://localhost:5173" }));
app.use(express.json({ limit: "100kb" }));
app.use("/api/auth", authRoutes);
app.use("/api", academicRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/assessments", assessmentRoutes);
app.use("/api/results", resultRoutes);
app.use("/api/dashboard", dashboardRoutes);

// ---------- Validation helpers ----------
const NAME_RE = /^[\p{L}][\p{L}\s'-]*$/u;
const PHONE_RE = /^[0-9+()\-\s]{6,20}$/;

// Check and clean a student's fields. Returns { error } or { data }.
function validateStudent(body) {
  const first = String(body.first_name || "").trim();
  const last = String(body.last_name || "").trim();
  const dob = String(body.date_of_birth || "").trim();
  const gender = String(body.gender || "").trim();
  const guardianName = String(body.guardian_name || "").trim();
  const guardianPhone = String(body.guardian_phone || "").trim();

  if (!first || !last) {
    return { error: "First name and last name are required" };
  }
  if (first.length > 60 || last.length > 60) {
    return { error: "Names must be 60 characters or fewer" };
  }
  if (!NAME_RE.test(first) || !NAME_RE.test(last)) {
    return { error: "Names may only contain letters, spaces, hyphens and apostrophes" };
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) {
    return { error: "Enter the date of birth as YYYY-MM-DD" };
  }
  const birth = new Date(dob + "T00:00:00Z");
  if (Number.isNaN(birth.getTime()) || birth.toISOString().slice(0, 10) !== dob) {
    return { error: "That date of birth is not a real date" };
  }
  const today = new Date();
  if (birth > today) {
    return { error: "Date of birth cannot be in the future" };
  }
  let age = today.getUTCFullYear() - birth.getUTCFullYear();
  const beforeBirthday =
    today.getUTCMonth() < birth.getUTCMonth() ||
    (today.getUTCMonth() === birth.getUTCMonth() &&
      today.getUTCDate() < birth.getUTCDate());
  if (beforeBirthday) age -= 1;
  if (age < 3 || age > 25) {
    return { error: "Student age must be between 3 and 25" };
  }

  if (gender && !["female", "male", "other"].includes(gender)) {
    return { error: "Invalid gender option" };
  }
  if (guardianName.length > 100) {
    return { error: "Guardian name must be 100 characters or fewer" };
  }
  if (guardianPhone && !PHONE_RE.test(guardianPhone)) {
    return { error: "Guardian phone must be 6 to 20 characters: digits, spaces, + - ( )" };
  }

  let classId = null;
  if (body.class_id) {
    classId = Number(body.class_id);
    if (!Number.isInteger(classId)) {
      return { error: "Invalid class" };
    }
  }

  return {
    data: {
      first,
      last,
      dob,
      gender: gender || null,
      guardianName: guardianName || null,
      guardianPhone: guardianPhone || null,
      classId,
    },
  };
}

// ---------- Students ----------
const PAGE_SIZE = 20;

// Search, filters and paging. Admins see full details; teachers see only what they need.
app.get("/api/students", requireAuth, async (req, res) => {
  const isAdmin = req.user.role === "admin";

  const search = String(req.query.search || "").trim().slice(0, 60);
  const classParam = String(req.query.class_id || "");
  const gender = String(req.query.gender || "");
  const requestedPage = Math.max(1, Number.parseInt(req.query.page, 10) || 1);

  if (gender && !["female", "male", "other"].includes(gender)) {
    return res.status(400).json({ message: "Invalid gender filter" });
  }

  // Build the WHERE clause. The SQL text is mine; every user value goes in params.
  const conditions = [];
  const params = [];

  if (search) {
    // Stop the user's % and _ acting as wildcards
    params.push("%" + search.replace(/[\\%_]/g, "\\$&") + "%");
    const n = params.length;
    conditions.push(
      `(students.first_name ILIKE $${n}
        OR students.last_name ILIKE $${n}
        OR (students.first_name || ' ' || students.last_name) ILIKE $${n}
        OR students.student_number ILIKE $${n})`
    );
  }

  if (classParam === "none") {
    conditions.push("students.class_id IS NULL");
  } else if (classParam) {
    const classId = Number(classParam);
    if (!Number.isInteger(classId) || classId < 1) {
      return res.status(400).json({ message: "Invalid class filter" });
    }
    params.push(classId);
    conditions.push(`students.class_id = $${params.length}`);
  }

  if (gender) {
    params.push(gender);
    conditions.push(`students.gender = $${params.length}`);
  }

  const where = conditions.length > 0 ? "WHERE " + conditions.join(" AND ") : "";

  const columns = isAdmin
    ? `students.id, students.student_number, students.first_name, students.last_name,
       to_char(students.date_of_birth, 'YYYY-MM-DD') AS date_of_birth,
       students.gender, students.guardian_name, students.guardian_phone,
       students.class_id, classes.name AS class_name`
    : `students.id, students.student_number, students.first_name, students.last_name,
       students.gender, students.class_id, classes.name AS class_name`;

  try {
    const count = await pool.query(
      `SELECT COUNT(*)::int AS total FROM students ${where}`,
      params
    );
    const total = count.rows[0].total;
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const page = Math.min(requestedPage, pages);

    const result = await pool.query(
      `SELECT ${columns}
       FROM students
       LEFT JOIN classes ON students.class_id = classes.id
       ${where}
       ORDER BY students.last_name, students.first_name, students.id
       LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`,
      params
    );

    res.json({ students: result.rows, total, page, pages });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Server error" });
  }
});

app.post("/api/students", requireAuth, requireRole("admin"), async (req, res) => {
  const { error, data } = validateStudent(req.body);
  if (error) {
    return res.status(400).json({ message: error });
  }

  try {
    if (data.classId) {
      const cls = await pool.query("SELECT id FROM classes WHERE id = $1", [data.classId]);
      if (cls.rows.length === 0) {
        return res.status(400).json({ message: "Class does not exist" });
      }
    }

    // Warn about an obvious duplicate
    const dup = await pool.query(
      `SELECT id FROM students
       WHERE lower(first_name) = lower($1) AND lower(last_name) = lower($2)
         AND date_of_birth = $3`,
      [data.first, data.last, data.dob]
    );
    if (dup.rows.length > 0) {
      return res.status(409).json({
        message: "A student with the same name and date of birth already exists",
      });
    }

    // Reserve the next id so the student number matches it (S0007, S0008, ...)
    const seq = await pool.query(
      "SELECT nextval(pg_get_serial_sequence('students', 'id')) AS id"
    );
    const id = Number(seq.rows[0].id);
    const studentNumber = "S" + String(id).padStart(4, "0");

    const result = await pool.query(
      `INSERT INTO students
         (id, student_number, first_name, last_name, date_of_birth, gender,
          guardian_name, guardian_phone, class_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, student_number`,
      [
        id,
        studentNumber,
        data.first,
        data.last,
        data.dob,
        data.gender,
        data.guardianName,
        data.guardianPhone,
        data.classId,
      ]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

app.put("/api/students/:id", requireAuth, requireRole("admin"), async (req, res) => {
  const { error, data } = validateStudent(req.body);
  if (error) {
    return res.status(400).json({ message: error });
  }

  try {
    if (data.classId) {
      const cls = await pool.query("SELECT id FROM classes WHERE id = $1", [data.classId]);
      if (cls.rows.length === 0) {
        return res.status(400).json({ message: "Class does not exist" });
      }
    }

    const dup = await pool.query(
      `SELECT id FROM students
       WHERE lower(first_name) = lower($1) AND lower(last_name) = lower($2)
         AND date_of_birth = $3 AND id <> $4`,
      [data.first, data.last, data.dob, req.params.id]
    );
    if (dup.rows.length > 0) {
      return res.status(409).json({
        message: "Another student with the same name and date of birth already exists",
      });
    }

    const result = await pool.query(
      `UPDATE students
       SET first_name = $1, last_name = $2, date_of_birth = $3, gender = $4,
           guardian_name = $5, guardian_phone = $6, class_id = $7
       WHERE id = $8
       RETURNING id`,
      [
        data.first,
        data.last,
        data.dob,
        data.gender,
        data.guardianName,
        data.guardianPhone,
        data.classId,
        req.params.id,
      ]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Student not found" });
    }
    res.json({ message: "Student updated" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

app.delete("/api/students/:id", requireAuth, requireRole("admin"), async (req, res) => {
  try {
    const result = await pool.query(
      "DELETE FROM students WHERE id = $1 RETURNING id",
      [req.params.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Student not found" });
    }
    res.json({ message: "Student deleted" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Server error" });
  }
});

// ---------- Admin: staff accounts ----------
app.get("/api/admin/users", requireAuth, requireRole("admin"), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT users.id, users.name, users.email, users.role,
              teachers.full_name AS teacher_record
       FROM users
       LEFT JOIN teachers ON teachers.user_id = users.id
       ORDER BY users.id`
    );
    res.json(result.rows);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Server error" });
  }
});

app.post("/api/admin/users", requireAuth, requireRole("admin"), async (req, res) => {
  const { name, email, password, role, teacher_id } = req.body;

  if (!name || !email || !password || !role) {
    return res.status(400).json({ message: "Name, email, password and role are required" });
  }
  if (String(name).trim().length > 100) {
    return res.status(400).json({ message: "Name must be 100 characters or fewer" });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim())) {
    return res.status(400).json({ message: "Please enter a valid email" });
  }
  if (String(password).length < 8 || String(password).length > 72) {
    return res.status(400).json({ message: "Password must be 8 to 72 characters" });
  }
  if (!["admin", "teacher"].includes(role)) {
    return res.status(400).json({ message: "Role must be admin or teacher" });
  }

  let teacherId = null;
  if (teacher_id) {
    teacherId = Number(teacher_id);
    if (!Number.isInteger(teacherId)) {
      return res.status(400).json({ message: "Invalid teacher record" });
    }
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const cleanEmail = String(email).trim().toLowerCase();
    const exists = await client.query("SELECT id FROM users WHERE email = $1", [cleanEmail]);
    if (exists.rows.length > 0) {
      await client.query("ROLLBACK");
      return res.status(409).json({ message: "That email is already registered" });
    }

    if (teacherId) {
      const teacher = await client.query(
        "SELECT id, user_id FROM teachers WHERE id = $1",
        [teacherId]
      );
      if (teacher.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(400).json({ message: "Teacher record not found" });
      }
      if (teacher.rows[0].user_id) {
        await client.query("ROLLBACK");
        return res.status(409).json({ message: "That teacher already has an account" });
      }
    }

    const hash = await bcrypt.hash(String(password), 10);
    const created = await client.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, $4) RETURNING id, name, email, role`,
      [String(name).trim(), cleanEmail, hash, role]
    );

    if (teacherId) {
      await client.query("UPDATE teachers SET user_id = $1 WHERE id = $2", [
        created.rows[0].id,
        teacherId,
      ]);
    }

    await client.query("COMMIT");
    res.status(201).json(created.rows[0]);
  } catch (error) {
    await client.query("ROLLBACK");
    console.error(error);
    res.status(500).json({ message: "Server error" });
  } finally {
    client.release();
  }
});

// Unknown API addresses
app.use("/api", (req, res) => {
  res.status(404).json({ message: "Not found" });
});

// Last-resort error handler (bad JSON, oversized bodies, unexpected crashes)
app.use((err, req, res, next) => {
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ message: "Invalid JSON" });
  }
  if (err.type === "entity.too.large") {
    return res.status(413).json({ message: "Request too large" });
  }
  console.error(err);
  res.status(500).json({ message: "Server error" });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log("Server running on port " + PORT);
});