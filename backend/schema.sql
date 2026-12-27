-- School Management System schema (synthetic data only)

CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'teacher'
    CHECK (role IN ('admin', 'teacher')),
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE teachers (
  id SERIAL PRIMARY KEY,
  user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  full_name VARCHAR(100) NOT NULL,
  email VARCHAR(255) UNIQUE,
  phone VARCHAR(30)
);

CREATE TABLE classes (
  id SERIAL PRIMARY KEY,
  name VARCHAR(50) NOT NULL,
  academic_year VARCHAR(9) NOT NULL,
  form_teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
  UNIQUE (name, academic_year)
);

CREATE TABLE subjects (
  id SERIAL PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  code VARCHAR(10) UNIQUE NOT NULL
);

CREATE TABLE class_subjects (
  id SERIAL PRIMARY KEY,
  class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
  UNIQUE (class_id, subject_id)
);

CREATE TABLE students (
  id SERIAL PRIMARY KEY,
  student_number VARCHAR(20) UNIQUE NOT NULL,
  first_name VARCHAR(60) NOT NULL,
  last_name VARCHAR(60) NOT NULL,
  date_of_birth DATE NOT NULL,
  gender VARCHAR(10) CHECK (gender IN ('female', 'male', 'other')),
  guardian_name VARCHAR(100),
  guardian_phone VARCHAR(30),
  class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE attendance (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  status VARCHAR(10) NOT NULL CHECK (status IN ('present', 'absent', 'late')),
  UNIQUE (student_id, date)
);

CREATE TABLE assessments (
  id SERIAL PRIMARY KEY,
  class_subject_id INTEGER NOT NULL REFERENCES class_subjects(id) ON DELETE CASCADE,
  title VARCHAR(100) NOT NULL,
  type VARCHAR(20) NOT NULL CHECK (type IN ('test', 'quiz', 'exam', 'assignment')),
  term INTEGER NOT NULL CHECK (term BETWEEN 1 AND 3),
  max_score INTEGER NOT NULL CHECK (max_score > 0),
  assessed_on DATE NOT NULL
);

CREATE TABLE scores (
  id SERIAL PRIMARY KEY,
  assessment_id INTEGER NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  score NUMERIC(5,2) NOT NULL CHECK (score >= 0),
  UNIQUE (assessment_id, student_id)
);

-- Synthetic sample data (all invented)
INSERT INTO teachers (full_name, email, phone) VALUES
  ('Ada Example', 'ada.example@school.test', '000-0001'),
  ('Ben Sample', 'ben.sample@school.test', '000-0002');

INSERT INTO classes (name, academic_year, form_teacher_id) VALUES
  ('Class 3A', '2026/2027', 1),
  ('Class 3B', '2026/2027', 2);

INSERT INTO subjects (name, code) VALUES
  ('Mathematics', 'MTH'),
  ('English Language', 'ENG'),
  ('Basic Science', 'SCI');

INSERT INTO class_subjects (class_id, subject_id, teacher_id) VALUES
  (1, 1, 1), (1, 2, 2), (1, 3, 1),
  (2, 1, 2), (2, 2, 2), (2, 3, 1);

INSERT INTO students
  (student_number, first_name, last_name, date_of_birth, gender, guardian_name, guardian_phone, class_id)
VALUES
  ('S0001', 'Demo', 'Student One',   '2016-03-14', 'female', 'Guardian One',   '000-1001', 1),
  ('S0002', 'Demo', 'Student Two',   '2016-07-02', 'male',   'Guardian Two',   '000-1002', 1),
  ('S0003', 'Demo', 'Student Three', '2016-01-21', 'female', 'Guardian Three', '000-1003', 1),
  ('S0004', 'Demo', 'Student Four',  '2016-09-30', 'male',   'Guardian Four',  '000-1004', 2),
  ('S0005', 'Demo', 'Student Five',  '2016-05-11', 'female', 'Guardian Five',  '000-1005', 2),
  ('S0006', 'Demo', 'Student Six',   '2016-11-08', 'male',   'Guardian Six',   '000-1006', 2);