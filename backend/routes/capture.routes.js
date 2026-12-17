const express = require('express');
const db = require('../../database/db');
const { requireRole } = require('../middleware/auth');

const router = express.Router();

// Allow Field Agent and Company to sync captured parcels
router.use(requireRole('FIELD_AGENT', 'COMPANY'));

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

// Idempotency log table (prevents duplicate inserts on offline replay - T16)
db.exec(`
CREATE TABLE IF NOT EXISTS app_capture_sync (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_event_id TEXT UNIQUE NOT NULL,
  operator_id TEXT,
  parcel_id TEXT,
  status TEXT,
  occurred_at TEXT,
  received_at TEXT,
  synced_by TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
`);

// POST /api/capture/sync
// Body: { events: [ { client_event_id, parcel_id, consignment_no, operator_id, branch_id, status, location, note, sender_name, receiver_name, occurred_at, lat, lng } ] }
router.post('/sync', (req, res) => {
  const user = req.session.user;
  const events = Array.isArray(req.body?.events) ? req.body.events : (req.body?.event ? [req.body.event] : []);
  if (!events.length) {
    return res.status(400).json({ error: 'No events provided' });
  }

  const results = [];
  const receivedAt = new Date().toISOString();
  const pcols = columns('Parcels');
  const ecols = columns('Parcel_Events');

  const findParcelPk = ['parcel_id', 'consignment_no'].find(c => pcols.includes(c));
  const insertUnique = db.prepare('INSERT OR IGNORE INTO app_capture_sync (client_event_id, operator_id, parcel_id, status, occurred_at, received_at, synced_by) VALUES (?,?,?,?,?,?,?)');
  const checkSync = db.prepare('SELECT * FROM app_capture_sync WHERE client_event_id = ?');

  for (const ev of events) {
    const clientEventId = ev.client_event_id || `AUTO-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const parcelId = ev.parcel_id || ev.consignment_no || `CAP${Date.now().toString().slice(-6)}`;
    const operatorId = ev.operator_id || user.operator_id || 'OP0001';
    const branchId = ev.branch_id || user.branch_id || 'BR0001';
    const status = ev.status || 'Picked Up';
    const location = ev.location || 'Malawi';
    const note = ev.note || 'Captured offline by field agent';
    const occurredAt = ev.occurred_at || new Date().toISOString();

    // Idempotency check (T16 Replay)
    const existingSync = checkSync.get(clientEventId);
    if (existingSync) {
      results.push({ client_event_id: clientEventId, parcel_id: parcelId, duplicate: true, message: 'Ignored replay (idempotent)' });
      continue;
    }

    try {
      // 1. Ensure parcel exists / create if new
      if (tableExists('Parcels') && findParcelPk) {
        const exists = db.prepare(`SELECT * FROM "Parcels" WHERE "${findParcelPk}" = ? LIMIT 1`).get(parcelId);
        if (!exists) {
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
          push(['consignment_no'], ev.consignment_no || parcelId);
          push(['operator_id'], operatorId);
          push(['branch_id'], branchId);
          push(['sender_name'], ev.sender_name || 'Offline Sender');
          push(['receiver_name'], ev.receiver_name || 'Offline Receiver');
          push(['status', 'current_status'], status);
          push(['registered_at', 'created_at'], occurredAt);
          push(['latitude', 'lat'], ev.lat || null);
          push(['longitude', 'lng'], ev.lng || null);
          if (insertCols.length) {
            db.prepare(`INSERT INTO "Parcels" (${insertCols.join(',')}) VALUES (${insertCols.map(() => '?').join(',')})`).run(...vals);
          }
        } else {
          const statusCol = pcols.find(c => /status/i.test(c));
          if (statusCol) {
            db.prepare(`UPDATE "Parcels" SET "${statusCol}" = ? WHERE "${findParcelPk}" = ?`).run(status, parcelId);
          }
        }
      }

      // 2. Insert immutable Parcel_Events row
      if (tableExists('Parcel_Events')) {
        const eInsert = [];
        const eVals = [];
        const epush = (names, val) => {
          const found = names.find(n => ecols.includes(n));
          if (found && val !== undefined && val !== null) {
            eInsert.push(`"${found}"`);
            eVals.push(val);
          }
        };
        epush(['parcel_id', 'consignment_no'], parcelId);
        epush(['operator_id'], operatorId);
        epush(['branch_id'], branchId);
        epush(['status', 'event_type', 'event_status'], status);
        epush(['location'], location);
        epush(['note', 'remarks'], note);
        epush(['occurred_at', 'event_time'], occurredAt);
        epush(['received_at', 'synced_at'], receivedAt);
        epush(['client_event_id'], clientEventId);
        epush(['latitude', 'lat'], ev.lat || null);
        epush(['longitude', 'lng'], ev.lng || null);
        if (eInsert.length) {
          db.prepare(`INSERT INTO "Parcel_Events" (${eInsert.join(',')}) VALUES (${eInsert.map(() => '?').join(',')})`).run(...eVals);
        }
      }

      // 3. Mark synced in idempotency table
      insertUnique.run(clientEventId, operatorId, parcelId, status, occurredAt, receivedAt, user.email);

      results.push({
        client_event_id: clientEventId,
        parcel_id: parcelId,
        duplicate: false,
        occurred_at: occurredAt,
        received_at: receivedAt,
        synced: true
      });
    } catch (err) {
      results.push({ client_event_id: clientEventId, parcel_id: parcelId, error: err.message });
    }
  }

  res.json({
    ok: true,
    synced_at: receivedAt,
    processed: results.length,
    duplicates_ignored: results.filter(r => r.duplicate).length,
    results
  });
});

// GET /api/capture/history - recent offline synced events
router.get('/history', (req, res) => {
  const rows = db.prepare('SELECT * FROM app_capture_sync ORDER BY id DESC LIMIT 50').all();
  res.json(rows);
});

module.exports = router;
