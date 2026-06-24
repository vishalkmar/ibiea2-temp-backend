import { Router } from 'express';
import { query, queryOne } from '../db/pool.js';
import { asyncH } from '../middleware/index.js';

const router = Router();

// Public reference data for the frontend (theme layer, segments, packages, etc.)

router.get('/theme', asyncH(async (req, res) => {
  const row = await queryOne("SELECT `value` FROM site_settings WHERE `key` = 'theme'");
  res.json(row?.value || {});
}));

router.get('/segments', asyncH(async (req, res) => {
  const rows = await query('SELECT * FROM segments ORDER BY sort_order');
  res.json(rows);
}));

router.get('/packages', asyncH(async (req, res) => {
  // Never expose pricing publicly (WRD policy) — internal_price_note omitted.
  const rows = await query('SELECT id, name, features, popular, themed FROM exhibitor_packages');
  res.json(rows);
}));

router.get('/sponsor-tiers', asyncH(async (req, res) => {
  const rows = await query('SELECT * FROM sponsor_tiers ORDER BY sort_order');
  res.json(rows);
}));

router.get('/award-categories', asyncH(async (req, res) => {
  const rows = await query('SELECT * FROM award_categories ORDER BY sort_order');
  res.json(rows);
}));

// Floor plan — stalls with status (no pricing)
router.get('/stalls', asyncH(async (req, res) => {
  const rows = await query('SELECT id, label, dimensions, tier, pos_x, pos_y, width, height, proximity, status FROM stalls');
  res.json(rows);
}));

// Public exhibitor directory (confirmed only)
router.get('/exhibitors', asyncH(async (req, res) => {
  const { segment } = req.query;
  let sql = `SELECT e.id, e.company, e.description, e.logo_url, e.segment_id, s.name AS segment_name, s.icon
             FROM exhibitors e LEFT JOIN segments s ON s.id = e.segment_id
             WHERE e.status = 'confirmed'`;
  const params = {};
  if (segment) { sql += ' AND e.segment_id = :segment'; params.segment = segment; }
  const rows = await query(sql, params);
  res.json(rows);
}));

// Featured developer projects (2026 theme carousel)
router.get('/developer-projects', asyncH(async (req, res) => {
  const rows = await query(
    `SELECT dp.*, e.company FROM developer_projects dp
     JOIN exhibitors e ON e.id = dp.exhibitor_id
     WHERE dp.featured = 1 OR e.segment_id = 'developers' LIMIT 12`);
  res.json(rows);
}));

// Public confirmed sponsors (for showcase, grouped by tier)
router.get('/sponsors', asyncH(async (req, res) => {
  const rows = await query(
    `SELECT s.id, s.company, s.logo_url, s.tier_id, t.name AS tier_name, t.sort_order
     FROM sponsors s LEFT JOIN sponsor_tiers t ON t.id = s.tier_id
     WHERE s.status = 'confirmed' ORDER BY t.sort_order, s.company`);
  res.json(rows);
}));

// Hall of Fame — winners
router.get('/awardees', asyncH(async (req, res) => {
  const rows = await query(
    `SELECT n.id, n.nominee, n.company, n.citation, n.edition, n.category_id, c.name AS category, c.grp
     FROM nominations n JOIN award_categories c ON c.id = n.category_id
     WHERE n.is_winner = 1 ORDER BY n.edition DESC, c.sort_order`);
  res.json(rows);
}));

export default router;
