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

// Preserve existing databases; old events remain available in CSV.
function addColumn(table, column, definition) {
  if (!db.pragma(`table_info(${table})`).some(c=>c.name===column))
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}
addColumn('live_settings','room_id',"TEXT NOT NULL DEFAULT ''");
addColumn('live_settings','live_open_at','INTEGER');
addColumn('live_settings','gift_illustrative_cents_per_unit','INTEGER NOT NULL DEFAULT 1');
addColumn('live_settings','demo_phase',"TEXT NOT NULL DEFAULT 'idle'");
addColumn('live_settings','demo_round','INTEGER NOT NULL DEFAULT 0');
addColumn('live_settings','demo_remaining_ms','INTEGER');
addColumn('live_events','room_id',"TEXT NOT NULL DEFAULT ''");
addColumn('live_events','demo_round','INTEGER NOT NULL DEFAULT 0');
addColumn('live_events','demo_bid_cents','INTEGER');
addColumn('live_events','demo_reduction_seconds','INTEGER');
addColumn('live_events','interaction_cents','INTEGER');
addColumn('live_events','interaction_seconds','INTEGER');
addColumn('live_events','interaction_phase','TEXT');
addColumn('live_events','interaction_round_id','INTEGER');
db.exec('CREATE INDEX IF NOT EXISTS idx_live_events_interaction_round ON live_events(interaction_round_id,id DESC)');
// Older versions had no phase; stop only legacy in-progress rounds.
db.exec("UPDATE live_settings SET demo_running=0,demo_ends_at=NULL WHERE demo_phase='idle' AND demo_running=1");
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_live_room ON live_events(source,room_id,id DESC);
  CREATE INDEX IF NOT EXISTS idx_demo_round ON live_events(source,demo_round,id DESC);
  CREATE TABLE IF NOT EXISTS gift_illustration_rules (
    coins INTEGER PRIMARY KEY CHECK(coins>0),
    value_cents INTEGER NOT NULL CHECK(value_cents>=0)
  );
  CREATE TABLE IF NOT EXISTS demo_gift_rules (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE,
    units INTEGER NOT NULL, bid_cents INTEGER NOT NULL, reduction_seconds INTEGER NOT NULL
  );
  INSERT OR IGNORE INTO demo_gift_rules SELECT * FROM (SELECT 1 id,'Rosa virtual' name,1 units,1 bid_cents,1 reduction_seconds UNION ALL SELECT 2,'Coração virtual',10,10,5 UNION ALL SELECT 3,'Estrela virtual',100,100,20 UNION ALL SELECT 4,'Presente virtual',300,300,60) WHERE NOT EXISTS (SELECT 1 FROM demo_gift_rules);

`);
addColumn('gift_illustration_rules','seconds','INTEGER NOT NULL DEFAULT 1');
import { DEMO_PARTICIPANTS, advanceDemo, demoGiftOutcome, validateRules } from './live-round.js';

export function liveSettings() {
  return db.prepare(`SELECT s.*, p.name AS product_name,p.description AS product_description,
    p.image_url AS product_image_url,p.retail_price_cents AS product_retail_price_cents
    FROM live_settings s LEFT JOIN products p ON p.id=s.product_id WHERE s.id=1`).get();
}
export function startLiveRoom(roomId) {
  if (!roomId || roomId===liveSettings().room_id) return;
  db.prepare('UPDATE live_settings SET room_id=?,live_open_at=? WHERE id=1').run(roomId,Date.now()+300000);
}
export function liveStats() {
  const {room_id,demo_round,gift_illustrative_cents_per_unit}=liveSettings();
  const real=db.prepare("SELECT coalesce(sum(quantity),0) gifts,count(DISTINCT viewer_id) viewers,coalesce(sum(catalog_units),0) catalog_units FROM live_events WHERE source='tiktok' AND room_id=? AND room_id<>''").get(room_id);
  // Match the unit cost, not the name or total of a streak. A combo repeats the same rule.
  const {total}=db.prepare(`SELECT total(CASE WHEN r.coins IS NOT NULL THEN r.value_cents*e.quantity ELSE e.catalog_units*? END) total
    FROM live_events e LEFT JOIN gift_illustration_rules r
      ON e.catalog_units>0 AND e.catalog_units%e.quantity=0 AND r.coins=e.catalog_units/e.quantity
    WHERE e.source='tiktok' AND e.room_id=? AND e.room_id<>''`).get(gift_illustrative_cents_per_unit,room_id);
  return {...real,gift_illustrative_cents_per_unit,gift_illustrative_cents:Number.isSafeInteger(total)?total:null,demo_events:db.prepare("SELECT count(*) n FROM live_events WHERE source='demo' AND demo_round=? AND demo_round>0").get(demo_round).n};
}
export function setGiftIllustrativeRate(value) {
  if(typeof value!=='number'||!Number.isSafeInteger(value)||value<0||value>10000)
    throw Object.assign(new Error('Informe de 0 a 10000 centavos ilustrativos por unidade.'),{status:400});
  db.prepare('UPDATE live_settings SET gift_illustrative_cents_per_unit=? WHERE id=1').run(value);
  return liveStats();
}
export function giftIllustrationRules() {
  return db.prepare('SELECT coins,value_cents,seconds FROM gift_illustration_rules ORDER BY coins').all();
}
export function saveGiftIllustrationRules(input) {
  const invalid=()=>Object.assign(new Error('Cadastre até 100 valores únicos de moedas, centavos ilustrativos (0 a 1000000) e segundos (0 a 300) por presente.'),{status:400});
  if(!Array.isArray(input)||input.length>100)throw invalid();
  const seen=new Set();
  for(const row of input){
    if(!row||!Number.isSafeInteger(row.coins)||row.coins<1||row.coins>1000000||
      !Number.isSafeInteger(row.value_cents)||row.value_cents<0||row.value_cents>1000000||!Number.isSafeInteger(row.seconds??1)|| (row.seconds??1)<0 || (row.seconds??1)>300 ||seen.has(row.coins))throw invalid();
    seen.add(row.coins);
  }
  db.transaction(()=>{
    db.prepare('DELETE FROM gift_illustration_rules').run();
    const insert=db.prepare('INSERT INTO gift_illustration_rules(coins,value_cents,seconds) VALUES (?,?,?)');
    for(const rule of input)insert.run(rule.coins,rule.value_cents,rule.seconds??1);
  })();
  return giftIllustrationRules();
}
export function liveEvents(limit=30, source='tiktok') {
  const s=liveSettings();
  const max=Math.max(1,Math.min(Number(limit)||30,100));
  return source==='demo'
    ? db.prepare("SELECT * FROM live_events WHERE source='demo' AND demo_round=? AND demo_round>0 ORDER BY id DESC LIMIT ?").all(s.demo_round,max)
    : db.prepare("SELECT * FROM live_events WHERE source='tiktok' AND room_id=? AND room_id<>'' ORDER BY id DESC LIMIT ?").all(s.room_id,max);
}
export function liveRoundEvents(roundId,limit=40){
 if(!Number.isSafeInteger(roundId)||roundId<1)return [];
 return db.prepare("SELECT * FROM live_events WHERE source='tiktok' AND interaction_round_id=? ORDER BY id DESC LIMIT ?").all(roundId,Math.max(1,Math.min(100,Number(limit)||40)));
}
export function liveRanking() {
  const {room_id}=liveSettings();
  return db.prepare("SELECT id,viewer_name,gift_name,quantity,catalog_units FROM live_events WHERE source='tiktok' AND room_id=? AND room_id<>'' AND catalog_units>0 ORDER BY catalog_units DESC,id DESC LIMIT 3").all(room_id);
}
export function demoLeader() {
  return db.prepare("SELECT * FROM live_events WHERE source='demo' AND demo_round=? AND demo_round>0 AND demo_bid_cents IS NOT NULL ORDER BY id DESC LIMIT 1").get(liveSettings().demo_round)||null;
}
const insert = db.prepare(`INSERT OR IGNORE INTO live_events
  (event_key,source,viewer_id,viewer_handle,viewer_name,avatar_url,gift_id,gift_name,quantity,catalog_units,demo_price_cents,created_at,room_id,demo_round,demo_bid_cents,demo_reduction_seconds)
  VALUES (@event_key,@source,@viewer_id,@viewer_handle,@viewer_name,@avatar_url,@gift_id,@gift_name,@quantity,@catalog_units,@demo_price_cents,@created_at,@room_id,@demo_round,@demo_bid_cents,@demo_reduction_seconds)`);
export function recordTikTokGift(gift) {
  const event={...gift,source:'tiktok',demo_price_cents:null,created_at:Date.now(),room_id:liveSettings().room_id,demo_round:0,demo_bid_cents:null,demo_reduction_seconds:null};
  const result=insert.run(event);
  return result.changes ? {...event,id:Number(result.lastInsertRowid)} : null;
}
export function demoRules() { return db.prepare('SELECT * FROM demo_gift_rules ORDER BY units,id').all(); }
export function saveDemoRules(input) {
  const rules=validateRules(input);
  db.transaction(()=>{
    db.prepare('DELETE FROM demo_gift_rules').run();
    const stmt=db.prepare('INSERT INTO demo_gift_rules (id,name,units,bid_cents,reduction_seconds) VALUES (?,?,?,?,?)');
    rules.forEach((r,i)=>stmt.run(i+1,r.name,r.units,r.bid_cents,r.reduction_seconds));
  })();
  return demoRules();
}
const updateRound=db.prepare(`UPDATE live_settings SET demo_phase=@demo_phase,demo_round=@demo_round,
  demo_running=@demo_running,demo_ends_at=@demo_ends_at,demo_remaining_ms=@demo_remaining_ms,demo_price_cents=@demo_price_cents WHERE id=1`);
function writeRound(state) { updateRound.run(state); }
export function expireDemo() {
  const s=liveSettings(),next=advanceDemo(s,Date.now());
  if(next===s)return false;
  writeRound(next);return true;
}
export function addDemoGift({participant,ruleId,quantity}) {
  // No viewer identity or avatar from TikTok may enter this isolated simulator.
  if(!Object.hasOwn(DEMO_PARTICIPANTS,participant)) throw Object.assign(new Error('Selecione um participante de demonstração.'),{status:400});
  const rule=db.prepare('SELECT * FROM demo_gift_rules WHERE id=?').get(ruleId);
  if(!rule) throw Object.assign(new Error('Presente de demonstração não encontrado.'),{status:400});
  expireDemo();
  return db.transaction(()=>{
    const s=liveSettings(), now=Date.now();
    const outcome=demoGiftOutcome(s,rule,quantity,now);
    writeRound(outcome.state);
    const name=DEMO_PARTICIPANTS[participant];
    const event={event_key:`demo:${randomUUID()}`,source:'demo',viewer_id:participant,viewer_handle:participant,
      viewer_name:name,avatar_url:'',gift_id:String(rule.id),gift_name:rule.name,quantity,
      catalog_units:rule.units*quantity,demo_price_cents:outcome.bid===null?null:outcome.state.demo_price_cents,
      created_at:now,room_id:'',demo_round:s.demo_round,demo_bid_cents:outcome.bid,demo_reduction_seconds:outcome.reduction};
    const r=insert.run(event);return {...event,id:Number(r.lastInsertRowid)};
  })();
}
export function updateDemo(action) {
  expireDemo();
  const s=liveSettings(),now=Date.now();
  if(action==='reset') writeRound({...s,demo_round:s.demo_round+1,demo_phase:'idle',demo_running:0,demo_price_cents:0,demo_ends_at:null,demo_remaining_ms:null});
  else if(action==='start'&&!s.demo_running) {
    const resume=['opening','bidding'].includes(s.demo_phase)&&s.demo_remaining_ms!=null;
    writeRound({...s,demo_round:resume?s.demo_round:s.demo_round+1,demo_phase:resume?s.demo_phase:'opening',demo_running:1,
      demo_ends_at:now+(resume?s.demo_remaining_ms:300000),demo_remaining_ms:null,demo_price_cents:resume?s.demo_price_cents:0});
  } else if(action==='pause'&&s.demo_running) writeRound({...s,demo_running:0,demo_remaining_ms:Math.max(1,s.demo_ends_at-now),demo_ends_at:null});
  return liveSettings();
}
export function configureLive({tiktok_username,product_id,demo_seconds,demo_increment_cents}) {
  const prev=liveSettings();
  if(prev.product_id!==product_id) updateDemo('reset');
  if(prev.tiktok_username!==tiktok_username) db.prepare("UPDATE live_settings SET room_id='',live_open_at=NULL WHERE id=1").run();
  db.prepare('UPDATE live_settings SET tiktok_username=?,product_id=?,demo_seconds=?,demo_increment_cents=? WHERE id=1')
    .run(tiktok_username,product_id,demo_seconds,demo_increment_cents);
  return liveSettings();
}
export function liveProductList() {return db.prepare('SELECT id,name,retail_price_cents,image_url FROM products ORDER BY id DESC').all();}
export function exportEventsCSV() {
  const escape = (v) => {const s=String(v??'');return '"'+(/^\s*[=+@\-]/.test(s)?"'"+s:s).replaceAll('"','""')+'"';};
  const cols=['id','source','room_id','demo_round','viewer_handle','viewer_name','gift_name','quantity','catalog_units','demo_bid_cents','demo_reduction_seconds','created_at'];
  const rows=db.prepare('SELECT * FROM live_events ORDER BY id DESC LIMIT 10000').all();
  return '\ufeff'+[cols.join(','),...rows.map(r=>cols.map(c=>escape(r[c])).join(','))].join('\r\n');
}

