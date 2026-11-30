const express = require('express');
const multer = require('multer');
const fs = require('fs');
const crypto = require('crypto');
const iconv = require('iconv-lite');
const jschardet = require('jschardet');

function decodeTxt(buffer) {
  // UTF-8 BOM
  if (buffer.subarray(0, 3).equals(Buffer.from([0xEF, 0xBB, 0xBF]))) {
    return buffer.subarray(3).toString('utf8');
  }

  // UTF-16 LE / BE
  if (buffer.subarray(0, 2).equals(Buffer.from([0xFF, 0xFE]))) {
    return iconv.decode(buffer.subarray(2), 'utf16-le');
  }

  if (buffer.subarray(0, 2).equals(Buffer.from([0xFE, 0xFF]))) {
    return iconv.decode(buffer.subarray(2), 'utf16-be');
  }

  // Проверяем обычный UTF-8
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    // Не UTF-8 — определяем старую кодировку
  }

  const detected = jschardet.detect(buffer);
  const encoding = detected.encoding?.toLowerCase();

  const supported = {
    windows1251: 'win1251',
    'windows-1251': 'win1251',
    'iso-8859-5': 'iso-8859-5',
    koi8r: 'koi8-r',
    'koi8-r': 'koi8-r',
    ibm866: 'cp866',
    cp866: 'cp866'
  };

  const selected = supported[encoding] || 'win1251';

  return iconv.decode(buffer, selected);
}


const { parseTxtFile } = require('../utils/parser');
const pool = require('../db');

const router = express.Router();

function parseModelJson(value) {
  let text = String(value || '').replace(/^\uFEFF/, '').trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) text = fenced[1].trim();

  // Gemini иногда добавляет пояснение до/после JSON, даже когда включён
  // responseMimeType=application/json.
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    text = text.slice(firstBrace, lastBrace + 1);
  }

  return JSON.parse(text);
}

const upload = multer({
  dest: 'uploads/',
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1,
  },
});

function uploadSingleFile(req, res, next) {
  upload.single('file')(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'Файл слишком большой. Максимальный размер — 5 МБ.' });
    }
    return res.status(400).json({ error: err.message || 'Не удалось загрузить файл' });
  });
}

const jwt = require('jsonwebtoken');
const JWT_SECRET = process.env.JWT_SECRET;


function authMiddleware(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Нет токена' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    if (req.user.onboardingComplete === false) {
      return res.status(403).json({ error: 'Сначала заверши настройку профиля' });
    }
    next();
  }
  catch { res.status(401).json({ error: 'Недействительный токен' }); }
}

function adminOnly(req, res, next) {
  if (!['admin', 'superadmin'].includes(req.user.role)) return res.status(403).json({ error: 'Нет доступа' });
  next();
}


// Список факультетов
router.get('/faculties', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM faculties ORDER BY id');
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Загрузка файла
router.post('/upload', authMiddleware, adminOnly, uploadSingleFile, async (req, res) => {
    let client;
    let uploadedPath;
    try {
    if (!req.file) return res.status(400).json({ error: 'Файл не выбран' });

    uploadedPath = req.file.path;
    const buffer = fs.readFileSync(uploadedPath);
    const content = decodeTxt(buffer);
    const parsed = parseTxtFile(content);
    const validMcq = [];
    const validOpen = [];
    let skipped = 0;

    for (const question of parsed.mcq) {
      const hasText = typeof question?.question === 'string' && question.question.trim();
      const answers = Array.isArray(question?.answers) ? question.answers : [];
      const validAnswers = answers.every((answer) =>
        answer && typeof answer.text === 'string' && answer.text.trim()
      );
      const hasCorrectAnswer = answers.some((answer) => answer?.correct === true);

      if (!hasText || answers.length < 2 || !validAnswers || !hasCorrectAnswer) {
        skipped += 1;
        continue;
      }

      validMcq.push({
        question: question.question.trim(),
        answers: answers.map((answer) => ({
          text: answer.text.trim(),
          correct: Boolean(answer.correct),
        })),
      });
    }

    for (const question of parsed.open) {
      if (!question || typeof question.question !== 'string' || !question.question.trim()) {
        skipped += 1;
        continue;
      }
      validOpen.push({ question: question.question.trim() });
    }

    if (!validMcq.length && !validOpen.length) {
      return res.status(400).json({ error: 'В файле не найдено ни одного вопроса' });
    }

    const subjectName = Buffer.from(req.file.originalname, 'latin1')
      .toString('utf8').replace('.txt', '');

    const { faculty_id, course, language } = req.body;

    client = await pool.connect();
    await client.query('BEGIN');

    const subjectResult = await client.query(
      'INSERT INTO subjects (name, faculty_id, course, language) VALUES ($1, $2, $3, $4) RETURNING id',
      [subjectName, faculty_id || null, course || 1, language || 'ru']
    );

    const subjectId = subjectResult.rows[0].id;

    for (const q of validMcq) {
      const qResult = await client.query(
        'INSERT INTO questions (subject_id, type, question) VALUES ($1, $2, $3) RETURNING id',
        [subjectId, 'mcq', q.question]
      );
      const questionId = qResult.rows[0].id;
      for (const ans of q.answers) {
        await client.query(
          'INSERT INTO answers (question_id, text, is_correct) VALUES ($1, $2, $3)',
          [questionId, ans.text, ans.correct]
        );
      }
    }

    for (const q of validOpen) {
      await client.query(
        'INSERT INTO questions (subject_id, type, question) VALUES ($1, $2, $3)',
        [subjectId, 'open', q.question]
      );
    }

    await client.query('COMMIT');
    res.json({ mcq: validMcq.length, open: validOpen.length, skipped, subject: subjectName });
  } catch (err) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) {
        console.error('Не удалось откатить импорт:', rollbackError);
      }
    }
    console.error(err);
    res.status(500).json({ error: err.message });
  } finally {
    if (client) client.release();
    if (uploadedPath) {
      try { fs.unlinkSync(uploadedPath); } catch (unlinkError) {
        console.error('Не удалось удалить временный файл:', unlinkError);
      }
    }
  }
});

// Список предметов с фильтрацией
router.get('/subjects', authMiddleware, async (req, res) => {
  try {
    const { faculty_id, course, language, mode } = req.query;
    const userResult = await pool.query(
      'SELECT faculty_id, course, language, can_view_all_subjects FROM users WHERE id = $1',
      [req.user.id]
    );
    const profile = userResult.rows[0];
    const canViewAll = ['admin', 'superadmin'].includes(req.user.role) ||
      Boolean(profile?.can_view_all_subjects);

    if (mode === 'all' && !canViewAll) {
      return res.status(403).json({ error: 'Доступ ко всем предметам не выдан' });
    }

    // По умолчанию — и для студента, и для админа/суперадмина, если явно не запрошен
    // просмотр всех предметов (mode=all), показываем только предметы, соответствующие
    // собственному факультету/курсу пользователя. Язык не сужаем автоматически —
    // студент сам выбирает язык на странице (три ряда), поэтому здесь он остаётся
    // фильтром по явному запросу, а не жёстким ограничением.
    let effectiveFacultyId = faculty_id;
    let effectiveCourse = course;
    let effectiveLanguage = language;

    if (mode !== 'all') {
      if (profile) {
        effectiveFacultyId = profile.faculty_id || faculty_id;
        effectiveCourse = profile.course || course;
        effectiveLanguage = profile.language || language;
      }
    }

    let query = `
      SELECT s.id, s.name, s.course, s.language,
        f.name as faculty_name,
        COUNT(CASE WHEN q.type = 'mcq' THEN 1 END) as mcq_count,
        COUNT(CASE WHEN q.type = 'open' THEN 1 END) as open_count,
        COUNT(CASE WHEN q.type = 'mcq' AND q.topic_id IS NOT NULL THEN 1 END) as topic_count
      FROM subjects s
      LEFT JOIN faculties f ON f.id = s.faculty_id
      LEFT JOIN questions q ON q.subject_id = s.id
      WHERE 1=1
    `;
    const params = [];

    if (effectiveFacultyId) { params.push(effectiveFacultyId); query += ` AND s.faculty_id = $${params.length}`; }
    if (effectiveCourse) { params.push(effectiveCourse); query += ` AND s.course = $${params.length}`; }
    if (effectiveLanguage) { params.push(effectiveLanguage); query += ` AND s.language = $${params.length}`; }

    query += ' GROUP BY s.id, s.name, s.course, s.language, f.name ORDER BY s.created_at DESC';

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Удалить предмет
router.delete('/subjects/:id', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query('DELETE FROM question_stats WHERE question_id IN (SELECT id FROM questions WHERE subject_id = $1)', [id]);
    await pool.query('DELETE FROM results WHERE subject_id = $1', [id]);
    await pool.query('DELETE FROM answers WHERE question_id IN (SELECT id FROM questions WHERE subject_id = $1)', [id]);
    await pool.query('DELETE FROM questions WHERE subject_id = $1', [id]);
    await pool.query('DELETE FROM subjects WHERE id = $1', [id]);
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// Вопросы по предмету
router.get('/questions', async (req, res) => {
  try {
    const { subject_id } = req.query;
    let query = `
      SELECT q.id, q.question, q.type, q.topic_id, a.text, a.is_correct
      FROM questions q
      LEFT JOIN answers a ON a.question_id = q.id
    `;
    const params = [];
    if (subject_id) { query += ' WHERE q.subject_id = $1'; params.push(subject_id); }
    query += ' ORDER BY q.id, a.id';

    const result = await pool.query(query, params);
    const mcqMap = new Map();
    const openList = [];

    for (const row of result.rows) {
      if (row.type === 'mcq') {
        if (!mcqMap.has(row.id)) mcqMap.set(row.id, { id: row.id, question: row.question, topic_id: row.topic_id, answers: [] });
        if (row.text) mcqMap.get(row.id).answers.push({ text: row.text, correct: row.is_correct });
      } else if (row.type === 'open') {
        if (!openList.some(o => o.question === row.question)) openList.push({ question: row.question });
      }
    }

    res.json({ mcq: [...mcqMap.values()], open: openList });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Получить метаданные одного предмета (для редактора)
router.get('/subjects/:id', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT s.id, s.name, s.course, s.language, s.faculty_id, f.name as faculty_name
      FROM subjects s
      LEFT JOIN faculties f ON f.id = s.faculty_id
      WHERE s.id = $1`, [req.params.id]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'Предмет не найден' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Обновить метаданные предмета (название, курс, факультет, язык)
router.put('/subjects/:id', authMiddleware, adminOnly, async (req, res) => {
    try {
    const { name, course, faculty_id, language } = req.body;
    if (!name || !name.trim()) return res.status(400).json({ error: 'Название не может быть пустым' });

    await pool.query(
      'UPDATE subjects SET name = $1, course = $2, faculty_id = $3, language = $4 WHERE id = $5',
      [name.trim(), course || 1, faculty_id || null, language || 'ru', req.params.id]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Все MCQ-вопросы предмета вместе с ID вариантов (для редактора)
router.get('/subjects/:id/edit-questions', authMiddleware, adminOnly, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT q.id as question_id, q.question,
        a.id as answer_id, a.text, a.is_correct
      FROM questions q
      LEFT JOIN answers a ON a.question_id = q.id
      WHERE q.subject_id = $1 AND q.type = 'mcq'
      ORDER BY q.id, a.id
    `, [req.params.id]);

    const map = new Map();
    for (const row of result.rows) {
      if (!map.has(row.question_id)) map.set(row.question_id, { id: row.question_id, question: row.question, answers: [] });
      if (row.answer_id) map.get(row.question_id).answers.push({ id: row.answer_id, text: row.text, correct: row.is_correct });
    }
    res.json([...map.values()]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Добавить новый вопрос с вариантами
router.post('/subjects/:id/questions', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { question, answers } = req.body;
    if (!question || !question.trim()) return res.status(400).json({ error: 'Текст вопроса не может быть пустым' });
    if (!answers || answers.length < 2) return res.status(400).json({ error: 'Нужно минимум 2 варианта ответа' });
    if (!answers.some(a => a.correct)) return res.status(400).json({ error: 'Отметь хотя бы один правильный вариант' });

    const qResult = await pool.query(
      'INSERT INTO questions (subject_id, type, question) VALUES ($1, $2, $3) RETURNING id',
      [req.params.id, 'mcq', question.trim()]
    );
    const questionId = qResult.rows[0].id;

    for (const a of answers) {
      await pool.query(
        'INSERT INTO answers (question_id, text, is_correct) VALUES ($1, $2, $3)',
        [questionId, a.text.trim(), !!a.correct]
      );
    }

    res.json({ success: true, question_id: questionId });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Обновить вопрос целиком: текст + полный набор вариантов (старые варианты удаляются, новые вставляются заново)
router.put('/questions/:id', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { question, answers } = req.body;
    if (!question || !question.trim()) return res.status(400).json({ error: 'Текст вопроса не может быть пустым' });
    if (!answers || answers.length < 2) return res.status(400).json({ error: 'Нужно минимум 2 варианта ответа' });
    if (!answers.some(a => a.correct)) return res.status(400).json({ error: 'Отметь хотя бы один правильный вариант' });

    await pool.query('UPDATE questions SET question = $1 WHERE id = $2', [question.trim(), req.params.id]);
    await pool.query('DELETE FROM answers WHERE question_id = $1', [req.params.id]);

    for (const a of answers) {
      await pool.query(
        'INSERT INTO answers (question_id, text, is_correct) VALUES ($1, $2, $3)',
        [req.params.id, a.text.trim(), !!a.correct]
      );
    }

    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Удалить вопрос целиком (и его варианты, и связанную статистику/историю ответов)
router.delete('/questions/:id', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query('DELETE FROM question_stats WHERE question_id = $1', [id]);
    await pool.query('DELETE FROM answers WHERE question_id = $1', [id]);
    await pool.query('DELETE FROM questions WHERE id = $1', [id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Темы конкретного предмета — для вкладки "Темы" в редакторе
router.get('/subjects/:id/topics', authMiddleware, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT t.id, t.name, COUNT(q.id) as question_count
      FROM topics t
      LEFT JOIN questions q ON q.topic_id = t.id
      WHERE t.subject_id = $1
      GROUP BY t.id, t.name
      ORDER BY t.created_at ASC
    `, [req.params.id]);
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/subjects/:id/topics', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { name } = req.body;
    if (!name || !name.trim()) return res.status(400).json({ error: 'Название темы не может быть пустым' });
    const result = await pool.query(
      'INSERT INTO topics (subject_id, name) VALUES ($1, $2) RETURNING *',
      [req.params.id, name.trim()]
    );
    res.json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.delete('/topics/:id', authMiddleware, adminOnly, async (req, res) => {
  try {
    await pool.query('DELETE FROM topics WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Вопросы предмета вместе с их текущей темой (или null) — для сборки тем в редакторе
router.get('/subjects/:id/questions-with-topics', authMiddleware, adminOnly, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT q.id, q.question, q.topic_id
      FROM questions q
      WHERE q.subject_id = $1 AND q.type = 'mcq'
      ORDER BY q.id ASC
    `, [req.params.id]);
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});


// Назначить/снять тему сразу для нескольких вопросов одним запросом.
// Путь намеренно НЕ вложен под /questions/ — там уже есть PUT /questions/:id
// (правка текста вопроса), и Express сопоставлял этот запрос туда же,
// приняв "assign-topic" за значение :id, отчего сохранение тихо проваливалось.
router.put('/question-topic', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { question_ids, topic_id } = req.body;
    if (!Array.isArray(question_ids) || question_ids.length === 0) {
      return res.status(400).json({ error: 'Нужен хотя бы один вопрос' });
    }
    await pool.query(
      'UPDATE questions SET topic_id = $1 WHERE id = ANY($2::int[])',
      [topic_id || null, question_ids]
    );
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ============================================
// ИИ-тематизация (Gemini API)
// ============================================
router.post('/subjects/:id/ai-topicize', authMiddleware, adminOnly, async (req, res) => {
  try {
    const subjectId = req.params.id;

    // Проверяем, есть ли ключ Gemini
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(400).json({ error: 'GEMINI_API_KEY не настроен. Добавь его в .env' });
    }

    // Получаем вопросы предмета (только без темы, если есть уже темы)
    const questionsResult = await pool.query(`
      SELECT q.id, q.question FROM questions q
      WHERE q.subject_id = $1 AND q.type = 'mcq' AND q.topic_id IS NULL
      ORDER BY q.id ASC
    `, [subjectId]);

    if (questionsResult.rows.length === 0) {
      return res.json({ topicized: false, message: 'Все вопросы уже имеют темы', all_done: true });
    }

    const questions = questionsResult.rows;

    // Формируем промпт
    const numberedQuestions = questions.map((q, i) => `${i + 1}. ${q.question}`).join('\n');
    const prompt = `Ты — ассистент преподавателя. Ниже список вопросов из учебного предмета.
Сначала найди явные дубли и вопросы с одинаковым смыслом. Не объединяй просто похожие вопросы, если они проверяют разные факты.
Затем раздели вопросы на логические темы (5–15 тем). Названия тем должны быть на том же языке, что и вопросы.

Верни ТОЛЬКО JSON (без пояснений, без \`\`\`, без markdown):
{"duplicates":[{"question_numbers":[12,45],"kind":"same_question_different_answers","confidence":"high","reason":"Одинаковый вопрос, но варианты ответов отличаются"}],"topics":[{"name":"Название темы","question_numbers":[1,4,7,...]},...]}

Вопросы:
${numberedQuestions}`;

    // Отправляем запрос к Gemini
    const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash';
    const geminiRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 16384,
          responseMimeType: 'application/json'
        }
      })
    });

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      console.error('Gemini error:', errText);
      return res.status(502).json({ error: 'Ошибка Gemini API: ' + geminiRes.status });
    }

    const geminiData = await geminiRes.json();
    const aiText = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text || '';

    // Парсим JSON из ответа
    let parsed;
    try {
      parsed = parseModelJson(aiText);
    } catch (e) {
      console.error('Failed to parse Gemini response:', aiText);
      return res.status(502).json({ error: 'Gemini вернул некорректный JSON', raw: aiText.slice(0, 500) });
    }

    if (!parsed.topics || !Array.isArray(parsed.topics) || parsed.topics.length === 0) {
      return res.status(502).json({ error: 'Gemini не смог выделить темы' });
    }

    // Возвращаем предложенные дубли и темы для предпросмотра.
    const duplicates = (Array.isArray(parsed.duplicates) ? parsed.duplicates : [])
      .map(d => {
        const numbers = [...new Set((d.question_numbers || []).map(Number))]
          .filter(n => Number.isInteger(n) && n >= 1 && n <= questions.length);
        if (numbers.length < 2) return null;
        return {
          question_numbers: numbers,
          question_ids: numbers.map(n => questions[n - 1].id),
          questions: numbers.map(n => ({ number: n, text: questions[n - 1].question })),
          kind: ['exact', 'reordered_answers', 'same_question_different_answers', 'similar_not_duplicate'].includes(d.kind)
            ? d.kind : 'similar_not_duplicate',
          confidence: ['high', 'medium', 'low'].includes(d.confidence) ? d.confidence : 'medium',
          reason: String(d.reason || 'Похожие формулировки')
        };
      })
      .filter(Boolean);

    const topics = parsed.topics.map(t => ({
      name: t.name,
      question_ids: (t.question_numbers || []).map(n => questions[n - 1]?.id).filter(Boolean),
      question_numbers: t.question_numbers || []
    }));

    res.json({ topicized: true, duplicates, topics, subject_id: subjectId });
  } catch (err) {
    console.error('AI topicize error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Удалить только те дубли, которые администратор явно подтвердил.
router.post('/subjects/:id/ai-duplicates-apply', authMiddleware, adminOnly, async (req, res) => {
  const client = await pool.connect();
  try {
    const subjectId = req.params.id;
    const questionIds = [...new Set((req.body.question_ids || []).map(Number))]
      .filter(Number.isInteger);
    if (!questionIds.length) return res.json({ success: true, deleted: 0 });

    await client.query('BEGIN');
    const valid = await client.query(
      'SELECT id FROM questions WHERE subject_id = $1 AND id = ANY($2::int[])',
      [subjectId, questionIds]
    );
    const ids = valid.rows.map(row => row.id);
    if (!ids.length) {
      await client.query('COMMIT');
      return res.json({ success: true, deleted: 0 });
    }

    await client.query('DELETE FROM question_attempts WHERE question_id = ANY($1::int[])', [ids]);
    await client.query('DELETE FROM question_stats WHERE question_id = ANY($1::int[])', [ids]);
    await client.query('DELETE FROM answers WHERE question_id = ANY($1::int[])', [ids]);
    await client.query('DELETE FROM questions WHERE subject_id = $1 AND id = ANY($2::int[])', [subjectId, ids]);
    await client.query('COMMIT');
    res.json({ success: true, deleted: ids.length });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('AI duplicate apply error:', err);
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

// Сохранить темы после предпросмотра
router.post('/subjects/:id/ai-topicize-apply', authMiddleware, adminOnly, async (req, res) => {
  try {
    const subjectId = req.params.id;
    const { topics } = req.body; // [{name, question_ids}]

    if (!topics || !Array.isArray(topics) || topics.length === 0) {
      return res.status(400).json({ error: 'Нет тем для сохранения' });
    }

    for (const t of topics) {
      if (!t.name || !t.name.trim()) continue;
      if (!t.question_ids || t.question_ids.length === 0) continue;

      // Создаём тему
      const topicResult = await pool.query(
        'INSERT INTO topics (subject_id, name) VALUES ($1, $2) RETURNING id',
        [subjectId, t.name.trim()]
      );
      const topicId = topicResult.rows[0].id;

      // Назначаем вопросы теме
      await pool.query(
        'UPDATE questions SET topic_id = $1 WHERE subject_id = $2 AND topic_id IS NULL AND id = ANY($3::int[])',
        [topicId, subjectId, t.question_ids]
      );
    }

    res.json({ success: true });
  } catch (err) {
    console.error('AI topicize apply error:', err);
    res.status(500).json({ error: err.message });
  }
});

async function getCheatsheetSource(subjectId) {
  const result = await pool.query(`
    SELECT t.id AS topic_id, t.name AS topic_name, q.id AS question_id,
      q.question, a.text AS answer_text, a.is_correct
    FROM topics t
    LEFT JOIN questions q ON q.topic_id = t.id AND q.subject_id = $1
    LEFT JOIN answers a ON a.question_id = q.id
    WHERE t.subject_id = $1
    ORDER BY t.id, q.id, a.id
  `, [subjectId]);
  const fingerprint = crypto.createHash('sha256')
    .update(JSON.stringify(result.rows))
    .digest('hex');
  return { fingerprint, rows: result.rows };
}

// Получить сохранённую шпаргалку без нового запроса к Gemini.
router.get('/subjects/:id/ai-cheatsheets', authMiddleware, adminOnly, async (req, res) => {
  try {
    const subjectId = req.params.id;
    const saved = await pool.query(`
      SELECT c.content, c.source_fingerprint, c.created_at, c.updated_at,
        u.name AS generated_by_name
      FROM ai_cheatsheets c
      LEFT JOIN users u ON u.id = c.generated_by
      WHERE c.subject_id = $1
    `, [subjectId]);
    if (!saved.rows.length) return res.json({ exists: false });
    const source = await getCheatsheetSource(subjectId);
    const row = saved.rows[0];
    res.json({
      exists: true,
      stale: row.source_fingerprint !== source.fingerprint,
      sheets: row.content.sheets || [],
      generated_at: row.updated_at || row.created_at,
      generated_by_name: row.generated_by_name || 'Администратор'
    });
  } catch (err) {
    console.error('AI cheatsheet get error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Сгенерировать учебные шпаргалки по уже созданным темам.
router.post('/subjects/:id/ai-cheatsheets', authMiddleware, adminOnly, async (req, res) => {
  try {
    const subjectId = req.params.id;
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return res.status(400).json({ error: 'GEMINI_API_KEY не настроен' });

    const topicResult = await pool.query(
      'SELECT id, name FROM topics WHERE subject_id = $1 ORDER BY id',
      [subjectId]
    );
    if (!topicResult.rows.length) {
      return res.status(400).json({ error: 'Сначала тематизируй вопросы этой книги' });
    }

    const questionResult = await pool.query(`
      SELECT q.id, q.question, q.topic_id,
        COALESCE(json_agg(json_build_object('text', a.text, 'correct', a.is_correct)
          ORDER BY a.id) FILTER (WHERE a.id IS NOT NULL), '[]') AS answers
      FROM questions q
      LEFT JOIN answers a ON a.question_id = q.id
      WHERE q.subject_id = $1 AND q.type = 'mcq' AND q.topic_id IS NOT NULL
      GROUP BY q.id
      ORDER BY q.topic_id, q.id
    `, [subjectId]);

    const topicBlocks = topicResult.rows.map(topic => {
      const questions = questionResult.rows
        .filter(q => q.topic_id === topic.id)
        .map((q, i) => `${i + 1}. ${q.question}\nВарианты: ${q.answers.map(a => `${a.correct ? '[верно] ' : ''}${a.text}`).join(' | ')}`)
        .join('\n');
      return `ТЕМА ${topic.id}: ${topic.name}\n${questions}`;
    }).join('\n\n');

    const prompt = `Ты — медицинский преподаватель. Создай компактные, точные шпаргалки по темам тестовой книги.
Не выдумывай факты вне вопросов. Язык каждой шпаргалки должен совпадать с языком вопросов.
Для каждой темы верни:
- summary: краткое объяснение;
- key_points: 3–7 главных фактов;
- connections: связи между вопросами и понятиями;
- sequence: последовательность или алгоритм, если он есть;
- traps: типичные экзаменационные ловушки.

Верни только JSON:
{"sheets":[{"topic_id":1,"title":"...","summary":"...","key_points":["..."],"connections":["..."],"sequence":["..."],"traps":["..."]}]}

${topicBlocks}`;

    const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash';
    const geminiRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.25,
          maxOutputTokens: 16384,
          responseMimeType: 'application/json'
        }
      })
    });
    if (!geminiRes.ok) return res.status(502).json({ error: 'Ошибка Gemini API: ' + geminiRes.status });

    const data = await geminiRes.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    let parsed;
    try { parsed = parseModelJson(text); }
    catch { return res.status(502).json({ error: 'Gemini вернул некорректный JSON' }); }
    if (!Array.isArray(parsed.sheets)) return res.status(502).json({ error: 'Gemini не вернул шпаргалки' });

    const source = await getCheatsheetSource(subjectId);
    res.json({ subject_id: subjectId, sheets: parsed.sheets, source_fingerprint: source.fingerprint });
  } catch (err) {
    console.error('AI cheatsheets error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Сохранить подтверждённую администратором версию шпаргалок.
router.post('/subjects/:id/ai-cheatsheets-save', authMiddleware, adminOnly, async (req, res) => {
  try {
    const subjectId = req.params.id;
    const sheets = Array.isArray(req.body.sheets) ? req.body.sheets : [];
    if (!sheets.length) return res.status(400).json({ error: 'Нет шпаргалок для сохранения' });
    const source = await getCheatsheetSource(subjectId);
    await pool.query(`
      INSERT INTO ai_cheatsheets (subject_id, content, source_fingerprint, generated_by)
      VALUES ($1, $2::jsonb, $3, $4)
      ON CONFLICT (subject_id) DO UPDATE SET
        content = EXCLUDED.content,
        source_fingerprint = EXCLUDED.source_fingerprint,
        generated_by = EXCLUDED.generated_by,
        updated_at = NOW()
    `, [subjectId, JSON.stringify({ sheets }), source.fingerprint, req.user.id]);
    res.json({ success: true, saved_at: new Date().toISOString() });
  } catch (err) {
    console.error('AI cheatsheet save error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
