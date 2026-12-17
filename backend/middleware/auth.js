const db = require('../../database/db');

function requireAuth(req, res, next) {
  if (!req.session?.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.session?.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!roles.includes(req.session.user.role)) {
      return res.status(403).json({ error: 'Forbidden: role not allowed' });
    }
    next();
  };
}

function logAudit(req, action, entity, entityId, details) {
  try {
    const u = req.session?.user;
    db.prepare(`
      INSERT INTO app_audit_log (user_id, role, action, entity, entity_id, details, ip)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      u?.id || null,
      u?.role || 'ANON',
      action,
      entity || null,
      entityId || null,
      details ? (typeof details === 'string' ? details : JSON.stringify(details)) : null,
      req.ip || null
    );
  } catch (e) {
    console.error('Audit log error:', e.message);
  }
}

module.exports = { requireAuth, requireRole, logAudit };
