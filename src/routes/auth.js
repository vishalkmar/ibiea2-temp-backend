import { Router } from 'express';
import { queryOne } from '../db/pool.js';
import { signToken, comparePassword } from '../utils/auth.js';
import { asyncH, requireAuth } from '../middleware/index.js';

const router = Router();

// POST /api/auth/login — email + password → JWT (no OTP)
router.post('/login', asyncH(async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });

  const user = await queryOne('SELECT * FROM users WHERE email = :email', { email });
  if (!user || !user.password_hash) return res.status(401).json({ error: 'Invalid email or password' });

  const ok = await comparePassword(password, user.password_hash);
  if (!ok) return res.status(401).json({ error: 'Invalid email or password' });

  if (user.status === 'suspended') return res.status(403).json({ error: 'Account suspended' });

  const token = signToken({ id: user.id, email: user.email, role: user.role });
  res.json({
    token,
    user: { id: user.id, name: user.name, email: user.email, role: user.role, company: user.company },
  });
}));

// GET /api/auth/me — current user
router.get('/me', requireAuth, asyncH(async (req, res) => {
  const user = await queryOne('SELECT id, name, email, role, company FROM users WHERE id = :id', { id: req.user.id });
  res.json({ user });
}));

export default router;
