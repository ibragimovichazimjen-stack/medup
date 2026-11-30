
const { Pool } = require('pg');

const pool = process.env.DATABASE_URL
  ? new Pool({ connectionString: process.env.DATABASE_URL })
  : new Pool({
      user: process.env.DB_USER || 'postgres',
      host: process.env.DB_HOST || 'localhost',
      database: process.env.DB_NAME || 'medup',
      password: process.env.DB_PASSWORD,
      port: Number(process.env.DB_PORT || 5432),
    });

module.exports = pool;
