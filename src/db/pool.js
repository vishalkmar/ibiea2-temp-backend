import mysql from 'mysql2/promise';
import { config } from '../config/env.js';

// Single shared connection pool. Raw SQL only (no ORM, per WRD §16.3).
export const pool = mysql.createPool({
  host: config.db.host,
  port: config.db.port,
  user: config.db.user,
  password: config.db.password,
  database: config.db.database,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  namedPlaceholders: true,
});

// Small helper: run a query and return rows.
export async function query(sql, params = {}) {
  const [rows] = await pool.execute(sql, params);
  return rows;
}

// Run a query, return the first row or null.
export async function queryOne(sql, params = {}) {
  const rows = await query(sql, params);
  return rows[0] || null;
}

export async function ping() {
  const conn = await pool.getConnection();
  try {
    await conn.ping();
    return true;
  } finally {
    conn.release();
  }
}
