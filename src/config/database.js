'use strict';
require('dotenv').config();
const { Pool } = require('pg');

const useSsl = process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined;

const pool = process.env.DATABASE_URL
  ? new Pool({ connectionString: process.env.DATABASE_URL, ssl: useSsl })
  : new Pool({
      user: process.env.DB_USER || 'postgres',
      host: process.env.DB_HOST || 'localhost',
      database: process.env.DB_NAME || 'medup',
      password: process.env.DB_PASSWORD,
      port: Number(process.env.DB_PORT || 5432),
      ssl: useSsl,
    });

pool.on('error', (err) => console.error('[db] kutilmagan xato:', err.message));

module.exports = pool;
