import { db } from './db.js';

const auctionQuery = `SELECT a.*, p.name product_name, p.description product_description,
 p.image_url product_image_url, p.retail_price_cents, u.name last_user_name,
 w.name winner_name
 FROM auctions a JOIN products p ON p.id = a.product_id
 LEFT JOIN users u ON u.id = a.last_bid_user_id
 LEFT JOIN users w ON w.id = a.winner_user_id`;

export function getAuction(id, withBids = true) {
  const auction = db.prepare(`${auctionQuery} WHERE a.id = ?`).get(id);
  if (!auction) return null;
  const latest = db.prepare('SELECT bot_name, is_bot FROM bids WHERE auction_id=? ORDER BY id DESC LIMIT 1').get(id);
  auction.last_bidder = latest?.is_bot ? latest.bot_name : auction.last_user_name;
  auction.last_bid_is_bot = Boolean(latest?.is_bot);
  auction.bot_enabled = Boolean(auction.bot_enabled);
  auction.demo_mode = true;
  if (withBids) {
    auction.bids = db.prepare(`SELECT b.id,b.price_cents,b.cost_credits,b.is_bot,b.bot_name,b.created_at,u.name user_name
      FROM bids b LEFT JOIN users u ON b.user_id=u.id WHERE b.auction_id=? ORDER BY b.id DESC LIMIT 12`).all(id)
      .map(b => ({ ...b, is_bot: Boolean(b.is_bot), bidder_name: b.is_bot ? b.bot_name : b.user_name }));
  }
  return auction;
}
export function getAuctions() {
  return db.prepare(`${auctionQuery} ORDER BY CASE a.status WHEN 'live' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END, a.id DESC`).all()
    .map(a => { const latest = db.prepare('SELECT bot_name,is_bot FROM bids WHERE auction_id=? ORDER BY id DESC LIMIT 1').get(a.id);
      return { ...a, demo_mode: true, bot_enabled: Boolean(a.bot_enabled), last_bidder: latest?.is_bot ? latest.bot_name : a.last_user_name, last_bid_is_bot: Boolean(latest?.is_bot) }; });
}

const bidTxn = db.transaction((auctionId, userId, botName = null) => {
  const a = db.prepare('SELECT * FROM auctions WHERE id=?').get(auctionId);
  if (!a) throw Object.assign(new Error('Leilão não encontrado.'), {status:404});
  const now = Date.now();
  if (a.status !== 'live' || !a.ends_at || a.ends_at <= now) throw Object.assign(new Error('O leilão não está recebendo lances.'), {status:409});
  if (a.total_bids >= a.max_total_bids) throw Object.assign(new Error('Limite de lances atingido.'), {status:409});
  const bot = botName !== null;
  if (bot) {
    if (!a.demo_mode || !a.bot_enabled || a.bot_bids >= a.bot_max_bids || a.price_cents >= a.bot_max_price_cents) {
      throw Object.assign(new Error('Limite de robôs atingido.'), {status:409});
    }
  } else {
    const user = db.prepare('SELECT demo_credits FROM users WHERE id=?').get(userId);
    if (!user) throw Object.assign(new Error('Faça login novamente.'), {status:401});
    if (user.demo_credits < a.bid_cost_credits) throw Object.assign(new Error('Fichas de demonstração insuficientes.'), {status:409});
    const spent = db.prepare('UPDATE users SET demo_credits=demo_credits-? WHERE id=? AND demo_credits>=?').run(a.bid_cost_credits, userId, a.bid_cost_credits);
    if (spent.changes !== 1) throw Object.assign(new Error('Saldo insuficiente.'), {status:409});
  }
  const newPrice = a.price_cents + a.increment_cents;
  db.prepare(`INSERT INTO bids (auction_id,user_id,bot_name,price_cents,cost_credits,is_bot,created_at)
      VALUES (?,?,?,?,?,?,?)`).run(auctionId, bot ? null : userId, botName, newPrice, bot ? 0 : a.bid_cost_credits, bot ? 1 : 0, now);
  db.prepare(`UPDATE auctions SET price_cents=?, total_bids=total_bids+1, bot_bids=bot_bids+?,
    last_bid_user_id=?, ends_at=? WHERE id=?`).run(newPrice, bot ? 1 : 0, bot ? null : userId, now + a.countdown_seconds * 1000, auctionId);
  return getAuction(auctionId);
});
export function placeBid(auctionId, userId) { return bidTxn(auctionId, userId); }
export function botBid(auctionId, name) { return bidTxn(auctionId, null, name); }

export function endExpiredAuctions() {
  const now = Date.now();
  const expired = db.prepare(`SELECT id FROM auctions WHERE status='live' AND ends_at <= ?`).all(now);
  const endTxn = db.transaction(id => {
    const last = db.prepare('SELECT user_id, is_bot FROM bids WHERE auction_id=? ORDER BY id DESC LIMIT 1').get(id);
    db.prepare(`UPDATE auctions SET status='ended', bot_enabled=0, winner_user_id=? WHERE id=? AND status='live'`)
      .run(last && !last.is_bot ? last.user_id : null, id);
  });
  for (const {id} of expired) endTxn(id);
  return expired.map(x => x.id);
}

export function startAuction(id) {
  const a = db.prepare('SELECT * FROM auctions WHERE id=?').get(id);
  if (!a) throw Object.assign(new Error('Leilão não encontrado.'), {status:404});
  if (a.status !== 'draft') throw Object.assign(new Error('Somente leilões em rascunho podem ser iniciados.'), {status:409});
  db.prepare(`UPDATE auctions SET status='live', ends_at=? WHERE id=?`).run(Date.now() + a.countdown_seconds * 1000, id);
  return getAuction(id);
}

export function integer(value, min, max, label) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max)
    throw Object.assign(new Error(`${label}: informe um número inteiro entre ${min} e ${max}.`), {status:400});
  return value;
}
export function string(value, max, label) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max)
    throw Object.assign(new Error(`${label}: campo obrigatório (máximo de ${max} caracteres).`), {status:400});
  return value.trim();
}