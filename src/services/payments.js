// Payment service — Cashfree (TEST/sandbox) + Bank Transfer.
// Cashfree PG REST API (version 2023-08-01). Node 22 global fetch used.
// Cards/UPI/net-banking/wallet via Cashfree; bank transfer = manual verify (WRD §10.4).

import crypto from 'node:crypto';
import { query } from '../db/pool.js';
import { config } from '../config/env.js';

const CF_VERSION = '2023-08-01';

function makeRef() {
  return 'PAY-' + Math.random().toString(36).slice(2, 10).toUpperCase();
}

function cfHeaders() {
  return {
    'Content-Type': 'application/json',
    'x-api-version': CF_VERSION,
    'x-client-id': config.cashfree.appId,
    'x-client-secret': config.cashfree.appSecret,
  };
}

// Create a Cashfree order and a local payment record. Returns checkout session.
export async function createCashfreeOrder({ module, entityId, amount, currency = 'INR', customer, returnUrl, notifyUrl }) {
  if (!config.cashfree.configured) throw Object.assign(new Error('Cashfree is not configured'), { status: 500 });

  const ref = makeRef();
  const body = {
    order_id: ref,
    order_amount: Number(amount),
    order_currency: currency,
    customer_details: {
      customer_id: `cust_${entityId || 'guest'}_${Date.now()}`,
      customer_name: customer?.name || 'IBIEA Customer',
      customer_email: customer?.email || 'customer@ibiea.com',
      customer_phone: customer?.phone || '9999999999',
    },
    order_meta: {
      return_url: returnUrl || `${config.clientOrigin}/payment/return?order_id={order_id}`,
      notify_url: notifyUrl || undefined,
    },
    order_note: `IBIEA ${module} payment`,
  };

  const res = await fetch(`${config.cashfree.apiUrl}/orders`, {
    method: 'POST', headers: cfHeaders(), body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) {
    throw Object.assign(new Error(data?.message || 'Cashfree order creation failed'), { status: 502, cf: data });
  }

  // Persist the payment as initiated
  await query(
    `INSERT INTO payments (ref, module, entity_id, amount, currency, method, status, gateway_ref)
     VALUES (:ref, :module, :entityId, :amount, :currency, 'cashfree', 'initiated', :gref)`,
    { ref, module, entityId: entityId || null, amount: Number(amount), currency,
      gref: data.cf_order_id ? String(data.cf_order_id) : null });

  return {
    ref,
    orderId: data.order_id,
    paymentSessionId: data.payment_session_id,
    mode: config.cashfree.mode,
  };
}

// Poll an order's status from Cashfree and sync our record + booking.
export async function syncCashfreeOrder(ref) {
  if (!config.cashfree.configured) throw Object.assign(new Error('Cashfree is not configured'), { status: 500 });
  const res = await fetch(`${config.cashfree.apiUrl}/orders/${ref}`, { headers: cfHeaders() });
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data?.message || 'Order lookup failed'), { status: 502 });

  // order_status: ACTIVE | PAID | EXPIRED | TERMINATED
  const paid = data.order_status === 'PAID';
  if (paid) await finalizePaid(ref);
  return { ref, orderStatus: data.order_status, paid };
}

// Mark a payment paid and confirm the linked booking.
export async function finalizePaid(ref) {
  const pay = (await query('SELECT * FROM payments WHERE ref = :ref', { ref }))[0];
  if (!pay || pay.status === 'paid') return;
  await query("UPDATE payments SET status = 'paid' WHERE ref = :ref", { ref });
  if (pay.module === 'exhibitor' && pay.entity_id) {
    const ex = (await query('SELECT * FROM exhibitors WHERE id = :id', { id: pay.entity_id }))[0];
    if (ex) {
      await query("UPDATE exhibitors SET status = 'confirmed' WHERE id = :id", { id: ex.id });
      if (ex.stall_id) await query("UPDATE stalls SET status = 'booked', hold_until = NULL WHERE id = :sid", { sid: ex.stall_id });
    }
  } else if (pay.module === 'sponsor' && pay.entity_id) {
    await query("UPDATE sponsors SET status = 'confirmed' WHERE id = :id", { id: pay.entity_id });
  }
}

// Verify a Cashfree webhook signature. signature = base64(HMAC-SHA256(timestamp + rawBody, secret)).
export function verifyWebhook(rawBody, signature, timestamp) {
  if (!signature || !timestamp) return false;
  const payload = timestamp + rawBody;
  const expected = crypto.createHmac('sha256', config.cashfree.appSecret).update(payload).digest('base64');
  try {
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
  } catch { return false; }
}

// Record a bank-transfer intent (pending Finance verification).
export async function createBankTransfer({ module, entityId, amount, currency = 'OMR' }) {
  const ref = makeRef();
  await query(
    `INSERT INTO payments (ref, module, entity_id, amount, currency, method, status)
     VALUES (:ref, :module, :entityId, :amount, :currency, 'bank_transfer', 'pending_verification')`,
    { ref, module, entityId: entityId || null, amount, currency });
  return { ref, status: 'pending_verification' };
}
