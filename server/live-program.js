import { db } from './db.js';
import { liveSettings } from './live-store.js';
import { chatConfig, chatSnapshot, controlChatRound, cancelChatRound, expireChatRound, pauseChatRound } from './live-chat-auction.js';

// A playlist changes only the product displayed in the non-binding TikTok LIVE
// visualization. It never adjudicates goods or pays out prizes.
db.exec("CREATE TABLE IF NOT EXISTS live_program_items (product_id INTEGER PRIMARY KEY REFERENCES products(id), position INTEGER NOT NULL UNIQUE);");
db.exec("CREATE TABLE IF NOT EXISTS live_program (id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL DEFAULT 0, repeat_queue INTEGER NOT NULL DEFAULT 1, opening_seconds INTEGER NOT NULL DEFAULT 300, reveal_seconds INTEGER NOT NULL DEFAULT 15, transition_seconds INTEGER NOT NULL DEFAULT 3, phase TEXT NOT NULL DEFAULT 'idle', resume_phase TEXT, ends_at INTEGER, remaining_ms INTEGER, room_id TEXT NOT NULL DEFAULT '', current_product_id INTEGER REFERENCES products(id), round_id INTEGER, completed INTEGER NOT NULL DEFAULT 0);");
db.exec("INSERT OR IGNORE INTO live_program(id) VALUES (1);");

const error=(message,status=400)=>Object.assign(new Error(message),{status});
const row=()=>db.prepare('SELECT * FROM live_program WHERE id=1').get();
export function programQueue(){
 return db.prepare('SELECT q.position,p.id AS product_id,p.name,p.image_url,p.retail_price_cents FROM live_program_items q JOIN products p ON p.id=q.product_id ORDER BY q.position').all();
}
function nextItem(queue,currentId,repeat){
 if(!queue.length)return null;
 const i=queue.findIndex(item=>item.product_id===currentId);
 if(i<0)return queue[0];
 return queue[i+1] || (repeat?queue[0]:null);
}
export function programSnapshot(){
 const p=row(),queue=programQueue(),current=queue.find(x=>x.product_id===p.current_product_id)||
  (p.current_product_id?db.prepare('SELECT id AS product_id,name,image_url,retail_price_cents FROM products WHERE id=?').get(p.current_product_id):null);
 const next=nextItem(queue,p.current_product_id,Boolean(p.repeat_queue));
 return {...p,enabled:Boolean(p.enabled),repeat_queue:Boolean(p.repeat_queue),queue,current_product:current||null,next_product:next||null};
}
export function saveProgramQueue(productIds){
 if(!Array.isArray(productIds)||productIds.length>50||
   productIds.some(id=>!Number.isSafeInteger(id)||id<1)||new Set(productIds).size!==productIds.length)
   throw error('A fila aceita até 50 produtos cadastrados, sem repetições.');
 const rows=productIds.length?db.prepare('SELECT id FROM products WHERE id IN ('+productIds.map(()=>'?').join(',')+')').all(...productIds):[];
 if(rows.length!==productIds.length)throw error('A fila contém um produto inexistente.');
 if(!productIds.length&&row().enabled)throw error('Desative a programação antes de esvaziar a fila.');
 return db.transaction(()=>{
  db.prepare('DELETE FROM live_program_items').run();
  const put=db.prepare('INSERT INTO live_program_items(product_id,position) VALUES (?,?)');
  productIds.forEach((id,i)=>put.run(id,i));
  return programSnapshot();
 })();
}
export function saveProgramConfig(input){
 if(!input||typeof input!=='object')throw error('Configuração inválida.');
 for(const key of ['enabled','repeat_queue'])if(typeof input[key]!=='boolean')throw error('Selecione as opções de execução e repetição.');
 for(const [key,min,max] of [['opening_seconds',5,900],['reveal_seconds',3,60],['transition_seconds',0,30]])
  if(!Number.isSafeInteger(input[key])||input[key]<min||input[key]>max)throw error('Confira os tempos de apresentação, encerramento e transição.');
 if(input.enabled&&!programQueue().length)throw error('Adicione um produto à fila antes de ativar a programação.');
 const p=row();
 if(!input.enabled&&['active','reveal','transition','paused'].includes(p.phase))
  stopProgram();
 db.prepare('UPDATE live_program SET enabled=?,repeat_queue=?,opening_seconds=?,reveal_seconds=?,transition_seconds=? WHERE id=1')
  .run(Number(input.enabled),Number(input.repeat_queue),input.opening_seconds,input.reveal_seconds,input.transition_seconds);
 return programSnapshot();
}
function showProduct(item,roomId,now){
 if(!item)throw error('Adicione produtos à fila.',409);
 const p=row();
 // Each product starts a new five-minute (configurable) introduction, even in the same room.
 db.prepare('UPDATE live_settings SET product_id=?,live_open_at=? WHERE id=1')
  .run(item.product_id,now+p.opening_seconds*1000);
 // A pre-existing paused manual round for this product cannot block the playlist.
 cancelChatRound();
 const round=controlChatRound('start',chatConfig(),true,now);
 db.prepare("UPDATE live_program SET phase='active',resume_phase=NULL,ends_at=NULL,remaining_ms=NULL,room_id=?,current_product_id=?,round_id=? WHERE id=1")
  .run(roomId,item.product_id,round.id);
 return round;
}
function start(roomId,now){
 const p=row(),items=programQueue(),s=liveSettings();
 if(!p.enabled||!items.length)throw error('Ative a programação e inclua produtos antes de iniciar.',409);
 if(!roomId||roomId!==s.room_id)throw error('Conecte a sala da LIVE antes de iniciar.',409);
 if(['active','reveal','transition','paused'].includes(p.phase))throw error('Pause, retome ou encerre a programação atual.',409);
 // An old manual round must never intercept the first playlist product.
 cancelChatRound();
 showProduct(items[0],roomId,now);
 return programSnapshot();
}
export function startProgramOnConnect(roomId,now=Date.now()){
 const p=row();
 if(!p.enabled)return false;
 if(!roomId||roomId!==liveSettings().room_id||!chatConfig().auto_start)return true;
 // Reconnection to the same room never resets an existing playlist.
 if(p.room_id===roomId&&p.phase!=='idle')return true;
 if(p.room_id&&p.room_id!==roomId&&['active','reveal','transition','paused'].includes(p.phase)){
  stopProgram(); // a genuinely new LIVE room begins a new session, not an old pause
 }
 if(['active','reveal','transition','paused'].includes(row().phase))return true;
 start(roomId,now);
 return true;
}
function transition(now){
 const p=row();
 db.prepare("UPDATE live_program SET phase='transition',ends_at=?,remaining_ms=NULL,resume_phase=NULL WHERE id=1")
  .run(now+p.transition_seconds*1000);
}
function advance(now){
 const p=row();
 const upcoming=nextItem(programQueue(),p.current_product_id,Boolean(p.repeat_queue));
 if(!upcoming){
  db.prepare("UPDATE live_program SET phase='stopped',ends_at=NULL,remaining_ms=NULL,resume_phase=NULL WHERE id=1").run();
  return;
 }
 showProduct(upcoming,p.room_id,now);
}
export function tickLiveProgram(connected,now=Date.now()){
 const p=row();
 if(!p.enabled||!['active','reveal','transition'].includes(p.phase))return false;
 if(!connected){pauseProgram(now);return true;}
 if(p.phase==='active'){
  expireChatRound(now);
  const r=chatSnapshot(now);
  if(!r||r.id!==p.round_id)return false;
  if(r.phase==='paused'){pauseProgram(now);return true;}
  if(r.phase==='cancelled'){transition(now);return true;}
  if(r.phase!=='ended')return false;
  db.prepare("UPDATE live_program SET phase='reveal',ends_at=?,completed=completed+1 WHERE id=1")
   .run(now+p.reveal_seconds*1000);
  return true;
 }
 if(p.ends_at!=null&&p.ends_at>now)return false;
 if(p.phase==='reveal')transition(now);
 else advance(now);
 return true;
}
function pauseProgram(now=Date.now()){
 const p=row();
 if(!['active','reveal','transition'].includes(p.phase))return;
 if(p.phase==='active')pauseChatRound(now);
 const remaining=p.ends_at!=null?Math.max(1,p.ends_at-now):null;
 db.prepare("UPDATE live_program SET phase='paused',resume_phase=?,remaining_ms=?,ends_at=NULL WHERE id=1")
  .run(p.phase,remaining);
}
function resumeProgram(connected,now=Date.now()){
 const p=row();
 if(p.phase!=='paused')throw error('Não existe programação pausada.',409);
 if(!connected||p.room_id!==liveSettings().room_id)throw error('Reconecte à sala da LIVE para retomar.',409);
 if(p.resume_phase==='active'){
  controlChatRound('resume',{},true,now);
  db.prepare("UPDATE live_program SET phase='active',resume_phase=NULL,remaining_ms=NULL WHERE id=1").run();
 }else{
  db.prepare("UPDATE live_program SET phase=?,resume_phase=NULL,ends_at=?,remaining_ms=NULL WHERE id=1")
   .run(p.resume_phase,now+Math.max(1,p.remaining_ms||1));
 }
}
function stopProgram(){
 const p=row();
 if(p.phase==='active'||(p.phase==='paused'&&p.resume_phase==='active'))cancelChatRound();
 db.prepare("UPDATE live_program SET phase='stopped',resume_phase=NULL,ends_at=NULL,remaining_ms=NULL WHERE id=1").run();
}
export function controlLiveProgram(action,connected,roomId,now=Date.now()){
 return db.transaction(()=>{
  const p=row();
  if(action==='start')return start(roomId,now);
  if(action==='stop')stopProgram();
  else if(action==='pause')pauseProgram(now);
  else if(action==='resume')resumeProgram(connected,now);
  else if(action==='skip'){
   if(!['active','reveal','transition','paused'].includes(p.phase))throw error('Nenhum produto ativo para pular.',409);
   if(!connected||p.room_id!==roomId)throw error('Reconecte à LIVE para continuar.',409);
   if(p.phase==='active'||(p.phase==='paused'&&p.resume_phase==='active'))cancelChatRound();
   transition(now);
  }else throw error('Ação de programação inválida.');
  return programSnapshot();
 })();
}
export function suspendProgramOnStartup(){
 const now=Date.now(),p=row();
 if(!['active','reveal','transition'].includes(p.phase))return;
 db.prepare("UPDATE live_program SET phase='paused',resume_phase=?,remaining_ms=?,ends_at=NULL WHERE id=1")
  .run(p.phase,p.ends_at!=null?Math.max(1,p.ends_at-now):null);
}
