import React,{useState} from 'react';
import {ChevronDown,ChevronUp,GripVertical,Plus,Save,SkipForward,Pause,Play,Square,Gift,CheckCircle2} from 'lucide-react';
import './live-program.css';

const money=c=>(Number(c||0)/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const clock=ms=>{const sec=Math.max(0,Math.ceil(ms/1000));return String(Math.floor(sec/60)).padStart(2,'0')+':'+String(sec%60).padStart(2,'0');};
const phases={idle:'Pronta',active:'Produto em exibição',reveal:'Encerramento na tela',transition:'Transição',paused:'Pausada',stopped:'Parada'};

export function LiveProgramPresentation({program,auction,settings,serverNow}){
 if(!program||!program.enabled)return null;
 const phase=program.phase==='paused'?program.resume_phase:program.phase;
 if(!['reveal','transition'].includes(phase))return null;
 const paused=program.phase==='paused';
 const remaining=paused?program.remaining_ms:Math.max(0,(program.ends_at||0)-serverNow);
 const last=auction?.leader;
 const next=program.next_product;
 if(phase==='transition')return <div className="program-screen program-next-screen" aria-live="polite">
  <div className="program-screen-brand">CENTAVÃO LIVE</div>
  <span className="program-screen-tag">{paused?'PROGRAMAÇÃO PAUSADA':'EM INSTANTES'}</span>
  {next?.image_url?<img className="program-next-image" src={next.image_url} alt="" referrerPolicy="no-referrer"/>:<Gift className="program-next-gift"/>}
  <h2>Próximo produto</h2>
  <strong className="program-product-name">{next?.name||'Fim da programação'}</strong>
  <div className="program-next-counter">{clock(remaining)}</div>
  <p>Nova apresentação automática</p>
  <small>Programação ilustrativa. Presentes não dão direito a produtos.</small>
 </div>;
 return <div className="program-screen program-end-screen" aria-live="polite">
  <div className="program-confetti" aria-hidden="true">{Array.from({length:24},(_,i)=><span key={i} style={{left:((i*37)%96+2)+'%',animationDelay:-(i%9)*.3+'s',animationDuration:2.2+(i%6)*.37+'s'}}/>)}</div>
  <div className="program-screen-brand">CENTAVÃO LIVE</div>
  <span className="program-screen-tag">{paused?'ENCERRAMENTO PAUSADO':'RODADA ENCERRADA'}</span>
  <h2>Último participante da rodada</h2>
  {last?<div className="program-person">
    {last.avatar_url?<img src={last.avatar_url} alt="" referrerPolicy="no-referrer"/>:<div className="program-avatar-letter">{last.viewer_name?.slice(0,1)||'?'}</div>}
    <strong>{last.viewer_name}</strong>
    <small>Enviou o último presente válido</small>
    <small>Entre em contato com o Centavão para obter informações sobre esta rodada.</small>
   </div>:<div className="program-person"><Gift size={44}/><strong>Sem participações</strong><small>Não houve presentes válidos na rodada</small></div>}
  {settings?.product_image_url?<img className="program-result-product" src={settings.product_image_url} alt="" referrerPolicy="no-referrer"/>:null}
  <strong className="program-result-name">{settings?.product_name||'Produto em exibição'}</strong>
  <div className="program-final-price"><small>Valor final ilustrativo</small><strong>{money(auction?.price_cents)}</strong></div>
  <span className="program-result-next">{paused?'Programação pausada':next?'Próximo produto em '+clock(remaining):'Finalizando em '+clock(remaining)}</span>
  <small className="program-result-disclaimer">Destaque informativo, sem aquisição ou premiação de produtos.</small>
 </div>;
}

export function ProgramEditor({program,products=[],busy,online,onSaveQueue,onSaveConfig,onAction}){
 const [queueDraft,setQueueDraft]=useState(null);
 const [configDraft,setConfigDraft]=useState(null);
 const [selected,setSelected]=useState('');
 const [dragFrom,setDragFrom]=useState(null);
 const ids=queueDraft??(program?.queue||[]).map(p=>p.product_id);
 const cfg=configDraft??{enabled:Boolean(program?.enabled),repeat_queue:Boolean(program?.repeat_queue),
   opening_seconds:program?.opening_seconds??300,reveal_seconds:program?.reveal_seconds??15,
   transition_seconds:program?.transition_seconds??3};
 const names=new Map(products.map(p=>[p.id,p]));
 const available=products.filter(p=>!ids.includes(p.id));
 const current=program?.current_product_id;
 const active=['active','reveal','transition','paused'].includes(program?.phase);
 const started=active&&program?.phase!=='paused';
 const patch=(key,value)=>setConfigDraft({...cfg,[key]:value});
 const move=(from,to)=>{
  if(to<0||to>=ids.length||from===to)return;
  const copy=ids.slice();const [id]=copy.splice(from,1);copy.splice(to,0,id);setQueueDraft(copy);
 };
 const saveQueue=async()=>{
  if(await onSaveQueue(ids))setQueueDraft(null);
 };
 const saveConfig=async()=>{
  const payload={...cfg,opening_seconds:Number(cfg.opening_seconds),
   reveal_seconds:Number(cfg.reveal_seconds),transition_seconds:Number(cfg.transition_seconds)};
  if(await onSaveConfig(payload))setConfigDraft(null);
 };
 return <section className="stream-admin-card program-editor">
  <div className="stream-card-title"><GripVertical/><h2>Programação automática da LIVE</h2></div>
  <p className="stream-hint">Organize a fila de produtos. A LIVE mostra o resultado ilustrativo de cada rodada e passa ao próximo automaticamente, sem depender do painel aberto.</p>
  <div className="program-state-line"><span className={'program-status '+(started?'program-status-on':'')}>{phases[program?.phase]||'Pronta'}</span>
   <strong>{program?.current_product?.name||'Nenhum produto ativo'}</strong></div>
  {program?.next_product&&<p className="stream-hint">A seguir: <strong>{program.next_product.name}</strong></p>}
  <div className="program-queue" aria-label="Fila ordenada de produtos">
   {ids.map((id,i)=>{
    const p=names.get(id);
    return <div className={'program-item '+(id===current?'program-current':'')} key={id}
      draggable={!busy}
      onDragStart={()=>setDragFrom(i)} onDragOver={e=>e.preventDefault()}
      onDrop={e=>{e.preventDefault();if(dragFrom!=null)move(dragFrom,i);setDragFrom(null);}}
      onDragEnd={()=>setDragFrom(null)}>
      <GripVertical size={17} aria-hidden="true"/>
      <strong className="program-item-number">{i+1}</strong>
      {p?.image_url?<img className="program-item-image" src={p.image_url} alt="" referrerPolicy="no-referrer"/>:<Gift className="program-item-icon"/>}
      <div className="program-item-title"><strong>{p?.name||'Produto removido'}</strong><small>{id===current&&active?'Atual':i===0?'Primeiro na fila':'Na programação'}</small></div>
      <button type="button" disabled={busy||i===0} onClick={()=>move(i,i-1)} aria-label={'Subir '+(p?.name||id)}><ChevronUp size={16}/></button>
      <button type="button" disabled={busy||i===ids.length-1} onClick={()=>move(i,i+1)} aria-label={'Descer '+(p?.name||id)}><ChevronDown size={16}/></button>
      <button type="button" disabled={busy} onClick={()=>setQueueDraft(ids.filter(x=>x!==id))} aria-label={'Retirar '+(p?.name||id)}>×</button>
    </div>;
   })}
   {!ids.length&&<p className="stream-hint">A fila está vazia. Adicione pelo menos um produto.</p>}
  </div>
  <div className="program-add">
    <select aria-label="Produto para adicionar" value={selected} onChange={e=>setSelected(e.target.value)}>
      <option value="">Selecione um produto</option>
      {available.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
    <button disabled={busy||!selected} onClick={()=>{if(selected)setQueueDraft([...ids,Number(selected)]);setSelected('');}}><Plus size={15}/> Adicionar</button>
  </div>
  <button className="stream-full" disabled={busy||queueDraft===null||(!ids.length&&program?.enabled)} onClick={saveQueue}><Save size={16}/> Salvar ordem da fila</button>
  <label className="chat-auto-start"><input type="checkbox" checked={cfg.enabled} disabled={busy} onChange={e=>patch('enabled',e.target.checked)}/><span>Ativar programação automática</span></label>
  <label className="chat-auto-start"><input type="checkbox" checked={cfg.repeat_queue} disabled={busy} onChange={e=>patch('repeat_queue',e.target.checked)}/><span>Repetir fila após o último produto</span></label>
  <div className="program-time-grid">
   <label>Apresentação (seg.)<input type="number" min="5" max="900" value={cfg.opening_seconds} onChange={e=>patch('opening_seconds',e.target.value)} disabled={busy}/></label>
   <label>Encerramento (seg.)<input type="number" min="3" max="60" value={cfg.reveal_seconds} onChange={e=>patch('reveal_seconds',e.target.value)} disabled={busy}/></label>
   <label>Transição (seg.)<input type="number" min="0" max="30" value={cfg.transition_seconds} onChange={e=>patch('transition_seconds',e.target.value)} disabled={busy}/></label>
  </div>
  <button className="stream-full" disabled={busy||configDraft===null} onClick={saveConfig}><Save size={16}/> Salvar automação</button>
  <div className="program-controls">
   <button className="gold" disabled={busy||!online||!program?.enabled||!program?.queue?.length||active} onClick={()=>onAction('start')}><Play size={15}/> Iniciar</button>
   <button disabled={busy||!started} onClick={()=>onAction('pause')}><Pause size={15}/> Pausar</button>
   <button disabled={busy||!online||program?.phase!=='paused'} onClick={()=>onAction('resume')}><Play size={15}/> Retomar</button>
   <button disabled={busy||!online||!active} onClick={()=>onAction('skip')}><SkipForward size={15}/> Pular</button>
   <button disabled={busy||!active} onClick={()=>onAction('stop')}><Square size={15}/> Parar</button>
  </div>
  {active&&<p className="stream-hint"><CheckCircle2 size={13}/> Alterações na ordem da fila são aplicadas na próxima transição. Parar a programação não apaga os produtos nem o histórico.</p>}
 </section>;
}
