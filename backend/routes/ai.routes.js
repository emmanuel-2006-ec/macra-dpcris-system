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

function findParcel(tracking) {
  if (!tableExists('Parcels')) return null;
  const cols = columns('Parcels');
  const col = ['parcel_id', 'consignment_no', 'tracking_no', 'tracking_number'].find(c => cols.includes(c));
  if (!col) return null;
  const parcel = db.prepare(`SELECT * FROM "Parcels" WHERE "${col}" = ? LIMIT 1`).get(tracking);
  if (!parcel) return null;

  let events = [];
  if (tableExists('Parcel_Events')) {
    const ecols = columns('Parcel_Events');
    const pcol = ['parcel_id', 'consignment_no', 'tracking_no'].find(c => ecols.includes(c));
    if (pcol) {
      events = db.prepare(`SELECT * FROM "Parcel_Events" WHERE "${pcol}" = ? ORDER BY rowid DESC LIMIT 10`).all(tracking);
    }
  }
  return { parcel, events };
}

// AI Chatbot endpoint
router.post('/chat', (req, res) => {
  const q = String(req.body?.message || '').trim();
  const lower = q.toLowerCase();

  if (!q) return res.json({ reply: 'Please type a tracking number or ask about a courier.' });

  // Extract parcel ID or consignment number (e.g. P0001, MWxxxx)
  const match = q.match(/\b(P\d{3,}|MW[A-Z0-9]+|[A-Z]{2,}\d{3,})\b/i);
  if (match || lower.includes('track') || lower.includes('where')) {
    const code = match ? match[0].toUpperCase() : null;
    if (code) {
      const found = findParcel(code);
      if (!found) {
        return res.json({
          reply: `I could not find parcel "${code}". Please check the number and try again, or type "operators" to see licensed couriers.`
        });
      }
      const p = found.parcel;
      const status = p.status || p.current_status || 'Registered';
      const op = p.operator_id || 'N/A';
      const latest = found.events[0];
      let reply = `Parcel ${code} (Operator ${op}) is currently: ${status}.`;
      if (latest) {
        reply += ` Latest scan: ${latest.status || latest.event_type || 'Event'} at ${latest.location || 'Malawi'} (${latest.occurred_at || latest.created_at || 'recent'}).`;
      }
      return res.json({ reply, parcel: p, events: found.events });
    }
  }

  if (lower.includes('operator') || lower.includes('courier') || lower.includes('licensed') || lower.includes('list')) {
    if (!tableExists('Operators')) return res.json({ reply: 'Operator registry unavailable.' });
    const ops = db.prepare('SELECT * FROM "Operators" LIMIT 10').all();
    const list = ops.map(o => `${o.operator_id}: ${o.name || o.operator_name || 'Operator'} (${o.district || 'Malawi'})`).join('; ');
    return res.json({ reply: `Licensed operators: ${list || 'None found'}.` });
  }

  if (lower.includes('complaint') || lower.includes('report') || lower.includes('lost') || lower.includes('delay')) {
    return res.json({
      reply: 'To file a complaint: log in as Consumer, open the Consumer Dashboard, choose the operator, enter the parcel number (if any), and describe the issue. MACRA monitors unresolved complaints.'
    });
  }

  if (lower.includes('ussd') || lower.includes('sms') || lower.includes('dial')) {
    return res.json({
      reply: 'USSD access: dial *384*DPCRIS# and choose 1 to Track Parcel or 2 to Check Licensed Operators. SMS: send TRACK <parcel_id> to 384.'
    });
  }

  return res.json({
    reply: 'I can help with: (1) Parcel tracking — type e.g. "Track P0001", (2) Licensed operators — type "operators", (3) Complaints — type "complaint", or (4) USSD/SMS help — type "ussd".'
  });
});

// USSD/SMS Simulator endpoint
router.post('/ussd', (req, res) => {
  const { input, step } = req.body || {};
  const text = String(input || '').trim();
  const s = String(step || 'MAIN');

  if (s === 'MAIN' || !text) {
    return res.json({
      screen: 'CON DPCRIS (MACRA)\n1. Track Parcel\n2. Licensed Operators\n3. File Complaint Info\n4. Exit',
      step: 'MENU'
    });
  }

  if (s === 'MENU') {
    if (text === '1') {
      return res.json({ screen: 'Enter Parcel / Tracking ID (e.g. P0001):', step: 'TRACK_INPUT' });
    }
    if (text === '2') {
      const ops = tableExists('Operators') ? db.prepare('SELECT * FROM "Operators" LIMIT 4').all() : [];
      const lines = ops.map((o, i) => `${i + 1}. ${o.operator_id} - ${o.name || o.operator_name || 'Courier'}`).join('\n');
      return res.json({ screen: `Licensed Operators:\n${lines || 'None'}\n\n0. Back`, step: 'MENU' });
    }
    if (text === '3') {
      return res.json({ screen: 'File complaints via Consumer Portal. Reply 0 for Main Menu.', step: 'MENU' });
    }
    return res.json({ screen: 'Session ended. Dial *384*DPCRIS# again.', step: 'END' });
  }

  if (s === 'TRACK_INPUT') {
    const found = findParcel(text.toUpperCase());
    if (!found) {
      return res.json({ screen: `Parcel ${text} not found.\n0. Main Menu`, step: 'MENU' });
    }
    const p = found.parcel;
    const st = p.status || p.current_status || 'Registered';
    return res.json({
      screen: `Parcel: ${text.toUpperCase()}\nStatus: ${st}\nOperator: ${p.operator_id || 'N/A'}\n0. Main Menu`,
      step: 'MENU',
      parcel: p
    });
  }

  return res.json({ screen: 'Invalid option. Reply 0.', step: 'MENU' });
});

module.exports = router;
