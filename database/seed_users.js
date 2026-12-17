const bcrypt = require('bcryptjs');
const db = require('./db');

function firstValue(table, col, fallback) {
  try {
    const row = db.prepare(`SELECT "${col}" AS val FROM "${table}" LIMIT 1`).get();
    return row && row.val ? row.val : fallback;
  } catch {
    return fallback;
  }
}

function seedUsers() {
  const operatorId = firstValue('Operators', 'operator_id', 'OP0001');
  const branchId = firstValue('Branches', 'branch_id', 'BR0001');
  const contactId = firstValue('Contacts', 'contact_id', 'C0001');

  const users = [
    { name: 'MACRA Admin', email: 'macra@macra.mw', phone: '+265000000001', password: 'macra123', role: 'MACRA', operator_id: null, branch_id: null, contact_id: null },
    { name: 'Courier Operator Admin', email: 'operator@test.mw', phone: '+265000000002', password: 'operator123', role: 'COMPANY', operator_id: operatorId, branch_id: null, contact_id: null },
    { name: 'Field Capture Agent', email: 'agent@test.mw', phone: '+265000000003', password: 'agent123', role: 'FIELD_AGENT', operator_id: operatorId, branch_id: branchId, contact_id: null },
    { name: 'Consumer User', email: 'consumer@test.mw', phone: '+265000000004', password: 'consumer123', role: 'CONSUMER', operator_id: null, branch_id: null, contact_id: contactId }
  ];

  const del = db.prepare('DELETE FROM app_users WHERE email = ?');
  const ins = db.prepare(`
    INSERT INTO app_users (name, email, phone, password_hash, role, operator_id, branch_id, contact_id, active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);

  const tx = db.transaction(() => {
    for (const u of users) {
      del.run(u.email);
      ins.run(u.name, u.email, u.phone, bcrypt.hashSync(u.password, 10), u.role, u.operator_id, u.branch_id, u.contact_id);
    }
  });

  tx();
  console.log('Demo users seeded successfully.');
}

module.exports = { seedUsers };

if (require.main === module) {
  seedUsers();
}
