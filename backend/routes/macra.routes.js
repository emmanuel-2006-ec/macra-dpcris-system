const express = require('express');
const db = require('../../database/db');
const { requireRole } = require('../middleware/auth');

const router = express.Router();

router.use(requireRole('MACRA'));

function tableExists(name) {
  try {
    return !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name);
  } catch {
    return false;
  }
}

function safeAll(table, limit = 200) {
  if (!tableExists(table)) return [];
  try {
    return db.prepare(`SELECT * FROM "${table}" LIMIT ?`).all(limit);
  } catch {
    return [];
  }
}

function countTable(table) {
  if (!tableExists(table)) return 0;
  try {
    return db.prepare(`SELECT COUNT(*) c FROM "${table}"`).get().c;
  } catch {
    return 0;
  }
}

// 1. Dashboard Summary Stats
router.get('/stats', (req, res) => {
  const stats = {
    operators: countTable('Operators'),
    branches: countTable('Branches'),
    parcels: countTable('Parcels'),
    parcel_events: countTable('Parcel_Events'),
    licences: countTable('Licences'),
    renewals: countTable('Renewals'),
    tariffs: countTable('Tariffs'),
    complaints: countTable('Complaints'),
    open_complaints: 0,
    exceptions: countTable('Exceptions'),
    alerts: countTable('Alerts'),
    risk_scores: countTable('Risk_Scores'),
    fee_assessments: countTable('Fee_Assessments'),
    fee_payments: countTable('Fee_Payments'),
    revenue_declarations: countTable('Revenue_Declarations'),
    notifications: countTable('Notifications'),
    traces: countTable('Traces')
  };

  if (tableExists('Complaints')) {
    try {
      const cols = db.prepare('PRAGMA table_info("Complaints")').all().map(c => c.name);
      const statusCol = cols.find(c => /status/i.test(c));
      if (statusCol) {
        stats.open_complaints = db.prepare(
          `SELECT COUNT(*) c FROM "Complaints" WHERE LOWER(COALESCE("${statusCol}",'')) <> 'closed'`
        ).get().c;
      }
    } catch {}
  }

  res.json(stats);
});

// 2. Operators + KPIs
router.get('/operators', (req, res) => {
  const operators = safeAll('Operators', 100);
  const kpis = safeAll('KPI_By_Operator', 100);
  const licences = safeAll('Licences', 100);
  const risks = safeAll('Risk_Scores', 100);

  const byOp = (arr) => {
    const map = {};
    for (const r of arr) {
      const key = r.operator_id;
      if (key) map[key] = r;
    }
    return map;
  };

  const kpiMap = byOp(kpis);
  const licMap = byOp(licences);
  const riskMap = byOp(risks);

  const merged = operators.map(op => ({
    ...op,
    kpi: kpiMap[op.operator_id] || null,
    licence: licMap[op.operator_id] || null,
    risk: riskMap[op.operator_id] || null
  }));

  res.json(merged);
});

// 3. Parcels list
router.get('/parcels', (req, res) => {
  res.json(safeAll('Parcels', 400));
});

// 4. Licences & Renewals
router.get('/licences', (req, res) => {
  res.json({
    licences: safeAll('Licences', 200),
    renewals: safeAll('Renewals', 200)
  });
});

// 5. Tariffs, Exceptions & Revenue Reconciliation
router.get('/compliance', (req, res) => {
  res.json({
    tariffs: safeAll('Tariffs', 200),
    exceptions: safeAll('Exceptions', 200),
    revenue_declarations: safeAll('Revenue_Declarations', 200),
    revenue_reconciliation: safeAll('Revenue_Reconciliation', 200),
    fee_assessments: safeAll('Fee_Assessments', 200),
    fee_payments: safeAll('Fee_Payments', 200)
  });
});

// 6. Complaints & Satisfaction
router.get('/complaints', (req, res) => {
  res.json({
    complaints: safeAll('Complaints', 200),
    history: safeAll('Complaint_History', 200),
    satisfaction: safeAll('Satisfaction', 200),
    claims: safeAll('Claims', 100)
  });
});

// 7. Risk, Alerts, Traces & Test Scenarios
router.get('/risk-alerts', (req, res) => {
  res.json({
    risk_scores: safeAll('Risk_Scores', 100),
    alerts: safeAll('Alerts', 100),
    corrective_actions: safeAll('Corrective_Actions', 100),
    traces: safeAll('Traces', 100),
    exceptions: safeAll('Exceptions', 200),
    test_scenarios: safeAll('Test_Scenarios', 100)
  });
});

// 8. Audit log
router.get('/audit', (req, res) => {
  res.json({
    app_audit_log: safeAll('app_audit_log', 100),
    workbook_audit: safeAll('Audit_Log', 100)
  });
});

module.exports = router;
