// Branded HTML email templates (navy + gold). Inline styles for email-client compatibility.
import { EVENT } from './eventInfo.js';

const NAVY = '#0B1438';
const NAVY2 = '#101D4A';
const GOLD = '#D4AF37';
const CREAM = '#F5F1E6';

// Base layout wrapper
function layout(title, bodyHtml, cta) {
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:0;background:${NAVY};font-family:Arial,Helvetica,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:${NAVY};padding:24px 0;">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:${NAVY2};border:1px solid rgba(212,175,55,0.25);border-radius:16px;overflow:hidden;">
        <!-- Header -->
        <tr><td style="background:${NAVY};padding:28px 32px;border-bottom:2px solid ${GOLD};">
          <span style="font-size:26px;font-weight:800;color:${CREAM};letter-spacing:0.5px;">IBIEA <span style="color:${GOLD};">2.0</span></span>
          <div style="font-size:11px;letter-spacing:3px;text-transform:uppercase;color:${GOLD};margin-top:4px;">Powered by ${EVENT.parentBrand}</div>
        </td></tr>
        <!-- Body -->
        <tr><td style="padding:32px;">
          <h1 style="margin:0 0 16px;font-size:22px;color:${CREAM};">${title}</h1>
          <div style="font-size:15px;line-height:1.7;color:rgba(245,241,230,0.8);">${bodyHtml}</div>
          ${cta ? `<div style="margin-top:28px;"><a href="${cta.url}" style="display:inline-block;background:${GOLD};color:${NAVY};font-weight:bold;text-decoration:none;padding:13px 26px;border-radius:10px;">${cta.label}</a></div>` : ''}
        </td></tr>
        <!-- Footer -->
        <tr><td style="padding:22px 32px;border-top:1px solid rgba(255,255,255,0.08);font-size:12px;color:rgba(245,241,230,0.5);">
          ${EVENT.fullName}<br>
          ${EVENT.city} · ${EVENT.contactEmail}
        </td></tr>
      </table>
      <div style="font-size:11px;color:rgba(245,241,230,0.35);margin-top:14px;">© ${new Date().getFullYear()} IBIEA — A ${EVENT.parentBrand} Flagship Event.</div>
    </td></tr>
  </table>
</body></html>`;
}

export function registrationEmail({ name, reg_type, reg_code }) {
  const body = `
    <p>Dear ${name || 'Guest'},</p>
    <p>Thank you for registering for <strong style="color:${CREAM}">${EVENT.name}</strong> as a <strong style="color:${GOLD}">${reg_type}</strong>. Your registration is confirmed.</p>
    <table cellpadding="0" cellspacing="0" style="margin:18px 0;background:${NAVY};border:1px solid rgba(212,175,55,0.3);border-radius:12px;">
      <tr><td style="padding:18px 22px;">
        <div style="font-size:11px;text-transform:uppercase;letter-spacing:2px;color:${GOLD};">Your Ticket Code</div>
        <div style="font-size:24px;font-weight:800;color:${CREAM};letter-spacing:2px;margin-top:4px;">${reg_code}</div>
      </td></tr>
    </table>
    <p>Please present this code (and the QR ticket) at the venue entrance. Event date and venue details will be shared closer to the event.</p>`;
  return { subject: `Your ${EVENT.name} ${reg_type} ticket — ${reg_code}`, html: layout('Registration Confirmed', body) };
}

export function nominationEmail({ nominee, category }) {
  const body = `
    <p>Dear Nominee,</p>
    <p>We have received your nomination for <strong style="color:${GOLD}">${category || 'an IBIEA Award'}</strong>${nominee ? ` (<strong style="color:${CREAM}">${nominee}</strong>)` : ''}.</p>
    <p>Our jury will review all submissions against the published criteria. You will be notified about shortlisting and the next steps in due course.</p>
    <p>Thank you for being part of the IBIEA Awards.</p>`;
  return { subject: `Nomination received — IBIEA Awards`, html: layout('Nomination Received', body) };
}

export function enquiryAckEmail({ name, kind }) {
  const pretty = { exhibitor: 'exhibitor', sponsor: 'sponsorship', family_tour: 'family tour', contact: 'enquiry', developer_showcase: 'developer showcase' }[kind] || 'enquiry';
  const body = `
    <p>Dear ${name || 'there'},</p>
    <p>Thank you for your ${pretty} enquiry. Our team has received it and will be in touch shortly with the details you requested.</p>
    <p>We look forward to welcoming you to ${EVENT.name}.</p>`;
  return { subject: `We received your ${pretty} enquiry — ${EVENT.name}`, html: layout('Enquiry Received', body) };
}

export function salesNotifyEmail({ kind, name, company, email, phone }) {
  const body = `
    <p>A new <strong style="color:${GOLD}">${kind}</strong> enquiry has been submitted.</p>
    <ul style="line-height:1.8;">
      <li>Name: ${name || '—'}</li>
      <li>Company: ${company || '—'}</li>
      <li>Email: ${email || '—'}</li>
      <li>Phone: ${phone || '—'}</li>
    </ul>
    <p>Follow up via the Admin panel → Enquiries.</p>`;
  return { subject: `New ${kind} enquiry — ${name || company || email}`, html: layout('New Enquiry', body) };
}

export function paymentReceiptEmail({ ref, amount, currency }) {
  const body = `
    <p>Your payment has been received successfully.</p>
    <table cellpadding="0" cellspacing="0" style="margin:18px 0;background:${NAVY};border:1px solid rgba(212,175,55,0.3);border-radius:12px;">
      <tr><td style="padding:18px 22px;">
        <div style="font-size:11px;text-transform:uppercase;letter-spacing:2px;color:${GOLD};">Receipt</div>
        <div style="font-size:18px;font-weight:700;color:${CREAM};margin-top:4px;">${ref}</div>
        <div style="font-size:22px;font-weight:800;color:${GOLD};margin-top:8px;">${currency} ${Number(amount).toLocaleString()}</div>
      </td></tr>
    </table>
    <p>Thank you. A formal tax invoice will follow from our finance team.</p>`;
  return { subject: `Payment receipt ${ref} — ${EVENT.name}`, html: layout('Payment Received', body) };
}
