const path = require('path');
const fs = require('fs');
const XLSX = require('xlsx');
const db = require('./db');

const PRIMARY_KEYS = {
  Operators: 'operator_id',
  Branches: 'branch_id',
  Users: 'user_id',
  Licences: 'licence_id',
  Renewals: 'renewal_id',
  Rules: 'rule_id',
  Tariffs: 'tariff_id',
  Service_Standards: 'standard_id',
  Contacts: 'contact_id',
  Consents: 'consent_id',
  Parcels: 'parcel_id',
  Parcel_Events: 'event_id',
  Notifications: 'notification_id',
  Delivery_Attempts: 'attempt_id',
  Traces: 'trace_id',
  Fee_Assessments: 'assessment_id',
  Fee_Payments: 'payment_id',
  Fee_Reconciliation: 'assessment_id',
  Revenue_Declarations: 'declaration_id',
  Revenue_Reconciliation: 'declaration_id',
  Complaints: 'complaint_id',
  Complaint_History: 'history_id',
  Satisfaction: 'survey_id',
  Claims: 'claim_id',
  Alerts: 'alert_id',
  Exceptions: 'exception_id',
  Risk_Scores: 'risk_id',
  Corrective_Actions: 'action_id',
  Integration_Jobs: 'job_id',
  Operator_Format_A: 'source_row_id',
  Operator_Format_B: 'source_row_id',
  Rejected_Inputs: 'input_id',
  Audit_Log: 'audit_id',
  Access_Tests: 'test_id',
  Obligations: 'obligation_id',
  Ecommerce_Orders: 'order_id',
  Parcel_Calculations: 'parcel_id',
  KPI_By_Operator: 'operator_id',
  ReadMe: 'topic',
  Module_Map: 'module',
  Test_Scenarios: 'scenario_id'
};

function findExcelFile() {
  if (process.env.EXCEL_PATH && fs.existsSync(process.env.EXCEL_PATH)) {
    return process.env.EXCEL_PATH;
  }
  const rootDir = path.join(__dirname, '..');
  const files = fs.readdirSync(rootDir);
  const match = files.find(f => f.toLowerCase().endsWith('.xlsx') && !f.startsWith('~$'));
  return match ? path.join(rootDir, match) : null;
}

function toSqliteValue(v) {
  if (v === undefined || v === null) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') return JSON.stringify(v);
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v;
}

function safeCol(name) {
  return String(name).replace(/"/g, '""');
}

function importExcel() {
  const excelPath = findExcelFile();
  if (!excelPath) {
    throw new Error('No .xlsx file found in repository root');
  }
  console.log('Reading Excel file:', path.basename(excelPath));

  const wb = XLSX.readFile(excelPath, { cellDates: true });
  db.exec(`CREATE TABLE IF NOT EXISTS _import_meta (sheet_name TEXT, record_count INTEGER, imported_at TEXT)`);
  db.prepare('DELETE FROM _import_meta').run();
  const insertMeta = db.prepare('INSERT INTO _import_meta (sheet_name, record_count, imported_at) VALUES (?,?,?)');

  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;

    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null, raw: true, blankrows: false });
    if (!aoa.length) continue;

    const rawHeaders = aoa[0];
    const used = {};
    const cols = rawHeaders.map((h, i) => {
      let name = h === null || h === undefined ? '' : String(h).trim();
      if (!name) name = `col_${i}`;
      if (used[name]) {
        used[name]++;
        return `${name}_${used[name]}`;
      }
      used[name] = 1;
      return name;
    });

    const table = sheetName.replace(/\s+/g, '_');
    db.exec(`DROP TABLE IF EXISTS "${safeCol(table)}"`);

    const colSql = cols.map(c => `"${safeCol(c)}"`).join(', ');
    db.exec(`CREATE TABLE "${safeCol(table)}" (_row_id INTEGER PRIMARY KEY AUTOINCREMENT${colSql ? ', ' + colSql : ''})`);

    const pk = PRIMARY_KEYS[sheetName] || PRIMARY_KEYS[table];
    if (pk && cols.includes(pk)) {
      try {
        db.exec(`CREATE INDEX "idx_${table.replace(/[^\w]/g, '_')}_${pk}" ON "${safeCol(table)}" ("${safeCol(pk)}")`);
      } catch {}
    }

    const rows = aoa.slice(1).filter(r => r.some(c => c !== null && c !== undefined && c !== ''));
    if (rows.length && cols.length) {
      const placeholders = cols.map(() => '?').join(',');
      const insert = db.prepare(`INSERT INTO "${safeCol(table)}" (${colSql}) VALUES (${placeholders})`);
      const tx = db.transaction((data) => {
        for (const row of data) {
          insert.run(...cols.map((_, i) => toSqliteValue(row[i])));
        }
      });
      tx(rows);
    }

    insertMeta.run(sheetName, rows.length, new Date().toISOString());
    console.log(`Imported ${sheetName}: ${rows.length} rows`);
  }
}

module.exports = { importExcel };

if (require.main === module) {
  importExcel();
  require('./seed_users').seedUsers();
  console.log('DB import + seed complete.');
}
