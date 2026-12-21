import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceDemo,demoGiftOutcome,validateRules} from './live-round.js';
const rule={name:'Virtual',units:300,bid_cents:300,reduction_seconds:60};
const start={demo_phase:'opening',demo_running:1,demo_ends_at:301000,demo_seconds:15,demo_price_cents:0};
test('presentes de demonstração encurtam abertura sem virar lance',()=>{
  const out=demoGiftOutcome(start,rule,2,1000);
  assert.equal(out.state.demo_ends_at,181000);assert.equal(out.bid,null);assert.equal(out.reduction,120);
  const end=demoGiftOutcome(out.state,rule,3,1000);
  assert.equal(end.state.demo_phase,'bidding');assert.equal(end.state.demo_ends_at,16000);assert.equal(end.bid,null);
});
test('lances demo acumulam preço e estendem o prazo, inclusive quando o último é menor',()=>{
  const s={...start,demo_phase:'bidding',demo_ends_at:16000};
  const first=demoGiftOutcome(s,rule,1,2000);
  const second=demoGiftOutcome(first.state,{...rule,bid_cents:1},1,3000);
  assert.equal(first.bid,300);assert.equal(second.bid,1);assert.equal(first.state.demo_price_cents,300);assert.equal(second.state.demo_price_cents,301);assert.equal(first.state.demo_ends_at,31000);assert.equal(second.state.demo_ends_at,46000);
});
test('abertura natural, expiração, pausa e limite de relógio',()=>{
  assert.equal(advanceDemo(start,301000).demo_phase,'bidding');
  assert.equal(advanceDemo(start,316000).demo_phase,'ended');
  assert.equal(advanceDemo({...start,demo_running:0},999999).demo_phase,'opening');
  assert.throws(()=>demoGiftOutcome({...start,demo_running:0},rule,1,1000),{status:409});
  assert.throws(()=>demoGiftOutcome(start,rule,101,1000),{status:400});
});
test('tabela rejeita nomes repetidos ou números inválidos',()=>{
  assert.deepEqual(validateRules([rule]),[rule]);
  assert.throws(()=>validateRules([rule,{...rule,name:'virtual'}]),{status:400});
  assert.throws(()=>validateRules([{...rule,bid_cents:0}]),{status:400});
  assert.throws(()=>validateRules([{...rule,reduction_seconds:301}]),{status:400});
});

test('limita extensão a cinco minutos e impede lance depois do fim',()=>{
  const s={...start,demo_phase:'bidding',demo_ends_at:299000,demo_price_cents:700};
  const out=demoGiftOutcome(s,rule,2,1000);
  assert.equal(out.state.demo_price_cents,1300);
  assert.equal(out.state.demo_ends_at,301000);
  assert.throws(()=>demoGiftOutcome(s,rule,1,299000),{status:409});
  assert.throws(()=>demoGiftOutcome({...s,demo_price_cents:1000000000},rule,1,1000),{status:409});
});
