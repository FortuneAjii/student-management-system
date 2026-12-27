import express from "express";
import pool from "./db.js";
import { requireAuth } from "./auth.js";

const router = express.Router();

function toId(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function validTerm(value) {
  const term = toId(value);
  return term && term <= 3 ? term : null;
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

// Grade bands live here, in one place. Change them to match your school.
function gradeFor(average) {
  if (average === null || average === undefined) return "-";
  if (average >= 70) return "A";
  if (average >= 60) return "B";
  if (average >= 50) return "C";
  if (average >= 45) return "D";
  if (average >= 40) return "E";
  return "F";
}

function serverError(res, error) {
  console.error(error);
  res.status(500).json({ message: "Server error" });
}

// Admins: any class. Teachers: only classes where they are the form teacher.
async function canViewClass(user, classId) {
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

// Work out every student's averages, overall result and position for one class and term
async function buildClassResults(classId, term) {
  const [subjectsResult, studentsResult, averagesResult] = await Promise.all([
    pool.query(
      `SELECT cs.id, subjects.name, subjects.code
       FROM class_subjects cs
       JOIN subjects ON subjects.id = cs.subject_id
       WHERE cs.class_id = $1
       ORDER BY subjects.name`,
      [classId]
    ),
    pool.query(
      `SELECT id, student_number, first_name, last_name
       FROM students
       WHERE class_id = $1
       ORDER BY last_name, first_name`,
      [classId]
    ),
    pool.query(
      `SELECT sc.student_id, a.class_subject_id,
              ROUND(AVG(sc.score * 100.0 / a.max_score), 1)::float8 AS average,
              COUNT(*)::int AS scored
       FROM scores sc
       JOIN assessments a ON a.id = sc.assessment_id AND a.term = $2::int
       JOIN class_subjects cs ON cs.id = a.class_subject_id AND cs.class_id = $1::int
       JOIN students st ON st.id = sc.student_id AND st.class_id = $1::int
       GROUP BY sc.student_id, a.class_subject_id`,
      [classId, term]
    ),
  ]);

  const subjects = subjectsResult.rows;

  // lookup[studentId][classSubjectId] = { average, scored }
  const lookup = {};
  for (const row of averagesResult.rows) {
    if (!lookup[row.student_id]) lookup[row.student_id] = {};
    lookup[row.student_id][row.class_subject_id] = {
      average: row.average,
      scored: row.scored,
    };
  }

  const students = studentsResult.rows.map((s) => {
    const mine = lookup[s.id] || {};
    const averages = subjects
      .map((sub) => mine[sub.id])
      .filter(Boolean)
      .map((x) => x.average);
    const overall =
      averages.length === 0
        ? null
        : round1(averages.reduce((sum, a) => sum + a, 0) / averages.length);
    return {
      ...s,
      subjects: mine,
      subjects_scored: averages.length,
      overall,
      grade: gradeFor(overall),
      position: null,
    };
  });

  // Ranking: equal averages share a position (1, 2, 2, 4)
  const ranked = students
    .filter((s) => s.overall !== null)
    .sort((a, b) => b.overall - a.overall);
  let lastOverall = null;
  let lastPosition = 0;
  ranked.forEach((s, index) => {
    if (s.overall !== lastOverall) {
      lastPosition = index + 1;
      lastOverall = s.overall;
    }
    s.position = lastPosition;
  });

  return { subjects, students };
}

// ---------- Classes this user may view results for ----------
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

// ---------- Results for a whole class ----------
router.get("/class", requireAuth, async (req, res) => {
  const classId = toId(req.query.class_id);
  const term = validTerm(req.query.term);
  if (!classId) return res.status(400).json({ message: "Choose a class" });
  if (!term) return res.status(400).json({ message: "Term must be 1, 2 or 3" });

  try {
    if (!(await canViewClass(req.user, classId))) {
      return res.status(403).json({ message: "You can't view that class's results" });
    }
    const info = await pool.query(
      "SELECT name, academic_year FROM classes WHERE id = $1",
      [classId]
    );
    const results = await buildClassResults(classId, term);
    res.json({ class: info.rows[0], term, ...results });
  } catch (error) {
    serverError(res, error);
  }
});

// ---------- One student's report card ----------
router.get("/student/:id", requireAuth, async (req, res) => {
  const studentId = toId(req.params.id);
  const term = validTerm(req.query.term);
  if (!studentId) return res.status(400).json({ message: "Invalid student" });
  if (!term) return res.status(400).json({ message: "Term must be 1, 2 or 3" });

  try {
    const found = await pool.query(
      `SELECT students.id, students.student_number, students.first_name,
              students.last_name, students.class_id,
              classes.name AS class_name, classes.academic_year
       FROM students
       JOIN classes ON classes.id = students.class_id
       WHERE students.id = $1`,
      [studentId]
    );
    const student = found.rows[0];

    // Missing and "not yours" give the same answer, so ids can't be probed
    if (!student || !(await canViewClass(req.user, student.class_id))) {
      return res.status(404).json({ message: "Student not found" });
    }

    const results = await buildClassResults(student.class_id, term);
    const me = results.students.find((s) => s.id === studentId);

    const detail = await pool.query(
      `SELECT a.class_subject_id, a.id AS assessment_id, a.title, a.type, a.max_score,
              to_char(a.assessed_on, 'YYYY-MM-DD') AS assessed_on, sc.score
       FROM class_subjects cs
       JOIN subjects ON subjects.id = cs.subject_id
       JOIN assessments a ON a.class_subject_id = cs.id AND a.term = $2::int
       LEFT JOIN scores sc ON sc.assessment_id = a.id AND sc.student_id = $3::int
       WHERE cs.class_id = $1::int
       ORDER BY subjects.name, a.assessed_on, a.id`,
      [student.class_id, term, studentId]
    );

    const bySubject = {};
    for (const row of detail.rows) {
      if (!bySubject[row.class_subject_id]) bySubject[row.class_subject_id] = [];
      bySubject[row.class_subject_id].push({
        id: row.assessment_id,
        title: row.title,
        type: row.type,
        max_score: row.max_score,
        assessed_on: row.assessed_on,
        score: row.score === null ? null : Number(row.score),
      });
    }

    const subjects = results.subjects.map((sub) => {
      const mine = me.subjects[sub.id];
      const average = mine ? mine.average : null;
      return {
        id: sub.id,
        name: sub.name,
        code: sub.code,
        average,
        grade: gradeFor(average),
        assessments: bySubject[sub.id] || [],
      };
    });

    res.json({
      student: {
        id: student.id,
        student_number: student.student_number,
        first_name: student.first_name,
        last_name: student.last_name,
        class_name: student.class_name,
        academic_year: student.academic_year,
      },
      term,
      class_size: results.students.length,
      subjects,
      overall: me.overall,
      grade: me.grade,
      position: me.position,
    });
  } catch (error) {
    serverError(res, error);
  }
});

export default router;