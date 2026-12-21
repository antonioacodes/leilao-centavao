import 'dotenv/config';
import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';

const dbFile = resolve(process.env.DATABASE_PATH || './data/auction.db');
mkdirSync(dirname(dbFile), { recursive: true });
export const db = new Database(dbFile);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('admin','user')),
  demo_credits INTEGER NOT NULL DEFAULT 100 CHECK(demo_credits >= 0),
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL DEFAULT '', retail_price_cents INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS auctions (
  id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','live','ended','cancelled')),
  demo_mode INTEGER NOT NULL DEFAULT 1 CHECK(demo_mode = 1),
  price_cents INTEGER NOT NULL DEFAULT 0 CHECK(price_cents >= 0),
  increment_cents INTEGER NOT NULL DEFAULT 1 CHECK(increment_cents > 0),
  bid_cost_credits INTEGER NOT NULL DEFAULT 1 CHECK(bid_cost_credits > 0),
  countdown_seconds INTEGER NOT NULL DEFAULT 15 CHECK(countdown_seconds BETWEEN 5 AND 180),
  ends_at INTEGER, winner_user_id INTEGER REFERENCES users(id),
  last_bid_user_id INTEGER REFERENCES users(id),
  max_total_bids INTEGER NOT NULL DEFAULT 10000,
  total_bids INTEGER NOT NULL DEFAULT 0,
  bot_enabled INTEGER NOT NULL DEFAULT 0,
  bot_count INTEGER NOT NULL DEFAULT 3,
  bot_interval_seconds INTEGER NOT NULL DEFAULT 9,
  bot_max_bids INTEGER NOT NULL DEFAULT 15,
  bot_max_price_cents INTEGER NOT NULL DEFAULT 200,
  bot_bids INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS bids (
  id INTEGER PRIMARY KEY, auction_id INTEGER NOT NULL REFERENCES auctions(id),
  user_id INTEGER REFERENCES users(id), bot_name TEXT,
  price_cents INTEGER NOT NULL, cost_credits INTEGER NOT NULL,
  is_bot INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL,
  CHECK ((is_bot = 1 AND user_id IS NULL AND bot_name IS NOT NULL) OR
         (is_bot = 0 AND user_id IS NOT NULL AND bot_name IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_bids_auction ON bids(auction_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_sessions_exp ON sessions(expires_at);
`);

export function passwordHash(password) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}
export function checkPassword(password, saved) {
  try {
    const [salt, hex] = saved.split(':');
    const a = scryptSync(password, salt, 64);
    const b = Buffer.from(hex, 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
  } catch { return false; }
}
export function tokenHash(token) { return createHash('sha256').update(token).digest('hex'); }
export function newToken() { return randomBytes(32).toString('base64url'); }

export function bootstrap() {
  const count = db.prepare('SELECT count(*) AS n FROM users WHERE role = ?').get('admin').n;
  if (count === 0) {
    const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    const pwd = process.env.ADMIN_PASSWORD;
    if (!email || !pwd || pwd.length < 12 || pwd.includes('troque-por-uma')) {
      console.warn('ADMIN_EMAIL e ADMIN_PASSWORD (mín. 12 caracteres) necessários para criar o administrador.');
    } else {
      db.prepare('INSERT INTO users (name,email,password_hash,role,created_at) VALUES (?,?,?,?,?)').run('Administrador', email, passwordHash(pwd), 'admin', Date.now());
      console.log('Conta administradora criada:', email);
    }
  }
  if (db.prepare('SELECT count(*) AS n FROM products').get().n === 0) {
    const now = Date.now();
    const productId = db.prepare('INSERT INTO products (name,description,image_url,retail_price_cents,created_at) VALUES (?,?,?,?,?)').run('Console de videogame', 'Console de última geração — imagem ilustrativa. Este é um leilão de demonstração.', '', 400000, now).lastInsertRowid;
    db.prepare('INSERT INTO auctions (product_id,status,created_at) VALUES (?,?,?)').run(productId, 'draft', now);
  }
}