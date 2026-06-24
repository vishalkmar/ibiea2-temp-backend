import express from 'express';
import cors from 'cors';
import { config } from './config/env.js';
import { errorHandler, notFound } from './middleware/index.js';

import authRoutes from './routes/auth.js';
import publicRoutes from './routes/public.js';
import registrationRoutes from './routes/registrations.js';
import enquiryRoutes from './routes/enquiries.js';
import awardRoutes from './routes/awards.js';
import exhibitorRoutes from './routes/exhibitor.js';
import sponsorRoutes from './routes/sponsor.js';
import adminRoutes from './routes/admin.js';
import paymentRoutes from './routes/payments.js';

export function createApp() {
  const app = express();

  app.use(cors({ origin: config.clientOrigin, credentials: true }));
  // Capture raw body so Cashfree webhook signatures can be verified.
  app.use(express.json({ limit: '2mb', verify: (req, _res, buf) => { req.rawBody = buf; } }));

  app.get('/api/health', (req, res) => res.json({ status: 'ok', service: 'IBIEA 2026 API' }));

  app.use('/api/auth', authRoutes);
  app.use('/api/public', publicRoutes);
  app.use('/api/registrations', registrationRoutes);
  app.use('/api/enquiries', enquiryRoutes);
  app.use('/api/awards', awardRoutes);
  app.use('/api/exhibitor', exhibitorRoutes);
  app.use('/api/sponsor', sponsorRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/payments', paymentRoutes);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
