require('dotenv').config();
const express = require('express');
const path = require('path');
const cookieSession = require('cookie-session');
const db = require('./database/db');
const authRoutes = require('./backend/routes/auth.routes');
const publicRoutes = require('./backend/routes/public.routes');
const macraRoutes = require('./backend/routes/macra.routes');
const companyRoutes = require('./backend/routes/company.routes');
const consumerRoutes = require('./backend/routes/consumer.routes');
const aiRoutes = require('./backend/routes/ai.routes');
const captureRoutes = require('./backend/routes/capture.routes');
const integrationRoutes = require('./backend/routes/integration.routes');
const rulesRoutes = require('./backend/routes/rules.routes');

const app = express();
const PORT = process.env.PORT || 3000;

app.set('trust proxy', 1);

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

app.use(cookieSession({
  name: 'dpcris_sess',
  keys: [process.env.SESSION_SECRET || 'dev-secret-change-me-32-chars'],
  maxAge: 7 * 24 * 60 * 60 * 1000,
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.COOKIE_SECURE === 'true',
  proxy: true
}));

app.use((req, res, next) => {
  if (!req.path.endsWith('.html')) return next();
  const p = req.path;
  const role = req.session?.user?.role;
  let required = null;

  if (p.startsWith('/macra/')) required = 'MACRA';
  else if (p.startsWith('/company/')) required = 'COMPANY';
  else if (p.startsWith('/consumer/')) required = 'CONSUMER';
  else if (p.startsWith('/agent/')) required = 'FIELD_AGENT';

  if (required && role !== required) {
    if (!role) return res.redirect('/login.html');
    const home = {
      MACRA: '/macra/dashboard.html',
      COMPANY: '/company/dashboard.html',
      FIELD_AGENT: '/agent/capture.html',
      CONSUMER: '/consumer/dashboard.html'
    };
    return res.redirect(home[role] || '/login.html');
  }
  next();
});

app.use('/api/auth', authRoutes);
app.use('/api/public', publicRoutes);
app.use('/api/macra', macraRoutes);
app.use('/api/company', companyRoutes);
app.use('/api/consumer', consumerRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/capture', captureRoutes);
app.use('/api/integration', integrationRoutes);
app.use('/api/rules', rulesRoutes);

app.get('/api/health', (req, res) => {
  let tables = [];
  try {
    tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(r => r.name);
  } catch {}
  res.json({
    ok: true,
    tables: tables.length,
    users: (() => {
      try {
        return db.prepare('SELECT COUNT(*) c FROM app_users').get().c;
      } catch {
        return 0;
      }
    })()
  });
});

app.use(express.static(path.join(__dirname, 'public')));
app.use('/capture-app', express.static(path.join(__dirname, 'capture-app')));

function hasTable(name) {
  try {
    return !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name);
  } catch {
    return false;
  }
}

function initData() {
  try {
    if (!hasTable('Operators')) {
      console.log('Importing Excel dummy data...');
      require('./database/import_excel').importExcel();
    }
  } catch (e) {
    console.error('Excel import error:', e.message);
  }

  try {
    const count = db.prepare('SELECT COUNT(*) c FROM app_users').get().c;
    if (!count) {
      console.log('Seeding demo users...');
      require('./database/seed_users').seedUsers();
    }
  } catch (e) {
    console.error('Seed check error:', e.message);
  }
}

initData();

app.listen(PORT, () => {
  console.log(`DPCRIS running on port ${PORT}`);
});
