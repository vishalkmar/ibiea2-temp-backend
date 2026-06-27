import { Router } from 'express';
import { query, queryOne } from '../db/pool.js';
import { asyncH } from '../middleware/index.js';
import { sendRegistrationConfirmation } from '../services/notifications.js';

const router = Router();

// Generate a unique registration code for the QR ticket.
function makeRegCode() {
  return 'IBIEA-' + Math.random().toString(36).slice(2, 8).toUpperCase();
}

// POST /api/registrations — visitor/delegate registration (WRD §13)
router.post('/', asyncH(async (req, res) => {
  const { name, email, phone, company, designation, reg_type, segment_id, dietary, family_tour } = req.body;
  if (!name || !email) return res.status(400).json({ error: 'Name and email are required' });

  const reg_code = makeRegCode();
  const result = await query(
    `INSERT INTO registrations (reg_code, name, email, phone, company, designation, reg_type, segment_id, dietary, family_tour)
     VALUES (:reg_code, :name, :email, :phone, :company, :designation, :reg_type, :segment_id, :dietary, :family_tour)`,
    {
      reg_code, name, email,
      phone: phone || null, company: company || null, designation: designation || null,
      reg_type: reg_type || 'visitor', segment_id: segment_id || null,
      dietary: dietary || null, family_tour: family_tour ? 1 : 0,
    });

  // Fire confirmation (email + WhatsApp) — stubbed until Phase 5
  // Email-only confirmation (WhatsApp removed)
  await sendRegistrationConfirmation({ name, email, reg_code, reg_type });

  res.status(201).json({
    id: result.insertId,
    reg_code,
    qrPayload: reg_code,          // frontend encodes this into the QR ticket
    message: 'Registration confirmed. A QR ticket has been sent to your email.',
  });
}));

// GET /api/registrations/:code — look up a ticket (for entrance validation / lead scan)
router.get('/:code', asyncH(async (req, res) => {
  const row = await queryOne(
    'SELECT id, reg_code, name, company, designation, reg_type, status FROM registrations WHERE reg_code = :code',
    { code: req.params.code });
  if (!row) return res.status(404).json({ error: 'Ticket not found' });
  res.json(row);
}));

export default router;
