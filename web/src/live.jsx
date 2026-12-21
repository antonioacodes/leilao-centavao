import React,{useCallback,useEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {ArrowLeft,ArrowUpRight,CheckCircle2,CloudOff,Download,Gift,ImagePlus,Link2,Pause,Play,Radio,RotateCcw,Save,ShieldCheck,Sparkles,Volume2,VolumeX,Wifi,WifiOff,Plus,Trash2} from 'lucide-react';
import './live.css';
import {ProgramEditor,LiveProgramPresentation} from './live-program.jsx';

const brl=c=>(Number(c||0)/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const time=ms=>{const s=Math.max(0,Math.ceil(ms/1000));return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');};
const relative=epoch=>new Date(epoch).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
const units=n=>Number(n||0).toLocaleString('pt-BR');
const participants={a:'Participante A',b:'Participante B',c:'Participante C',d:'Participante D'};
async function request(route,method='GET',body){
  const opts={method,credentials:'same-origin',cache:'no-store'};
  if(body!==undefined){opts.headers={'Content-Type':'application/json'};opts.body=JSON.stringify(body);}
  const res=await fetch('/api'+route,opts),payload=await res.json().catch(()=>({}));
  if(!res.ok)throw Object.assign(Error(payload.error||'Falha de comunicação ('+res.status+').'),{status:res.status});
  return payload;
}
function useStream(refresh){
  useEffect(()=>{
    let sock,active=true,retry,scheduled,backoff=1200;
    const queue=()=>{if(!scheduled)scheduled=setTimeout(()=>{scheduled=null;if(active)refresh();},100);};
    const connect=()=>{
      if(!active)return;
      sock=new WebSocket((location.protocol==='https:'?'wss':'ws')+'://'+location.host+'/ws');
      sock.onopen=()=>{backoff=1200;queue();};
      sock.onmessage=e=>{try{const m=JSON.parse(e.data);if(m.type?.startsWith('tiktok_')||m.type?.startsWith('live_'))queue();}catch{}};
      sock.onclose=()=>{if(active){retry=setTimeout(connect,backoff);backoff=Math.min(backoff*1.8,15000);}};
    };
    connect();return()=>{active=false;clearTimeout(retry);clearTimeout(scheduled);sock?.close();};
  },[refresh]);
}
function useRefresh(load,onError){
  const busy=useRef(false),pending=useRef(false),alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  return useCallback(async()=>{
    if(busy.current){pending.current=true;return;}
    busy.current=true;
    try{do{pending.current=false;await load();}while(pending.current&&alive.current);}
    catch(e){if(alive.current)onError(e);}
    finally{busy.current=false;}
  },[load,onError]);
}
function Avatar({event}){
  const [failed,setFailed]=useState(false);
  useEffect(()=>setFailed(false),[event?.avatar_url]);
  return event?.avatar_url&&!failed?<img className="stream-avatar" src={event.avatar_url} alt="" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>:<span className="stream-avatar fallback">{(event?.viewer_name||'?').slice(0,1).toUpperCase()}</span>;
}
function History({events=[],demo=false,limit=6,compact=false}){
  return <div className={'stream-history-list '+(compact?'history-compact':'')}>{events.slice(0,limit).map(e=><div className="stream-event" key={e.id}>
    <Avatar event={e}/><div className="stream-event-text"><strong>{e.viewer_name}</strong><span>{e.gift_name} ×{e.quantity}{compact?' · '+relative(e.created_at):''}</span></div>
    <div className="stream-event-value"><b>{demo?(e.demo_bid_cents!=null?'+'+brl(e.demo_bid_cents):'−'+(e.demo_reduction_seconds||0)+'s'):(e.interaction_phase==='bidding'?'+'+brl(e.interaction_cents):e.interaction_phase==='opening'?'−'+Math.abs(e.interaction_seconds||0)+'s':e.catalog_units?units(e.catalog_units):'—')}</b><small>{demo?(e.demo_bid_cents!=null?'total '+brl(e.demo_price_cents):'abertura demo'):(e.interaction_phase==='bidding'?'+'+Math.max(0,e.interaction_seconds||0)+'s · ilustrativo':e.interaction_phase==='opening'?'abertura':e.catalog_units?'moedas':'sem valor')}</small></div>
  </div>)}{!events.length&&<p className="stream-empty">{demo?'Aguardando eventos da demonstração.':'Aguardando presentes da LIVE.'}</p>}</div>;
}
function useGiftSound(event,enabled){
  const context=useRef(null),previous=useRef(null),lastSound=useRef(0);
  useEffect(()=>{
    if(!enabled)return;
    function unlock(){try{const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)return;context.current??=new Audio();context.current.resume().catch(()=>{});}catch{}}
    unlock();window.addEventListener('pointerdown',unlock);
    return()=>{window.removeEventListener('pointerdown',unlock);context.current?.close().catch(()=>{});context.current=null;};
  },[enabled]);
  useEffect(()=>{
    const id=event?.id;
    if(id==null){previous.current=null;return;}
    const old=previous.current;previous.current=id;
    if(!enabled||old==null||old===id||Date.now()-lastSound.current<350)return;
    const c=context.current;if(!c||c.state!=='running')return;
    lastSound.current=Date.now();
    [660,880,1320].forEach((hz,i)=>{const o=c.createOscillator(),g=c.createGain(),t=c.currentTime+i*.075;o.type='sine';o.frequency.value=hz;g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(.045,t+.025);g.gain.exponentialRampToValueAtTime(.0001,t+.23);o.connect(g);g.connect(c.destination);o.start(t);o.stop(t+.25);});
  },[event?.id,enabled]);
}
export function StreamCanvas({data,preview=false,sound=false}){
  const [now,setNow]=useState(Date.now());
  useEffect(()=>{const t=setInterval(()=>setNow(Date.now()),250);return()=>clearInterval(t);},[]);
  const s=data?.settings||{},status=data?.status||{},demo=data?.mode==='demo',events=data?.events||[];
  const online=status.state==='connected',auction=data?.auction||{phase:'idle',price_cents:0,bid_count:0,bids:[]};
  const program=!demo?data?.program:null;
  const latest=events[0],leader=demo?data?.leader:auction.leader;
  useGiftSound(latest,sound&&!preview);
  const serverNow=now+((data?.server_now||now)-(data?.received_at||data?.server_now||now));
  const phase=demo?s.demo_phase:auction.phase;
  const end=demo?s.demo_ends_at:auction.ends_at;
  const remaining=demo&&!s.demo_running?(s.demo_remaining_ms||0):!demo&&phase==='paused'?(auction.remaining_ms||0):Math.max(0,(end||0)-serverNow);
  const seconds=demo?s.demo_seconds:auction.seconds;
  const duration=phase==='bidding'?Math.max((seconds||15)*1000,leader&&end?end-leader.created_at:0,remaining):300000;
  const clockLabel=({idle:'Aguardando início',opening:'Início em',bidding:'Tempo da rodada',paused:'Rodada pausada',ended:'Rodada encerrada',cancelled:'Rodada cancelada'}[phase]||'Aguardando início');
  const price=demo?s.demo_price_cents:auction.price_cents;
  const canReact=!demo&&online&&phase==='bidding'&&remaining>0;
  const realHistory=events.slice(0,5);
  return <div className={'stream-canvas '+(preview?'stream-preview ':'')+(demo?'mode-demo':'mode-real')}>
    <div className="holiday-snow" aria-hidden="true">{Array.from({length:15},(_,i)=><i key={i} style={{left:((i*13)%100)+'%',animationDelay:(-i*1.1)+'s',animationDuration:(9+i%5)+'s'}}>❄</i>)}</div>
    <div className="stream-hero">
      {s.product_image_url?<img className="stream-hero-image" src={s.product_image_url} alt="" referrerPolicy="no-referrer"/>:<div className="stream-hero-empty"><Gift/></div>}
      <div className="stream-hero-shade"/>
      <header className="stream-canvas-head"><span className="stream-brand"><Sparkles/> CENTAVÃO LIVE</span><span className={'stream-pill '+(online?'is-online':'')}><i/>{demo?'DEMONSTRAÇÃO':online?'AO VIVO':'OFFLINE'}</span></header>
      <h1 className="stream-product-title">{s.product_name||'Selecione um produto'}</h1>
    </div>
    <div className="stream-content">
      {demo?<><div className="stream-clock snow-card">
        <div><span>{clockLabel}{!s.demo_running&&['opening','bidding'].includes(phase)?' · pausada':''}</span><strong>{time(remaining)}</strong></div>
        <div className="stream-clock-track"><i style={{width:Math.min(100,100*remaining/duration)+'%'}}/></div>
      </div>
      <div className="stream-demo-box snow-card"><div><small>Valor atual · demonstração</small><strong className="stream-demo-price">{brl(price)}</strong></div><div className="stream-leader" key={leader?.id||'none'}>{leader?<strong>{leader.viewer_name} {phase==='ended'?'venceu a demonstração':'lidera a demonstração'}!</strong>:<span>{phase==='opening'?'Lances após a abertura':phase==='ended'?'Encerrada sem lances':'Aguardando primeiro lance'}</span>}</div></div></>:<section className="live-auction-card snow-card">
        <div className="live-auction-metrics">
          <div><small>VALOR ILUSTRATIVO</small><strong className="live-auction-price">{brl(price)}</strong></div>
          <div className="live-auction-timer"><small>{clockLabel}</small><strong>{time(remaining)}</strong></div>
        </div>
        <div className="stream-clock-track"><i style={{width:Math.min(100,100*remaining/duration)+'%'}}/></div>
        <div className="live-auction-leader">{leader?<><Avatar event={leader}/><div><small>{phase==='cancelled'?'Rodada cancelada · última participação':phase==='ended'?'Último presente registrado':'Último presente na rodada'}</small><strong>{leader.viewer_name}</strong></div><b>+{brl(leader.increment_cents)}</b></>:<span>{phase==='opening'?'Aguardando a abertura':phase==='ended'?'Encerrada sem interações':'Aguardando presentes na rodada'}</span>}</div>
        <div className="live-auction-command"><span>{canReact?'Presentes atualizam o valor ilustrativo e o relógio':phase==='opening'?'Presentes aceleram a abertura':phase==='paused'?'Aguardando retomada':phase==='ended'?'Rodada encerrada':phase==='cancelled'?'Rodada cancelada':'Aguardando conexão e início da rodada'}</span></div>
      </section>}
      <section className="stream-gifts snow-card"><div className="stream-section-title"><span><Gift/> {demo?'Histórico da rodada':'Presentes da LIVE'}</span><small>{demo?units(data?.stats?.demo_events):units(auction.bid_count)+' interações · '+units(data?.stats?.gifts)+' presentes'}</small></div>
        {!demo&&<div className="live-gift-illustration"><div><strong>Total ilustrativo da sala</strong><small>Todos os presentes, inclusive na abertura. Não é receita TikTok.</small></div><b>{data?.stats?.gift_illustrative_cents==null?'—':brl(data.stats.gift_illustrative_cents)}</b></div>}
        {demo?<History events={events} demo limit={5}/>:<div className="stream-history-list">{realHistory.map(e=><div className="stream-event" key={e.id}><Avatar event={e}/><div className="stream-event-text"><strong>{e.viewer_name}</strong><span>{e.gift_name+' ×'+e.quantity+' · '+units(e.catalog_units)+' moedas'}</span></div><div className="stream-event-value"><b>{e.interaction_phase==='bidding'?'+'+brl(e.interaction_cents):e.interaction_phase==='opening'?'−'+Math.abs(e.interaction_seconds||0)+'s':'—'}</b><small>{e.interaction_phase==='bidding'?'+'+Math.max(0,e.interaction_seconds||0)+'s':e.interaction_phase==='opening'?'abertura':'informativo'}</small></div></div>)}{!realHistory.length&&<p className="stream-empty">Aguardando presentes da LIVE.</p>}</div>}
      </section>
      {!demo&&data?.ranking?.length>0&&<section className="holiday-ranking snow-card"><strong>Maiores presentes da sessão</strong>{data.ranking.map((e,i)=><div key={e.id}><span>{i+1}. {e.viewer_name}</span><b>{e.gift_name} · {units(e.catalog_units)}</b></div>)}</section>}
      <footer className="stream-footer"><ShieldCheck/> {demo?'Demonstração • sem prêmio ou valor financeiro.':'Presentes atualizam somente valor e tempo ilustrativos. Não concedem direito ao produto.'}</footer>
    </div>
    {!demo&&<LiveProgramPresentation program={program} auction={auction} settings={s} serverNow={serverNow}/>}
  </div>;
}
export function LiveOverlay(){
  const params=new URLSearchParams(location.search),demo=params.get('mode')==='demo';
  const [data,setData]=useState(null),[error,setError]=useState(''),[sound,setSound]=useState(params.get('sound')==='1');
  const load=useCallback(async()=>{const result=await request('/live/public'+(demo?'?mode=demo':''));setData({...result,received_at:Date.now()});setError('');},[demo]);
  const onError=useCallback(e=>setError(e.message),[]);
  const refresh=useRefresh(load,onError);
  useEffect(()=>{refresh();const t=setInterval(refresh,5000);return()=>clearInterval(t);},[refresh]);
  useStream(refresh);
  return <main className="stream-page">{error&&!data?<div className="stream-error">{error}</div>:<StreamCanvas data={data||{mode:demo?'demo':'real'}} sound={sound}/>}
    {error&&data&&<div className="stream-offline-alert">Reconectando…</div>}
    {params.get('controls')==='1'&&<button className="sound-toggle" onClick={()=>setSound(v=>!v)} aria-label={sound?'Desativar som':'Ativar som'}>{sound?<Volume2/>:<VolumeX/>}</button>}
  </main>;
}
const blankProduct={name:'',price:'',image_url:''};
function RulesEditor({rules,onSave,busy}){
  const [rows,setRows]=useState(null);
  const edit=rows||rules;
  const patch=(i,key,value)=>setRows(edit.map((r,n)=>n===i?{...r,[key]:value}:r));
  return <><p className="stream-hint">Valores usados exclusivamente no simulador. As moedas são unidades de catálogo ilustrativas, não receita em reais.</p>
  <div className="gift-rule-head"><span>Presente</span><span>Moedas</span><span>Lance ¢</span><span>− seg.</span><span/></div>
  {edit.map((r,i)=><div className="gift-rule-row" key={i}>
    <input aria-label={'Nome '+(i+1)} value={r.name} onChange={e=>patch(i,'name',e.target.value)}/>
    {['units','bid_cents','reduction_seconds'].map((k,j)=><input key={k} aria-label={['Moedas','Lance centavos','Redução segundos'][j]+' '+(i+1)} type="number" min={k==='reduction_seconds'?0:1} value={r[k]} onChange={e=>patch(i,k,e.target.value)}/>)}
    <button aria-label="Remover presente" disabled={busy||edit.length===1} onClick={()=>setRows(edit.filter((_,n)=>n!==i))}><Trash2 size={15}/></button></div>)}
  <div className="stream-actions"><button disabled={busy||edit.length>=30} onClick={()=>setRows([...edit,{name:'',units:1,bid_cents:1,reduction_seconds:1}])}><Plus size={16}/> Adicionar</button><button className="gold" disabled={busy||!rows} onClick={async()=>{if(await onSave(edit))setRows(null);}}><Save size={16}/> Salvar tabela</button></div></>;
}
function GiftIllustrationRules({rules,onSave,busy}){
  const [rows,setRows]=useState(null);
  const edit=rows||rules;
  const patch=(i,key,value)=>setRows(edit.map((r,n)=>n===i?{...r,[key]:value}:r));
  return <div className="gift-illustration-rules">
    <p className="stream-hint"><strong>Regras por moedas (não por nome)</strong> — cada presente da LIVE altera o valor e o relógio ilustrativos conforme o preço unitário em moedas. Na abertura, reduz o tempo; durante a rodada, aumenta o valor e acrescenta segundos. Combos multiplicam ambos pela quantidade. Sem regra: taxa padrão e +1 segundo por unidade.</p>
    <div className="gift-illustration-rule-row gift-illustration-rule-head"><span>Moedas/presente</span><span>Valor (¢)</span><span>Tempo (s)</span><span/></div>
    {edit.map((r,i)=><div className="gift-illustration-rule-row" key={i}>
      <input aria-label={'Moedas do presente '+(i+1)} type="number" min={1} max={1000000} step={1} value={r.coins} onChange={e=>patch(i,'coins',e.target.value)}/>
      <input aria-label={'Centavos ilustrativos '+(i+1)} type="number" min={0} max={1000000} step={1} value={r.value_cents} onChange={e=>patch(i,'value_cents',e.target.value)}/>
      <input aria-label={'Segundos por presente '+(i+1)} type="number" min={0} max={300} step={1} value={r.seconds??1} onChange={e=>patch(i,'seconds',e.target.value)}/>
      <button aria-label="Remover regra" disabled={busy} onClick={()=>setRows(edit.filter((_,n)=>n!==i))}><Trash2 size={15}/></button>
    </div>)}
    {!edit.length&&<p className="stream-hint">Nenhuma regra específica cadastrada.</p>}
    <div className="stream-actions"><button disabled={busy||edit.length>=100} onClick={()=>setRows([...edit,{coins:'',value_cents:'',seconds:1}])}><Plus size={16}/> Adicionar valor</button><button className="gold" disabled={busy||rows===null||edit.some(r=>r.coins===''||r.value_cents===''||r.seconds==='')} onClick={async()=>{if(await onSave(edit.map(r=>({coins:Number(r.coins),value_cents:Number(r.value_cents),seconds:Number(r.seconds??1)}))))setRows(null);}}><Save size={16}/> Salvar regras</button></div>
  </div>;
}
async function uploadImage(id,file){
  if(!file)return;
  if(file.size>3*1024*1024||!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('Use JPG, PNG ou WEBP de até 3 MB.');
  const res=await fetch('/api/admin/products/'+id+'/image',{method:'POST',credentials:'same-origin',headers:{'Content-Type':file.type},body:file});
  const obj=await res.json().catch(()=>({}));if(!res.ok)throw Error(obj.error||'Falha no envio de imagem.');
}
export function AdminLive(){
  const [data,setData]=useState(null),[forbidden,setForbidden]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
  const [form,setForm]=useState(null),[gift,setGift]=useState({participant:'a',rule_id:'1',quantity:1}),[product,setProduct]=useState(blankProduct),[photo,setPhoto]=useState(null),[replacement,setReplacement]=useState(null),[previewDemo,setPreviewDemo]=useState(false);
  const [chatConfig,setChatConfig]=useState({auto_start:true,initial_cents:0,increment_cents:1,seconds:15,max_bids:1000});
  const [giftRate,setGiftRate]=useState(null);
  const productFile=useRef(null),initialized=useRef(false);
  const load=useCallback(async()=>{const r=await request('/admin/live');const received_at=Date.now();setData({...r,received_at,demo:{...r.demo,received_at}});if(!initialized.current){setForm({tiktok_username:r.settings.tiktok_username,product_id:r.settings.product_id||'',demo_seconds:r.settings.demo_seconds,demo_increment_cents:r.settings.demo_increment_cents});if(r.chat_config)setChatConfig(r.chat_config);initialized.current=true;}if(['active','reveal','transition','paused'].includes(r.program?.phase))setForm(f=>f?{...f,product_id:r.settings.product_id||''}:f);},[]);
  const onError=useCallback(e=>{if([401,403].includes(e.status))setForbidden(true);else setError(e.message);},[]);
  const refresh=useRefresh(load,onError);
  useEffect(()=>{refresh();const t=setInterval(refresh,5000);return()=>clearInterval(t);},[refresh]);
  useStream(refresh);
  async function run(fn,msg){setBusy(true);setError('');setNotice('');try{await fn();setNotice(msg);await refresh();return true;}catch(e){setError(e.message);return false;}finally{setBusy(false);}}
  const saveForm=async (override={})=>{const f={...form,...override};const programBusy=['active','reveal','transition','paused'].includes(data?.program?.phase);await request('/admin/live/config','PUT',{...f,product_id:programBusy?data.settings.product_id:f.product_id?Number(f.product_id):null,demo_seconds:Number(f.demo_seconds),demo_increment_cents:Number(f.demo_increment_cents)});};
  const save=()=>run(()=>saveForm(),'Configurações salvas.');
  async function newProduct(){
    await run(async()=>{
      const price=Number(String(product.price||'0').replace(',','.'));
      if(!Number.isFinite(price)||price<0)throw Error('Preço de referência inválido.');
      if(photo&&(photo.size>3*1024*1024||!['image/jpeg','image/png','image/webp'].includes(photo.type)))throw Error('Use JPG, PNG ou WEBP de até 3 MB.');
      const {product:p}=await request('/admin/products','POST',{name:product.name,retail_price_cents:Math.round(price*100),image_url:product.image_url});
      setProduct(blankProduct);setPhoto(null);if(productFile.current)productFile.current.value='';
      if(!['active','reveal','transition','paused'].includes(data?.program?.phase)){setForm(f=>({...f,product_id:p.id}));await saveForm({product_id:p.id});}
      if(photo)await uploadImage(p.id,photo);
    },['active','reveal','transition','paused'].includes(data?.program?.phase)?'Produto cadastrado. Adicione-o à fila.':'Produto cadastrado e selecionado.');
  }
  if(forbidden)return <div className="stream-admin-auth"><ShieldCheck size={42}/><h1>Acesso restrito</h1><p>Entre com a conta de administrador.</p><Link to="/entrar">Entrar</Link></div>;
  if(!data||!form)return <div className="stream-admin-auth">{error||'Carregando painel…'}</div>;
  const s=data.settings,status=data.status,rules=data.rules||[],d=data.demo?.settings||{},stats=data.stats||{};
  const chat=data.auction||{phase:'idle'},chatRunning=['opening','bidding'].includes(chat.phase);
  const programBusy=['active','reveal','transition','paused'].includes(data.program?.phase);
  const chatConfigPayload=()=>Object.fromEntries(Object.entries(chatConfig).map(([k,v])=>[k,k==='auto_start'?v:v===''?null:Number(v)]));
  const chatAction=(action)=>run(()=>request('/admin/live/auction/'+action,'POST',action==='start'?chatConfigPayload():{}),'Rodada ilustrativa atualizada.');
  const selectedRule=rules.some(r=>String(r.id)===String(gift.rule_id))?gift.rule_id:rules[0]?.id;
  const eventAction=(action,msg)=>run(()=>request('/admin/live/demo/'+action,'POST'),msg);
  return <div className="stream-admin-shell">
    <header className="stream-admin-header"><div><Link className="stream-back" to="/admin"><ArrowLeft size={17}/> Painel principal</Link><h1>Controle da LIVE</h1></div><a href={previewDemo?"/live?mode=demo":"/live"} target="_blank" rel="noreferrer" className="stream-open">{previewDemo?"Abrir leilão demo":"Abrir overlay da LIVE"} <ArrowUpRight size={18}/></a></header>
    {notice&&<div className="stream-notice"><CheckCircle2 size={17}/>{notice}</div>}{error&&<div role="alert" className="stream-error">{error}</div>}
    <div className="stream-admin-grid"><section className="stream-admin-preview">
      <div className="stream-subheading"><h2>Prévia 9:16</h2><button className="preview-switch" onClick={()=>setPreviewDemo(v=>!v)}>{previewDemo?'Demonstração':'LIVE real'} ⇄</button></div>
      <StreamCanvas data={previewDemo?data.demo:data} preview/>
      <div className="preview-links"><a href="/live" target="_blank" rel="noreferrer">Overlay dos presentes reais</a><a href="/live?sound=1" target="_blank" rel="noreferrer">Com som</a><a href="/live?mode=demo&controls=1" target="_blank" rel="noreferrer">Leilão demo com valor</a></div>
    </section><div className="stream-admin-controls">
      <section className="stream-admin-card"><div className="stream-card-title"><Radio/><h2>Conexão TikTok</h2></div>
        <div className={'stream-connection '+(status.state==='connected'?'connected':'')}><span>{status.state==='connected'?<Wifi/>:<WifiOff/>}</span><div><strong>{({connected:'Conectado',connecting:'Conectando…',reconnecting:'Reconectando…',offline:'Aguardando LIVE'})[status.state]||'Desconectado'}</strong><small>{status.username?'@'+status.username:'Nenhum perfil'} {status.room_id?'· Sala '+status.room_id:''}</small></div></div>
        <label>Perfil TikTok<input value={form.tiktok_username} onChange={e=>setForm(f=>({...f,tiktok_username:e.target.value}))} placeholder="@seuperfil" maxLength={31}/></label>
        <div className="stream-actions"><button disabled={busy} onClick={()=>run(async()=>{await saveForm();await request('/admin/live/connect','POST');},'Conexão solicitada.')} className="gold"><Link2 size={16}/> Salvar e conectar</button><button disabled={busy||!status.desired} onClick={()=>run(()=>request('/admin/live/disconnect','POST'),'Desconectado.')}><CloudOff size={16}/> Desconectar</button></div>
        {status.error&&<p className="stream-warn">{status.error}</p>}
        <div className="stream-stats"><div><strong>{units(stats.gifts)}</strong><small>Presentes</small></div><div><strong>{units(stats.viewers)}</strong><small>Participantes</small></div><div><strong>{units(stats.catalog_units)}</strong><small>Unidades de catálogo</small></div></div>
        <label>Valor ilustrativo dos presentes (centavos por unidade de catálogo)<input type="number" min={0} max={10000} step={1} value={giftRate??stats.gift_illustrative_cents_per_unit??1} onChange={e=>setGiftRate(e.target.value)}/></label>
        <p className="stream-hint">Total ilustrativo de todos os presentes da sala: <strong>{stats.gift_illustrative_cents==null?'—':brl(stats.gift_illustrative_cents)}</strong>. A taxa padrão é usada para presentes sem regra específica. Alterar as regras afeta somente os próximos eventos na rodada; valores passados não são reprocessados. Não representa dinheiro recebido do TikTok.</p>
        <button className="stream-full" disabled={busy||giftRate===null||giftRate===''} onClick={async()=>{if(await run(()=>request('/admin/live/gift-illustration','PUT',{cents_per_unit:Number(giftRate)}),'Conversão ilustrativa atualizada.'))setGiftRate(null);}}><Save size={16}/> Salvar conversão ilustrativa</button>
        <GiftIllustrationRules rules={data.gift_illustration_rules||[]} busy={busy} onSave={rules=>run(()=>request('/admin/live/gift-illustration/rules','PUT',{rules}),'Regras ilustrativas salvas.')}/>

      </section>
      <ProgramEditor program={data.program} products={data.products} busy={busy} online={status.state==='connected'&&Boolean(status.room_id)}
        onSaveQueue={ids=>run(()=>request('/admin/live/program/queue','PUT',{product_ids:ids}),'Fila de produtos atualizada.')}
        onSaveConfig={config=>run(()=>request('/admin/live/program/config','PUT',config),'Automação configurada.')}
        onAction={action=>run(()=>request('/admin/live/program/'+action,'POST'), 'Programação atualizada.')}/>
      <section className="stream-admin-card"><div className="stream-card-title"><ImagePlus/><h2>Produto da transmissão</h2></div>
        <label>Selecionar produto manualmente<select disabled={programBusy} value={form.product_id} onChange={e=>setForm(f=>({...f,product_id:e.target.value}))}><option value="">Nenhum</option>{data.products.map(p=><option value={p.id} key={p.id}>{p.name}</option>)}</select></label>
        <button className="stream-full" disabled={busy||programBusy} onClick={save}><Save size={16}/> Aplicar produto</button>
        <label>Trocar imagem do produto selecionado<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>setReplacement(e.target.files?.[0]||null)}/></label>
        <button className="stream-full" disabled={busy||!replacement||!form.product_id} onClick={()=>run(async()=>{await uploadImage(form.product_id,replacement);setReplacement(null);},'Imagem atualizada.')}><ImagePlus size={16}/> Enviar foto</button>
        <details className="quick-product"><summary><Plus size={17}/> Cadastrar novo produto</summary>
          <label>Nome<input value={product.name} onChange={e=>setProduct(p=>({...p,name:e.target.value}))} maxLength={100}/></label>
          <label>Preço de referência (R$)<input value={product.price} inputMode="decimal" onChange={e=>setProduct(p=>({...p,price:e.target.value}))} placeholder="0,00"/></label>
          <label>Foto (JPG, PNG, WEBP até 3 MB)<input ref={productFile} type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>setPhoto(e.target.files?.[0]||null)}/></label>
          <label>Ou endereço HTTPS da imagem<input value={product.image_url} onChange={e=>setProduct(p=>({...p,image_url:e.target.value}))} placeholder="https://"/></label>
          <button className="stream-full gold" disabled={busy||!product.name.trim()} onClick={newProduct}><Plus size={16}/> Cadastrar e selecionar</button>
        </details>
      </section>
      <section className="stream-admin-card"><div className="stream-card-title"><Play/><h2>Rodada visual por presentes TikTok</h2></div>
        <p className="stream-hint">Os presentes recebidos alteram automaticamente o valor ilustrativo e o tempo da rodada segundo a tabela de moedas acima. Não é necessário digitar comandos no chat. Esta dinâmica é visual e não concede produto ou prêmio.</p>
        <div className="stream-stats"><div><strong>{brl(chat.price_cents)}</strong><small>Valor ilustrativo</small></div><div><strong>{units(chat.bid_count)}</strong><small>Presentes na rodada</small></div><div><strong>{({idle:'Pronta',opening:'Abertura',bidding:'Ativa',paused:'Pausada',ended:'Encerrada',cancelled:'Cancelada'})[chat.phase]}</strong><small>Rodada</small></div></div>
        <label className="chat-auto-start"><input type="checkbox" checked={chatConfig.auto_start} disabled={busy} onChange={e=>setChatConfig(c=>({...c,auto_start:e.target.checked}))}/><span>Iniciar automaticamente ao conectar uma nova LIVE</span></label>
        <p className="stream-hint">As configurações abaixo serão usadas na próxima rodada. A abertura automática começa assim que uma nova sala for conectada, com 5 minutos de abertura (presentes podem acelerar essa etapa). Reconexões não reiniciam rodadas.</p>
        <div className="stream-input-row"><label>Valor inicial (centavos)<input type="number" min={0} disabled={busy} value={chatConfig.initial_cents} onChange={e=>setChatConfig(c=>({...c,initial_cents:e.target.value}))}/></label></div>
        <div className="stream-input-row"><label>Tempo inicial da rodada (seg.)<input type="number" min={5} max={180} disabled={busy} value={chatConfig.seconds} onChange={e=>setChatConfig(c=>({...c,seconds:e.target.value}))}/></label><label>Limite de presentes válidos<input type="number" min={1} max={10000} disabled={busy} value={chatConfig.max_bids} onChange={e=>setChatConfig(c=>({...c,max_bids:e.target.value}))}/></label></div>
        <button className="stream-full" disabled={busy} onClick={()=>run(()=>request('/admin/live/auction/config','PUT',chatConfigPayload()),'Configurações da próxima rodada salvas.')}><Save size={16}/> Salvar configuração da rodada</button>
        <div className="stream-actions"><button className="gold" disabled={busy||programBusy||status.state!=='connected'||!status.room_id||!s.product_id||chatRunning||chat.phase==='paused'} onClick={()=>{setPreviewDemo(false);chatAction('start');}}><Play size={16}/> Iniciar rodada</button><button disabled={busy||programBusy||!chatRunning} onClick={()=>chatAction('pause')}><Pause size={16}/> Pausar</button><button disabled={busy||programBusy||chat.phase!=='paused'||status.state!=='connected'||!status.room_id} onClick={()=>chatAction('resume')}><Play size={16}/> Retomar</button><button disabled={busy||programBusy||!(chatRunning||chat.phase==='paused')} onClick={()=>chatAction('cancel')}><RotateCcw size={16}/> Cancelar</button></div>
        {status.state==='connected'&&!status.room_id&&<p className="stream-warn">A integração não retornou a identificação da sala; as atualizações de valor e tempo estão bloqueadas.</p>}
        {chat.leader&&<p className="stream-hint">Último presente na rodada: <strong>{chat.leader.viewer_name}</strong> · {brl(chat.leader.price_cents)}</p>}
        {chat.phase==='paused'&&<p className="stream-warn">A rodada está pausada. Retome após verificar a conexão e informar o público.</p>}
      </section>
      <section className="stream-admin-card"><div className="stream-card-title"><Play/><h2>Demonstração isolada</h2></div>
        <p className="stream-hint">Abertura de 5 minutos. Presentes simulados reduzem a abertura e, na rodada, aumentam o valor fictício e acrescentam o tempo configurado (máximo de 5 minutos restantes). O último lance assume a liderança. Nenhum deles é publicado no overlay real.</p>
        <label>Tempo inicial e acréscimo por lance (segundos)<input type="number" min={5} max={180} value={form.demo_seconds} onChange={e=>setForm(f=>({...f,demo_seconds:e.target.value}))}/></label>
        <button className="stream-full" disabled={busy} onClick={save}><Save size={16}/> Salvar tempo</button>
        <div className="stream-actions"><button className="gold" disabled={busy||d.demo_running} onClick={()=>{setPreviewDemo(true);eventAction('start','Rodada iniciada ou retomada.');}}><Play size={16}/> Iniciar / retomar</button><button disabled={busy||!d.demo_running} onClick={()=>eventAction('pause','Rodada pausada.')}><Pause size={16}/> Pausar</button><button disabled={busy} onClick={()=>eventAction('reset','Rodada reiniciada.')}><RotateCcw size={16}/> Zerar</button></div>
        <label>Participante de demonstração<select value={gift.participant} onChange={e=>setGift(g=>({...g,participant:e.target.value}))}>{Object.entries(participants).map(([k,n])=><option key={k} value={k}>{n}</option>)}</select></label>
        <div className="stream-input-row"><label>Presente<select value={selectedRule??''} onChange={e=>setGift(g=>({...g,rule_id:e.target.value}))}>{rules.map(r=><option key={r.id} value={r.id}>{r.name} · {r.units}</option>)}</select></label><label>Quantidade<input type="number" min={1} max={100} value={gift.quantity} onChange={e=>setGift(g=>({...g,quantity:e.target.value}))}/></label></div>
        <button className="stream-full gold" disabled={busy||!d.demo_running||!selectedRule} onClick={()=>run(()=>request('/admin/live/demo/gift','POST',{...gift,rule_id:Number(selectedRule),quantity:Number(gift.quantity)}),'Evento simulado enviado.')}><Gift size={17}/> Enviar presente de demonstração</button>
        <button className="stream-full" onClick={()=>setPreviewDemo(true)}>Ver prévia da demonstração</button>
      </section>
      <section className="stream-admin-card"><div className="stream-card-title"><Gift/><h2>Tabela de presentes e lances demo</h2></div><RulesEditor rules={rules} busy={busy} onSave={rows=>run(()=>request('/admin/live/demo/rules','PUT',{rules:rows}),'Tabela atualizada.')}/></section>
      <section className="stream-admin-card"><div className="stream-card-title"><Gift/><h2>Histórico de presentes reais</h2><a className="stream-export" href="/api/admin/live/export.csv"><Download size={16}/> CSV</a></div><History events={data.events} limit={40} compact/></section>
      <section className="stream-admin-card"><div className="stream-card-title"><Gift/><h2>Histórico demo</h2></div><History events={data.demo?.events} limit={40} demo compact/></section>
    </div></div>
  </div>;
}
