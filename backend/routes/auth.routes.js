const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../../database/db');
const { logAudit } = require('../middleware/auth');

const router = express.Router();

const ROLE_HOME = {
  MACRA: '/macra/dashboard.html',
  COMPANY: '/company/dashboard.html',
  FIELD_AGENT: '/agent/capture.html',
  CONSUMER: '/consumer/dashboard.html'
};

router.post('/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password required' });
  }

  const user = db.prepare('SELECT * FROM app_users WHERE email = ? AND active = 1')
    .get(String(email).trim().toLowerCase());

  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }

  req.session.user = {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    operator_id: user.operator_id,
    branch_id: user.branch_id,
    contact_id: user.contact_id
  };

  logAudit(req, 'LOGIN', 'app_users', user.id);

  res.json({
    user: req.session.user,
    redirect: ROLE_HOME[user.role] || '/index.html'
  });
});

router.post('/logout', (req, res) => {
  logAudit(req, 'LOGOUT', 'app_users', req.session?.user?.id);
  req.session = null;
  res.json({ ok: true });
});

router.get('/me', (req, res) => {
  res.json({ user: req.session?.user || null });
});

module.exports = router;
