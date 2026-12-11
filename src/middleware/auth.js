'use strict';
const jwt = require('jsonwebtoken');
const { jwtSecret } = require('../config/env');

function verify(req, res, next, { requireOnboarded }) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Нет токена' });
  try {
    req.user = jwt.verify(token, jwtSecret);
  } catch {
    return res.status(401).json({ error: 'Недействительный токен' });
  }
  if (requireOnboarded && req.user.onboardingComplete === false) {
    return res.status(403).json({ error: 'Сначала заверши настройку профиля' });
  }
  next();
}

// onboarding tugagan bo'lishi shart
const authMiddleware = (req, res, next) => verify(req, res, next, { requireOnboarded: true });
// onboarding tugamagan foydalanuvchi ham o'tadi (/auth/complete-profile, /auth/me)
const authAnyStage = (req, res, next) => verify(req, res, next, { requireOnboarded: false });

const adminOnly = (req, res, next) => {
  if (!['admin', 'superadmin'].includes(req.user.role)) return res.status(403).json({ error: 'Нет доступа' });
  next();
};
const superadminOnly = (req, res, next) => {
  if (req.user.role !== 'superadmin') return res.status(403).json({ error: 'Нет доступа' });
  next();
};
// id=1 — platforma egasi
const ownerOnly = (req, res, next) => {
  if (req.user.id !== 1) return res.status(403).json({ error: 'Нет доступа' });
  next();
};

module.exports = { authMiddleware, authAnyStage, adminOnly, superadminOnly, ownerOnly };
