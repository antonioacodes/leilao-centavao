import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, BarChart3, CheckCircle2, CircleHelp, CloudOff, Coins, Download, Gift, ImagePlus, Link2, LoaderCircle, Pause, Play, Radio, RotateCcw, Save, ShieldCheck, Sparkles, Users, Wifi, WifiOff, Zap } from 'lucide-react';
import './live.css';

const brl = cents => (Number(cents||0)/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const time = ms => {const s=Math.max(0,Math.ceil(ms/1000));return `${String(Math.floor(s/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`;};
const relative = epoch => epoch ? new Date(epoch).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',second:'2-digit'}) : '';
async function request(route, method='GET', body) {
  const opts={method,credentials:'same-origin'};
  if(body!==undefined){opts.headers={'Content-Type':'application/json'};opts.body=JSON.stringify(body);}
  const res=await fetch(`/api${route}`,opts);
  const payload=await res.json().catch(()=>({}));
  if(!res.ok) throw Error(payload.error||`Falha de comunicação (${res.status}).`);
  return payload;
}
function useStream(refresh){
  useEffect(()=>{
    let sock,active=true,timer,backoff=1500;
    const connect=()=>{
      if(!active)return;
      const proto=window.location.protocol==='https:'?'wss':'ws';
      sock=new WebSocket(`${proto}://${window.location.host}/ws`);
      sock.onopen=()=>{backoff=1500;};
      sock.onmessage=event=>{try{const msg=JSON.parse(event.data);if(msg.type?.startsWith('tiktok_')||msg.type?.startsWith('live_'))refresh();}catch{}};
      sock.onclose=()=>{if(active){timer=setTimeout(connect,backoff);backoff=Math.min(backoff*1.8,15000);}};
    };
    connect();return()=>{active=false;clearTimeout(timer);sock?.close();};
  },[refresh]);
}
function Avatar({event, size='medium'}){
  return event?.avatar_url ? <img className={`stream-avatar ${size}`} src={event.avatar_url} alt="" referrerPolicy="no-referrer" onError={e=>e.currentTarget.style.visibility='hidden'}/>
    : <span className={`stream-avatar fallback ${size}`}>{(event?.viewer_name||'V').slice(0,1).toUpperCase()}</span>;
}
function ProductImage({src,alt}){return src?<img className="stream-product-image" src={src} alt={alt||'Produto'} referrerPolicy="no-referrer"/>:<div className="stream-product-placeholder"><Gift size={66}/><span>FOTO DO PRODUTO</span></div>;}
function StreamHistory({events,limit=7}){
  return <div className="stream-history-list">{events.slice(0,limit).map(e=><div className="stream-event" key={e.id}>
    <Avatar event={e} size="small"/>
    <div className="stream-event-text"><strong>{e.viewer_name}</strong><span>{e.gift_name} ×{e.quantity} · {relative(e.created_at)}{e.source==='demo'&&e.demo_price_cents!=null?` · ${brl(e.demo_price_cents)}`:''}</span></div>
    <b className={`stream-event-tag ${e.source==='demo'?'tag-demo':''}`}>{e.source==='demo'?'TESTE':'TIKTOK'}</b>
  </div>)}{!events.length&&<p className="stream-empty">Nenhum evento recebido ainda.</p>}</div>;
}
export function StreamCanvas({data,preview=false}){
  const [now,setNow]=useState(Date.now());
  useEffect(()=>{const clock=setInterval(()=>setNow(Date.now()),150);return()=>clearInterval(clock);},[]);
  const s=data?.settings||{};
  const status=data?.status||{};
  const events=data?.events||[];
  const latest=events.find(x=>x.source==='tiktok');
  const ranking=events.filter(x=>x.source==='tiktok').sort((a,b)=>(b.catalog_units||0)-(a.catalog_units||0)).slice(0,3);
  const latestDemo=events.find(x=>x.source==='demo');
  const remaining=s.demo_running&&s.demo_ends_at?Math.max(0,s.demo_ends_at-now):0;
  return <div className={`stream-canvas ${preview?'stream-preview':''}`}>
    <div className="stream-canvas-glow"/><div className="holiday-snow" aria-hidden="true">{Array.from({length:12},(_,i)=><i key={i} style={{left:`${i*9}%`,animationDelay:`-${i*1.3}s`}}>❄</i>)}</div>
    <header className="stream-canvas-head"><span className="stream-brand"><Sparkles size={17} fill="currentColor"/> CENTAVÃO LIVE</span><span className={`stream-pill ${status.state==='connected'?'is-online':''}`}><i/> {status.state==='connected'?'TIKTOK ONLINE':'AGUARDANDO LIVE'}</span></header>
    <div className="stream-product-card"><ProductImage src={s.product_image_url} alt={s.product_name}/></div>
    <h1 className="stream-product-title">{s.product_name||'Configure seu produto no painel'}</h1>
    <p className="stream-reference">{s.product_retail_price_cents!=null&&<>Valor de referência: {brl(s.product_retail_price_cents)}</>}</p>
    <section className="stream-demo-box"><div className="stream-demo-top"><span>PLACAR DE DEMONSTRAÇÃO</span><ShieldCheck size={18}/></div><strong className="stream-demo-price">{brl(s.demo_price_cents)}</strong></section>
    <section className="stream-clock"><div><span>TEMPO DA DEMONSTRAÇÃO</span><strong>{time(remaining)}</strong></div><div className="stream-clock-track"><i key={`${s.demo_ends_at}-${s.demo_running}`} style={{animationDuration:`${s.demo_seconds||15}s`,animationPlayState:s.demo_running?'running':'paused'}}/></div></section>
    {latestDemo&&<div className="stream-last-demo"><Avatar event={latestDemo}/><span><small>ÚLTIMO EVENTO DE TESTE</small><strong key={latestDemo.id} className="holiday-pop">{latestDemo.viewer_name} lidera a demonstração!</strong></span><b>{brl(latestDemo.demo_price_cents)}</b></div>}
    <section className="stream-gifts"><div className="stream-section-title"><span><Gift size={17}/> PRESENTES RECEBIDOS NA LIVE</span><small>{data?.stats?.gifts||0} presentes</small></div>
      <StreamHistory events={events} limit={6}/>
      {ranking.length>0&&<div className="holiday-ranking"><strong>🏆 Maiores presentes recentes</strong>{ranking.map((e,i)=><div key={e.id}><span>{i+1}. {e.viewer_name}</span><b>{e.gift_name} ×{e.quantity}</b></div>)}</div>}
    </section>
    <footer className="stream-footer"><ShieldCheck size={14}/> Os presentes não compram lances, chances ou prêmios. Teste sem valor financeiro.</footer>
  </div>;
}
export function LiveOverlay(){
  const [data,setData]=useState(null),[error,setError]=useState('');
  const refresh=useCallback(()=>request('/live/public').then(setData).catch(e=>setError(e.message)),[]);
  useEffect(()=>{refresh();const timer=setInterval(refresh,7000);return()=>clearInterval(timer);},[refresh]);
  useStream(refresh);
  return <main className="stream-page">{error&&!data?<div className="stream-error">{error}</div>:<StreamCanvas data={data}/>}</main>;
}
export function AdminLive(){
  const [data,setData]=useState(null),[forbidden,setForbidden]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
  const [form,setForm]=useState(null),[gift,setGift]=useState({viewer_name:'Maria_Demo',gift_name:'Rosa virtual 🌹',quantity:1,avatar_url:''});
  const [upload,setUpload]=useState(null);
  const formReady=useRef(false);
  const refresh=useCallback(async()=>{
    try {
      const result=await request('/admin/live');setData(result);setError('');
      if(!formReady.current){setForm({tiktok_username:result.settings.tiktok_username||'',product_id:result.settings.product_id||'',demo_seconds:result.settings.demo_seconds, demo_increment_cents:result.settings.demo_increment_cents});formReady.current=true;}
    } catch(e){if(/401|403|restrito|Entre na sua conta/.test(e.message))setForbidden(true);else setError(e.message);}
  },[]);
  useEffect(()=>{refresh();const timer=setInterval(refresh,7000);return()=>clearInterval(timer);},[refresh]);
  useStream(refresh);
  async function run(call,success){setBusy(true);setError('');try{await call();setNotice(success||'Alterações salvas.');await refresh();setTimeout(()=>setNotice(''),4200);}catch(e){setError(e.message);}finally{setBusy(false);}}
  async function save(){await run(()=>request('/admin/live/config','PUT',{...form,product_id:form.product_id?Number(form.product_id):null,demo_seconds:Number(form.demo_seconds),demo_increment_cents:Number(form.demo_increment_cents)}),'Configurações aplicadas.');}
  async function doUpload(){if(!upload||!form?.product_id)return;await run(async()=>{
    if(upload.size>3*1024*1024)throw Error('Imagem excede 3 MB.');
    const r=await fetch(`/api/admin/products/${form.product_id}/image`,{method:'POST',credentials:'same-origin',headers:{'Content-Type':upload.type},body:upload});
    const obj=await r.json().catch(()=>({}));if(!r.ok)throw Error(obj.error||'Falha no envio.');setUpload(null);
  },'Imagem enviada.');}
  if(forbidden)return <div className="stream-admin-auth"><ShieldCheck size={42}/><h1>Acesso restrito</h1><p>Faça login com a conta de administrador para controlar a transmissão.</p><Link to="/entrar">Entrar no Centavão</Link></div>;
  const s=data?.settings||{},status=data?.status||{},stats=data?.stats||{},products=data?.products||[];
  return <div className="stream-admin-shell"><header className="stream-admin-header"><div><Link className="stream-back" to="/admin"><ArrowLeft size={17}/> Voltar ao painel</Link><h1>Controle da transmissão</h1><p>Conecte o TikTok, acompanhe presentes e teste a tela ao vivo.</p></div><a href="/live" target="_blank" rel="noreferrer" className="stream-open">Abrir tela da live <ArrowUpRight size={18}/></a></header>
  {notice&&<div className="stream-notice"><CheckCircle2 size={17}/>{notice}</div>}{error&&<div role="alert" className="stream-error">{error}</div>}
  <div className="stream-admin-grid"><section className="stream-admin-preview"><div className="stream-subheading"><h2>Prévia da transmissão</h2><span>VERTICAL 9:16</span></div><StreamCanvas data={data} preview/></section>
  <div className="stream-admin-controls">
    <section className="stream-admin-card"><div className="stream-card-title"><Radio size={21}/><h2>Conexão TikTok LIVE</h2></div>
      <div className={`stream-connection ${status.state==='connected'?'connected':''}`}><span>{status.state==='connected'?<Wifi size={21}/>:<WifiOff size={21}/>}</span><div><strong>{status.state==='connected'?'Conectado':status.state==='connecting'?'Conectando...':status.state==='reconnecting'?'Reconectando...':'Desconectado'}</strong><small>{status.username?`@${status.username}`:'Nenhum perfil conectado'} {status.room_id&&`· Sala ${status.room_id}`}</small></div></div>
      <label>Usuário TikTok (sem @)<input value={form?.tiktok_username||''} onChange={e=>setForm(p=>({...p,tiktok_username:e.target.value}))} placeholder="meuperfil" maxLength={30}/></label>
      <div className="stream-actions"><button disabled={busy||!form} onClick={save}><Save size={16}/> Salvar perfil e configurações</button><button disabled={busy||!s.tiktok_username} onClick={()=>run(()=>request('/admin/live/connect','POST'),'Conexão solicitada.')}><Link2 size={16}/> Conectar</button><button disabled={busy||!status.desired} onClick={()=>run(()=>request('/admin/live/disconnect','POST'),'Desconectado.')}><CloudOff size={16}/> Desconectar</button></div>
      {status.error&&<p className="stream-warn">{status.error}</p>}
      <p className="stream-hint">A LIVE precisa estar ativa no TikTok. A integração é não oficial e pode ficar indisponível; a reconexão é automática. Os presentes reais aparecem no histórico, mas não geram lances.</p>
    </section>
    <section className="stream-admin-card"><div className="stream-card-title"><BarChart3 size={21}/><h2>Eventos da transmissão</h2></div><div className="stream-stats"><div><Gift size={19}/><strong>{stats.gifts||0}</strong><small>Presentes observados</small></div><div><Users size={19}/><strong>{stats.viewers||0}</strong><small>Perfis únicos</small></div><div><Zap size={19}/><strong>{stats.demo_events||0}</strong><small>Eventos de teste</small></div></div></section>
    <section className="stream-admin-card"><div className="stream-card-title"><Play size={21}/><h2>Simulador gratuito</h2></div><div className="stream-simulator-info"><ShieldCheck size={19}/><span>Os eventos simulados são identificados como TESTE. Nenhum presente real interfere neste placar.</span></div>
      <div className="stream-actions"><button className="gold" disabled={busy} onClick={()=>run(()=>request('/admin/live/demo/start','POST'),'Teste iniciado.')}><Play size={17}/> Iniciar</button><button disabled={busy||!s.demo_running} onClick={()=>run(()=>request('/admin/live/demo/pause','POST'),'Teste pausado.')}><Pause size={17}/> Pausar</button><button disabled={busy} onClick={()=>run(()=>request('/admin/live/demo/reset','POST'),'Placar zerado.')}><RotateCcw size={17}/> Reiniciar</button></div>
      <div className="stream-price-control"><span>Placar fictício</span><strong>{brl(s.demo_price_cents)}</strong><span>{s.demo_running?'Simulação iniciada':'Aguardando teste'}</span></div>
      <label>Nome fictício do participante<input maxLength={60} value={gift.viewer_name} onChange={e=>setGift(g=>({...g,viewer_name:e.target.value}))}/></label>
      <div className="stream-input-row"><label>Presente de teste<select value={gift.gift_name} onChange={e=>setGift(g=>({...g,gift_name:e.target.value}))}><option>Rosa virtual 🌹</option><option>Coração virtual 💛</option><option>Estrela virtual ⭐</option><option>Presente de teste 🎁</option></select></label><label>Quantidade<input type="number" min={1} max={100} value={gift.quantity} onChange={e=>setGift(g=>({...g,quantity:e.target.value}))}/></label></div>
      <button className="stream-full gold" disabled={busy||!s.demo_running} onClick={()=>run(()=>request('/admin/live/demo/gift','POST',{...gift,quantity:Number(gift.quantity)}),'Presente de teste registrado.')}><Gift size={17}/> Simular presente gratuito</button>
    </section>
    <section className="stream-admin-card"><div className="stream-card-title"><ImagePlus size={21}/><h2>Configurar produto</h2></div>
      <label>Produto cadastrado<select value={form?.product_id||''} onChange={e=>setForm(p=>({...p,product_id:e.target.value}))}><option value="">Selecione um produto</option>{products.map(x=><option key={x.id} value={x.id}>{x.name} · {brl(x.retail_price_cents)}</option>)}</select></label>
      <div className="stream-input-row"><label>Tempo por evento (segundos)<input type="number" min={5} max={180} value={form?.demo_seconds??15} onChange={e=>setForm(p=>({...p,demo_seconds:e.target.value}))}/></label><label>Incremento fictício (centavos)<input type="number" min={1} max={10000} value={form?.demo_increment_cents??1} onChange={e=>setForm(p=>({...p,demo_increment_cents:e.target.value}))}/></label></div>
      <button className="stream-full gold" disabled={busy||!form} onClick={save}><Save size={17}/> Aplicar configuração</button>
      <label>Foto do produto (JPG, PNG ou WEBP · até 3 MB)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>setUpload(e.target.files?.[0]||null)}/></label><button className="stream-full" disabled={busy||!upload||!form?.product_id} onClick={doUpload}><ImagePlus size={17}/> Enviar foto selecionada</button>
      <p className="stream-hint">Cadastre novos produtos na <Link to="/admin">administração principal</Link>. Alterar a configuração da LIVE interrompe a simulação em andamento.</p>
    </section>
    <section className="stream-admin-card"><div className="stream-card-title"><Gift size={21}/><h2>Histórico de presentes</h2><a className="stream-export" href="/api/admin/live/export.csv"><Download size={16}/> CSV</a></div><StreamHistory events={data?.events||[]} limit={35}/></section>
    <div className="stream-admin-legal"><CircleHelp size={18}/><p><strong>Ambiente de transmissão e teste.</strong> Receber presentes não compra chances, ingressos ou lances para conquistar produtos. A integração não calcula receita líquida ou conversões financeiras.</p></div>
  </div></div></div>;
}
