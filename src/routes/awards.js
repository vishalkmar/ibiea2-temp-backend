import { Router } from 'express';
import { query, queryOne } from '../db/pool.js';
import { asyncH } from '../middleware/index.js';
import { sendNominationAck } from '../services/notifications.js';

const router = Router();

// POST /api/awards/nominations — submit a nomination (WRD §12.2)
router.post('/nominations', asyncH(async (req, res) => {
  const { category_id, nominee, email, phone, nom_type, submission, attachments } = req.body;
  if (!category_id || !nominee) return res.status(400).json({ error: 'Category and nominee are required' });

  const result = await query(
    `INSERT INTO nominations (category_id, nominee, email, phone, nom_type, submission, attachments)
     VALUES (:category_id, :nominee, :email, :phone, :nom_type, :submission, :attachments)`,
    {
      category_id, nominee, email: email || null, phone: phone || null,
      nom_type: nom_type === 'third_party' ? 'third_party' : 'self',
      submission: submission || null,
      attachments: attachments ? JSON.stringify(attachments) : null,
    });

  const cat = await queryOne('SELECT name FROM award_categories WHERE id = :id', { id: category_id });
  await sendNominationAck({ nominee, email, category: cat?.name || category_id });

  res.status(201).json({ id: result.insertId, message: 'Nomination submitted. A confirmation email is on its way.' });
}));

export default router;
