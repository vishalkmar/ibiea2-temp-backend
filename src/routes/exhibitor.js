import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { query, queryOne } from '../db/pool.js';
import { asyncH, requireAuth, requireRole } from '../middleware/index.js';
import { upload, UPLOAD_DIR } from '../config/uploads.js';
import { storeUpload, deleteStored } from '../services/storage.js';

const router = Router();
const onlyExhibitor = requireRole('exhibitor');

// Resolve the current user's exhibitor record (or null).
async function myExhibitor(userId) {
  return queryOne('SELECT * FROM exhibitors WHERE user_id = :uid', { uid: userId });
}

// POST /api/exhibitor/stalls/:id/hold — soft-hold a stall (15 min, WRD §10.3)
router.post('/stalls/:id/hold', asyncH(async (req, res) => {
  const id = req.params.id;
  const stall = await queryOne('SELECT * FROM stalls WHERE id = :id', { id });
  if (!stall) return res.status(404).json({ error: 'Stall not found' });

  // Available, or a previous hold that has expired
  const expired = stall.hold_until && new Date(stall.hold_until) < new Date();
  if (stall.status === 'booked') return res.status(409).json({ error: 'Stall already booked' });
  if (stall.status === 'reserved' && !expired) return res.status(409).json({ error: 'Stall is currently on hold' });

  const holdUntil = new Date(Date.now() + 15 * 60000);
  await query(
    `UPDATE stalls SET status = 'reserved', hold_until = :holdUntil WHERE id = :id`,
    { holdUntil, id });

  res.json({ id, status: 'reserved', hold_until: holdUntil, message: 'Stall held for 15 minutes.' });
}));

// --- Authenticated exhibitor self-service below ---
router.use(requireAuth, onlyExhibitor);

// GET /api/exhibitor/me — booking summary
router.get('/me', asyncH(async (req, res) => {
  const ex = await queryOne(
    `SELECT e.*, p.name AS package_name, s.label AS stall_label, s.dimensions
     FROM exhibitors e
     LEFT JOIN exhibitor_packages p ON p.id = e.package_id
     LEFT JOIN stalls s ON s.id = e.stall_id
     WHERE e.user_id = :uid`, { uid: req.user.id });
  res.json(ex || null);
}));

// GET /api/exhibitor/leads
router.get('/leads', asyncH(async (req, res) => {
  const ex = await queryOne('SELECT id FROM exhibitors WHERE user_id = :uid', { uid: req.user.id });
  if (!ex) return res.json([]);
  const rows = await query('SELECT * FROM leads WHERE exhibitor_id = :eid ORDER BY captured_at DESC', { eid: ex.id });
  res.json(rows);
}));

// POST /api/exhibitor/leads — capture a lead (lead scanner / manual, WRD §10.6/§15.4)
router.post('/leads', asyncH(async (req, res) => {
  const ex = await queryOne('SELECT id FROM exhibitors WHERE user_id = :uid', { uid: req.user.id });
  if (!ex) return res.status(400).json({ error: 'No exhibitor profile' });

  const { reg_code, visitor_name, company, designation, email, phone, source, note } = req.body;

  // If a reg_code (QR scan) is provided, enrich from the registration
  let lead = { visitor_name, company, designation, email, phone };
  if (reg_code) {
    const reg = await queryOne('SELECT * FROM registrations WHERE reg_code = :code', { code: reg_code });
    if (reg) lead = { visitor_name: reg.name, company: reg.company, designation: reg.designation, email: reg.email, phone: reg.phone };
  }

  const result = await query(
    `INSERT INTO leads (exhibitor_id, visitor_name, company, designation, email, phone, source, note)
     VALUES (:eid, :visitor_name, :company, :designation, :email, :phone, :source, :note)`,
    { eid: ex.id, ...lead, source: source || 'scan', note: note || null });

  res.status(201).json({ id: result.insertId, message: 'Lead captured' });
}));

// POST /api/exhibitor/projects — add a developer project (2026 theme)
router.post('/projects', asyncH(async (req, res) => {
  const ex = await queryOne('SELECT id FROM exhibitors WHERE user_id = :uid', { uid: req.user.id });
  if (!ex) return res.status(400).json({ error: 'No exhibitor profile' });

  const { name, location, proj_type, launch_status, description, images } = req.body;
  if (!name) return res.status(400).json({ error: 'Project name required' });

  const result = await query(
    `INSERT INTO developer_projects (exhibitor_id, name, location, proj_type, launch_status, description, images)
     VALUES (:eid, :name, :location, :proj_type, :launch_status, :description, :images)`,
    { eid: ex.id, name, location: location || null, proj_type: proj_type || 'Residential',
      launch_status: launch_status || 'Upcoming', description: description || null,
      images: images ? JSON.stringify(images) : null });

  res.status(201).json({ id: result.insertId });
}));

// ---- Company profile update (feeds public directory) ----
router.patch('/profile', asyncH(async (req, res) => {
  const ex = await myExhibitor(req.user.id);
  if (!ex) return res.status(400).json({ error: 'No exhibitor profile' });
  const { company, segment_id, description, email, phone, logo_url } = req.body;
  await query(
    `UPDATE exhibitors SET company = COALESCE(:company, company), segment_id = COALESCE(:segment_id, segment_id),
       description = COALESCE(:description, description), email = COALESCE(:email, email),
       phone = COALESCE(:phone, phone), logo_url = COALESCE(:logo_url, logo_url) WHERE id = :id`,
    { company: company ?? null, segment_id: segment_id ?? null, description: description ?? null,
      email: email ?? null, phone: phone ?? null, logo_url: logo_url ?? null, id: ex.id });
  res.json({ message: 'Profile updated' });
}));

// ---- Developer projects (list / delete; POST already above) ----
router.get('/projects', asyncH(async (req, res) => {
  const ex = await myExhibitor(req.user.id);
  if (!ex) return res.json([]);
  const rows = await query('SELECT * FROM developer_projects WHERE exhibitor_id = :eid ORDER BY id', { eid: ex.id });
  res.json(rows);
}));

router.delete('/projects/:id', asyncH(async (req, res) => {
  const ex = await myExhibitor(req.user.id);
  if (!ex) return res.status(400).json({ error: 'No exhibitor profile' });
  await query('DELETE FROM developer_projects WHERE id = :id AND exhibitor_id = :eid', { id: req.params.id, eid: ex.id });
  res.json({ message: 'Project removed' });
}));

// ---- AI Matchmaking: suggest complementary exhibitors ----
const COMPLEMENTS = {
  developers: ['materials', 'builders', 'finance', 'architects'],
  builders: ['materials', 'infrastructure', 'developers'],
  materials: ['builders', 'developers', 'architects'],
  interior: ['decor', 'smarthome', 'developers'],
  decor: ['interior', 'developers'],
  smarthome: ['developers', 'interior', 'proptech'],
  architects: ['developers', 'materials', 'infrastructure'],
  infrastructure: ['builders', 'finance'],
  finance: ['developers', 'proptech'],
  proptech: ['developers', 'finance', 'smarthome'],
  consultants: ['developers', 'finance'],
};

router.get('/matches', asyncH(async (req, res) => {
  const ex = await myExhibitor(req.user.id);
  if (!ex) return res.json([]);
  const wanted = COMPLEMENTS[ex.segment_id] || [];
  // Suggest confirmed exhibitors in complementary segments (excluding self)
  const rows = await query(
    `SELECT e.id, e.company, e.segment_id, s.name AS segment_name
     FROM exhibitors e LEFT JOIN segments s ON s.id = e.segment_id
     WHERE e.status = 'confirmed' AND e.id <> :self
     ORDER BY (e.segment_id IN (${wanted.map((_, i) => `:w${i}`).join(',') || "''"})) DESC, e.company
     LIMIT 6`,
    { self: ex.id, ...Object.fromEntries(wanted.map((w, i) => [`w${i}`, w])) });
  const scored = rows.map((r) => ({
    ...r,
    score: wanted.includes(r.segment_id) ? 80 + Math.floor(Math.random() * 18) : 55 + Math.floor(Math.random() * 20),
    reason: wanted.includes(r.segment_id) ? `Complements your ${ex.segment_id} focus` : 'Potential cross-industry connection',
  })).sort((a, b) => b.score - a.score);
  res.json(scored);
}));

// ---- Meetings (request / list / respond) ----
router.get('/meetings', asyncH(async (req, res) => {
  const ex = await myExhibitor(req.user.id);
  if (!ex) return res.json([]);
  const rows = await query('SELECT * FROM meetings WHERE requester_exhibitor_id = :eid ORDER BY created_at DESC', { eid: ex.id });
  res.json(rows);
}));

router.post('/meetings', asyncH(async (req, res) => {
  const ex = await myExhibitor(req.user.id);
  if (!ex) return res.status(400).json({ error: 'No exhibitor profile' });
  const { target_company, day, slot } = req.body;
  if (!target_company) return res.status(400).json({ error: 'Target company required' });
  const r = await query(
    `INSERT INTO meetings (requester_exhibitor_id, target_company, day, slot) VALUES (:eid, :tc, :day, :slot)`,
    { eid: ex.id, tc: target_company, day: day || 'Day 1', slot: slot || '14:00' });
  res.status(201).json({ id: r.insertId, message: 'Meeting requested' });
}));

router.patch('/meetings/:id', asyncH(async (req, res) => {
  const ex = await myExhibitor(req.user.id);
  const { status } = req.body;
  if (!['pending', 'confirmed', 'declined'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
  await query('UPDATE meetings SET status = :status WHERE id = :id AND requester_exhibitor_id = :eid', { status, id: req.params.id, eid: ex.id });
  res.json({ id: req.params.id, status });
}));

// ---- Passes (assigned by exhibitor within admin-set quota) ----
router.get('/passes', asyncH(async (req, res) => {
  const ex = await myExhibitor(req.user.id);
  if (!ex) return res.json({ quota: 0, assigned: [] });
  const assigned = await query('SELECT id, name, email, role FROM passes WHERE exhibitor_id = :eid ORDER BY id', { eid: ex.id });
  res.json({ quota: ex.pass_quota || 0, assigned });
}));

router.post('/passes', asyncH(async (req, res) => {
  const ex = await myExhibitor(req.user.id);
  if (!ex) return res.status(400).json({ error: 'No exhibitor profile' });
  const [{ c }] = await query('SELECT COUNT(*) AS c FROM passes WHERE exhibitor_id = :eid', { eid: ex.id });
  if (c >= (ex.pass_quota || 0)) return res.status(409).json({ error: `Pass quota reached (${ex.pass_quota}). Contact the organisers to increase it.` });

  const { name, email, role } = req.body;
  if (!name) return res.status(400).json({ error: 'Staff name is required' });
  const r = await query(
    'INSERT INTO passes (exhibitor_id, name, email, role) VALUES (:eid, :name, :email, :role)',
    { eid: ex.id, name, email: email || null, role: role || null });
  res.status(201).json({ id: r.insertId, message: 'Pass assigned' });
}));

router.delete('/passes/:id', asyncH(async (req, res) => {
  const ex = await myExhibitor(req.user.id);
  if (!ex) return res.status(400).json({ error: 'No exhibitor profile' });
  await query('DELETE FROM passes WHERE id = :id AND exhibitor_id = :eid', { id: req.params.id, eid: ex.id });
  res.json({ id: req.params.id, message: 'Pass revoked' });
}));

// ---- Documents (upload / list / download) ----
router.get('/documents', asyncH(async (req, res) => {
  const ex = await myExhibitor(req.user.id);
  if (!ex) return res.json([]);
  const rows = await query('SELECT id, label, original_name, mime, size_bytes, url, provider, uploaded_at FROM documents WHERE exhibitor_id = :eid ORDER BY uploaded_at DESC', { eid: ex.id });
  res.json(rows);
}));

router.post('/documents', upload.single('file'), asyncH(async (req, res) => {
  const ex = await myExhibitor(req.user.id);
  if (!ex) return res.status(400).json({ error: 'No exhibitor profile' });
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

  // Cloudinary if configured, else local disk
  const stored = await storeUpload(req.file, 'documents');
  const r = await query(
    `INSERT INTO documents (exhibitor_id, label, filename, original_name, mime, size_bytes, url, public_id, provider)
     VALUES (:eid, :label, :filename, :original, :mime, :size, :url, :pid, :provider)`,
    { eid: ex.id, label: req.body.label || req.file.originalname, filename: req.file.filename,
      original: req.file.originalname, mime: req.file.mimetype, size: req.file.size,
      url: stored.url, pid: stored.publicId, provider: stored.provider });
  res.status(201).json({ id: r.insertId, message: 'Document uploaded' });
}));

router.get('/documents/:id/download', asyncH(async (req, res) => {
  const ex = await myExhibitor(req.user.id);
  if (!ex) return res.status(404).json({ error: 'Not found' });
  const doc = await queryOne('SELECT * FROM documents WHERE id = :id AND exhibitor_id = :eid', { id: req.params.id, eid: ex.id });
  if (!doc) return res.status(404).json({ error: 'Document not found' });
  if (doc.url) return res.redirect(doc.url); // Cloudinary-hosted
  const fp = path.join(UPLOAD_DIR, doc.filename);
  if (!fs.existsSync(fp)) return res.status(404).json({ error: 'File missing on server' });
  res.download(fp, doc.original_name || doc.filename);
}));

router.delete('/documents/:id', asyncH(async (req, res) => {
  const ex = await myExhibitor(req.user.id);
  if (!ex) return res.status(400).json({ error: 'No exhibitor profile' });
  const doc = await queryOne('SELECT * FROM documents WHERE id = :id AND exhibitor_id = :eid', { id: req.params.id, eid: ex.id });
  if (doc) {
    await deleteStored({ publicId: doc.public_id, localPath: doc.filename ? path.join(UPLOAD_DIR, doc.filename) : null });
    await query('DELETE FROM documents WHERE id = :id', { id: doc.id });
  }
  res.json({ id: req.params.id, message: 'Document deleted' });
}));

// ---- Generated invoice (printable HTML — real booking/payment data) ----
router.get('/invoice', asyncH(async (req, res) => {
  const ex = await queryOne(
    `SELECT e.*, p.name AS package_name FROM exhibitors e
     LEFT JOIN exhibitor_packages p ON p.id = e.package_id WHERE e.user_id = :uid`, { uid: req.user.id });
  if (!ex) return res.status(404).send('No exhibitor record');
  const pay = await queryOne("SELECT * FROM payments WHERE module='exhibitor' AND entity_id = :id ORDER BY created_at DESC LIMIT 1", { id: ex.id });

  const amount = pay ? `${pay.currency} ${Number(pay.amount).toLocaleString()}` : 'Shared privately';
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Invoice ${ex.id}</title>
  <style>body{font-family:Georgia,serif;color:#0B1438;max-width:760px;margin:40px auto;padding:0 24px}
  .hd{display:flex;justify-content:space-between;border-bottom:3px solid #D4AF37;padding-bottom:16px}
  .gold{color:#C89B1D}h1{margin:0}table{width:100%;border-collapse:collapse;margin-top:24px}
  td,th{text-align:left;padding:10px;border-bottom:1px solid #ddd}.tot{font-size:20px;font-weight:bold}
  .btn{margin-top:24px}@media print{.btn{display:none}}</style></head>
  <body><div class="hd"><div><h1>IBIEA <span class="gold">2.0</span></h1><p>Tax Invoice</p></div>
  <div style="text-align:right"><p><strong>Invoice #INV-${String(ex.id).padStart(4,'0')}</strong></p>
  <p>${new Date().toLocaleDateString()}</p></div></div>
  <p style="margin-top:24px"><strong>Billed To:</strong><br>${ex.company}<br>${ex.email || ''}</p>
  <table><tr><th>Description</th><th>Stall</th><th>Amount</th></tr>
  <tr><td>${ex.package_name || 'Exhibitor Package'}</td><td>${ex.stall_id || '—'}</td><td>${amount}</td></tr></table>
  <p class="tot" style="text-align:right;margin-top:16px">Total: ${amount}</p>
  <p style="color:#888;margin-top:8px">Status: ${pay ? pay.status : 'pending'}</p>
  <button class="btn" onclick="window.print()">Print / Save as PDF</button>
  <p style="margin-top:40px;color:#888;font-size:13px">IBIEA 2.0 — A Traveon Flagship Event · ${ex.email ? '' : ''}</p>
  </body></html>`;
  res.type('html').send(html);
}));

export default router;
