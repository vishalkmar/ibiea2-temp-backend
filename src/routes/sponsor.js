import { Router } from 'express';
import { query, queryOne } from '../db/pool.js';
import { asyncH, requireAuth, requireRole } from '../middleware/index.js';

const router = Router();
router.use(requireAuth, requireRole('sponsor'));

// GET /api/sponsor/me — sponsorship summary + deliverables
router.get('/me', asyncH(async (req, res) => {
  const sponsor = await queryOne(
    `SELECT s.*, t.name AS tier_name FROM sponsors s
     LEFT JOIN sponsor_tiers t ON t.id = s.tier_id
     WHERE s.user_id = :uid`, { uid: req.user.id });
  if (!sponsor) return res.json(null);

  const deliverables = await query(
    'SELECT id, label, status FROM sponsor_deliverables WHERE sponsor_id = :sid ORDER BY id',
    { sid: sponsor.id });

  const payments = await query(
    "SELECT ref, amount, currency, method, status, created_at FROM payments WHERE module='sponsor' AND entity_id = :sid ORDER BY created_at DESC",
    { sid: sponsor.id });

  res.json({ sponsor, deliverables, payments });
}));

export default router;
