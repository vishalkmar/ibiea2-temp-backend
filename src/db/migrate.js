import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { config } from '../config/env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Splits schema.sql into individual statements.
// Strips full-line `--` comments first (so they don't swallow the following
// CREATE TABLE), then splits on `;`. Schema has no stored procedures.
function splitStatements(sql) {
  const cleaned = sql
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  return cleaned
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length);
}

async function migrate() {
  // On shared cPanel hosting the database already exists and the user usually
  // lacks CREATE DATABASE privilege — so try to create it, but don't fail if
  // we can't; just connect to the existing one.
  try {
    const root = await mysql.createConnection({
      host: config.db.host, port: config.db.port,
      user: config.db.user, password: config.db.password,
    });
    await root.query(
      `CREATE DATABASE IF NOT EXISTS \`${config.db.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
    await root.end();
    console.log(`✓ Database '${config.db.database}' ready`);
  } catch (err) {
    console.warn(`⚠️  Could not create database (likely already exists / no privilege): ${err.code || err.message}`);
    console.warn('   → Continuing, will use the existing database.');
  }

  // Connect directly to the target database and run the schema.
  const conn = await mysql.createConnection({
    host: config.db.host, port: config.db.port,
    user: config.db.user, password: config.db.password,
    database: config.db.database,
    multipleStatements: false,
  });

  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  const statements = splitStatements(sql);

  let ok = 0;
  for (const stmt of statements) {
    // Skip the FK toggle lines that aren't real DDL on some hosts
    try {
      await conn.query(stmt);
      ok++;
    } catch (err) {
      console.error(`✗ Statement failed: ${err.code} — ${err.sqlMessage || err.message}`);
      console.error(`  ${stmt.slice(0, 80)}...`);
    }
  }

  console.log(`✅ Migration complete — ${ok}/${statements.length} statements applied to '${config.db.database}'`);
  await conn.end();
}

migrate().catch((err) => {
  console.error('❌ Migration failed:', err.message);
  process.exit(1);
});
