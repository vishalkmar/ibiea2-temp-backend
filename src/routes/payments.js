import { Router } from 'express';
import { query, queryOne } from '../db/pool.js';
import { config } from '../config/env.js';
import { asyncH, requireAuth } from '../middleware/index.js';
import {
  createCashfreeOrder, syncCashfreeOrder, finalizePaid,
  verifyWebhook, createBankTransfer,
} from '../services/payments.js';

const router = Router();

// Cashfree test-mode config for the frontend SDK (publishable bits only).
router.get('/config', (req, res) => {
  res.json({ mode: config.cashfree.mode, configured: config.cashfree.configured });
});

// POST /api/payments/cashfree/order — create a sandbox order, return session id.
// Used for exhibitor/sponsor/registration payments of an agreed amount.
router.post('/cashfree/order', requireAuth, asyncH(async (req, res) => {
  const { module, entity_id, amount, currency, customer } = req.body;
  if (!module || !amount) return res.status(400).json({ error: 'module and amount are required' });
  if (Number(amount) <= 0) return res.status(400).json({ error: 'amount must be greater than 0' });

  const order = await createCashfreeOrder({
    module, entityId: entity_id, amount, currency: currency || 'INR',
    customer: customer || { name: req.user.email, email: req.user.email },
    returnUrl: `${config.clientOrigin}/payment/return?ref={order_id}`,
  });
  res.status(201).json(order);
}));

// GET /api/payments/:ref/status — sync from Cashfree (used by return page polling).
router.get('/:ref/status', asyncH(async (req, res) => {
  const pay = await queryOne('SELECT ref, module, amount, currency, status, method FROM payments WHERE ref = :ref', { ref: req.params.ref });
  if (!pay) return res.status(404).json({ error: 'Payment not found' });
  // For Cashfree, refresh from gateway
  if (pay.method === 'cashfree' && pay.status !== 'paid') {
    try { const r = await syncCashfreeOrder(pay.ref); pay.status = r.paid ? 'paid' : pay.status; } catch { /* ignore */ }
  }
  res.json(pay);
}));

// POST /api/payments/cashfree/webhook — Cashfree posts payment events here.
router.post('/cashfree/webhook', asyncH(async (req, res) => {
  const signature = req.headers['x-webhook-signature'];
  const timestamp = req.headers['x-webhook-timestamp'];
  const raw = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body);

  if (config.cashfree.configured && !verifyWebhook(raw, signature, timestamp)) {
    return res.status(401).json({ error: 'Invalid signature' });
  }
  const event = req.body;
  const orderId = event?.data?.order?.order_id;
  const status = event?.data?.payment?.payment_status || event?.type;
  if (orderId && (status === 'SUCCESS' || event?.type === 'PAYMENT_SUCCESS_WEBHOOK')) {
    await finalizePaid(orderId);
  }
  res.json({ received: true });
}));

// POST /api/payments/bank-transfer — record a manual bank-transfer intent.
router.post('/bank-transfer', requireAuth, asyncH(async (req, res) => {
  const { module, entity_id, amount, currency } = req.body;
  if (!module || !amount) return res.status(400).json({ error: 'module and amount are required' });
  const r = await createBankTransfer({ module, entityId: entity_id, amount, currency: currency || 'OMR' });
  res.status(201).json(r);
}));

export default router;
