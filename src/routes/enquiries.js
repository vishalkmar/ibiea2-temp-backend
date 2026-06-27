import { Router } from 'express';
import { query } from '../db/pool.js';
import { asyncH, requireAuth, requireAdmin } from '../middleware/index.js';
import { notifySalesTeam, sendEnquiryAck } from '../services/notifications.js';

const router = Router();

const KINDS = ['exhibitor', 'sponsor', 'family_tour', 'contact', 'developer_showcase'];

// POST /api/enquiries — all "request a quote/proposal/callback" flows (no public pricing)
router.post('/', asyncH(async (req, res) => {
  const { kind, name, company, email, phone, ...payload } = req.body;
  if (!KINDS.includes(kind)) return res.status(400).json({ error: 'Invalid enquiry kind' });
  if (!email && !phone) return res.status(400).json({ error: 'Email or phone required' });

  const result = await query(
    `INSERT INTO enquiries (kind, name, company, email, phone, payload)
     VALUES (:kind, :name, :company, :email, :phone, :payload)`,
    { kind, name: name || null, company: company || null, email: email || null, phone: phone || null,
      payload: JSON.stringify(payload || {}) });

  // Notify sales internally + acknowledge the enquirer by email
  await notifySalesTeam({ kind, name, company, email, phone, payload });
  if (email) await sendEnquiryAck({ name, email, kind });

  res.status(201).json({ id: result.insertId, message: 'Enquiry received. Our team will follow up shortly.' });
}));

// GET /api/enquiries — admin list (ops/super)
router.get('/', requireAuth, requireAdmin, asyncH(async (req, res) => {
  const { kind } = req.query;
  let sql = 'SELECT * FROM enquiries';
  const params = {};
  if (kind) { sql += ' WHERE kind = :kind'; params.kind = kind; }
  sql += ' ORDER BY created_at DESC LIMIT 200';
  const rows = await query(sql, params);
  res.json(rows);
}));

export default router;
