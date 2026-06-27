import path from 'node:path';
import { Router } from 'express';
import { query, queryOne } from '../db/pool.js';
import { asyncH, requireAuth, requireRole } from '../middleware/index.js';
import { hashPassword } from '../utils/auth.js';
import { upload, UPLOAD_DIR } from '../config/uploads.js';
import { storeUpload, deleteStored } from '../services/storage.js';

const router = Router();

// All admin routes require auth + an admin role.
router.use(requireAuth, requireRole('super_admin', 'ops_admin', 'finance_admin'));

// Role shortcuts (WRD §14.7 matrix)
const opsOrSuper = requireRole('super_admin', 'ops_admin');
const superOnly = requireRole('super_admin');
const financeOrSuper = requireRole('super_admin', 'finance_admin');

// ---- Dashboard summary ----
router.get('/overview', asyncH(async (req, res) => {
  const [regs] = await query('SELECT COUNT(*) AS c FROM registrations');
  const [exh] = await query('SELECT COUNT(*) AS c FROM exhibitors');
  const [spn] = await query('SELECT COUNT(*) AS c FROM sponsors');
  const [noms] = await query('SELECT COUNT(*) AS c FROM nominations');
  const summary = { registrations: regs.c, exhibitors: exh.c, sponsors: spn.c, nominations: noms.c };

  // Finance figures hidden from ops admin
  if (req.user.role !== 'ops_admin') {
    const [f] = await query(
      `SELECT
         COALESCE(SUM(CASE WHEN status='paid' THEN amount END),0) AS collected,
         COALESCE(SUM(CASE WHEN status IN ('initiated','pending_verification') THEN amount END),0) AS outstanding,
         COALESCE(SUM(CASE WHEN method='cashfree' AND status='paid' THEN amount END),0) AS cashfree,
         COALESCE(SUM(CASE WHEN method='bank_transfer' AND status='paid' THEN amount END),0) AS bank_transfer
       FROM payments`);
    summary.revenueCollected = Number(f.collected);
    summary.outstanding = Number(f.outstanding);
    summary.cashfree = Number(f.cashfree);
    summary.bankTransfer = Number(f.bank_transfer);
  }
  res.json(summary);
}));

// ---- Registrations (finance = view only) ----
router.get('/registrations', asyncH(async (req, res) => {
  const rows = await query('SELECT * FROM registrations ORDER BY created_at DESC LIMIT 500');
  res.json(rows);
}));

router.patch('/registrations/:id', opsOrSuper, asyncH(async (req, res) => {
  const reg = await queryOne('SELECT * FROM registrations WHERE id = :id', { id: req.params.id });
  if (!reg) return res.status(404).json({ error: 'Registration not found' });
  const { name, email, phone, company, designation, reg_type, status } = req.body;
  await query(
    `UPDATE registrations SET name = COALESCE(:name, name), email = COALESCE(:email, email),
       phone = COALESCE(:phone, phone), company = COALESCE(:company, company),
       designation = COALESCE(:designation, designation), reg_type = COALESCE(:reg_type, reg_type),
       status = COALESCE(:status, status) WHERE id = :id`,
    { name: name ?? null, email: email ?? null, phone: phone ?? null, company: company ?? null,
      designation: designation ?? null, reg_type: reg_type ?? null, status: status ?? null, id: req.params.id });
  res.json({ id: req.params.id, message: 'Registration updated' });
}));

router.delete('/registrations/:id', opsOrSuper, asyncH(async (req, res) => {
  await query('DELETE FROM registrations WHERE id = :id', { id: req.params.id });
  res.json({ id: req.params.id, message: 'Registration removed' });
}));

router.post('/registrations/:id/resend', opsOrSuper, asyncH(async (req, res) => {
  const reg = await queryOne('SELECT * FROM registrations WHERE id = :id', { id: req.params.id });
  if (!reg) return res.status(404).json({ error: 'Registration not found' });
  const { sendRegistrationConfirmation } = await import('../services/notifications.js');
  await sendRegistrationConfirmation({ name: reg.name, email: reg.email, phone: reg.phone, reg_code: reg.reg_code, reg_type: reg.reg_type });
  res.json({ message: 'Ticket resent' });
}));

// ---- Event analytics (real aggregates) ----
router.get('/analytics', asyncH(async (req, res) => {
  const [regTotal] = await query('SELECT COUNT(*) AS c FROM registrations');
  const [leadTotal] = await query('SELECT COUNT(*) AS c FROM leads');
  const [meetTotal] = await query('SELECT COUNT(*) AS c FROM meetings');
  const [nomTotal] = await query('SELECT COUNT(*) AS c FROM nominations');

  const regByWeek = await query(
    `SELECT DATE_FORMAT(created_at, '%x-W%v') AS label, COUNT(*) AS value
     FROM registrations GROUP BY label ORDER BY label`);
  const exBySegment = await query(
    `SELECT s.name AS label, COUNT(*) AS value FROM exhibitors e
     JOIN segments s ON s.id = e.segment_id GROUP BY s.name ORDER BY value DESC LIMIT 8`);
  const pkgPopularity = await query(
    `SELECT p.name AS label, COUNT(*) AS value FROM exhibitors e
     JOIN exhibitor_packages p ON p.id = e.package_id GROUP BY p.name ORDER BY value DESC`);
  const nomByCategory = await query(
    `SELECT c.name AS label, COUNT(*) AS value FROM nominations n
     JOIN award_categories c ON c.id = n.category_id GROUP BY c.name ORDER BY value DESC LIMIT 6`);
  const [stalls] = await query("SELECT COUNT(*) AS total, SUM(status='booked') AS booked FROM stalls");

  res.json({
    totals: { registrations: regTotal.c, leads: leadTotal.c, meetings: meetTotal.c, nominations: nomTotal.c },
    regByWeek, exBySegment, pkgPopularity, nomByCategory,
    floor: { total: Number(stalls.total), booked: Number(stalls.booked || 0) },
  });
}));

// ---- Exhibitors ----
router.get('/exhibitors', asyncH(async (req, res) => {
  const rows = await query(
    `SELECT e.*, s.name AS segment_name, p.name AS package_name,
       (SELECT COUNT(*) FROM passes WHERE exhibitor_id = e.id) AS passes_used
     FROM exhibitors e LEFT JOIN segments s ON s.id = e.segment_id
     LEFT JOIN exhibitor_packages p ON p.id = e.package_id ORDER BY e.created_at DESC`);
  res.json(rows);
}));

// View the passes an exhibitor has allotted to their staff (admin visibility)
router.get('/exhibitors/:id/passes', asyncH(async (req, res) => {
  const ex = await queryOne('SELECT company, pass_quota FROM exhibitors WHERE id = :id', { id: req.params.id });
  if (!ex) return res.status(404).json({ error: 'Exhibitor not found' });
  const assigned = await query('SELECT id, name, email, role, created_at FROM passes WHERE exhibitor_id = :id ORDER BY id', { id: req.params.id });
  res.json({ company: ex.company, quota: ex.pass_quota || 0, assigned });
}));

// Approve/reject a bank-transfer payment (finance or super) — WRD §10.4
router.post('/payments/:ref/verify', financeOrSuper, asyncH(async (req, res) => {
  const { action } = req.body; // 'approve' | 'reject'
  const pay = await queryOne('SELECT * FROM payments WHERE ref = :ref', { ref: req.params.ref });
  if (!pay) return res.status(404).json({ error: 'Payment not found' });

  const status = action === 'approve' ? 'paid' : 'failed';
  await query('UPDATE payments SET status = :status WHERE ref = :ref', { status, ref: req.params.ref });

  // On approval, confirm the linked exhibitor/sponsor and lock the stall
  if (action === 'approve' && pay.module === 'exhibitor') {
    const ex = await queryOne('SELECT * FROM exhibitors WHERE id = :id', { id: pay.entity_id });
    if (ex) {
      await query("UPDATE exhibitors SET status = 'confirmed' WHERE id = :id", { id: ex.id });
      if (ex.stall_id) await query("UPDATE stalls SET status = 'booked', hold_until = NULL WHERE id = :sid", { sid: ex.stall_id });
    }
  }
  res.json({ ref: req.params.ref, status });
}));

// Create an exhibitor from the admin panel (ops/super). Assigns + books a stall.
router.post('/exhibitors', opsOrSuper, asyncH(async (req, res) => {
  const { company, segment_id, package_id, stall_id, description, logo_url, email, phone, pass_quota } = req.body;
  if (!company) return res.status(400).json({ error: 'Company is required' });

  if (stall_id) {
    const stall = await queryOne('SELECT * FROM stalls WHERE id = :id', { id: stall_id });
    if (!stall) return res.status(404).json({ error: 'Stall not found' });
    if (stall.status === 'booked') return res.status(409).json({ error: 'Stall already booked' });
  }

  const r = await query(
    `INSERT INTO exhibitors (company, segment_id, package_id, stall_id, description, logo_url, email, phone, pass_quota, status)
     VALUES (:company, :segment_id, :package_id, :stall_id, :description, :logo_url, :email, :phone, :pass_quota, 'confirmed')`,
    { company, segment_id: segment_id || null, package_id: package_id || null, stall_id: stall_id || null,
      description: description || null, logo_url: logo_url || null, email: email || null, phone: phone || null,
      pass_quota: Number(pass_quota) || 0 });

  if (stall_id) await query("UPDATE stalls SET status = 'booked', hold_until = NULL WHERE id = :id", { id: stall_id });
  res.status(201).json({ id: r.insertId, message: 'Exhibitor added' });
}));

// Edit / reassign stall (ops/super)
router.patch('/exhibitors/:id', opsOrSuper, asyncH(async (req, res) => {
  const ex = await queryOne('SELECT * FROM exhibitors WHERE id = :id', { id: req.params.id });
  if (!ex) return res.status(404).json({ error: 'Exhibitor not found' });
  const { company, segment_id, package_id, stall_id, description, status, pass_quota } = req.body;

  // Stall reassignment: free the old, book the new
  if (stall_id !== undefined && stall_id !== ex.stall_id) {
    if (ex.stall_id) await query("UPDATE stalls SET status = 'available', hold_until = NULL WHERE id = :id", { id: ex.stall_id });
    if (stall_id) {
      const stall = await queryOne('SELECT * FROM stalls WHERE id = :id', { id: stall_id });
      if (!stall) return res.status(404).json({ error: 'Stall not found' });
      if (stall.status === 'booked') return res.status(409).json({ error: 'Stall already booked' });
      await query("UPDATE stalls SET status = 'booked', hold_until = NULL WHERE id = :id", { id: stall_id });
    }
  }

  await query(
    `UPDATE exhibitors SET company = COALESCE(:company, company), segment_id = :segment_id,
       package_id = :package_id, stall_id = :stall_id, description = COALESCE(:description, description),
       status = COALESCE(:status, status), pass_quota = COALESCE(:pass_quota, pass_quota) WHERE id = :id`,
    { company: company ?? null, segment_id: segment_id ?? ex.segment_id, package_id: package_id ?? ex.package_id,
      stall_id: stall_id === undefined ? ex.stall_id : (stall_id || null),
      description: description ?? null, status: status ?? null,
      pass_quota: pass_quota === undefined || pass_quota === '' ? null : Number(pass_quota), id: req.params.id });
  res.json({ id: req.params.id, message: 'Exhibitor updated' });
}));

router.delete('/exhibitors/:id', opsOrSuper, asyncH(async (req, res) => {
  const ex = await queryOne('SELECT stall_id FROM exhibitors WHERE id = :id', { id: req.params.id });
  if (ex?.stall_id) await query("UPDATE stalls SET status = 'available', hold_until = NULL WHERE id = :id", { id: ex.stall_id });
  await query('DELETE FROM exhibitors WHERE id = :id', { id: req.params.id });
  res.json({ id: req.params.id, message: 'Exhibitor removed' });
}));

// ---- Sponsors ----
router.get('/sponsors', asyncH(async (req, res) => {
  const rows = await query(
    `SELECT s.*, t.name AS tier_name FROM sponsors s
     LEFT JOIN sponsor_tiers t ON t.id = s.tier_id ORDER BY s.created_at DESC`);
  res.json(rows);
}));

router.post('/sponsors', opsOrSuper, asyncH(async (req, res) => {
  const { company, tier_id, logo_url, branding_notes } = req.body;
  if (!company) return res.status(400).json({ error: 'Company is required' });
  const r = await query(
    `INSERT INTO sponsors (company, tier_id, logo_url, branding_notes, status)
     VALUES (:company, :tier_id, :logo_url, :branding_notes, 'confirmed')`,
    { company, tier_id: tier_id || null, logo_url: logo_url || null, branding_notes: branding_notes || null });
  res.status(201).json({ id: r.insertId, message: 'Sponsor added' });
}));

router.patch('/sponsors/:id', opsOrSuper, asyncH(async (req, res) => {
  const sp = await queryOne('SELECT * FROM sponsors WHERE id = :id', { id: req.params.id });
  if (!sp) return res.status(404).json({ error: 'Sponsor not found' });
  const { company, tier_id, status, branding_notes } = req.body;
  await query(
    `UPDATE sponsors SET company = COALESCE(:company, company), tier_id = :tier_id,
       status = COALESCE(:status, status), branding_notes = COALESCE(:branding_notes, branding_notes)
     WHERE id = :id`,
    { company: company ?? null, tier_id: tier_id ?? sp.tier_id, status: status ?? null,
      branding_notes: branding_notes ?? null, id: req.params.id });
  res.json({ id: req.params.id, message: 'Sponsor updated' });
}));

router.delete('/sponsors/:id', opsOrSuper, asyncH(async (req, res) => {
  await query('DELETE FROM sponsors WHERE id = :id', { id: req.params.id });
  res.json({ id: req.params.id, message: 'Sponsor removed' });
}));

// ---- Awardees / winners (ops/super) ----
router.get('/awardees', opsOrSuper, asyncH(async (req, res) => {
  const rows = await query(
    `SELECT n.id, n.nominee, n.company, n.citation, n.edition, c.name AS category, c.grp
     FROM nominations n JOIN award_categories c ON c.id = n.category_id
     WHERE n.is_winner = 1 ORDER BY n.edition DESC, c.sort_order`);
  res.json(rows);
}));

router.post('/awardees', opsOrSuper, asyncH(async (req, res) => {
  const { nominee, company, category_id, citation, edition } = req.body;
  if (!nominee || !category_id) return res.status(400).json({ error: 'Awardee name and category are required' });
  const r = await query(
    `INSERT INTO nominations (category_id, nominee, company, citation, edition, nom_type, shortlisted, is_winner)
     VALUES (:category_id, :nominee, :company, :citation, :edition, 'self', 1, 1)`,
    { category_id, nominee, company: company || null, citation: citation || null, edition: edition || '2026' });
  res.status(201).json({ id: r.insertId, message: 'Awardee added to Hall of Fame' });
}));

router.patch('/awardees/:id', opsOrSuper, asyncH(async (req, res) => {
  const a = await queryOne('SELECT * FROM nominations WHERE id = :id AND is_winner = 1', { id: req.params.id });
  if (!a) return res.status(404).json({ error: 'Awardee not found' });
  const { nominee, company, category_id, citation, edition } = req.body;
  await query(
    `UPDATE nominations SET nominee = COALESCE(:nominee, nominee), company = :company,
       category_id = COALESCE(:category_id, category_id), citation = :citation, edition = COALESCE(:edition, edition)
     WHERE id = :id`,
    { nominee: nominee ?? null, company: company ?? null, category_id: category_id ?? a.category_id,
      citation: citation ?? null, edition: edition ?? null, id: req.params.id });
  res.json({ id: req.params.id, message: 'Awardee updated' });
}));

router.delete('/awardees/:id', opsOrSuper, asyncH(async (req, res) => {
  await query('DELETE FROM nominations WHERE id = :id AND is_winner = 1', { id: req.params.id });
  res.json({ id: req.params.id, message: 'Awardee removed' });
}));

// ---- Floor plan / stalls management (ops/super) ----
router.get('/stalls', opsOrSuper, asyncH(async (req, res) => {
  const rows = await query('SELECT * FROM stalls ORDER BY CAST(SUBSTRING(id,2) AS UNSIGNED)');
  res.json(rows);
}));

// Regenerate the whole floor grid (rows × cols). Frees existing layout.
router.post('/stalls/generate', opsOrSuper, asyncH(async (req, res) => {
  const rows = Math.max(1, Math.min(12, Number(req.body.rows) || 5));
  const cols = Math.max(1, Math.min(12, Number(req.body.cols) || 8));
  // Only wipe stalls not currently booked to a confirmed exhibitor
  await query("DELETE FROM stalls WHERE status <> 'booked'");
  const tiers = ['Startup', 'Standard', 'Premium', 'Developer'];
  let made = 0;
  let n = 1;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const id = `S${n}`;
      const exists = await queryOne('SELECT id FROM stalls WHERE id = :id', { id });
      const tier = tiers[Math.min(Math.floor(col / Math.max(1, Math.ceil(cols / 4))), 3)];
      if (!exists) {
        await query(
          `INSERT INTO stalls (id, label, dimensions, tier, pos_x, pos_y, width, height, proximity, status)
           VALUES (:id, :label, :dim, :tier, :x, :y, 70, 60, :prox, 'available')`,
          { id, label: `Stall ${n}`, dim: tier === 'Developer' ? '6m x 6m' : '4m x 3m', tier,
            x: 60 + col * 90, y: 60 + row * 80,
            prox: row === 0 ? 'Near Main Entrance' : row === rows - 1 ? 'Near Networking Lounge' : 'Central Hall' });
        made++;
      }
      n++;
    }
  }
  const total = await queryOne('SELECT COUNT(*) AS c FROM stalls');
  res.json({ message: `Floor plan set to ${rows}×${cols}`, added: made, total: total.c });
}));

router.delete('/stalls/:id', opsOrSuper, asyncH(async (req, res) => {
  const stall = await queryOne('SELECT status FROM stalls WHERE id = :id', { id: req.params.id });
  if (stall?.status === 'booked') return res.status(409).json({ error: 'Cannot delete a booked stall' });
  await query('DELETE FROM stalls WHERE id = :id', { id: req.params.id });
  res.json({ id: req.params.id, message: 'Stall removed' });
}));

// ---- Awards (ops/super only — finance NO access, WRD §14.7) ----
router.get('/awards/nominations', opsOrSuper, asyncH(async (req, res) => {
  const rows = await query(
    `SELECT n.*, c.name AS category_name FROM nominations n
     JOIN award_categories c ON c.id = n.category_id ORDER BY n.created_at DESC`);
  res.json(rows);
}));

router.post('/awards/nominations/:id/shortlist', opsOrSuper, asyncH(async (req, res) => {
  const { shortlisted = true } = req.body;
  await query('UPDATE nominations SET shortlisted = :s WHERE id = :id', { s: shortlisted ? 1 : 0, id: req.params.id });
  res.json({ id: req.params.id, shortlisted: !!shortlisted });
}));

router.post('/awards/nominations/:id/winner', opsOrSuper, asyncH(async (req, res) => {
  const id = req.params.id;
  const nom = await queryOne('SELECT * FROM nominations WHERE id = :id', { id });
  if (!nom) return res.status(404).json({ error: 'Nomination not found' });
  await query('UPDATE nominations SET is_winner = 1 WHERE id = :id', { id });
  await query("UPDATE award_categories SET status = 'closed' WHERE id = :cid", { cid: nom.category_id });
  res.json({ id, message: 'Winner finalized and pushed to Hall of Fame' });
}));

// ---- Jury management (ops/super) ----
router.get('/jury', opsOrSuper, asyncH(async (req, res) => {
  const rows = await query("SELECT id, name, email, company FROM users WHERE role = 'jury' ORDER BY id");
  res.json(rows);
}));

router.post('/jury', opsOrSuper, asyncH(async (req, res) => {
  const { name, email, categories } = req.body;
  if (!name || !email) return res.status(400).json({ error: 'Name and email required' });
  const exists = await queryOne('SELECT id FROM users WHERE email = :email', { email });
  if (exists) return res.status(409).json({ error: 'A user with this email already exists' });
  const hash = await hashPassword('jury123'); // temp password; juror resets later
  const r = await query(
    `INSERT INTO users (name, email, role, company, password_hash) VALUES (:name, :email, 'jury', :company, :hash)`,
    { name, email, company: categories || null, hash });
  res.status(201).json({ id: r.insertId, name, email });
}));

// ---- Finance reports (finance/super full; ops view-only) ----
router.get('/finance', financeOrSuper, asyncH(async (req, res) => {
  const txns = await query('SELECT * FROM payments ORDER BY created_at DESC LIMIT 500');
  const [byMethod] = await query(
    `SELECT
       COALESCE(SUM(CASE WHEN method='cashfree' AND status='paid' THEN amount END),0) AS cashfree,
       COALESCE(SUM(CASE WHEN method='bank_transfer' AND status='paid' THEN amount END),0) AS bank_transfer,
       COALESCE(SUM(CASE WHEN status='paid' THEN amount END),0) AS collected,
       COALESCE(SUM(CASE WHEN status IN ('initiated','pending_verification') THEN amount END),0) AS outstanding
     FROM payments`);
  res.json({ txns, totals: byMethod });
}));

// ---- CMS / theme (ops/super) ----
router.put('/cms/theme', opsOrSuper, asyncH(async (req, res) => {
  await query(
    "INSERT INTO site_settings (`key`,`value`) VALUES ('theme', :v) ON DUPLICATE KEY UPDATE `value` = :v",
    { v: JSON.stringify(req.body) });
  res.json({ message: 'Theme updated' });
}));

// ---- Users & roles (super only) ----
router.get('/users', superOnly, asyncH(async (req, res) => {
  const rows = await query('SELECT id, name, email, role, company, status FROM users ORDER BY id');
  res.json(rows);
}));

const ASSIGNABLE_ROLES = ['super_admin', 'ops_admin', 'finance_admin', 'jury', 'exhibitor', 'sponsor'];

router.post('/users', superOnly, asyncH(async (req, res) => {
  const { name, email, role, password, company } = req.body;
  if (!name || !email || !role) return res.status(400).json({ error: 'Name, email and role are required' });
  if (!ASSIGNABLE_ROLES.includes(role)) return res.status(400).json({ error: 'Invalid role' });
  const exists = await queryOne('SELECT id FROM users WHERE email = :email', { email });
  if (exists) return res.status(409).json({ error: 'A user with this email already exists' });
  const hash = await hashPassword(password && password.length >= 6 ? password : 'password123');
  const r = await query(
    `INSERT INTO users (name, email, role, company, password_hash) VALUES (:name, :email, :role, :company, :hash)`,
    { name, email, role, company: company || null, hash });
  res.status(201).json({ id: r.insertId, name, email, role, company: company || null, status: 'active' });
}));

router.patch('/users/:id/status', superOnly, asyncH(async (req, res) => {
  const { status } = req.body; // active | suspended
  if (!['active', 'suspended'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
  await query('UPDATE users SET status = :status WHERE id = :id', { status, id: req.params.id });
  res.json({ id: req.params.id, status });
}));

// ---- Exhibitor packages (plans) CRUD (ops/super) ----
function slugId(name) {
  return (name || 'item').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) + '-' + Math.random().toString(36).slice(2, 6);
}
// features may arrive as array or newline/comma string
function normFeatures(f) {
  if (Array.isArray(f)) return f.filter(Boolean);
  if (typeof f === 'string') return f.split(/\r?\n|,/).map((s) => s.trim()).filter(Boolean);
  return [];
}

router.get('/packages', opsOrSuper, asyncH(async (req, res) => {
  const rows = await query('SELECT * FROM exhibitor_packages ORDER BY popular DESC, name');
  res.json(rows);
}));
router.post('/packages', opsOrSuper, asyncH(async (req, res) => {
  const { name, features, popular, themed } = req.body;
  if (!name) return res.status(400).json({ error: 'Name is required' });
  const id = slugId(name);
  await query(
    `INSERT INTO exhibitor_packages (id, name, features, popular, themed) VALUES (:id,:name,:features,:popular,:themed)`,
    { id, name, features: JSON.stringify(normFeatures(features)), popular: popular ? 1 : 0, themed: themed ? 1 : 0 });
  res.status(201).json({ id, message: 'Package created' });
}));
router.patch('/packages/:id', opsOrSuper, asyncH(async (req, res) => {
  const { name, features, popular, themed } = req.body;
  await query(
    `UPDATE exhibitor_packages SET name = COALESCE(:name, name),
       features = :features, popular = :popular, themed = :themed WHERE id = :id`,
    { name: name ?? null, features: JSON.stringify(normFeatures(features)), popular: popular ? 1 : 0, themed: themed ? 1 : 0, id: req.params.id });
  res.json({ id: req.params.id, message: 'Package updated' });
}));
router.delete('/packages/:id', opsOrSuper, asyncH(async (req, res) => {
  await query('DELETE FROM exhibitor_packages WHERE id = :id', { id: req.params.id });
  res.json({ id: req.params.id, message: 'Package removed' });
}));

// ---- Sponsor tiers (plans) CRUD (ops/super) ----
router.get('/tiers', opsOrSuper, asyncH(async (req, res) => {
  const rows = await query('SELECT * FROM sponsor_tiers ORDER BY sort_order, name');
  res.json(rows);
}));
router.post('/tiers', opsOrSuper, asyncH(async (req, res) => {
  const { name, scope, sort_order } = req.body;
  if (!name) return res.status(400).json({ error: 'Name is required' });
  const id = slugId(name);
  await query(
    `INSERT INTO sponsor_tiers (id, name, scope, sort_order) VALUES (:id,:name,:scope,:so)`,
    { id, name, scope: scope || null, so: Number(sort_order) || 0 });
  res.status(201).json({ id, message: 'Tier created' });
}));
router.patch('/tiers/:id', opsOrSuper, asyncH(async (req, res) => {
  const { name, scope, sort_order } = req.body;
  await query(
    `UPDATE sponsor_tiers SET name = COALESCE(:name, name), scope = :scope, sort_order = :so WHERE id = :id`,
    { name: name ?? null, scope: scope ?? null, so: sort_order === undefined ? 0 : Number(sort_order), id: req.params.id });
  res.json({ id: req.params.id, message: 'Tier updated' });
}));
router.delete('/tiers/:id', opsOrSuper, asyncH(async (req, res) => {
  await query('DELETE FROM sponsor_tiers WHERE id = :id', { id: req.params.id });
  res.json({ id: req.params.id, message: 'Tier removed' });
}));

// ---- Tax invoice upload for an exhibitor (finance/super) ----
router.post('/exhibitors/:id/invoice', financeOrSuper, upload.single('file'), asyncH(async (req, res) => {
  const ex = await queryOne('SELECT * FROM exhibitors WHERE id = :id', { id: req.params.id });
  if (!ex) return res.status(404).json({ error: 'Exhibitor not found' });
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  // Remove a previous invoice if present
  if (ex.invoice_public_id || ex.invoice_filename) {
    await deleteStored({ publicId: ex.invoice_public_id, localPath: ex.invoice_filename ? path.join(UPLOAD_DIR, ex.invoice_filename) : null });
  }
  const stored = await storeUpload(req.file, 'invoices');
  await query(
    `UPDATE exhibitors SET invoice_url = :url, invoice_public_id = :pid, invoice_name = :name, invoice_filename = :fn WHERE id = :id`,
    { url: stored.url, pid: stored.publicId, name: req.file.originalname,
      fn: stored.provider === 'local' ? req.file.filename : null, id: req.params.id });
  res.status(201).json({ message: 'Invoice uploaded' });
}));

router.delete('/exhibitors/:id/invoice', financeOrSuper, asyncH(async (req, res) => {
  const ex = await queryOne('SELECT * FROM exhibitors WHERE id = :id', { id: req.params.id });
  if (ex) {
    await deleteStored({ publicId: ex.invoice_public_id, localPath: ex.invoice_filename ? path.join(UPLOAD_DIR, ex.invoice_filename) : null });
    await query('UPDATE exhibitors SET invoice_url=NULL, invoice_public_id=NULL, invoice_name=NULL, invoice_filename=NULL WHERE id = :id', { id: req.params.id });
  }
  res.json({ message: 'Invoice removed' });
}));

// ---- Sponsor branding deliverables management (ops/super) ----
router.get('/sponsors/:id/deliverables', opsOrSuper, asyncH(async (req, res) => {
  const rows = await query('SELECT id, label, status, proof_url FROM sponsor_deliverables WHERE sponsor_id = :id ORDER BY id', { id: req.params.id });
  res.json(rows);
}));
router.post('/sponsors/:id/deliverables', opsOrSuper, asyncH(async (req, res) => {
  const { label, status } = req.body;
  if (!label) return res.status(400).json({ error: 'Label is required' });
  const r = await query(
    `INSERT INTO sponsor_deliverables (sponsor_id, label, status) VALUES (:sid, :label, :status)`,
    { sid: req.params.id, label, status: status || 'pending' });
  res.status(201).json({ id: r.insertId, message: 'Deliverable added' });
}));
router.patch('/deliverables/:id', opsOrSuper, asyncH(async (req, res) => {
  const { label, status } = req.body;
  await query(
    `UPDATE sponsor_deliverables SET label = COALESCE(:label, label), status = COALESCE(:status, status) WHERE id = :id`,
    { label: label ?? null, status: status ?? null, id: req.params.id });
  res.json({ id: req.params.id, message: 'Deliverable updated' });
}));
router.post('/deliverables/:id/proof', opsOrSuper, upload.single('file'), asyncH(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  const d = await queryOne('SELECT * FROM sponsor_deliverables WHERE id = :id', { id: req.params.id });
  if (!d) return res.status(404).json({ error: 'Deliverable not found' });
  if (d.proof_public_id) await deleteStored({ publicId: d.proof_public_id });
  const stored = await storeUpload(req.file, 'deliverables');
  await query('UPDATE sponsor_deliverables SET proof_url = :url, proof_public_id = :pid, status = :status WHERE id = :id',
    { url: stored.url, pid: stored.publicId, status: 'delivered', id: req.params.id });
  res.status(201).json({ message: 'Proof uploaded' });
}));
router.delete('/deliverables/:id', opsOrSuper, asyncH(async (req, res) => {
  await query('DELETE FROM sponsor_deliverables WHERE id = :id', { id: req.params.id });
  res.json({ id: req.params.id, message: 'Deliverable removed' });
}));

export default router;
