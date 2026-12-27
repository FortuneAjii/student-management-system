import express from "express";
import pool from "./db.js";
import { requireAuth } from "./auth.js";

const router = express.Router();

const LOW_ATTENDANCE_PERCENT = 75;
const MIN_DAYS_RECORDED = 5;

function isRealDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(text + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}

function toTerm(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 3 ? n : null;
}

// Assessments where not every student in the class has a score yet.
// "extra" is SQL I wrote myself (never user input); user values go in params.
async function pendingAssessments(extraJoin, params) {
  const result = await pool.query(
    `SELECT * FROM (
       SELECT a.id, a.title, classes.name AS class_name, subjects.name AS subject,
              to_char(a.assessed_on, 'YYYY-MM-DD') AS assessed_on,
              (SELECT COUNT(*) FROM scores s WHERE s.assessment_id = a.id)::int AS scored,
              (SELECT COUNT(*) FROM students st WHERE st.class_id = cs.class_id)::int AS students
       FROM assessments a
       JOIN class_subjects cs ON cs.id = a.class_subject_id
       JOIN classes ON classes.id = cs.class_id
       JOIN subjects ON subjects.id = cs.subject_id
       ${extraJoin}
     ) pending
     WHERE scored < students
     ORDER BY assessed_on DESC
     LIMIT 10`,
    params
  );
  return result.rows;
}

router.get("/", requireAuth, async (req, res) => {
  const date = String(req.query.date || new Date().toISOString().slice(0, 10));
  const term = toTerm(req.query.term || 1);

  if (!isRealDate(date)) {
    return res.status(400).json({ message: "Enter a real date as YYYY-MM-DD" });
  }
  if (!term) return res.status(400).json({ message: "Term must be 1, 2 or 3" });

  try {
    // ---------- Teacher: only their own classes and subjects ----------
    if (req.user.role !== "admin") {
      const [myClasses, pending] = await Promise.all([
        pool.query(
          `SELECT classes.id, classes.name, classes.academic_year,
                  (SELECT COUNT(*) FROM students s WHERE s.class_id = classes.id)::int AS students,
                  (SELECT COUNT(*) FROM attendance at
                    WHERE at.class_id = classes.id AND at.date = $2::date)::int AS marked_today
           FROM classes
           JOIN teachers t ON t.id = classes.form_teacher_id
           WHERE t.user_id = $1
           ORDER BY classes.academic_year DESC, classes.name`,
          [req.user.id, date]
        ),
        pendingAssessments(
          "JOIN teachers t ON t.id = cs.teacher_id WHERE t.user_id = $1",
          [req.user.id]
        ),
      ]);
      return res.json({
        role: "teacher",
        date,
        my_classes: myClasses.rows,
        pending: pending,
      });
    }

    // ---------- Admin: the whole school ----------
    const [totals, today, classes, pending, low] = await Promise.all([
      pool.query(
        `SELECT (SELECT COUNT(*) FROM students)::int AS students,
                (SELECT COUNT(*) FROM teachers)::int AS teachers,
                (SELECT COUNT(*) FROM classes)::int AS classes,
                (SELECT COUNT(*) FROM subjects)::int AS subjects`
      ),
      pool.query(
        `SELECT COUNT(*) FILTER (WHERE status = 'present')::int AS present,
                COUNT(*) FILTER (WHERE status = 'late')::int AS late,
                COUNT(*) FILTER (WHERE status = 'absent')::int AS absent
         FROM attendance WHERE date = $1::date`,
        [date]
      ),
      pool.query(
        `SELECT c.id, c.name, c.academic_year,
                (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id)::int AS students,
                (SELECT COUNT(*) FROM attendance at
                  WHERE at.class_id = c.id AND at.date = $1::date)::int AS marked_today,
                (SELECT ROUND(AVG(CASE WHEN at.status IN ('present','late') THEN 100.0 ELSE 0 END), 1)::float8
                   FROM attendance at
                  WHERE at.class_id = c.id
                    AND at.date BETWEEN ($1::date - 29) AND $1::date) AS attendance_rate,
                (SELECT ROUND(AVG(sc.score * 100.0 / a.max_score), 1)::float8
                   FROM scores sc
                   JOIN assessments a ON a.id = sc.assessment_id AND a.term = $2::int
                   JOIN class_subjects cs ON cs.id = a.class_subject_id
                  WHERE cs.class_id = c.id) AS average
         FROM classes c
         ORDER BY c.academic_year DESC, c.name`,
        [date, term]
      ),
      pendingAssessments("", []),
      pool.query(
        `SELECT s.id, s.student_number, s.first_name, s.last_name,
                classes.name AS class_name,
                COUNT(at.id)::int AS days,
                ROUND(AVG(CASE WHEN at.status IN ('present','late') THEN 100.0 ELSE 0 END), 1)::float8 AS rate
         FROM students s
         JOIN attendance at ON at.student_id = s.id
          AND at.date BETWEEN ($1::date - 29) AND $1::date
         LEFT JOIN classes ON classes.id = s.class_id
         GROUP BY s.id, classes.name
         HAVING COUNT(at.id) >= $2::int
            AND AVG(CASE WHEN at.status IN ('present','late') THEN 100.0 ELSE 0 END) < $3::int
         ORDER BY rate ASC
         LIMIT 10`,
        [date, MIN_DAYS_RECORDED, LOW_ATTENDANCE_PERCENT]
      ),
    ]);

    res.json({
      role: "admin",
      date,
      term,
      totals: totals.rows[0],
      today: today.rows[0],
      classes: classes.rows,
      pending,
      low_attendance: low.rows,
      low_attendance_percent: LOW_ATTENDANCE_PERCENT,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Server error" });
  }
});

export default router;