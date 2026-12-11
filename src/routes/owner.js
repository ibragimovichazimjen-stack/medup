const express = require('express');
const pool = require('../config/database');
const { authMiddleware, ownerOnly } = require('../middleware/auth');

const router = express.Router();
// Жёсткая проверка id=1 — не роль, а конкретный человек, независимо от того,
// сколько ещё superadmin появится в системе в будущем.
router.get('/budget', authMiddleware, ownerOnly, async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM budget_entries ORDER BY entry_date DESC, id DESC');
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/budget/summary', authMiddleware, ownerOnly, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        COALESCE(SUM(CASE WHEN entry_type = 'income' THEN amount ELSE 0 END), 0) as total_income,
        COALESCE(SUM(CASE WHEN entry_type = 'expense' THEN amount ELSE 0 END), 0) as total_expense
      FROM budget_entries
    `);
    const row = result.rows[0];
    const income = parseFloat(row.total_income);
    const expense = parseFloat(row.total_expense);
    res.json({ income, expense, balance: income - expense });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/budget', authMiddleware, ownerOnly, async (req, res) => {
  try {
    const { description, amount, category, entry_type, entry_date } = req.body;
    if (!description || !description.trim()) return res.status(400).json({ error: 'Нужно описание' });
    if (!amount || isNaN(parseFloat(amount))) return res.status(400).json({ error: 'Некорректная сумма' });
    if (!['income', 'expense'].includes(entry_type)) return res.status(400).json({ error: 'Некорректный тип' });

    const result = await pool.query(
      'INSERT INTO budget_entries (description, amount, category, entry_type, entry_date, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
      [description.trim(), parseFloat(amount), category || 'Прочее', entry_type, entry_date || new Date().toISOString().slice(0, 10), req.user.id]
    );
    res.json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.delete('/budget/:id', authMiddleware, ownerOnly, async (req, res) => {
  try {
    await pool.query('DELETE FROM budget_entries WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
