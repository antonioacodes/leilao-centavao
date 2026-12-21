import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'cent-gift-interactions-'));
process.env.DATABASE_PATH=join(dir,'test.db');
const {db}=await import('./db.js');
const {startLiveRoom,liveSettings,recordTikTokGift,saveGiftIllustrationRules,liveEvents,configureLive}=await import('./live-store.js');
const {startChatRoundOnConnect,chatSnapshot,controlChatRound,recordGiftInteraction,expireChatRound}=await import('./live-chat-auction.js');

function gift(key,unitCoins=5,quantity=1,user='u1'){
 return {event_key:'gift:'+key,viewer_id:user,viewer_handle:user,viewer_name:'Pessoa '+user,avatar_url:'https://example.test/avatar.png',
  gift_id:'gift-'+unitCoins,gift_name:'Presente de teste',quantity,catalog_units:unitCoins*quantity};
}
function deliver(input,now){
 return db.transaction(()=>{
  const saved=recordTikTokGift(input);
  return saved?recordGiftInteraction(saved,now):null;
 })();
}
test('presentes por moedas reagem ao valor e relógio ilustrativos, sem entrega de produto',()=>{
 try{
  const prod=Number(db.prepare("INSERT INTO products(name,created_at) VALUES ('Produto',?)").run(Date.now()).lastInsertRowid);
  configureLive({tiktok_username:'perfil',product_id:prod,demo_seconds:15,demo_increment_cents:1});
  saveGiftIllustrationRules([{coins:5,value_cents:7,seconds:3},{coins:1,value_cents:2,seconds:2}]);
  startLiveRoom('sala-presentes');
  const opening=liveSettings().live_open_at,early=opening-180000;
  const round=startChatRoundOnConnect('sala-presentes',early);
  assert.equal(round.phase,'opening');
  assert.equal(deliver(gift('open',5,2),early).seconds_delta,-6);
  assert.equal(chatSnapshot(early).phase,'opening');
  assert.equal(chatSnapshot(early).price_cents,0);
  assert.equal(chatSnapshot(early).ends_at,opening-6000);
  assert.equal(liveEvents()[0].interaction_seconds,-6);
  assert.equal(deliver(gift('open',5,2),early+1),null);
  assert.equal(expireChatRound(opening-6000),true);
  const begins=opening-6000;
  assert.equal(chatSnapshot(begins).ends_at,begins+15000);
  assert.equal(deliver(gift('first',5,2),begins+1000).price_cents,14);
  assert.equal(chatSnapshot(begins+1000).ends_at,begins+21000);
  assert.equal(deliver(gift('first',5,2),begins+1001),null);
  assert.equal(deliver(gift('second',1,1,'u2'),begins+2000).price_cents,16);
  assert.equal(deliver(gift('fallback',7,1,'u3'),begins+3000).price_cents,23);
  assert.equal(chatSnapshot(begins+3000).leader.viewer_name,'Pessoa u3');
  assert.equal(chatSnapshot(begins+3000).bid_count,3);
  assert.equal(liveEvents()[0].interaction_cents,7);
  assert.equal(liveEvents()[0].interaction_seconds,1);
  controlChatRound('pause',{},true,begins+4000);
  assert.equal(deliver(gift('paused',5,1,'u4'),begins+5000),null);
  assert.equal(chatSnapshot(begins+5000).price_cents,23);
  startLiveRoom('sala-nova');
  assert.equal(chatSnapshot(begins+6000).phase,'idle');
  assert.equal(deliver(gift('other',5,1),begins+6000),null);
  assert.equal(chatSnapshot(begins+6000).price_cents,0);
 }finally{db.close();rmSync(dir,{recursive:true,force:true});}
});
