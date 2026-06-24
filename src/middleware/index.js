import { verifyToken } from '../utils/auth.js';

// Attaches req.user if a valid Bearer token is present; otherwise 401.
export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Authentication required' });
  try {
    req.user = verifyToken(token);
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

// Restricts a route to specific roles. Enforced at API level (WRD §17.2).
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
    next();
  };
}

// Any admin tier.
export const requireAdmin = requireRole('super_admin', 'ops_admin', 'finance_admin');

// Async route wrapper so thrown errors hit the error handler.
export const asyncH = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Central error handler.
export function errorHandler(err, req, res, _next) {
  console.error('API error:', err.message);
  const status = err.status || 500;
  const body = { error: err.message || 'Internal server error' };
  if (process.env.DEBUG_ERRORS) {
    body.code = err.code;
    body.detail = err.sqlMessage || String(err);
  }
  res.status(status).json(body);
}

// 404
export function notFound(req, res) {
  res.status(404).json({ error: 'Route not found' });
}
