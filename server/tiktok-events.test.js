import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeGift } from './tiktok-events.js';

const sample={
  msgId:'9001',giftId:5655,repeatCount:1,repeatEnd:false,giftType:0,
  user:{userId:'123',uniqueId:'maria_live',nickname:'Maria',profilePictureUrl:'https://example.test/avatar.png'},
  extendedGiftInfo:{name:'Rosa',diamond_count:1},
};

test('presente TikTok é somente evento informativo com perfil, avatar e catálogo',()=>{
  const gift=normalizeGift(sample,'room1');
  assert.equal(gift.source,'tiktok');
  assert.equal(gift.viewer_handle,'maria_live');
  assert.equal(gift.viewer_name,'Maria');
  assert.equal(gift.avatar_url,'https://example.test/avatar.png');
  assert.equal(gift.gift_name,'Rosa');
  assert.equal(gift.catalog_units,1);
  assert.ok(!('demo_price_cents' in gift));
});
test('ignora atualizações intermediárias de combo',()=>{
  assert.equal(normalizeGift({...sample,giftType:1,repeatCount:2,repeatEnd:false},'room1'),null);
  const last=normalizeGift({...sample,giftType:1,repeatCount:3,repeatEnd:true},'room1');
  assert.equal(last.quantity,3);
  assert.equal(last.catalog_units,3);
});
test('chave estável para replay e separada por sala',()=>{
  const a=normalizeGift(sample,'room1');
  assert.equal(a.event_key,normalizeGift({...sample},'room1').event_key);
  assert.notEqual(a.event_key,normalizeGift({...sample},'room2').event_key);
});
test('recusa eventos sem usuário ou presente e URL insegura de avatar',()=>{
  assert.equal(normalizeGift({...sample,user:{}},'room1'),null);
  const cleaned=normalizeGift({...sample,user:{...sample.user,profilePictureUrl:'javascript:alert(1)'}},'room1');
  assert.equal(cleaned.avatar_url,'');
});
