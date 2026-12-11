'use strict';
const express = require('express');
const cors = require('cors');
const config = require('./config/env');
const pool = require('./config/database');

const app = express();

// Nginx orqasida ishlayotgani uchun (real IP, https)
app.set('trust proxy', config.trustProxy === 'true' ? true : Number.isNaN(Number(config.trustProxy)) ? config.trustProxy : Number(config.trustProxy));
app.disable('x-powered-by');

app.use(config.corsOrigin ? cors({ origin: config.corsOrigin.split(',').map((s) => s.trim()) }) : cors());
app.use(express.json({ limit: '10mb' }));

// Health-check (Nginx / monitoring uchun)
app.get('/healthz', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', uptime: Math.round(process.uptime()) });
  } catch {
    res.status(503).json({ status: 'db_error' });
  }
});

app.use(require('./routes/service-worker'));
app.use(express.static(config.publicDir));
app.use(require('./routes'));

// 404 va xatolar
app.use((req, res) => res.status(404).json({ error: 'Not found' }));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('[error]', err);
  res.status(err.status || 500).json({ error: config.isProd ? 'Server error' : err.message });
});

module.exports = app;
