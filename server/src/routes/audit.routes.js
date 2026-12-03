import { Router } from 'express';
import { db } from '../db/index.js';
import { publicAuditEntry } from '../lib/serialize.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { ROLES } from '../lib/constants.js';

export const auditRouter = Router();
auditRouter.use(requireAuth);
auditRouter.use(requireRole(ROLES.NETWORK_ADMIN));

// Uncapped by design (see rct_audit_log) — at this org's scale (~100
// employees) this stays small enough that "return everything, newest first"
// is simpler and more honest than building pagination nobody needs yet.
auditRouter.get('/', (req, res) => {
  const rows = db.prepare('SELECT * FROM rct_audit_log ORDER BY id DESC').all();
  res.json({ entries: rows.map(publicAuditEntry) });
});
