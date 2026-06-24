import { createApp } from './app.js';
import { config, assertConfig } from './config/env.js';
import { ping } from './db/pool.js';

assertConfig();

const app = createApp();

app.listen(config.port, async () => {
  console.log(`\n🚀 IBIEA 2026 API running on http://localhost:${config.port}`);
  console.log(`   Health: http://localhost:${config.port}/api/health`);
  try {
    await ping();
    console.log('   ✅ MySQL connected');
  } catch (err) {
    console.warn(`   ⚠️  MySQL not reachable yet: ${err.message}`);
    console.warn('   → Run migrations once your DB is up: npm run migrate && npm run seed');
  }
});
