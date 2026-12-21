import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const folder=mkdtempSync(join(tmpdir(),'cent-live-program-'));
process.env.DATABASE_PATH=join(folder,'program.db');
const {db}=await import('./db.js');
const {configureLive,startLiveRoom,liveSettings,recordTikTokGift,liveRoundEvents}=await import('./live-store.js');
const {chatSnapshot,recordGiftInteraction}=await import('./live-chat-auction.js');
const {programSnapshot,programQueue,saveProgramQueue,saveProgramConfig,startProgramOnConnect,
 tickLiveProgram,controlLiveProgram,suspendProgramOnStartup}=await import('./live-program.js');

function gift(key){
 return {event_key:'program:'+key,viewer_id:'participant',viewer_handle:'participant',
  viewer_name:'Participante',avatar_url:'https://example.test/a.png',gift_id:'rose',gift_name:'Rosa',
  quantity:1,catalog_units:1};
}
function accept(g,now){
 return db.transaction(()=>{
  const saved=recordTikTokGift(g);
  return saved?recordGiftInteraction(saved,now):null;
 })();
}
test('fila persistente: apresentação, encerramento, transição, ordem e repetição automática',()=>{
 try{
  const now=Date.now();
  const a=Number(db.prepare('INSERT INTO products(name,created_at) VALUES (?,?)').run('Produto A',now).lastInsertRowid);
  const b=Number(db.prepare('INSERT INTO products(name,created_at) VALUES (?,?)').run('Produto B',now).lastInsertRowid);
  configureLive({tiktok_username:'perfil',product_id:a,demo_seconds:15,demo_increment_cents:1});
  startLiveRoom('playlist-room');
  assert.deepEqual(saveProgramQueue([a,b]).queue.map(x=>x.product_id),[a,b]);
  assert.throws(()=>saveProgramQueue([a,a]),{status:400});
  const cfg={enabled:true,repeat_queue:true,opening_seconds:10,reveal_seconds:5,transition_seconds:2};
  assert.equal(saveProgramConfig(cfg).enabled,true);
  assert.throws(()=>saveProgramQueue([]),{status:400});
  assert.equal(startProgramOnConnect('playlist-room',now),true);
  const first=programSnapshot();
  assert.equal(first.phase,'active');
  assert.equal(first.current_product_id,a);
  assert.equal(first.next_product.product_id,b);
  assert.equal(chatSnapshot(now).phase,'opening');
  assert.equal(chatSnapshot(now).ends_at,now+10000);
  assert.equal(startProgramOnConnect('playlist-room',now+1000),true);
  assert.equal(programSnapshot().round_id,first.round_id);
  const duringOpening=accept(gift('opening'),now+1000);
  assert.equal(duringOpening.phase,'opening');
  assert.equal(chatSnapshot(now+1000).ends_at,now+9000);
  assert.equal(liveRoundEvents(first.round_id).length,1);
  assert.equal(liveRoundEvents(first.round_id)[0].interaction_phase,'opening');
  tickLiveProgram(true,now+9000);
  assert.equal(chatSnapshot(now+9000).phase,'bidding');
  assert.equal(accept(gift('bidding'),now+9001).price_cents,1);
  assert.equal(chatSnapshot(now+9001).leader.viewer_name,'Participante');
  const deadline=chatSnapshot(now+9001).ends_at;
  assert.equal(tickLiveProgram(true,deadline),true);
  assert.equal(programSnapshot().phase,'reveal');
  assert.equal(programSnapshot().ends_at,deadline+5000);
  assert.equal(chatSnapshot(deadline).phase,'ended');
  assert.equal(tickLiveProgram(true,deadline+5000),true);
  assert.equal(programSnapshot().phase,'transition');
  assert.equal(programSnapshot().next_product.product_id,b);
  assert.equal(tickLiveProgram(true,deadline+7000),true);
  const second=programSnapshot();
  assert.equal(second.current_product_id,b);
  assert.equal(liveSettings().product_id,b);
  assert.equal(chatSnapshot(deadline+7000).price_cents,0);
  assert.equal(chatSnapshot(deadline+7000).phase,'opening');
  assert.notEqual(second.round_id,first.round_id);
  assert.equal(liveRoundEvents(second.round_id).length,0);
  assert.equal(second.next_product.product_id,a);
  assert.equal(controlLiveProgram('pause',true,'playlist-room',deadline+7500).phase,'paused');
  assert.equal(chatSnapshot(deadline+7500).phase,'paused');
  assert.equal(startProgramOnConnect('playlist-room',deadline+8000),true);
  assert.equal(programSnapshot().phase,'paused');
  assert.equal(controlLiveProgram('resume',true,'playlist-room',deadline+9000).phase,'active');
  const afterResume=chatSnapshot(deadline+9000);
  assert.equal(afterResume.phase,'opening');
  assert.equal(controlLiveProgram('skip',true,'playlist-room',deadline+9500).phase,'transition');
  assert.equal(tickLiveProgram(true,deadline+11500),true);
  assert.equal(programSnapshot().current_product_id,a);
  assert.notEqual(programSnapshot().round_id,first.round_id);
  assert.equal(controlLiveProgram('stop',true,'playlist-room',deadline+12000).phase,'stopped');
  assert.equal(chatSnapshot(deadline+12000).phase,'cancelled');
  assert.equal(programQueue().length,2);
 }finally{db.close();rmSync(folder,{recursive:true,force:true});}
});

test('programação permanece pausada ao reiniciar e só avança após retomada',()=>{
 const now=Date.now(),p=programSnapshot();
 assert.equal(p.phase,'stopped');
 assert.equal(tickLiveProgram(false,now),false);
 suspendProgramOnStartup();
 assert.equal(programSnapshot().phase,'stopped');
});
