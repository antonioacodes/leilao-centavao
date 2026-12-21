export const DEMO_PARTICIPANTS=Object.freeze({a:'Participante A',b:'Participante B',c:'Participante C',d:'Participante D'});
const invalid=(message,status=400)=>Object.assign(new Error(message),{status});
export function validateRules(input) {
  if(!Array.isArray(input)||input.length<1||input.length>30)throw invalid('Cadastre de 1 a 30 presentes de demonstração.');
  const names=new Set();
  return input.map(row=>{
    const name=String(row?.name??'').trim();
    if(!name||name.length>60||names.has(name.toLowerCase()))throw invalid('Use nomes únicos de até 60 caracteres.');
    names.add(name.toLowerCase());
    const number=(key,min,max)=>{
      const value=Number(row[key]);
      if(row[key]===''||row[key]==null||!Number.isSafeInteger(value)||value<min||value>max)throw invalid('Confira os limites numéricos da tabela.');
      return value;
    };
    return {name,units:number('units',1,100000),bid_cents:number('bid_cents',1,100000),reduction_seconds:number('reduction_seconds',0,300)};
  });
}
export function advanceDemo(s,now) {
  if(!s.demo_running||s.demo_ends_at==null||s.demo_ends_at>now)return s;
  if(s.demo_phase==='opening'){
    const end=s.demo_ends_at+s.demo_seconds*1000;
    if(end>now)return {...s,demo_phase:'bidding',demo_ends_at:end};
  }
  return {...s,demo_phase:'ended',demo_running:0,demo_ends_at:null,demo_remaining_ms:null};
}
export function demoGiftOutcome(s,rule,quantity,now) {
  if(!Number.isSafeInteger(quantity)||quantity<1||quantity>100)throw invalid('Quantidade inválida.');
  if(!s.demo_running||s.demo_ends_at<=now)throw invalid('Inicie ou retome uma rodada de demonstração.',409);
  if(s.demo_phase==='opening'){
    const remaining=s.demo_ends_at-now;
    const removed=Math.min(remaining,rule.reduction_seconds*quantity*1000);
    const end=s.demo_ends_at-removed;
    return {state:end<=now?{...s,demo_phase:'bidding',demo_ends_at:now+s.demo_seconds*1000}:{...s,demo_ends_at:end},bid:null,reduction:Math.ceil(removed/1000)};
  }
  if(s.demo_phase!=='bidding')throw invalid('Rodada indisponível.',409);
  // The newest accepted simulated event is the leader, regardless of value.
  // The fictitious auction price increases; the latest event identifies the demo leader.
  const bid=rule.bid_cents*quantity;
  const price=s.demo_price_cents+bid;
  if(!Number.isSafeInteger(price)||price>1000000000)throw invalid('Limite de valor demonstrativo atingido.',409);
  // Extend the existing deadline once per accepted virtual event, capped at 5 minutes remaining.
  const end=Math.max(s.demo_ends_at,Math.min(s.demo_ends_at+s.demo_seconds*1000,now+300000));
  return {state:{...s,demo_price_cents:price,demo_ends_at:end},bid,reduction:null};
}
