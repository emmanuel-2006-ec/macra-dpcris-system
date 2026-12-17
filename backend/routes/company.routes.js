const express = require('express');
const db = require('../../database/db');
const { requireRole } = require('../middleware/auth');

const router = express.Router();

router.use(requireRole('COMPANY'));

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

function getMyOperatorId(req) {
  return req.session?.user?.operator_id || null;
}

function queryByOperator(table, operatorId, limit = 300, orderCol = null) {
  if (!tableExists(table) || !operatorId) return [];
  const cols = columns(table);
  const opCol = ['operator_id', 'operator', 'courier_id'].find(c => cols.includes(c));
  if (!opCol) return [];
  const orderSql = orderCol && cols.includes(orderCol) ? ` ORDER BY "${orderCol}" DESC` : '';
  try {
    return db.prepare(`SELECT * FROM "${table}" WHERE "${opCol}" = ?${orderSql} LIMIT ?`).all(operatorId, limit);
  } catch {
    return [];
  }
}

// 1. Company Dashboard Stats
router.get('/stats', (req, res) => {
  const operatorId = getMyOperatorId(req);
  if (!operatorId) {
    return res.status(400).json({ error: 'No operator assigned to this account' });
  }

  let operator = null;
  if (tableExists('Operators')) {
    const cols = columns('Operators');
    const pk = ['operator_id', 'id'].find(c => cols.includes(c));
    if (pk) {
      operator = db.prepare(`SELECT * FROM "Operators" WHERE "${pk}" = ? LIMIT 1`).get(operatorId) || null;
    }
  }

  const parcels = queryByOperator('Parcels', operatorId, 1000);
  const complaints = queryByOperator('Complaints', operatorId, 500);
  const licences = queryByOperator('Licences', operatorId, 100);
  const declarations = queryByOperator('Revenue_Declarations', operatorId, 100);

  const openComplaints = complaints.filter(c => {
    const s = String(c.status || c.complaint_status || '').toLowerCase();
    return s && s !== 'closed' && s !== 'resolved';
  }).length;

  const delivered = parcels.filter(p => {
    const s = String(p.status || p.current_status || '').toLowerCase();
    return s.includes('collect') || s.includes('deliver');
  }).length;

  res.json({
    operator_id: operatorId,
    operator,
    parcels: parcels.length,
    delivered_or_collected: delivered,
    complaints: complaints.length,
    open_complaints: openComplaints,
    licences: licences.length,
    declarations: declarations.length
  });
});

// 2. My Operator Profile + Branches
router.get('/profile', (req, res) => {
  const operatorId = getMyOperatorId(req);
  let operator = null;
  if (tableExists('Operators') && operatorId) {
    const cols = columns('Operators');
    const pk = ['operator_id', 'id'].find(c => cols.includes(c));
    if (pk) {
      operator = db.prepare(`SELECT * FROM "Operators" WHERE "${pk}" = ? LIMIT 1`).get(operatorId) || null;
    }
  }
  const branches = queryByOperator('Branches', operatorId, 100);
  res.json({ operator, branches });
});

// 3. My Parcels
router.get('/parcels', (req, res) => {
  const operatorId = getMyOperatorId(req);
  res.json(queryByOperator('Parcels', operatorId, 500, 'parcel_id'));
});

// 4. My Licences & Renewals
router.get('/licences', (req, res) => {
  const operatorId = getMyOperatorId(req);
  res.json({
    licences: queryByOperator('Licences', operatorId, 100),
    renewals: queryByOperator('Renewals', operatorId, 100)
  });
});

// 5. My Complaints & History
router.get('/complaints', (req, res) => {
  const operatorId = getMyOperatorId(req);
  const complaints = queryByOperator('Complaints', operatorId, 200);
  let history = [];
  if (tableExists('Complaint_History') && complaints.length) {
    const ids = complaints.map(c => c.complaint_id).filter(Boolean);
    if (ids.length) {
      const placeholders = ids.map(() => '?').join(',');
      try {
        history = db.prepare(
          `SELECT * FROM "Complaint_History" WHERE "complaint_id" IN (${placeholders}) ORDER BY rowid DESC LIMIT 300`
        ).all(...ids);
      } catch {}
    }
  }
  res.json({ complaints, history });
});

// 6. Reply to a complaint (adds to Complaint_History & updates status)
router.post('/complaints/:id/reply', (req, res) => {
  const operatorId = getMyOperatorId(req);
  const complaintId = req.params.id;
  const { message, status } = req.body || {};
  if (!message) return res.status(400).json({ error: 'Reply message is required' });

  // Verify tenant isolation: complaint must belong to this operator
  const cols = columns('Complaints');
  if (!tableExists('Complaints')) return res.status(404).json({ error: 'Complaints table missing' });
  const opCol = ['operator_id', 'operator', 'courier_id'].find(c => cols.includes(c));
  const comp = opCol
    ? db.prepare(`SELECT * FROM "Complaints" WHERE "complaint_id" = ? LIMIT 1`).get(complaintId)
    : null;

  if (!comp) return res.status(404).json({ error: 'Complaint not found' });
  if (opCol && comp[opCol] !== operatorId) {
    return res.status(403).json({ error: 'Forbidden: complaint belongs to another operator' });
  }

  const hcols = columns('Complaint_History');
  if (tableExists('Complaint_History') && hcols.includes('complaint_id')) {
    const insertCols = [];
    const vals = [];
    const push = (col, val) => {
      if (hcols.includes(col) && val !== undefined) {
        insertCols.push(`"${col}"`);
        vals.push(val);
      }
    };
    push('complaint_id', complaintId);
    push('actor_role', 'COMPANY');
    push('actor_id', operatorId);
    push('message', message);
    push('note', message);
    push('status', status || 'IN_REVIEW');
    push('created_at', new Date().toISOString());
    try {
      if (insertCols.length) {
        db.prepare(`INSERT INTO "Complaint_History" (${insertCols.join(',')}) VALUES (${insertCols.map(() => '?').join(',')})`).run(...vals);
      }
    } catch {}
  }

  if (status && cols.includes('status')) {
    try {
      db.prepare(`UPDATE "Complaints" SET "status" = ? WHERE "complaint_id" = ?`).run(status, complaintId);
    } catch {}
  } else if (cols.includes('status')) {
    try {
      db.prepare(`UPDATE "Complaints" SET "status" = 'IN_REVIEW' WHERE "complaint_id" = ?`).run(complaintId);
    } catch {}
  }

  res.json({ ok: true, complaint_id: complaintId });
});

// 7. Add tracking event to a parcel (and update parcel status)
router.post('/parcels/:id/event', (req, res) => {
  const operatorId = getMyOperatorId(req);
  const parcelId = req.params.id;
  const { status, location, note } = req.body || {};
  if (!status) return res.status(400).json({ error: 'Status is required' });

  const pcols = columns('Parcels');
  if (!tableExists('Parcels')) return res.status(404).json({ error: 'Parcels table missing' });
  const opCol = ['operator_id', 'operator', 'courier_id'].find(c => pcols.includes(c));
  const pk = ['parcel_id', 'consignment_no'].find(c => pcols.includes(c));
  const parcel = pk ? db.prepare(`SELECT * FROM "Parcels" WHERE "${pk}" = ? LIMIT 1`).get(parcelId) : null;
  if (!parcel) return res.status(404).json({ error: 'Parcel not found' });
  if (opCol && parcel[opCol] !== operatorId) {
    return res.status(403).json({ error: 'Forbidden: parcel belongs to another operator' });
  }

  // Update parcel status
  const statusCol = pcols.find(c => /status/i.test(c));
  if (statusCol) {
    try {
      db.prepare(`UPDATE "Parcels" SET "${statusCol}" = ? WHERE "${pk}" = ?`).run(status, parcelId);
    } catch {}
  }

  // Insert into Parcel_Events
  const ecols = columns('Parcel_Events');
  if (tableExists('Parcel_Events')) {
    const insertCols = [];
    const vals = [];
    const push = (names, val) => {
      const found = names.find(n => ecols.includes(n));
      if (found && val !== undefined) {
        insertCols.push(`"${found}"`);
        vals.push(val);
      }
    };
    push(['parcel_id', 'consignment_no'], parcelId);
    push(['operator_id'], operatorId);
    push(['status', 'event_type', 'event_status'], status);
    push(['location', 'branch_id'], location || 'Malawi');
    push(['note', 'remarks', 'description'], note || `Updated to ${status}`);
    push(['occurred_at', 'event_time', 'event_timestamp'], new Date().toISOString());
    push(['received_at'], new Date().toISOString());
    try {
      if (insertCols.length) {
        db.prepare(`INSERT INTO "Parcel_Events" (${insertCols.join(',')}) VALUES (${insertCols.map(() => '?').join(',')})`).run(...vals);
      }
    } catch {}
  }

  res.json({ ok: true, parcel_id: parcelId, status });
});

// 8. Revenue Declarations & Tariffs
router.get('/compliance', (req, res) => {
  const operatorId = getMyOperatorId(req);
  res.json({
    declarations: queryByOperator('Revenue_Declarations', operatorId, 100),
    reconciliation: queryByOperator('Revenue_Reconciliation', operatorId, 100)
  });
});

module.exports = router;
