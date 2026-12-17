const express = require('express');
const db = require('../../database/db');

const router = express.Router();

function columns(table) {
  try {
    return db.prepare(`PRAGMA table_info("${table}")`).all().map(c => c.name);
  } catch {
    return [];
  }
}

function tableExists(t) {
  return !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(t);
}

router.get('/track/:tracking', (req, res) => {
  if (!tableExists('Parcels')) {
    return res.status(404).json({ error: 'Parcels table not available' });
  }

  const cols = columns('Parcels');
  const trackCol = ['consignment_no', 'tracking_no', 'tracking_number', 'parcel_id'].find(c => cols.includes(c));
  if (!trackCol) {
    return res.status(500).json({ error: 'No tracking column found in Parcels' });
  }

  const parcel = db.prepare(`SELECT * FROM Parcels WHERE "${trackCol}" = ? LIMIT 1`)
    .get(req.params.tracking);

  if (!parcel) {
    return res.status(404).json({ error: 'Parcel not found' });
  }

  let events = [];
  if (tableExists('Parcel_Events')) {
    const ecols = columns('Parcel_Events');
    const pcol = ['parcel_id', 'consignment_no', 'tracking_no'].find(c => ecols.includes(c));
    const linkVal = parcel.parcel_id || parcel.consignment_no || req.params.tracking;
    if (pcol) {
      events = db.prepare(`SELECT * FROM Parcel_Events WHERE "${pcol}" = ? ORDER BY rowid DESC`).all(linkVal);
    }
  }

  res.json({ parcel, events });
});

router.get('/directory', (req, res) => {
  if (!tableExists('Operators')) return res.json([]);
  res.json(db.prepare('SELECT * FROM Operators ORDER BY rowid').all());
});

module.exports = router;
