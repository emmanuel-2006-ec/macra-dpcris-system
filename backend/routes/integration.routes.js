const express = require('express');
const db = require('../../database/db');

const router = express.Router();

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

// App-level integration job log & idempotency table
db.exec(`
CREATE TABLE IF NOT EXISTS app_integration_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_type TEXT NOT NULL,
  idempotency_key TEXT UNIQUE,
  status TEXT DEFAULT 'SUCCESS',
  request_payload TEXT,
  response_payload TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS app_rejected_inputs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT,
  reason TEXT,
  payload TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
`);

function logJob(jobType, key, status, reqBody, resBody) {
  try {
    db.prepare(`INSERT OR IGNORE INTO app_integration_jobs (job_type, idempotency_key, status, request_payload, response_payload) VALUES (?,?,?,?,?)`)
      .run(jobType, key || null, status, JSON.stringify(reqBody || {}), JSON.stringify(resBody || {}));
  } catch {}
}

function reject(source, reason, payload) {
  try {
    db.prepare('INSERT INTO app_rejected_inputs (source, reason, payload) VALUES (?,?,?)')
      .run(source, reason, JSON.stringify(payload || {}));
  } catch {}
}

function upsertParcelFromIntegration(data) {
  const pcols = columns('Parcels');
  const pk = ['parcel_id', 'consignment_no'].find(c => pcols.includes(c));
  if (!pk) return null;

  const parcelId = data.parcel_id || data.consignment_no;
  const existing = db.prepare(`SELECT * FROM "Parcels" WHERE "${pk}" = ? LIMIT 1`).get(parcelId);

  const insertCols = [];
  const vals = [];
  const push = (names, val) => {
    const found = names.find(n => pcols.includes(n));
    if (found && val !== undefined && val !== null) {
      insertCols.push(`"${found}"`);
      vals.push(val);
    }
  };
  push(['parcel_id'], parcelId);
  push(['consignment_no'], data.consignment_no || parcelId);
  push(['operator_id'], data.operator_id || 'OP0001');
  push(['service_type', 'service'], data.service_type || 'Standard');
  push(['weight_kg'], data.weight_kg ?? null);
  push(['status', 'current_status'], data.status || 'Picked Up');
  push(['registered_at', 'created_at'], data.registered_at || new Date().toISOString());

  if (!existing && insertCols.length) {
    db.prepare(`INSERT INTO "Parcels" (${insertCols.join(',')}) VALUES (${insertCols.map(() => '?').join(',')})`).run(...vals);
    return { created: true, parcel_id: parcelId };
  }
  return { created: false, parcel_id: parcelId, note: 'Already exists (idempotent)' };
}

// 1. Operator Format A mock API: maps consignment_no
router.post('/operator-a/ingest', (req, res) => {
  const b = req.body || {};
  if (!b.consignment_no) {
    reject('Operator_Format_A', 'Missing consignment_no', b);
    return res.status(400).json({ error: 'consignment_no is required' });
  }
  const result = upsertParcelFromIntegration({
    consignment_no: b.consignment_no,
    parcel_id: b.consignment_no,
    operator_id: b.operator_id || 'OP0001',
    service_type: b.service || 'Standard',
    weight_kg: b.weight_kg || null,
    status: b.status || 'Picked Up'
  });
  const response = { ok: true, source: 'Operator_Format_A', mapped: result };
  logJob('OPERATOR_FORMAT_A', `OPA-${b.consignment_no}`, 'SUCCESS', b, response);
  res.json(response);
});

// 2. Operator Format B mock API: mass_grams / 1000; EXP -> Express, STD -> Standard
router.post('/operator-b/ingest', (req, res) => {
  const b = req.body || {};
  if (!b.consignment_no || b.mass_grams === undefined) {
    reject('Operator_Format_B', 'Missing consignment_no or mass_grams', b);
    return res.status(400).json({ error: 'consignment_no and mass_grams are required' });
  }
  const serviceMap = { EXP: 'Express', STD: 'Standard' };
  const service = serviceMap[String(b.service_code || '').toUpperCase()] || 'Standard';
  const weightKg = Number(b.mass_grams) / 1000;

  const result = upsertParcelFromIntegration({
    consignment_no: b.consignment_no,
    parcel_id: b.consignment_no,
    operator_id: b.operator_id || 'OP0002',
    service_type: service,
    weight_kg: weightKg,
    status: b.status || 'Picked Up'
  });
  const response = { ok: true, source: 'Operator_Format_B', mapped: result, converted_weight_kg: weightKg, mapped_service: service };
  logJob('OPERATOR_FORMAT_B', `OPB-${b.consignment_no}`, 'SUCCESS', b, response);
  res.json(response);
});

// 3. Payment / Fee Gateway mock
router.post('/payment/webhook', (req, res) => {
  const b = req.body || {};
  const idempotencyKey = b.idempotency_key || `PAY-${b.assessment_id || Date.now()}`;
  const existing = db.prepare('SELECT * FROM app_integration_jobs WHERE idempotency_key = ?').get(idempotencyKey);
  if (existing) {
    return res.json({ ok: true, duplicate: true, receipt_id: idempotencyKey, message: 'Replay ignored' });
  }
  if (!b.operator_id || !b.amount_mwk) {
    reject('PAYMENT_GATEWAY', 'Missing operator_id or amount_mwk', b);
    return res.status(400).json({ error: 'operator_id and amount_mwk required' });
  }

  const receipt = `RCPT-${Date.now().toString().slice(-6)}`;
  const response = { ok: true, receipt_id: receipt, operator_id: b.operator_id, amount_mwk: Number(b.amount_mwk), status: 'SETTLED' };
  logJob('PAYMENT_GATEWAY', idempotencyKey, 'SUCCESS', b, response);

  // Also append to Fee_Payments if table exists
  if (tableExists('Fee_Payments')) {
    const cols = columns('Fee_Payments');
    const iCols = [];
    const vals = [];
    const push = (names, val) => {
      const found = names.find(n => cols.includes(n));
      if (found && val !== undefined && val !== null) {
        iCols.push(`"${found}"`);
        vals.push(val);
      }
    };
    push(['payment_id'], receipt);
    push(['operator_id'], b.operator_id);
    push(['assessment_id'], b.assessment_id || null);
    push(['amount_mwk', 'amount'], Number(b.amount_mwk));
    push(['paid_at', 'payment_date'], new Date().toISOString());
    push(['status'], 'SETTLED');
    if (iCols.length) {
      try { db.prepare(`INSERT INTO "Fee_Payments" (${iCols.join(',')}) VALUES (${iCols.map(() => '?').join(',')})`).run(...vals); } catch {}
    }
  }
  res.json(response);
});

// 4. Tax / Revenue Authority (MRA) mock submission
router.post('/tax/submit', (req, res) => {
  const b = req.body || {};
  const period = b.period || '2026-11';
  let totalRevenue = Number(b.total_revenue_mwk || 0);
  if (!totalRevenue && tableExists('KPI_By_Operator')) {
    try {
      const row = db.prepare('SELECT SUM(CAST(recorded_revenue_mwk AS REAL)) AS total FROM "KPI_By_Operator"').get();
      totalRevenue = Math.round(row?.total || 0);
    } catch {}
  }
  const response = {
    ok: true,
    tax_reference: `MRA-${period}-${Date.now().toString().slice(-5)}`,
    period,
    declared_revenue_mwk: totalRevenue,
    status: 'ACCEPTED_BY_MOCK_MRA'
  };
  logJob('TAX_MRA_MOCK', `TAX-${period}-${Date.now()}`, 'SUCCESS', b, response);
  res.json(response);
});

// 5. Integration Jobs & Rejections viewer
router.get('/jobs', (req, res) => {
  const jobs = db.prepare('SELECT * FROM app_integration_jobs ORDER BY id DESC LIMIT 50').all();
  const rejected = db.prepare('SELECT * FROM app_rejected_inputs ORDER BY id DESC LIMIT 50').all();
  let workbookJobs = [];
  if (tableExists('Integration_Jobs')) {
    workbookJobs = db.prepare('SELECT * FROM "Integration_Jobs" LIMIT 30').all();
  }
  res.json({ jobs, rejected, workbook_jobs: workbookJobs });
});

module.exports = router;
