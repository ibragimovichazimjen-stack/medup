'use strict';
const express = require('express');
const pool = require('../config/database');

const router = express.Router();

// sw.js har so'rovda dinamik yaratiladi: "Versii" bo'limidagi oxirgi
// e'lon qilingan versiya raqami keshga avtomatik qo'yiladi.
router.get('/sw.js', async (req, res) => {
  try {
    const versionResult = await pool.query(`
      SELECT version_number FROM versions
      WHERE release_type = 'released'
      ORDER BY created_at DESC LIMIT 1
    `);
    const versionNumber = versionResult.rows[0]?.version_number || '1.0';

    const swContent = `
 const CACHE_VERSION = 'medup-shell-v${versionNumber}-encoding-fix-18';

const APP_SHELL = [
  '/',
  '/index.html',
  '/auth.html',
  '/tests.html',
  '/exam.html',
  '/admin.html',
  '/users.html',
  '/profile.html',
  '/editor.html',
  '/style.css',
  '/cheatsheets.css',
  '/shared.js',
  '/cheatsheets.js',
  '/joker.html',
  '/offline.js',
  '/manifest.json',
];

const API_PREFIXES = ['/tests/', '/auth/', '/results/', '/announcements', '/versions', '/stats', '/owner/'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  const isApi = API_PREFIXES.some(p => url.pathname.startsWith(p));

  if (isApi || event.request.method !== 'GET') {
    return;
  }

  event.respondWith(
    fetch(event.request, { cache: 'no-store' })
      .then((response) => {
        const clone = response.clone();
        caches.open(CACHE_VERSION).then((cache) => cache.put(event.request, clone));
        return response;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true }))
  );
});
`;

    res.set('Content-Type', 'application/javascript');
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.send(swContent);
  } catch (err) {
    console.error('sw.js yaratib bo\'lmadi', err);
    res.status(500).send('// service worker generation error');
  }
});

module.exports = router;
