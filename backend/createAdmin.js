import bcrypt from "bcryptjs";
import pool from "./db.js";

const [name, email, password] = process.argv.slice(2);

if (!name || !email || !password) {
  console.log('Usage: node createAdmin.js "Full Name" email password');
  process.exit(1);
}
if (password.length < 8 || password.length > 72) {
  console.log("Password must be 8 to 72 characters");
  process.exit(1);
}

try {
  const hash = await bcrypt.hash(password, 10);
  const result = await pool.query(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, $2, $3, 'admin') RETURNING id, email, role`,
    [name.trim(), email.trim().toLowerCase(), hash]
  );
  console.log("Created:", result.rows[0]);
} catch (error) {
  console.error("Failed:", error.message);
}

await pool.end();