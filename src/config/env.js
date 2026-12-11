'use strict';
require('dotenv').config();

const required = ['JWT_SECRET'];
const missing = required.filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`[config] Majburiy o'zgaruvchilar yo'q: ${missing.join(', ')} (.env faylni tekshiring)`);
  process.exit(1);
}
if (process.env.JWT_SECRET.length < 32) {
  console.error('[config] JWT_SECRET kamida 32 belgi bo\'lishi kerak');
  process.exit(1);
}

const path = require('path');
const root = path.resolve(__dirname, '..', '..');

module.exports = {
  root,
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '127.0.0.1',
  trustProxy: process.env.TRUST_PROXY || '1',
  corsOrigin: process.env.CORS_ORIGIN || '',
  jwtSecret: process.env.JWT_SECRET,
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash',
  uploadDir: path.resolve(root, process.env.UPLOAD_DIR || 'storage/uploads'),
  publicDir: path.join(root, 'public'),
};
