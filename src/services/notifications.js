// Notification service — EMAIL ONLY (WhatsApp confirmation removed per requirement).
// Uses nodemailer with SMTP when configured; otherwise logs to console (dev).

import nodemailer from 'nodemailer';
import { config } from '../config/env.js';
import {
  registrationEmail, nominationEmail, enquiryAckEmail, salesNotifyEmail, paymentReceiptEmail,
} from './emailTemplates.js';

let transporter = null;
function getTransporter() {
  if (transporter) return transporter;
  if (!config.smtp.configured) return null;
  transporter = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.port === 465,
    auth: { user: config.smtp.user, pass: config.smtp.pass },
  });
  return transporter;
}

// Core sender — real email if SMTP set, else console log.
async function sendMail(to, subject, html) {
  const tx = getTransporter();
  if (!tx) {
    console.log(`📧 [EMAIL → ${to || 'n/a'}] ${subject}  (SMTP not configured — logged only)`);
    return { logged: true };
  }
  try {
    await tx.sendMail({ from: config.smtp.from, to, subject, html });
    console.log(`📧 sent → ${to}: ${subject}`);
    return { sent: true };
  } catch (err) {
    console.error(`📧 send failed → ${to}: ${err.message}`);
    return { error: err.message };
  }
}

// ---- Public API (email only) ----
export async function sendRegistrationConfirmation({ name, email, reg_code, reg_type }) {
  if (!email) return;
  const { subject, html } = registrationEmail({ name, reg_type, reg_code });
  return sendMail(email, subject, html);
}

export async function sendNominationAck({ nominee, email, category }) {
  if (!email) return;
  const { subject, html } = nominationEmail({ nominee, category });
  return sendMail(email, subject, html);
}

export async function sendEnquiryAck({ name, email, kind }) {
  if (!email) return;
  const { subject, html } = enquiryAckEmail({ name, kind });
  return sendMail(email, subject, html);
}

export async function notifySalesTeam({ kind, name, company, email, phone }) {
  // Internal notification to the sales/ops inbox.
  const { subject, html } = salesNotifyEmail({ kind, name, company, email, phone });
  return sendMail(config.smtp.from?.match(/<(.+)>/)?.[1] || config.smtp.user || 'sales@ibiea.com', subject, html);
}

export async function sendPaymentReceipt({ email, ref, amount, currency }) {
  if (!email) return;
  const { subject, html } = paymentReceiptEmail({ ref, amount, currency });
  return sendMail(email, subject, html);
}
