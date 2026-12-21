import { db } from './db.js';
import { liveSettings } from './live-store.js';

// Independent, opt-in free chat bids. No gift or simulator event is accepted here.
// Price is a displayed, non-binding offer; this module never charges or awards goods.
db.exec(`
CREATE TABLE IF NOT EXISTS live_chat_config (
 id INTEGER PRIMARY KEY CHECK(id=1),
 auto_start INTEGER NOT NULL DEFAULT 1 CHECK(auto_start IN (0,1)),
 initial_cents INTEGER NOT NULL DEFAULT 0,
 increment_cents INTEGER NOT NULL DEFAULT 1,
 seconds INTEGER NOT NULL DEFAULT 15,
 max_bids INTEGER NOT NULL DEFAULT 1000
);
INSERT OR IGNORE INTO live_chat_config(id) VALUES (1);
CREATE TABLE IF NOT EXISTS live_chat_rounds (
 id INTEGER PRIMARY KEY,
 room_id TEXT NOT NULL,
 product_id INTEGER NOT NULL REFERENCES products(id),
 phase TEXT NOT NULL CHECK(phase IN ('opening','bidding','paused','ended','cancelled')),
 resume_phase TEXT,
 ends_at INTEGER,
 remaining_ms INTEGER,
 price_cents INTEGER NOT NULL,
 increment_cents INTEGER NOT NULL,
 seconds INTEGER NOT NULL,
 max_bids INTEGER NOT NULL,
 bid_count INTEGER NOT NULL DEFAULT 0,
 created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_round_room ON live_chat_rounds(room_id,product_id,id DESC);
CREATE TABLE IF NOT EXISTS live_chat_bids (
 id INTEGER PRIMARY KEY,
 round_id INTEGER NOT NULL REFERENCES live_chat_rounds(id),
 event_key TEXT NOT NULL UNIQUE,
 viewer_id TEXT NOT NULL,
 viewer_handle TEXT NOT NULL,
 viewer_name TEXT NOT NULL,
 avatar_url TEXT NOT NULL DEFAULT '',
 increment_cents INTEGER NOT NULL,
 price_cents INTEGER NOT NULL,
 created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_round_bids ON live_chat_bids(round_id,id DESC);
CREATE INDEX IF NOT EXISTS idx_chat_round_viewer ON live_chat_bids(round_id,viewer_id,created_at DESC);
`);
const error=(message,status=400)=>Object.assign(new Error(message),{status});
const MAX_PRICE=1000000000;
export function chatConfig(){
 const r=db.prepare('SELECT auto_start,initial_cents,increment_cents,seconds,max_bids FROM live_chat_config WHERE id=1').get();
 return {...r,auto_start:Boolean(r.auto_start)};
}
function validatedConfig(config){
 const num=(key,min,max)=>{
  const v=config[key];
  if(typeof v!=='number'||!Number.isSafeInteger(v)||v<min||v>max)throw error('Confira valor inicial, incremento, tempo e limite de lances.');
  return v;
 };
 const initial_cents=num('initial_cents',0,MAX_PRICE-1),increment_cents=num('increment_cents',1,100000),seconds=num('seconds',5,180),max_bids=num('max_bids',1,10000);
 if(initial_cents+increment_cents>MAX_PRICE)throw error('O preço inicial e incremento ultrapassam o limite.');
 const auto_start=config.auto_start===undefined?chatConfig().auto_start:config.auto_start;
 if(typeof auto_start!=='boolean')throw error('Configuração de início automático inválida.');
 return {initial_cents,increment_cents,seconds,max_bids,auto_start};
}
export function saveChatConfig(config){
 const c=validatedConfig(config);
 db.prepare('UPDATE live_chat_config SET auto_start=?,initial_cents=?,increment_cents=?,seconds=?,max_bids=? WHERE id=1')
  .run(Number(c.auto_start),c.initial_cents,c.increment_cents,c.seconds,c.max_bids);
 return chatConfig();
}
const current=()=>{
 const s=liveSettings();
 return db.prepare('SELECT * FROM live_chat_rounds WHERE room_id=? AND product_id=? ORDER BY id DESC LIMIT 1').get(s.room_id,s.product_id)||null;
};
const running=r=>r&&['opening','bidding'].includes(r.phase);
function advance(r,now){
 if(!running(r)||r.ends_at>now)return false;
 if(r.phase==='opening'&&r.ends_at+r.seconds*1000>now){
  db.prepare("UPDATE live_chat_rounds SET phase='bidding',ends_at=? WHERE id=?").run(r.ends_at+r.seconds*1000,r.id);
 }else db.prepare("UPDATE live_chat_rounds SET phase='ended',ends_at=NULL,remaining_ms=NULL WHERE id=?").run(r.id);
 return true;
}
export function expireChatRound(now=Date.now()){return advance(current(),now);}
export function pauseChatRound(now=Date.now()){
 expireChatRound(now);
 const r=current();
 if(!running(r))return false;
 db.prepare("UPDATE live_chat_rounds SET phase='paused',resume_phase=?,remaining_ms=?,ends_at=NULL WHERE id=?")
   .run(r.phase,Math.max(1,r.ends_at-now),r.id);
 return true;
}
// Do not silently resume a round if the server or connection went away.
export function suspendChatOnStartup(){
 const now=Date.now();
 db.prepare("UPDATE live_chat_rounds SET phase='paused',resume_phase=phase,remaining_ms=max(1,ends_at-?),ends_at=NULL WHERE phase IN ('opening','bidding')").run(now);
}
export function cancelChatRound(){
 const r=current();
 if(r&&['opening','bidding','paused'].includes(r.phase)){
  db.prepare("UPDATE live_chat_rounds SET phase='cancelled',ends_at=NULL,remaining_ms=NULL WHERE id=?").run(r.id);
  return true;
 }
 return false;
}
export function chatSnapshot(now=Date.now()){
 expireChatRound(now);
 const r=current();
 if(!r)return {phase:'idle',price_cents:0,bid_count:0,bids:[],leader:null};
 const bids=db.prepare("SELECT id,viewer_name,viewer_handle,avatar_url,increment_cents,price_cents,created_at FROM live_chat_bids WHERE round_id=? ORDER BY id DESC LIMIT 30").all(r.id);
 return {...r,bids,leader:bids[0]||null};
}
export function controlChatRound(action,config={},connected=false,now=Date.now()){
 return db.transaction(()=>{
  expireChatRound(now);
  const r=current(),s=liveSettings();
  if(action==='pause'){pauseChatRound(now);return chatSnapshot(now);}
  if(action==='cancel'){cancelChatRound();return chatSnapshot(now);}
  if(!connected||!s.room_id||!s.product_id)throw error('Conecte a LIVE e selecione um produto primeiro.',409);
  if(action==='resume'){
   if(r?.phase!=='paused')throw error('Nenhuma rodada pausada nesta sala.',409);
   db.prepare('UPDATE live_chat_rounds SET phase=resume_phase,resume_phase=NULL,ends_at=?,remaining_ms=NULL WHERE id=?').run(now+r.remaining_ms,r.id);
   return chatSnapshot(now);
  }
  if(action!=='start')throw error('Ação inválida.');
  if(running(r)||r?.phase==='paused')throw error('Encerre ou retome a rodada atual antes de iniciar outra.',409);
  const c=saveChatConfig(config);
  const {initial_cents:price,increment_cents:increment,seconds,max_bids:maxBids}=c;
  const opening=s.live_open_at!=null&&s.live_open_at>now;
  db.prepare("INSERT INTO live_chat_rounds(room_id,product_id,phase,ends_at,price_cents,increment_cents,seconds,max_bids,created_at) VALUES (?,?,?,?,?,?,?,?,?)")
    .run(s.room_id,s.product_id,opening?'opening':'bidding',opening?s.live_open_at:now+seconds*1000,price,increment,seconds,maxBids,now);
  return chatSnapshot(now);
 })();
}
// A brand-new connected room can create one round automatically.
// Reconnects never restart, resume or reset an existing round.
export function startChatRoundOnConnect(roomId,now=Date.now()){
 return db.transaction(()=>{
  const s=liveSettings(),c=chatConfig();
  if(!roomId||roomId!==s.room_id||!s.product_id||!c.auto_start||db.prepare('SELECT id FROM live_chat_rounds WHERE room_id=? LIMIT 1').get(roomId))return null;
  return controlChatRound('start',c,true,now);
 })();
}
export function recordChatBid(event,now=Date.now()){
 if(!event||event.source!=='chat'||event.command!=='!lance'||!event.event_key||!event.viewer_id)return null;
 return db.transaction(()=>{
  expireChatRound(now);
  const r=current();
  if(!r||r.phase!=='bidding'||r.ends_at<=now||r.room_id!==event.room_id)return null;
  if(r.bid_count>=r.max_bids||r.price_cents+r.increment_cents>MAX_PRICE)return null;
  if(db.prepare('SELECT id FROM live_chat_bids WHERE event_key=?').get(event.event_key))return null;
  const last=db.prepare('SELECT created_at FROM live_chat_bids WHERE round_id=? AND viewer_id=? ORDER BY id DESC LIMIT 1').get(r.id,event.viewer_id);
  if(last&&now-last.created_at<3000)return null;
  const price=r.price_cents+r.increment_cents,count=r.bid_count+1;
  // Renew the clock, never shorten it; keep the five-minute cap.
  const end=Math.max(r.ends_at,Math.min(r.ends_at+r.seconds*1000,now+300000));
  const result=db.prepare('INSERT INTO live_chat_bids(round_id,event_key,viewer_id,viewer_handle,viewer_name,avatar_url,increment_cents,price_cents,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(r.id,event.event_key,event.viewer_id,event.viewer_handle,event.viewer_name,event.avatar_url,r.increment_cents,price,now);
  const ended=count>=r.max_bids||price+r.increment_cents>MAX_PRICE;
  db.prepare('UPDATE live_chat_rounds SET price_cents=?,bid_count=?,ends_at=?,phase=? WHERE id=?').run(price,count,ended?null:end,ended?'ended':'bidding',r.id);
  return {id:Number(result.lastInsertRowid),price_cents:price};
 })();
}
