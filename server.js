require('dotenv').config();
const express = require('express');
const pool = require('./db');
const cors = require('cors');



const testsRouter = require('./routes/tests');
const authRouter = require('./routes/auth');
const announcementsRouter = require('./routes/announcements');
const statsRouter = require('./routes/stats');
const resultsRouter = require('./routes/results');
const versionsRouter = require('./routes/versions');
const ownerRouter = require('./routes/owner');
//////////


const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '10mb' }));

// sw.js теперь генерируется динамически при каждом запросе — сервер сам
// подставляет последний опубликованный номер версии из раздела "Версии",
// так что ручная синхронизация числа больше не нужна вообще никогда.
// Публикуешь новую версию как обычно — кэш подхватывает её сам.
app.get('/sw.js', async (req, res) => {
  try {
      const versionResult = await pool.query(`
        SELECT version_number
        FROM versions
        WHERE release_type = 'released'
        ORDER BY created_at DESC
        LIMIT 1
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
    console.error('Не удалось сгенерировать sw.js', err);
    res.status(500).send('// Ошибка генерации service worker');
  }
});




app.use(express.static('public'));

//    send messafe
const messagesRouter = require('./routes/messages');
app.use('/messages', messagesRouter);

// bu test uchun
// app.get('/hello', (req, res) => {
//     res.send('Hello MedUp!');
// });
app.use('/tests', testsRouter);
app.use('/auth', authRouter);
app.use('/announcements', announcementsRouter);
app.use('/stats', statsRouter);
app.use('/results', resultsRouter);
app.use('/versions', versionsRouter);
app.use('/owner', ownerRouter);


async function startServer() {
  try {
    await pool.query(`
      ALTER TABLE versions
      ADD COLUMN IF NOT EXISTS release_type TEXT NOT NULL DEFAULT 'released'
    `);
    await pool.query(`
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS username TEXT,
        ADD COLUMN IF NOT EXISTS google_sub TEXT,
        ADD COLUMN IF NOT EXISTS can_view_all_subjects BOOLEAN NOT NULL DEFAULT FALSE
    `);
    await pool.query('ALTER TABLE users ALTER COLUMN password DROP NOT NULL');
    await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS users_username_unique ON users (LOWER(username)) WHERE username IS NOT NULL');
    await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub_unique ON users (google_sub) WHERE google_sub IS NOT NULL');
  } catch (err) {
    console.error('Не удалось подготовить поля базы:', err.message);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Сервер запущен на http://localhost:${PORT}`);
  });
}

startServer();
