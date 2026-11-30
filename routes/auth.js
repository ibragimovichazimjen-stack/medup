const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../db');

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET;
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID;

function authMiddleware(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Нет токена' });
  try { req.user = jwt.verify(token, JWT_SECRET); next(); }
  catch { res.status(401).json({ error: 'Недействительный токен' }); }
}

function superadminOnly(req, res, next) {
  if (req.user.role !== 'superadmin') return res.status(403).json({ error: 'Нет доступа' });
  next();
}

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    username: user.username,
    email: user.email,
    course: user.course,
    faculty_id: user.faculty_id,
    language: user.language,
    role: user.role,
    phone: user.phone,
    can_view_all_subjects: Boolean(user.can_view_all_subjects),
  };
}

function needsOnboarding(user) {
  return user.id !== 1 && (!user.username || !user.password || !user.faculty_id);
}

function issueToken(user, onboarding = needsOnboarding(user)) {
  return jwt.sign({
    id: user.id,
    name: user.name,
    role: user.role,
    onboardingComplete: !onboarding,
  }, JWT_SECRET, { expiresIn: '7d' });
}

// Защита пользователя id=1 (владелец платформы) от изменений другими суперадминами
function protectOwner(req, res, next) {
  const targetId = parseInt(req.params.id);
  if (targetId === 1 && req.user.id !== 1) {
    return res.status(403).json({ error: 'Этого пользователя нельзя изменять' });
  }
  next();
}

router.post('/register', async (req, res) => {
  res.status(410).json({ error: 'Регистрация доступна только через Google' });
});

router.post('/login', async (req, res) => {
  try {
    const { username, email, identifier, password } = req.body;
    const login = String(username || identifier || email || '').trim();
    const result = await pool.query(
      'SELECT * FROM users WHERE LOWER(username) = LOWER($1) OR LOWER(email) = LOWER($1) LIMIT 1',
      [login]
    );
    if (result.rows.length === 0) return res.status(400).json({ error: 'Пользователь не найден' });
    const user = result.rows[0];
    if (!user.password) return res.status(400).json({ error: 'Сначала заверши настройку профиля' });
    const valid = await bcrypt.compare(password, user.password);
    if (!valid) return res.status(400).json({ error: 'Неверный пароль' });
    res.json({ token: issueToken(user, false), user: publicUser(user), needs_onboarding: false });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/config', (req, res) => {
  res.json({ google_client_id: GOOGLE_CLIENT_ID || null });
});

router.post('/google', async (req, res) => {
  try {
    if (!GOOGLE_CLIENT_ID) {
      return res.status(503).json({ error: 'Google-вход пока не настроен на сервере' });
    }
    const credential = String(req.body.credential || '');
    if (!credential) return res.status(400).json({ error: 'Google-токен не получен' });

    const tokenResponse = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`
    );
    if (!tokenResponse.ok) return res.status(401).json({ error: 'Не удалось проверить Google-аккаунт' });
    const googleUser = await tokenResponse.json();

    if (
      googleUser.aud !== GOOGLE_CLIENT_ID ||
      !['true', true].includes(googleUser.email_verified)
    ) {
      return res.status(401).json({ error: 'Google-аккаунт не прошёл проверку' });
    }

    const existing = await pool.query(
      'SELECT * FROM users WHERE google_sub = $1 OR LOWER(email) = LOWER($2) LIMIT 1',
      [googleUser.sub, googleUser.email]
    );
    let user;

    if (existing.rows.length) {
      const result = await pool.query(`
        UPDATE users
        SET google_sub = $1, email = $2, name = COALESCE(NULLIF(name, ''), $3)
        WHERE id = $4
        RETURNING *
      `, [googleUser.sub, googleUser.email, googleUser.name || googleUser.email, existing.rows[0].id]);
      user = result.rows[0];
    } else {
      const result = await pool.query(`
        INSERT INTO users (name, email, google_sub, password, role)
        VALUES ($1, $2, $3, NULL, 'student')
        RETURNING *
      `, [googleUser.name || googleUser.email, googleUser.email, googleUser.sub]);
      user = result.rows[0];
    }

    const onboarding = needsOnboarding(user);
    res.json({
      token: issueToken(user, onboarding),
      user: publicUser(user),
      needs_onboarding: onboarding,
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/complete-profile', authMiddleware, async (req, res) => {
  try {
    const username = String(req.body.username || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const facultyId = Number.parseInt(req.body.faculty_id, 10);
    const course = Number.parseInt(req.body.course, 10);
    const language = String(req.body.language || '').trim().toLowerCase();
    if (!/^[a-z0-9_]{3,24}$/.test(username)) {
      return res.status(400).json({ error: 'Username: 3–24 символа, только латиница, цифры и _' });
    }
    if (password.length < 6) return res.status(400).json({ error: 'Пароль минимум 6 символов' });
    if (!Number.isInteger(facultyId) || facultyId < 1) {
      return res.status(400).json({ error: 'Выбери факультет' });
    }
    if (!Number.isInteger(course) || course < 1 || course > 6) {
      return res.status(400).json({ error: 'Выбери курс от 1 до 6' });
    }
    if (!['ru', 'tj', 'en'].includes(language)) {
      return res.status(400).json({ error: 'Выбери язык обучения' });
    }

    const existing = await pool.query(
      'SELECT id FROM users WHERE LOWER(username) = LOWER($1) AND id <> $2',
      [username, req.user.id]
    );
    if (existing.rows.length) return res.status(400).json({ error: 'Этот username уже занят' });

    const faculty = await pool.query('SELECT id FROM faculties WHERE id = $1', [facultyId]);
    if (!faculty.rows.length) return res.status(400).json({ error: 'Выбранный факультет не найден' });

    const hashed = await bcrypt.hash(password, 12);
    const result = await pool.query(`
      UPDATE users SET username = $1, password = $2, faculty_id = $3, course = $4, language = $5
      WHERE id = $6
      RETURNING *
    `, [username, hashed, facultyId, course, language, req.user.id]);
    if (!result.rows.length) return res.status(404).json({ error: 'Пользователь не найден' });
    const user = result.rows[0];
    res.json({ token: issueToken(user, false), user: publicUser(user), needs_onboarding: false });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/me', authMiddleware, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT u.id, u.name, u.username, u.email, u.course, u.role, u.faculty_id, u.phone, u.language,
        u.can_view_all_subjects,
        (u.password IS NOT NULL AND u.username IS NOT NULL) AS onboarding_complete,
        f.name as faculty_name
      FROM users u LEFT JOIN faculties f ON f.id = u.faculty_id
      WHERE u.id = $1`, [req.user.id]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'Не найден' });
    res.json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/users', authMiddleware, superadminOnly, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT u.id, u.name, u.username, u.email, u.google_sub, u.phone, u.course, u.role,
        u.faculty_id, u.language, u.can_view_all_subjects, u.created_at,
        (u.password IS NOT NULL AND u.username IS NOT NULL) AS onboarding_complete,
        f.name as faculty_name
      FROM users u LEFT JOIN faculties f ON f.id = u.faculty_id
      ORDER BY u.created_at DESC`);
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.put('/users/:id/role', authMiddleware, superadminOnly, protectOwner, async (req, res) => {
  try {
    const { id } = req.params;
    const { role } = req.body;
    if (!['student', 'admin', 'superadmin'].includes(role)) return res.status(400).json({ error: 'Неверная роль' });
    if (parseInt(id) === req.user.id) return res.status(400).json({ error: 'Нельзя изменить свою роль' });
    await pool.query('UPDATE users SET role = $1 WHERE id = $2', [role, id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.put('/users/:id/profile', authMiddleware, superadminOnly, protectOwner, async (req, res) => {
  try {
    const { id } = req.params;
    const { course, facultyId, language } = req.body;
    await pool.query('UPDATE users SET course = $1, faculty_id = $2, language = $3 WHERE id = $4', [course, facultyId || null, language || 'ru', id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Доступ к полной базе предметов выдаёт только суперадмин.
router.put('/users/:id/subjects-access', authMiddleware, superadminOnly, protectOwner, async (req, res) => {
  try {
    const enabled = req.body.enabled === true;
    const user = await pool.query('SELECT role FROM users WHERE id = $1', [req.params.id]);
    if (!user.rows.length) return res.status(404).json({ error: 'Пользователь не найден' });
    if (user.rows[0].role !== 'student') {
      return res.status(400).json({ error: 'Функция доступна только студентам' });
    }
    const result = await pool.query(
      'UPDATE users SET can_view_all_subjects = $1 WHERE id = $2 RETURNING can_view_all_subjects',
      [enabled, req.params.id]
    );
    res.json({ success: true, can_view_all_subjects: result.rows[0].can_view_all_subjects });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


router.delete('/users/:id', authMiddleware, superadminOnly, protectOwner, async (req, res) => {
  try {
    const { id } = req.params;
    if (parseInt(id) === req.user.id) return res.status(400).json({ error: 'Нельзя удалить свой аккаунт' });
    await pool.query('DELETE FROM users WHERE id = $1', [id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Суперадмин меняет пароль любого пользователя (кроме id=1, если это не он сам)
router.put('/users/:id/password', authMiddleware, superadminOnly, protectOwner, async (req, res) => {
  try {
    const { id } = req.params;
    const { newPassword } = req.body;
    if (!newPassword || newPassword.length < 6) return res.status(400).json({ error: 'Пароль минимум 6 символов' });
    const hashed = await bcrypt.hash(newPassword, 10);
    await pool.query('UPDATE users SET password = $1 WHERE id = $2', [hashed, id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Пользователь меняет свои собственные данные (имя, логин, телефон, никнейм чата)
router.put('/me/profile', authMiddleware, async (req, res) => {
  try {
    const { name, email, phone } = req.body;
    const facultyId = Number.parseInt(req.body.faculty_id, 10);
    const course = Number.parseInt(req.body.course, 10);
    const language = String(req.body.language || '').trim().toLowerCase();
    if (!name || !name.trim()) return res.status(400).json({ error: 'Имя не может быть пустым' });
    if (!email || !email.trim()) return res.status(400).json({ error: 'Логин не может быть пустым' });
    if (!Number.isInteger(facultyId) || facultyId < 1) return res.status(400).json({ error: 'Выбери факультет' });
    if (!Number.isInteger(course) || course < 1 || course > 6) return res.status(400).json({ error: 'Выбери курс от 1 до 6' });
    if (!['ru', 'tj', 'en'].includes(language)) return res.status(400).json({ error: 'Выбери язык обучения' });

    const existing = await pool.query('SELECT id FROM users WHERE email = $1 AND id != $2', [email.trim(), req.user.id]);
    if (existing.rows.length > 0) return res.status(400).json({ error: 'Такой логин уже используется' });

    const faculty = await pool.query('SELECT id FROM faculties WHERE id = $1', [facultyId]);
    if (!faculty.rows.length) return res.status(400).json({ error: 'Выбранный факультет не найден' });

    await pool.query(
      'UPDATE users SET name = $1, email = $2, phone = $3, faculty_id = $4, course = $5, language = $6 WHERE id = $7',
      [name.trim(), email.trim(), phone ? phone.trim() : null, facultyId, course, language, req.user.id]
    );
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Пользователь меняет свой собственный пароль (требует текущий пароль)
router.put('/me/password', authMiddleware, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!newPassword || newPassword.length < 6) return res.status(400).json({ error: 'Новый пароль минимум 6 символов' });

    const result = await pool.query('SELECT password FROM users WHERE id = $1', [req.user.id]);
    const valid = await bcrypt.compare(currentPassword || '', result.rows[0].password);
    if (!valid) return res.status(400).json({ error: 'Текущий пароль неверен' });

    const hashed = await bcrypt.hash(newPassword, 10);
    await pool.query('UPDATE users SET password = $1 WHERE id = $2', [hashed, req.user.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});


module.exports = router;
