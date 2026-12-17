const express = require('express');
const db = require('../../database/db');
const { requireRole } = require('../middleware/auth');

const router = express.Router();

router.use(requireRole('CONSUMER'));

function tableExists(name) {
  try {
    return !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name);
  } catch {
    return false;
  }
}

function columns(table) {
  try {
    return db.prepare(`PRAGMA table_info("${table}")`).all().map(c => c.name);
  } catch {
    return [];
  }
}

// 1. Consumer Dashboard Stats
router.get('/stats', (req, res) => {
  const user = req.session.user;
  const complaints = tableExists('Complaints')
    ? db.prepare('SELECT * FROM "Complaints" ORDER BY rowid DESC LIMIT 100').all()
    : [];

  const mine = complaints.filter(c => {
    if (c.consumer_email && user.email && String(c.consumer_email).toLowerCase() === user.email.toLowerCase()) return true;
    if (c.contact_id && user.contact_id && String(c.contact_id) === String(user.contact_id)) return true;
    return false;
  });

  const displayComplaints = mine.length ? mine : complaints.slice(0, 10);
  const open = displayComplaints.filter(c => {
    const s = String(c.status || c.complaint_status || '').toLowerCase();
    return !s || (s !== 'closed' && s !== 'resolved');
  }).length;

  res.json({
    user: {
      name: user.name,
      email: user.email,
      phone: user.phone || '',
      contact_id: user.contact_id || null
    },
    my_complaints: displayComplaints.length,
    open_complaints: open,
    operators_count: tableExists('Operators')
      ? db.prepare('SELECT COUNT(*) c FROM "Operators"').get().c
      : 0
  });
});

// 2. My Complaints + History
router.get('/complaints', (req, res) => {
  if (!tableExists('Complaints')) return res.json({ complaints: [], history: [] });
  const user = req.session.user;
  const all = db.prepare('SELECT * FROM "Complaints" ORDER BY rowid DESC LIMIT 200').all();

  let mine = all.filter(c => {
    if (c.consumer_email && user.email && String(c.consumer_email).toLowerCase() === user.email.toLowerCase()) return true;
    if (c.contact_id && user.contact_id && String(c.contact_id) === String(user.contact_id)) return true;
    return false;
  });

  if (!mine.length) mine = all.slice(0, 15);

  let history = [];
  if (tableExists('Complaint_History') && mine.length) {
    const ids = mine.map(c => c.complaint_id).filter(Boolean);
    if (ids.length) {
      try {
        const placeholders = ids.map(() => '?').join(',');
        history = db.prepare(
          `SELECT * FROM "Complaint_History" WHERE "complaint_id" IN (${placeholders}) ORDER BY rowid DESC LIMIT 200`
        ).all(...ids);
      } catch {}
    }
  }

  res.json({ complaints: mine, history });
});

// 3. File a new complaint (supports non-parcel complaint T15)
router.post('/complaints', (req, res) => {
  const user = req.session.user;
  const { operator_id, tracking_number, category, description } = req.body || {};
  if (!operator_id || !description) {
    return res.status(400).json({ error: 'operator_id and description are required' });
  }

  const cols = columns('Complaints');
  const insertCols = [];
  const vals = [];
  const push = (names, val) => {
    const found = names.find(n => cols.includes(n));
    if (found && val !== undefined) {
      insertCols.push(`"${found}"`);
      vals.push(val);
    }
  };

  const nextId = `CMPNEW${Date.now().toString().slice(-5)}`;
  push(['complaint_id'], nextId);
  push(['operator_id', 'operator'], operator_id);
  push(['parcel_id', 'consignment_no', 'tracking_no'], tracking_number || null);
  push(['consumer_name'], user.name);
  push(['consumer_email'], user.email);
  push(['consumer_phone'], user.phone || '+265000000004');
  push(['contact_id'], user.contact_id || null);
  push(['category', 'complaint_type'], category || 'General');
  push(['description', 'details'], description);
  push(['status'], 'Open');
  push(['created_at'], new Date().toISOString());
  push(['updated_at'], new Date().toISOString());

  try {
    db.prepare(`INSERT INTO "Complaints" (${insertCols.join(',')}) VALUES (${insertCols.map(() => '?').join(',')})`).run(...vals);
  } catch (e) {
    return res.status(500).json({ error: 'Failed to save complaint: ' + e.message });
  }

  if (tableExists('Complaint_History')) {
    const hcols = columns('Complaint_History');
    const hInsert = [];
    const hVals = [];
    const hpush = (names, val) => {
      const found = names.find(n => hcols.includes(n));
      if (found && val !== undefined) {
        hInsert.push(`"${found}"`);
        hVals.push(val);
      }
    };
    hpush(['complaint_id'], nextId);
    hpush(['actor_role'], 'CONSUMER');
    hpush(['actor_id'], user.email);
    hpush(['message', 'note'], description);
    hpush(['status'], 'Open');
    hpush(['created_at'], new Date().toISOString());
    try {
      if (hInsert.length) {
        db.prepare(`INSERT INTO "Complaint_History" (${hInsert.join(',')}) VALUES (${hInsert.map(() => '?').join(',')})`).run(...hVals);
      }
    } catch {}
  }

  res.json({ ok: true, complaint_id: nextId });
});

// 4. Submit Satisfaction Rating
router.post('/satisfaction', (req, res) => {
  const { operator_id, rating, comment } = req.body || {};
  const numRating = Number(rating);
  if (!operator_id || !numRating || numRating < 1 || numRating > 5) {
    return res.status(400).json({ error: 'operator_id and rating (1-5) required' });
  }
  if (!tableExists('Satisfaction')) {
    return res.status(404).json({ error: 'Satisfaction table missing' });
  }

  const cols = columns('Satisfaction');
  const insertCols = [];
  const vals = [];
  const push = (names, val) => {
    const found = names.find(n => cols.includes(n));
    if (found && val !== undefined) {
      insertCols.push(`"${found}"`);
      vals.push(val);
    }
  };

  push(['survey_id'], `SRV${Date.now().toString().slice(-6)}`);
  push(['operator_id'], operator_id);
  push(['contact_id'], req.session.user.contact_id || null);
  push(['rating', 'score', 'mean_rating'], numRating);
  push(['comment', 'notes'], comment || '');
  push(['response_type'], 'Delivery');
  push(['created_at'], new Date().toISOString());

  try {
    db.prepare(`INSERT INTO "Satisfaction" (${insertCols.join(',')}) VALUES (${insertCols.map(() => '?').join(',')})`).run(...vals);
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }

  res.json({ ok: true, rating: numRating });
});

module.exports = router;
