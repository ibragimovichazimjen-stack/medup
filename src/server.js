'use strict';
const fs = require('fs');
const config = require('./config/env');
const pool = require('./config/database');
const { ensureSchema } = require('./db/bootstrap');
const app = require('./app');

async function start() {
  fs.mkdirSync(config.uploadDir, { recursive: true });
  try {
    await ensureSchema();
  } catch (err) {
    console.error('[db] Sxemani tayyorlab bo\'lmadi:', err.message);
  }

  const server = app.listen(config.port, config.host, () => {
    console.log(`[medup] http://${config.host}:${config.port} (${config.nodeEnv})`);
  });

  const shutdown = (signal) => {
    console.log(`[medup] ${signal} — to'xtatilmoqda`);
    server.close(async () => {
      await pool.end().catch(() => {});
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start();
