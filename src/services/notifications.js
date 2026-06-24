// Notification service — Email + WhatsApp.
// Phase 5 wiring point: integrate a transactional email provider (SMTP/API)
// and the WhatsApp Business API here. For now these log to console so the
// rest of the app works end-to-end without external credentials.

function log(channel, to, subject) {
  console.log(`📨 [${channel}] → ${to || 'n/a'} : ${subject}`);
}

export async function sendRegistrationConfirmation({ name, email, phone, reg_code, reg_type }) {
  // TODO Phase 5: render branded email + WhatsApp template with QR ticket
  log('EMAIL', email, `IBIEA 2026 ${reg_type} ticket ${reg_code} for ${name}`);
  if (phone) log('WHATSAPP', phone, `Your IBIEA 2026 ticket: ${reg_code}`);
}

export async function sendNominationAck({ nominee, email, category_id }) {
  log('EMAIL', email, `Nomination received for ${nominee} (${category_id})`);
}

export async function notifySalesTeam({ kind, name, company, email }) {
  // Routes quote/proposal/callback enquiries to the sales/ops team (no public pricing)
  log('EMAIL', 'sales@ibiea.com', `New ${kind} enquiry from ${name || company || email}`);
}

export async function sendPaymentReceipt({ email, ref, amount, currency }) {
  log('EMAIL', email, `Payment receipt ${ref} — ${amount} ${currency}`);
}
