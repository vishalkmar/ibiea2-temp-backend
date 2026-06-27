import dotenv from 'dotenv';
dotenv.config();

const required = ['DB_HOST', 'DB_USER', 'DB_NAME', 'JWT_SECRET'];

export const config = {
  port: Number(process.env.PORT) || 4000,
  nodeEnv: process.env.NODE_ENV || 'development',
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'ibiea2026',
  },
  jwt: {
    secret: process.env.JWT_SECRET || 'dev-secret-change-me',
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  },
  otpTtlMinutes: Number(process.env.OTP_TTL_MINUTES) || 10,
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',

  // --- Integrations ---
  cashfree: {
    mode: process.env.CASHFREE_MODE || 'TEST',
    appId: process.env.CASHFREE_APP_ID || '',
    appSecret: process.env.CASHFREE_APP_SECRET || '',
    apiUrl: process.env.CASHFREE_API_URL || 'https://sandbox.cashfree.com/pg',
    get configured() { return Boolean(this.appId && this.appSecret); },
  },
  whatsapp: {
    apiUrl: process.env.WHATSAPP_API_URL || '',
    token: process.env.WHATSAPP_TOKEN || '',
    phoneId: process.env.WHATSAPP_PHONE_ID || '',
    get configured() { return Boolean(this.apiUrl && this.token); },
  },
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT) || 587,
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.MAIL_FROM || 'IBIEA 2026 <no-reply@ibiea.com>',
    get configured() { return Boolean(this.host && this.user); },
  },
  sms: {
    apiUrl: process.env.SMS_API_URL || '',
    apiKey: process.env.SMS_API_KEY || '',
    get configured() { return Boolean(this.apiUrl && this.apiKey); },
  },
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
    apiKey: process.env.CLOUDINARY_API_KEY || '',
    apiSecret: process.env.CLOUDINARY_API_SECRET || '',
    folder: process.env.CLOUDINARY_FOLDER || 'ibiea',
    get configured() { return Boolean(this.cloudName && this.apiKey && this.apiSecret); },
  },
};

export function assertConfig() {
  const missing = required.filter((k) => !process.env[k]);
  if (missing.length && config.nodeEnv === 'production') {
    throw new Error(`Missing required env vars: ${missing.join(', ')}`);
  }
  if (missing.length) {
    console.warn(`⚠️  Missing env vars (using defaults in dev): ${missing.join(', ')}`);
  }

  // Friendly integration status on boot
  const status = (label, ok) => `   ${ok ? '✅' : '⬜'} ${label}`;
  console.log('   Integration status:');
  console.log(status(`Cashfree (${config.cashfree.mode})`, config.cashfree.configured));
  console.log(status('Email / SMTP', config.smtp.configured));
  console.log(status('Cloudinary (uploads)', config.cloudinary.configured));
}
