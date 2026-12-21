import { db } from './db.js';
import { randomUUID } from 'node:crypto';

// Migração aditiva: não mexe nas tabelas do leilão existente.
db.exec(`
CREATE TABLE IF NOT EXISTS live_settings (
  id INTEGER PRIMARY KEY CHECK(id=1),
  tiktok_username TEXT NOT NULL DEFAULT '',
  product_id INTEGER REFERENCES products(id),
  demo_seconds INTEGER NOT NULL DEFAULT 15,
  demo_increment_cents INTEGER NOT NULL DEFAULT 1,
  demo_running INTEGER NOT NULL DEFAULT 0,
  demo_ends_at INTEGER,
  demo_price_cents INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO live_settings (id) VALUES (1);
CREATE TABLE IF NOT EXISTS live_events (
  id INTEGER PRIMARY KEY,
  event_key TEXT UNIQUE NOT NULL,
  source TEXT NOT NULL CHECK(source IN ('tiktok','demo')),
  viewer_id TEXT NOT NULL,
  viewer_handle TEXT NOT NULL,
  viewer_name TEXT NOT NULL,
  avatar_url TEXT NOT NULL DEFAULT '',
  gift_id TEXT NOT NULL,
  gift_name TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK(quantity>0),
  catalog_units INTEGER NOT NULL DEFAULT 0,
  demo_price_cents INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_live_events_source_created ON live_events(source,id DESC);
CREATE INDEX IF NOT EXISTS idx_live_events_source_viewer ON live_events(source,viewer_id);
`);

export function liveSettings() {
  return db.prepare(`SELECT s.*, p.name AS product_name,p.description AS product_description,
    p.image_url AS product_image_url,p.retail_price_cents AS product_retail_price_cents
    FROM live_settings s LEFT JOIN products p ON p.id=s.product_id WHERE s.id=1`).get();
}
export function liveStats() {
  return {
    gifts: db.prepare("SELECT coalesce(sum(quantity),0) AS n FROM live_events WHERE source='tiktok'").get().n,
    viewers: db.prepare("SELECT count(DISTINCT viewer_id) AS n FROM live_events WHERE source='tiktok'").get().n,
    demo_events: db.prepare("SELECT count(*) AS n FROM live_events WHERE source='demo'").get().n,
  };
}
export function liveEvents(limit = 30, source) {
  const max = Math.max(1,Math.min(Number(limit)||30,100));
  return source ? db.prepare('SELECT * FROM live_events WHERE source=? ORDER BY id DESC LIMIT ?').all(source,max)
    : db.prepare('SELECT * FROM live_events ORDER BY id DESC LIMIT ?').all(max);
}
const insert = db.prepare(`INSERT OR IGNORE INTO live_events
  (event_key,source,viewer_id,viewer_handle,viewer_name,avatar_url,gift_id,gift_name,quantity,catalog_units,demo_price_cents,created_at)
  VALUES (@event_key,@source,@viewer_id,@viewer_handle,@viewer_name,@avatar_url,@gift_id,@gift_name,@quantity,@catalog_units,@demo_price_cents,@created_at)`);
export function recordTikTokGift(gift) {
  const event = {...gift, demo_price_cents: null, created_at: Date.now()};
  const result=insert.run(event);
  return result.changes ? {...event,id: Number(result.lastInsertRowid)} : null;
}
export function addDemoGift({name, avatar, giftName, quantity}) {
  return db.transaction(() => {
    const s=liveSettings();
    if(!s.demo_running) throw Object.assign(new Error('Inicie a demonstração antes de simular eventos.'),{status:409});
    if(s.demo_ends_at && s.demo_ends_at<=Date.now()) throw Object.assign(new Error('A demonstração já encerrou.'),{status:409});
    const value=s.demo_price_cents+quantity*s.demo_increment_cents;
    if(value>1000000000) throw Object.assign(new Error('Limite da simulação atingido.'),{status:409});
    const now=Date.now();
    db.prepare('UPDATE live_settings SET demo_price_cents=?,demo_ends_at=? WHERE id=1').run(value,now+s.demo_seconds*1000);
    const event={event_key:`demo:${randomUUID()}`,source:'demo',viewer_id:'demo',viewer_handle:name,
      viewer_name:name,avatar_url:avatar||'',gift_id:'demo',gift_name:giftName,quantity,
      catalog_units:0,demo_price_cents:value,created_at:now};
    const r=insert.run(event);return {...event,id:Number(r.lastInsertRowid)};
  })();
}
export function updateDemo(action) {
  const s=liveSettings();
  if(action==='reset') db.prepare('UPDATE live_settings SET demo_running=0,demo_price_cents=0,demo_ends_at=NULL WHERE id=1').run();
  else if(action==='start') db.prepare('UPDATE live_settings SET demo_running=1,demo_ends_at=? WHERE id=1').run(Date.now()+s.demo_seconds*1000);
  else if(action==='pause') db.prepare('UPDATE live_settings SET demo_running=0,demo_ends_at=NULL WHERE id=1').run();
  else throw Object.assign(new Error('Ação inválida.'),{status:400});
  return liveSettings();
}
export function expireDemo() {
  const s=liveSettings();
  if(s.demo_running && s.demo_ends_at!==null && s.demo_ends_at<=Date.now()) {
    db.prepare('UPDATE live_settings SET demo_running=0,demo_ends_at=NULL WHERE id=1').run();
    return true;
  }
  return false;
}
export function configureLive({tiktok_username,product_id,demo_seconds,demo_increment_cents}) {
  db.prepare(`UPDATE live_settings SET tiktok_username=?,product_id=?,demo_seconds=?,demo_increment_cents=?,
    demo_running=0,demo_ends_at=NULL WHERE id=1`)
    .run(tiktok_username,product_id,demo_seconds,demo_increment_cents);
  return liveSettings();
}
export function liveProductList() {return db.prepare('SELECT id,name,retail_price_cents,image_url FROM products ORDER BY id DESC').all();}
export function exportEventsCSV() {
  const escape = (v) => {const s=String(v??'');return '"'+(/^\s*[=+@\-]/.test(s)?"'"+s:s).replaceAll('"','""')+'"';};
  const cols=['id','source','viewer_handle','viewer_name','gift_name','quantity','catalog_units','created_at'];
  const rows=db.prepare('SELECT id,source,viewer_handle,viewer_name,gift_name,quantity,catalog_units,created_at FROM live_events ORDER BY id DESC LIMIT 10000').all();
  return '\ufeff'+[cols.join(','),...rows.map(r=>cols.map(c=>escape(r[c])).join(','))].join('\r\n');
}
