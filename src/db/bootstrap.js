'use strict';
const pool = require('../config/database');

// Eski bazalar uchun xavfsiz (idempotent) moslashtirishlar.
// Yangi baza uchun asosiy sxema: database/schema.sql
async function ensureSchema() {
  await pool.query(`ALTER TABLE versions ADD COLUMN IF NOT EXISTS release_type TEXT NOT NULL DEFAULT 'released'`);
  await pool.query(`
    ALTER TABLE users
      ADD COLUMN IF NOT EXISTS username TEXT,
      ADD COLUMN IF NOT EXISTS google_sub TEXT,
      ADD COLUMN IF NOT EXISTS can_view_all_subjects BOOLEAN NOT NULL DEFAULT FALSE
  `);
  await pool.query('ALTER TABLE users ALTER COLUMN password DROP NOT NULL');
  await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS users_username_unique ON users (LOWER(username)) WHERE username IS NOT NULL');
  await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub_unique ON users (google_sub) WHERE google_sub IS NOT NULL');
}

module.exports = { ensureSchema };
