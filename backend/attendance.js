import express from "express";
import pool from "./db.js";
import { requireAuth } from "./auth.js";

const router = express.Router();

const STATUSES = ["present", "absent", "late"];
const TEACHER_BACKDATE_DAYS = 14;
const MAX_STUDENTS = 200;

// Turn a value into a positive whole number, or null
function toId(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// Is this text a real calendar date like 2026-09-14?
function isRealDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(text + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}

// Latest date we accept: UTC today + 1 day, so schools ahead of UTC
// can record their "today" just after local midnight.
function latestAllowedDate() {
  return new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function daysBetween(older, newer) {
  const a = new Date(older + "T00:00:00Z");
  const b = new Date(newer + "T00:00:00Z");
  return Math.round((b - a) / (24 * 60 * 60 * 1000));
}

// Admins: any class. Teachers: only classes where they are the form teacher.
async function canTakeRegister(user, classId) {
  if (user.role === "admin") {
    const r = await pool.query("SELECT id FROM classes WHERE id = $1", [classId]);
    return r.rows.length > 0;
  }
  const r = await pool.query(
    `SELECT classes.id
     FROM classes
     JOIN teachers ON teachers.id = classes.form_teacher_id
     WHERE classes.id = $1 AND teachers.user_id = $2`,
    [classId, user.id]
  );
  return r.rows.length > 0;
}

function serverError(res, error) {
  console.error(error);
  res.status(500).json({ message: "Server error" });
}

// ---------- Classes this user may take the register for ----------
router.get("/classes", requireAuth, async (req, res) => {
  try {
    const result =
      req.user.role === "admin"
        ? await pool.query(
            "SELECT id, name, academic_year FROM classes ORDER BY academic_year DESC, name"
          )
        : await pool.query(
            `SELECT classes.id, classes.name, classes.academic_year
             FROM classes
             JOIN teachers ON teachers.id = classes.form_teacher_id
             WHERE teachers.user_id = $1
             ORDER BY classes.academic_year DESC, classes.name`,
            [req.user.id]
          );
    res.json(result.rows);
  } catch (error) {
    serverError(res, error);
  }
});

// ---------- Read one day's register ----------
router.get("/", requireAuth, async (req, res) => {
  const classId = toId(req.query.class_id);
  const date = String(req.query.date || "");

  if (!classId) return res.status(400).json({ message: "Choose a class" });
  if (!isRealDate(date)) {
    return res.status(400).json({ message: "Enter a real date as YYYY-MM-DD" });
  }

  try {
    if (!(await canTakeRegister(req.user, classId))) {
      return res.status(403).json({ message: "You can't access that class's register" });
    }

    const result = await pool.query(
      `SELECT students.id, students.student_number, students.first_name,
              students.last_name, attendance.status
       FROM students
       LEFT JOIN attendance
         ON attendance.student_id = students.id AND attendance.date = $2
       WHERE students.class_id = $1
       ORDER BY students.last_name, students.first_name`,
      [classId, date]
    );
    res.json(result.rows);
  } catch (error) {
    serverError(res, error);
  }
});

// ---------- Save one day's register ----------
router.put("/", requireAuth, async (req, res) => {
  const classId = toId(req.body.class_id);
  const date = String(req.body.date || "");
  const records = req.body.records;

  if (!classId) return res.status(400).json({ message: "Choose a class" });
  if (!isRealDate(date)) {
    return res.status(400).json({ message: "Enter a real date as YYYY-MM-DD" });
  }
  if (date > latestAllowedDate()) {
    return res.status(400).json({ message: "You can't take the register for a future date" });
  }
  if (!Array.isArray(records) || records.length === 0) {
    return res.status(400).json({ message: "There are no students to save" });
  }
  if (records.length > MAX_STUDENTS) {
    return res.status(400).json({ message: "Too many records in one request" });
  }

  const studentIds = [];
  const statuses = [];
  for (const record of records) {
    const studentId = toId(record && record.student_id);
    const status = record && record.status;
    if (!studentId || !STATUSES.includes(status)) {
      return res.status(400).json({ message: "Each student needs a valid status" });
    }
    studentIds.push(studentId);
    statuses.push(status);
  }
  if (new Set(studentIds).size !== studentIds.length) {
    return res.status(400).json({ message: "A student appears twice" });
  }

  const client = await pool.connect();
  try {
    if (!(await canTakeRegister(req.user, classId))) {
      return res.status(403).json({ message: "You can't access that class's register" });
    }

    if (req.user.role !== "admin") {
      const age = daysBetween(date, new Date().toISOString().slice(0, 10));
      if (age > TEACHER_BACKDATE_DAYS) {
        return res.status(403).json({
          message:
            "Teachers can only change the register for the last " +
            TEACHER_BACKDATE_DAYS +
            " days. Ask an admin.",
        });
      }
    }

    // Every student must really be in this class
    const members = await client.query(
      "SELECT id FROM students WHERE class_id = $1 AND id = ANY($2::int[])",
      [classId, studentIds]
    );
    if (members.rows.length !== studentIds.length) {
      return res.status(400).json({ message: "One or more students are not in this class" });
    }

    await client.query("BEGIN");
    await client.query(
      `INSERT INTO attendance (student_id, class_id, date, status)
       SELECT unnest($1::int[]), $2, $3::date, unnest($4::text[])
       ON CONFLICT (student_id, date)
       DO UPDATE SET status = EXCLUDED.status, class_id = EXCLUDED.class_id`,
      [studentIds, classId, date, statuses]
    );
    await client.query("COMMIT");

    res.json({ message: "Register saved", saved: studentIds.length });
  } catch (error) {
    await client.query("ROLLBACK");
    serverError(res, error);
  } finally {
    client.release();
  }
});

// ---------- Summary for a class over a date range ----------
router.get("/summary", requireAuth, async (req, res) => {
  const classId = toId(req.query.class_id);
  const from = String(req.query.from || "");
  const to = String(req.query.to || "");

  if (!classId) return res.status(400).json({ message: "Choose a class" });
  if (!isRealDate(from) || !isRealDate(to)) {
    return res.status(400).json({ message: "Enter real dates as YYYY-MM-DD" });
  }
  if (from > to) {
    return res.status(400).json({ message: "The start date must be before the end date" });
  }
  if (daysBetween(from, to) > 366) {
    return res.status(400).json({ message: "Choose a range of one year or less" });
  }

  try {
    if (!(await canTakeRegister(req.user, classId))) {
      return res.status(403).json({ message: "You can't access that class's register" });
    }

    const result = await pool.query(
      `SELECT students.id, students.student_number, students.first_name, students.last_name,
              COUNT(*) FILTER (WHERE attendance.status = 'present')::int AS present,
              COUNT(*) FILTER (WHERE attendance.status = 'late')::int AS late,
              COUNT(*) FILTER (WHERE attendance.status = 'absent')::int AS absent,
              COUNT(attendance.id)::int AS total
       FROM students
       LEFT JOIN attendance
         ON attendance.student_id = students.id
        AND attendance.date BETWEEN $2::date AND $3::date
       WHERE students.class_id = $1
       GROUP BY students.id
       ORDER BY students.last_name, students.first_name`,
      [classId, from, to]
    );
    res.json(result.rows);
  } catch (error) {
    serverError(res, error);
  }
});

export default router;