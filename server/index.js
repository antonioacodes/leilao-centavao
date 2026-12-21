import express from 'express';
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { randomInt, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { db, bootstrap, passwordHash, checkPassword, newToken, tokenHash } from './db.js';
import { getAuction, getAuctions, placeBid, botBid, endExpiredAuctions, startAuction, integer, string } from './auction.js';
import { liveSettings, liveStats, liveEvents, liveRoundEvents, liveProductList, addDemoGift, updateDemo, expireDemo, configureLive, exportEventsCSV, liveRanking, demoLeader, demoRules, saveDemoRules, setGiftIllustrativeRate, giftIllustrationRules, saveGiftIllustrationRules } from './live-store.js';
import { createTikTokService } from './tiktok-service.js';
import { chatSnapshot, controlChatRound, expireChatRound, cancelChatRound, suspendChatOnStartup, chatConfig, saveChatConfig } from './live-chat-auction.js';
import { programSnapshot, saveProgramQueue, saveProgramConfig, controlLiveProgram, tickLiveProgram, suspendProgramOnStartup } from './live-program.js';

bootstrap();
suspendChatOnStartup();
suspendProgramOnStartup();
const app = express();
app.disable('x-powered-by');
app.use(express.json({limit:'32kb'}));
app.use((req, res, next) => {
  if (['POST','PUT','PATCH','DELETE'].includes(req.method)) {
    const origin = req.get('origin');
    if (origin) {
      try { if (new URL(origin).host !== req.get('host') && !(process.env.NODE_ENV !== 'production' && origin === 'http://localhost:5173')) return res.status(403).json({error:'Origem não autorizada.'}); }
      catch { return res.status(403).json({error:'Origem inválida.'}); }
    }
  }
  next();
});
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(p=>p.trim().split('=').map(decodeURIComponent)).filter(x=>x.length===2));
const publicUser = u => u && ({ id:u.id, name:u.name, email:u.email, role:u.role, demo_credits:u.demo_credits });
app.use((req, _res, next) => {
  const token = cookies(req).centavao_session;
  if (token) {
    req.user = db.prepare(`SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?`).get(tokenHash(token),Date.now());
  }
  next();
});
const guard = (admin=false) => (req,res,next) => {
  if (!req.user) return res.status(401).json({error:'Entre na sua conta para continuar.'});
  if (admin && req.user.role !== 'admin') return res.status(403).json({error:'Acesso restrito ao administrador.'});
  next();
};
const withError = fn => (req,res,next) => { try { const result=fn(req,res,next); if (result?.catch) result.catch(next); } catch(e){ next(e); } };
const attempts = new Map();
function throttle(req,limit=12,window=60000) {
  const key = `${req.ip}:${req.path}`, now=Date.now();
  const old=attempts.get(key) || [];
  const recent=old.filter(t=>t>now-window);
  if (recent.length>=limit) throw Object.assign(new Error('Muitas tentativas. Aguarde um pouco.'),{status:429});
  recent.push(now); attempts.set(key,recent);
}
function setSession(res,userId) {
  const token=newToken();
  db.prepare('INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)').run(tokenHash(token), userId, Date.now()+7*86400000);
  res.cookie('centavao_session',token,{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'strict',maxAge:7*86400000,path:'/'});
}
app.post('/api/auth/register',withError((req,res)=>{
  throttle(req,5);
  const name=string(req.body?.name,40,'Nome');
  const email=string(req.body?.email,150,'E-mail').toLowerCase();
  const pass=req.body?.password;
  if (name.length<2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || typeof pass!=='string' || pass.length<8 || pass.length>128)
    return res.status(400).json({error:'Informe nome, e-mail válido e senha com 8 a 128 caracteres.'});
  if(db.prepare('SELECT id FROM users WHERE email=?').get(email)) return res.status(409).json({error:'E-mail já cadastrado.'});
  const info=db.prepare('INSERT INTO users (name,email,password_hash,created_at) VALUES (?,?,?,?)').run(name,email,passwordHash(pass),Date.now());
  setSession(res,info.lastInsertRowid);
  res.status(201).json({user:publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(info.lastInsertRowid))});
}));
app.post('/api/auth/login',withError((req,res)=>{
  throttle(req,8);
  const email=String(req.body?.email||'').trim().toLowerCase();
  const pass=String(req.body?.password||'');
  const user=db.prepare('SELECT * FROM users WHERE email=?').get(email);
  if(!user || !checkPassword(pass,user.password_hash)) return res.status(401).json({error:'E-mail ou senha incorretos.'});
  setSession(res,user.id);
  res.json({user:publicUser(user)});
}));
app.post('/api/auth/logout',withError((req,res)=>{
  const token=cookies(req).centavao_session;
  if(token) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(tokenHash(token));
  res.clearCookie('centavao_session',{path:'/'});
  res.json({ok:true});
}));
app.get('/api/me',(req,res)=>res.json({user:publicUser(req.user)||null}));
app.get('/api/auctions',(_req,res)=>res.json({auctions:getAuctions()}));
app.get('/api/auctions/:id',withError((req,res)=>{
  const a=getAuction(integer(Number(req.params.id),1,100000000,'Leilão'));
  if(!a) return res.status(404).json({error:'Leilão não encontrado.'});
  res.json({auction:a});
}));
const server=createServer(app);
const wss=new WebSocketServer({server,path:'/ws'});
function broadcastMessage(message){const data=JSON.stringify(message);for(const c of wss.clients) if(c.readyState===1) c.send(data);}
function broadcast(id){broadcastMessage({type:'auction_updated',auction_id:id});}
const tiktok=createTikTokService(broadcastMessage);
app.post('/api/auctions/:id/bids',guard(),withError((req,res)=>{
  throttle(req,30,60000);
  endExpiredAuctions().forEach(broadcast);
  const a=placeBid(integer(Number(req.params.id),1,100000000,'Leilão'),req.user.id);
  broadcast(a.id);
  res.status(201).json({auction:a,user:publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id))});
}));
app.get('/api/admin/overview',guard(true),(req,res)=>res.json({
  products:db.prepare('SELECT * FROM products ORDER BY id DESC').all(),
  auctions:getAuctions(),
  stats:{users:db.prepare("SELECT count(*) AS n FROM users WHERE role='user'").get().n,
    human_bids:db.prepare('SELECT count(*) AS n FROM bids WHERE is_bot=0').get().n,
    bot_bids:db.prepare('SELECT count(*) AS n FROM bids WHERE is_bot=1').get().n}
}));
app.post('/api/admin/products',guard(true),withError((req,res)=>{
  const name=string(req.body?.name,100,'Produto');
  const description=String(req.body?.description||'').trim().slice(0,1000);
  const image=String(req.body?.image_url||'').trim();
  if(image && (!/^https:\/\//.test(image) || image.length>700)) return res.status(400).json({error:'Use uma URL HTTPS de imagem (até 700 caracteres).'});
  const cents=integer(req.body?.retail_price_cents,0,1000000000,'Preço de referência');
  const r=db.prepare('INSERT INTO products (name,description,image_url,retail_price_cents,created_at) VALUES (?,?,?,?,?)').run(name,description,image,cents,Date.now());
  res.status(201).json({product:db.prepare('SELECT * FROM products WHERE id=?').get(r.lastInsertRowid)});
}));
app.post('/api/admin/auctions',guard(true),withError((req,res)=>{
  const p=integer(req.body?.product_id,1,100000000,'Produto');
  if(!db.prepare('SELECT id FROM products WHERE id=?').get(p)) return res.status(404).json({error:'Produto não encontrado.'});
  const countdown=integer(req.body?.countdown_seconds,5,180,'Contagem');
  const increment=integer(req.body?.increment_cents,1,10000,'Incremento');
  const bidCost=integer(req.body?.bid_cost_credits,1,1000,'Custo de ficha');
  const max=integer(req.body?.max_total_bids,1,1000000,'Máximo de lances');
  const r=db.prepare(`INSERT INTO auctions (product_id,countdown_seconds,increment_cents,bid_cost_credits,max_total_bids,created_at)
    VALUES (?,?,?,?,?,?)`).run(p,countdown,increment,bidCost,max,Date.now());
  res.status(201).json({auction:getAuction(r.lastInsertRowid)});
}));
app.patch('/api/admin/auctions/:id/bots',guard(true),withError((req,res)=>{
  const id=integer(Number(req.params.id),1,100000000,'Leilão');
  const a=getAuction(id,false);
  if(!a) return res.status(404).json({error:'Leilão não encontrado.'});
  if(!['draft','live'].includes(a.status)) return res.status(409).json({error:'Leilão encerrado.'});
  const enabled=req.body?.bot_enabled;
  if(typeof enabled!=='boolean') return res.status(400).json({error:'bot_enabled deve ser verdadeiro ou falso.'});
  const count=integer(req.body?.bot_count,1,20,'Quantidade de robôs');
  const interval=integer(req.body?.bot_interval_seconds,3,120,'Intervalo entre robôs');
  const maxBids=integer(req.body?.bot_max_bids,0,500,'Limite de lances automáticos');
  const maxPrice=integer(req.body?.bot_max_price_cents,0,10000000,'Teto automático');
  db.prepare(`UPDATE auctions SET bot_enabled=?,bot_count=?,bot_interval_seconds=?,bot_max_bids=?,bot_max_price_cents=? WHERE id=?`)
    .run(enabled?1:0,count,interval,maxBids,maxPrice,id);
  broadcast(id);
  res.json({auction:getAuction(id)});
}));
app.post('/api/admin/auctions/:id/start',guard(true),withError((req,res)=>{
  const a=startAuction(integer(Number(req.params.id),1,100000000,'Leilão'));
  broadcast(a.id);res.json({auction:a});
}));
app.post('/api/admin/auctions/:id/cancel',guard(true),withError((req,res)=>{
  const id=integer(Number(req.params.id),1,100000000,'Leilão');
  const a=getAuction(id,false);
  if(!a) return res.status(404).json({error:'Leilão não encontrado.'});
  if(!['draft','live'].includes(a.status)) return res.status(409).json({error:'Não é possível cancelar este leilão.'});
  db.prepare("UPDATE auctions SET status='cancelled',bot_enabled=0,ends_at=NULL WHERE id=?").run(id);
  // Fichas virtuais gastas por usuários são devolvidas em cancelamentos.
  const refunds=db.prepare('SELECT user_id,SUM(cost_credits) amount FROM bids WHERE auction_id=? AND is_bot=0 GROUP BY user_id').all(id);
  const refund=db.transaction(()=>{
    for(const r of refunds) db.prepare('UPDATE users SET demo_credits=demo_credits+? WHERE id=?').run(r.amount,r.user_id);
    db.prepare('UPDATE bids SET cost_credits=0 WHERE auction_id=? AND is_bot=0').run(id);
  });refund();
  broadcast(id);res.json({auction:getAuction(id)});
}));
// Central da transmissão: presentes reais atualizam apenas o placar ilustrativo
// e o relógio; nenhuma participação concede direito ao produto.
const uploadDir=resolve(process.env.UPLOAD_DIR||'./data/uploads');
mkdirSync(uploadDir,{recursive:true});
app.use('/uploads',express.static(uploadDir,{dotfiles:'deny',index:false,maxAge:'1d'}));
const livePublic=(mode='real')=>{
  const s=liveSettings(),status=tiktok.status();
  const product={product_id:s.product_id,product_name:s.product_name,product_image_url:s.product_image_url,product_retail_price_cents:s.product_retail_price_cents};
  if(mode==='demo')return {mode:'demo',settings:{...product,demo_phase:s.demo_phase,demo_running:s.demo_running,demo_ends_at:s.demo_ends_at,demo_remaining_ms:s.demo_remaining_ms,demo_price_cents:s.demo_price_cents,demo_seconds:s.demo_seconds,demo_round:s.demo_round},events:liveEvents(40,'demo'),leader:demoLeader(),stats:{demo_events:liveStats().demo_events},server_now:Date.now()};
  const stats=liveStats(),program=programSnapshot();
  const events=program.enabled&&program.round_id&&['active','reveal','transition','paused','stopped'].includes(program.phase)?liveRoundEvents(program.round_id,40):liveEvents(40);
  return {mode:'real',settings:{...product,live_open_at:s.live_open_at},status,auction:chatSnapshot(),program,stats:{gifts:stats.gifts,viewers:stats.viewers,catalog_units:stats.catalog_units,gift_illustrative_cents:stats.gift_illustrative_cents,gift_illustrative_cents_per_unit:stats.gift_illustrative_cents_per_unit},events,ranking:liveRanking(),server_now:Date.now()};
};
app.get('/api/live/public',(req,res)=>res.set('Cache-Control','no-store').json(livePublic(req.query.mode==='demo'?'demo':'real')));
app.get('/api/admin/live',guard(true),(_req,res)=>res.set('Cache-Control','no-store').json({...livePublic(),settings:liveSettings(),demo:livePublic('demo'),rules:demoRules(),gift_illustration_rules:giftIllustrationRules(),chat_config:chatConfig(),products:liveProductList()}));
app.put('/api/admin/live/gift-illustration',guard(true),withError((req,res)=>{
  throttle(req,30);
  const stats=setGiftIllustrativeRate(req.body?.cents_per_unit);
  broadcastMessage({type:'live_state_updated'});res.json({stats});
}));
app.put('/api/admin/live/gift-illustration/rules',guard(true),withError((req,res)=>{
  throttle(req,30);
  const rules=saveGiftIllustrationRules(req.body?.rules);
  broadcastMessage({type:'live_state_updated'});res.json({rules,stats:liveStats()});
}));
app.put('/api/admin/live/demo/rules',guard(true),withError((req,res)=>{
  throttle(req,30);
  const rules=saveDemoRules(req.body?.rules);
  broadcastMessage({type:'live_state_updated'});res.json({rules});
}));
app.put('/api/admin/live/config',guard(true),withError(async(req,res)=>{
  throttle(req,30);
  const raw=String(req.body?.tiktok_username||'').trim().replace(/^@/,'');
  if(raw && !/^[A-Za-z0-9._]{2,30}$/.test(raw))return res.status(400).json({error:'Perfil TikTok inválido: use apenas o @nome (sem @).'});
  const productId=req.body?.product_id == null || req.body.product_id==='' ? null : integer(Number(req.body.product_id),1,100000000,'Produto');
  if(productId&&!db.prepare('SELECT id FROM products WHERE id=?').get(productId))return res.status(404).json({error:'Produto não encontrado.'});
  const seconds=integer(Number(req.body?.demo_seconds),5,180,'Cronômetro');
  const increment=integer(Number(req.body?.demo_increment_cents),1,10000,'Incremento de demonstração');
  // Desconecta primeiro para evitar que eventos de outro perfil apareçam na mesma sessão.
  const prev=liveSettings();
  const program=programSnapshot();
  if(['active','reveal','transition','paused'].includes(program.phase)&&(raw!==prev.tiktok_username||productId!==prev.product_id))return res.status(409).json({error:'Pare a programação antes de mudar o perfil ou o produto ativo.'});
  if(raw!==prev.tiktok_username||productId!==prev.product_id)cancelChatRound();
  if(raw!==prev.tiktok_username)await tiktok.stop();
  configureLive({tiktok_username:raw,product_id:productId,demo_seconds:seconds,demo_increment_cents:increment});
  broadcastMessage({type:'live_state_updated'});
  res.json(livePublic());
}));
app.post('/api/admin/live/connect',guard(true),withError((req,res)=>{throttle(req,8);res.json({status:tiktok.start()});}));
app.post('/api/admin/live/disconnect',guard(true),withError(async(req,res)=>res.json({status:await tiktok.stop()})));
app.put('/api/admin/live/program/queue',guard(true),withError((req,res)=>{
  throttle(req,20);
  const program=saveProgramQueue(req.body?.product_ids);
  broadcastMessage({type:'live_state_updated'});res.json({program});
}));
app.put('/api/admin/live/program/config',guard(true),withError((req,res)=>{
  throttle(req,20);
  const program=saveProgramConfig(req.body||{});
  broadcastMessage({type:'live_state_updated'});res.json({program});
}));
app.post('/api/admin/live/program/:action(start|pause|resume|skip|stop)',guard(true),withError((req,res)=>{
  throttle(req,20);
  const status=tiktok.status();
  const program=controlLiveProgram(req.params.action,status.state==='connected'&&Boolean(status.room_id),status.room_id);
  broadcastMessage({type:'live_state_updated'});res.json({program});
}));
app.put('/api/admin/live/auction/config',guard(true),withError((req,res)=>{
  throttle(req,30);
  const config=saveChatConfig(req.body||{});
  broadcastMessage({type:'live_state_updated'});res.json({config});
}));
app.post('/api/admin/live/auction/:action(start|pause|resume|cancel)',guard(true),withError((req,res)=>{
  throttle(req,30);
  if(['active','reveal','transition','paused'].includes(programSnapshot().phase))return res.status(409).json({error:'Controle esta rodada pelo painel da programação.'});
  const auction=controlChatRound(req.params.action,req.body||{},tiktok.status().state==='connected'&&Boolean(tiktok.status().room_id));
  broadcastMessage({type:'live_state_updated'});res.json({auction});
}));
app.post('/api/admin/live/demo/:action(start|pause|reset)',guard(true),withError((req,res)=>{
  const action=String(req.params.action);
  if(!['start','pause','reset'].includes(action))return res.status(400).json({error:'Ação inválida.'});
  const settings=updateDemo(action);broadcastMessage({type:'live_state_updated'});res.json({settings});
}));
app.post('/api/admin/live/demo/gift',guard(true),withError((req,res)=>{
  throttle(req,30);
  const participant=String(req.body?.participant||'');
  const ruleId=integer(Number(req.body?.rule_id),1,30,'Presente');
  const quantity=integer(Number(req.body?.quantity),1,100,'Quantidade');
  const event=addDemoGift({participant,ruleId,quantity});
  broadcastMessage({type:'live_demo_event'});res.status(201).json({event});
}));
app.get('/api/admin/live/export.csv',guard(true),(req,res)=>{
  res.set('Content-Type','text/csv; charset=utf-8');
  res.set('Content-Disposition','attachment; filename="centavao-live-events.csv"');
  res.set('Cache-Control','no-store');res.send(exportEventsCSV());
});
// Upload simples, limitado a 3 MB e formatos de imagem validados por assinatura.
app.post('/api/admin/products/:id/image',guard(true),express.raw({type:['image/jpeg','image/png','image/webp'],limit:'3mb'}),withError((req,res)=>{
  throttle(req,12,60000);
  const id=integer(Number(req.params.id),1,100000000,'Produto');
  if(!db.prepare('SELECT id FROM products WHERE id=?').get(id))return res.status(404).json({error:'Produto não encontrado.'});
  const bytes=req.body;
  if(!Buffer.isBuffer(bytes)||bytes.length<16||bytes.length>3*1024*1024)return res.status(400).json({error:'Imagem inválida ou muito grande.'});
  const png=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const jpg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
  const webp=bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';
  const mime=req.get('content-type')?.split(';')[0];
  const ext=png&&mime==='image/png'?'png':jpg&&mime==='image/jpeg'?'jpg':webp&&mime==='image/webp'?'webp':null;
  if(!ext)return res.status(415).json({error:'Use uma imagem JPG, PNG ou WEBP válida.'});
  const filename=`${randomUUID()}.${ext}`;
  writeFileSync(join(uploadDir,filename),bytes,{flag:'wx',mode:0o644});
  const url=`/uploads/${filename}`;
  db.prepare('UPDATE products SET image_url=? WHERE id=?').run(url,id);
  broadcastMessage({type:'live_state_updated'});
  res.status(201).json({image_url:url});
}));

app.get('/api/health',(_req,res)=>res.json({ok:true,mode:'demo',tiktok:tiktok.status().state}));
app.use((err,_req,res,_next)=>{
  console.error('Request error:',err.message);
  res.status(err.status||500).json({error:err.status ? err.message : 'Ocorreu um erro inesperado.'});
});
const dist=resolve(dirname(fileURLToPath(import.meta.url)),'../dist');
if(existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*',(_req,res)=>res.sendFile(join(dist,'index.html')));
}
const lastBotTick=new Map();
setInterval(()=>{
  try {
    endExpiredAuctions().forEach(broadcast);
    const demoChanged=expireDemo(),chatChanged=expireChatRound();
    const status=tiktok.status(),programChanged=tickLiveProgram(status.state==='connected'&&Boolean(status.room_id));
    if(demoChanged||chatChanged||programChanged)broadcastMessage({type:'live_state_updated'});
    const now=Date.now();
    const list=db.prepare("SELECT * FROM auctions WHERE status='live' AND demo_mode=1 AND bot_enabled=1 AND bot_bids<bot_max_bids AND price_cents<bot_max_price_cents").all();
    for(const a of list) {
      const last=lastBotTick.get(a.id) || 0;
      if(now-last < a.bot_interval_seconds*1000) continue;
      lastBotTick.set(a.id,now);
      // A execução automática só existe em leilões explicitamente marcados como DEMONSTRAÇÃO.
      if(randomInt(100)<65) {
        try {const result=botBid(a.id,`Robô ${String(randomInt(a.bot_count)+1).padStart(2,'0')}`);broadcast(result.id);} catch(e) { if(e.status!==409) throw e; }
      }
    }
    if(randomInt(60)===0) {
      db.prepare('DELETE FROM sessions WHERE expires_at<?').run(now);
      for(const [key,events] of attempts) if(events.every(t=>t<now-60000)) attempts.delete(key);
    }
  } catch(e){console.error('Auction tick:',e);}
},1000).unref();
const port=Number(process.env.PORT||3001);
server.listen(port,'0.0.0.0',()=>{
  console.log(`Centavão API em http://localhost:${port}`);
  if(process.env.TIKTOK_AUTO_CONNECT==='1' && liveSettings().tiktok_username) tiktok.start();
});

