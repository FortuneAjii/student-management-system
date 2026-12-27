import express from "express";
import pool from "./db.js";
import { requireAuth } from "./auth.js";

const router = express.Router();

const TYPES = ["test", "quiz", "exam", "assignment"];
const TITLE_RE = /^[\p{L}\p{N}][\p{L}\p{N}\s&'().,:\-/]*$/u;
const SCORE_RE = /^\d{1,3}(\.\d{1,2})?$/;
const MAX_STUDENTS = 200;

function toId(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function isRealDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(text + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}

function latestAllowedDate() {
  return new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function serverError(res, error) {
  console.error(error);
  res.status(500).json({ message: "Server error" });
}

// Can this user manage assessments for this class + subject pairing?
async function canManageClassSubject(user, classSubjectId) {
  if (user.role === "admin") {
    const r = await pool.query("SELECT id FROM class_subjects WHERE id = $1", [classSubjectId]);
    return r.rows.length > 0;
  }
  const r = await pool.query(
    `SELECT cs.id
     FROM class_subjects cs
     JOIN teachers t ON t.id = cs.teacher_id
     WHERE cs.id = $1 AND t.user_id = $2`,
    [classSubjectId, user.id]
  );
  return r.rows.length > 0;
}

// Load an assessment only if this user may manage it.
// Missing and "not yours" both return null, so ids can't be probed.
async function loadAssessment(user, id) {
  const base = `SELECT a.id, a.class_subject_id, a.max_score, cs.class_id
                FROM assessments a
                JOIN class_subjects cs ON cs.id = a.class_subject_id`;
  const result =
    user.role === "admin"
      ? await pool.query(base + " WHERE a.id = $1", [id])
      : await pool.query(
          base +
            ` JOIN teachers t ON t.id = cs.teacher_id
              WHERE a.id = $1 AND t.user_id = $2`,
          [id, user.id]
        );
  return result.rows[0] || null;
}

function validateAssessment(body) {
  const title = String(body.title || "").trim();
  const type = String(body.type || "");
  const term = toId(body.term);
  const maxScore = toId(body.max_score);
  const date = String(body.assessed_on || "").trim();

  if (!title) return { error: "Title is required" };
  if (title.length > 100) return { error: "Title must be 100 characters or fewer" };
  if (!TITLE_RE.test(title)) return { error: "Title contains invalid characters" };
  if (!TYPES.includes(type)) return { error: "Choose a valid type" };
  if (!term || term > 3) return { error: "Term must be 1, 2 or 3" };
  if (!maxScore || maxScore > 999) {
    return { error: "Maximum score must be a whole number from 1 to 999" };
  }
  if (!isRealDate(date)) return { error: "Enter the date as YYYY-MM-DD" };
  if (date > latestAllowedDate()) {
    return { error: "The assessment date cannot be in the future" };
  }
  return { data: { title, type, term, maxScore, date } };
}

// ---------- Class + subject pairings this user may manage ----------
router.get("/options", requireAuth, async (req, res) => {
  try {
    const base = `SELECT cs.id, classes.name AS class_name, classes.academic_year,
                         subjects.name AS subject, subjects.code
                  FROM class_subjects cs
                  JOIN classes ON classes.id = cs.class_id
                  JOIN subjects ON subjects.id = cs.subject_id`;
    const order = " ORDER BY classes.academic_year DESC, classes.name, subjects.name";
    const result =
      req.user.role === "admin"
        ? await pool.query(base + order)
        : await pool.query(
            base +
              ` JOIN teachers t ON t.id = cs.teacher_id
                WHERE t.user_id = $1` +
              order,
            [req.user.id]
          );
    res.json(result.rows);
  } catch (error) {
    serverError(res, error);
  }
});

// ---------- List assessments for one pairing ----------
router.get("/", requireAuth, async (req, res) => {
  const csId = toId(req.query.class_subject_id);
  if (!csId) return res.status(400).json({ message: "Choose a class and subject" });

  try {
    if (!(await canManageClassSubject(req.user, csId))) {
      return res.status(403).json({ message: "You don't have access to that subject" });
    }
    const result = await pool.query(
      `SELECT a.id, a.title, a.type, a.term, a.max_score,
              to_char(a.assessed_on, 'YYYY-MM-DD') AS assessed_on,
              (SELECT COUNT(*) FROM scores s WHERE s.assessment_id = a.id)::int AS scored,
              (SELECT COUNT(*) FROM students st
                 JOIN class_subjects c ON c.class_id = st.class_id
                WHERE c.id = a.class_subject_id)::int AS students
       FROM assessments a
       WHERE a.class_subject_id = $1
       ORDER BY a.assessed_on DESC, a.id DESC`,
      [csId]
    );
    res.json(result.rows);
  } catch (error) {
    serverError(res, error);
  }
});

// ---------- Create ----------
router.post("/", requireAuth, async (req, res) => {
  const csId = toId(req.body.class_subject_id);
  if (!csId) return res.status(400).json({ message: "Choose a class and subject" });

  const { error, data } = validateAssessment(req.body);
  if (error) return res.status(400).json({ message: error });

  try {
    if (!(await canManageClassSubject(req.user, csId))) {
      return res.status(403).json({ message: "You don't have access to that subject" });
    }
    const result = await pool.query(
      `INSERT INTO assessments (class_subject_id, title, type, term, max_score, assessed_on)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [csId, data.title, data.type, data.term, data.maxScore, data.date]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    serverError(res, err);
  }
});

// ---------- Edit ----------
router.put("/:id", requireAuth, async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ message: "Invalid id" });

  const { error, data } = validateAssessment(req.body);
  if (error) return res.status(400).json({ message: error });

  try {
    const assessment = await loadAssessment(req.user, id);
    if (!assessment) return res.status(404).json({ message: "Assessment not found" });

    // Don't allow a maximum lower than a score that's already saved
    const top = await pool.query(
      "SELECT MAX(score) AS top FROM scores WHERE assessment_id = $1",
      [id]
    );
    if (top.rows[0].top !== null && Number(top.rows[0].top) > data.maxScore) {
      return res.status(400).json({
        message: "A saved score is higher than that maximum. Correct the scores first.",
      });
    }

    await pool.query(
      `UPDATE assessments
       SET title = $1, type = $2, term = $3, max_score = $4, assessed_on = $5
       WHERE id = $6`,
      [data.title, data.type, data.term, data.maxScore, data.date, id]
    );
    res.json({ message: "Assessment updated" });
  } catch (err) {
    serverError(res, err);
  }
});

// ---------- Delete (scores are deleted with it) ----------
router.delete("/:id", requireAuth, async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ message: "Invalid id" });
  try {
    const assessment = await loadAssessment(req.user, id);
    if (!assessment) return res.status(404).json({ message: "Assessment not found" });
    await pool.query("DELETE FROM assessments WHERE id = $1", [id]);
    res.json({ message: "Assessment deleted" });
  } catch (error) {
    serverError(res, error);
  }
});

// ---------- Read the score sheet ----------
router.get("/:id/scores", requireAuth, async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ message: "Invalid id" });
  try {
    const assessment = await loadAssessment(req.user, id);
    if (!assessment) return res.status(404).json({ message: "Assessment not found" });

    const result = await pool.query(
      `SELECT students.id, students.student_number, students.first_name,
              students.last_name, scores.score
       FROM students
       LEFT JOIN scores
         ON scores.student_id = students.id AND scores.assessment_id = $2
       WHERE students.class_id = $1
       ORDER BY students.last_name, students.first_name`,
      [assessment.class_id, id]
    );
    res.json(result.rows);
  } catch (error) {
    serverError(res, error);
  }
});

// ---------- Save the score sheet ----------
router.put("/:id/scores", requireAuth, async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ message: "Invalid id" });

  const records = req.body.records;
  if (!Array.isArray(records) || records.length === 0) {
    return res.status(400).json({ message: "There are no students to save" });
  }
  if (records.length > MAX_STUDENTS) {
    return res.status(400).json({ message: "Too many records in one request" });
  }

  const saveIds = [];
  const saveScores = [];
  const clearIds = [];

  let assessment;
  try {
    assessment = await loadAssessment(req.user, id);
  } catch (error) {
    return serverError(res, error);
  }
  if (!assessment) return res.status(404).json({ message: "Assessment not found" });

  for (const record of records) {
    const studentId = toId(record && record.student_id);
    if (!studentId) {
      return res.status(400).json({ message: "Each record needs a valid student" });
    }
    const raw = record.score;
    if (raw === null || raw === undefined || String(raw).trim() === "") {
      clearIds.push(studentId);
      continue;
    }
    const text = String(raw).trim();
    if (!SCORE_RE.test(text)) {
      return res.status(400).json({
        message: "Scores must be numbers with at most 2 decimal places",
      });
    }
    if (Number(text) > assessment.max_score) {
      return res.status(400).json({
        message: "A score cannot be more than the maximum of " + assessment.max_score,
      });
    }
    saveIds.push(studentId);
    saveScores.push(text);
  }

  const allIds = [...saveIds, ...clearIds];
  if (new Set(allIds).size !== allIds.length) {
    return res.status(400).json({ message: "A student appears twice" });
  }

  const client = await pool.connect();
  try {
    // Every student must really be in this class
    const members = await client.query(
      "SELECT id FROM students WHERE class_id = $1 AND id = ANY($2::int[])",
      [assessment.class_id, allIds]
    );
    if (members.rows.length !== allIds.length) {
      return res.status(400).json({ message: "One or more students are not in this class" });
    }

    await client.query("BEGIN");
    if (clearIds.length > 0) {
      await client.query(
        "DELETE FROM scores WHERE assessment_id = $1 AND student_id = ANY($2::int[])",
        [id, clearIds]
      );
    }
    if (saveIds.length > 0) {
      await client.query(
        `INSERT INTO scores (assessment_id, student_id, score)
         SELECT $1::int, unnest($2::int[]), unnest($3::numeric[])
         ON CONFLICT (assessment_id, student_id)
         DO UPDATE SET score = EXCLUDED.score`,
        [id, saveIds, saveScores]
      );
    }
    await client.query("COMMIT");

    res.json({ message: "Scores saved", saved: saveIds.length });
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      // the connection may already be closed
    }
    serverError(res, error);
  } finally {
    client.release();
  }
});

export default router;