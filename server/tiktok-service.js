import { normalizeGift, normalizeChatBid } from './tiktok-events.js';
import { recordTikTokGift, liveSettings, startLiveRoom } from './live-store.js';

import { recordChatBid, pauseChatRound, startChatRoundOnConnect } from './live-chat-auction.js';

// Serviço somente de leitura. Presentes reais NUNCA alteram preço, vencedor,
// fichas ou cronômetro de leilão: o canal real e o simulador são isolados.
export function createTikTokService(emit) {
  let conn=null, generation=0, wanted=false, retry=null, failures=0;
  let status={state:'disconnected',username:'',room_id:'',error:'',next_retry_at:null};
  const snapshot=()=>({...status,desired:wanted});
  const set=(part)=>{status={...status,...part};emit({type:'tiktok_status',status:snapshot()});};
  const cancelRetry=()=>{if(retry)clearTimeout(retry);retry=null;};
  const retryLater=(token)=>{
    if(!wanted||token!==generation)return;
    cancelRetry();failures++;
    const delay=Math.min(60000,Math.round(2500*2**Math.min(failures-1,5)));
    set({state:'reconnecting',next_retry_at:Date.now()+delay});
    retry=setTimeout(()=>{retry=null;connectNow(token).catch(()=>{});},delay);
    retry.unref?.();
  };
  async function connectNow(token) {
    if(!wanted||token!==generation)return;
    const handle=liveSettings().tiktok_username;
    if(!handle){set({state:'disconnected',error:'Configure o nome do perfil TikTok.'});wanted=false;return;}
    set({state:'connecting',username:handle,error:'',next_retry_at:null});
    let instance;
    try {
      const {TikTokLiveConnection}=await import('tiktok-live-connector');
      if(!wanted||token!==generation)return;
      instance=new TikTokLiveConnection(handle,{
        processInitialData:false,enableExtendedGiftInfo:true,
        ...(process.env.TIKTOK_EULER_API_KEY?{apiKey:process.env.TIKTOK_EULER_API_KEY}:{})
      });
      conn=instance;
      instance.on('gift', raw=>{
        if(!wanted || token!==generation || conn!==instance || status.state!=='connected')return;
        try {
          const event=normalizeGift(raw,liveSettings().room_id);
          if(!event)return;
          const saved=recordTikTokGift(event);
          if(saved)emit({type:'tiktok_gift',event:saved});
        }catch(e){console.error('[TikTok] falha ao registrar presente:',e.message);}
      });
      instance.on('chat', raw=>{
        if(!wanted || token!==generation || conn!==instance || status.state!=='connected')return;
        try {
          const event=normalizeChatBid(raw,status.room_id);
          if(event&&recordChatBid(event))emit({type:'live_chat_bid'});
        }catch(e){console.error('[TikTok] falha ao registrar lance livre:',e.message);}
      });
      instance.on('disconnected',()=>{
        if(token!==generation||!wanted||conn!==instance)return;
        conn=null;
        pauseChatRound();
        set({state:'disconnected',room_id:'',error:'Conexão interrompida.'});
        retryLater(token);
      });
      instance.on('streamEnd',()=>{
        if(token!==generation||!wanted||conn!==instance)return;
        pauseChatRound();
        set({state:'offline',room_id:'',error:'A transmissão terminou.'});
        conn=null;retryLater(token);
      });
      instance.on('error',err=>{
        if(token!==generation||!wanted||conn!==instance)return;
        console.warn('[TikTok] evento de erro:',String(err?.message||err).slice(0,220));
        set({error:'Conexão TikTok apresentou instabilidade.'});
      });
      const room=await instance.connect();
      if(!wanted||token!==generation){await instance.disconnect().catch(()=>{});return;}
      failures=0;
      const roomId=String(room?.roomId||instance.roomId||'');
      startLiveRoom(roomId||('profile:'+handle));
      if(roomId){
        try{startChatRoundOnConnect(roomId);}catch(e){console.error('[TikTok] falha na abertura automática:',e.message);}
      }
      set({state:'connected',room_id:roomId,error:'',next_retry_at:null});
    }catch(e){
      if(token!==generation||!wanted)return;
      conn=null;
      console.warn('[TikTok] conexão não estabelecida:',String(e?.message||e).slice(0,220));
      set({state:'offline',room_id:'',error:'Não foi possível conectar. Confira se o perfil está ao vivo e a integração está disponível.'});
      retryLater(token);
    }
  }
  return {
    status:snapshot,
    start(){
      const username=liveSettings().tiktok_username;
      if(!username)throw Object.assign(new Error('Configure primeiro o perfil TikTok.'),{status:400});
      if(wanted && ['connecting','connected','reconnecting'].includes(status.state))return snapshot();
      generation++;wanted=true;failures=0;cancelRetry();
      connectNow(generation).catch(e=>console.error('[TikTok] conexão:',e.message));
      return snapshot();
    },
    async stop(){
      generation++;wanted=false;cancelRetry();const old=conn;conn=null;
      pauseChatRound();
      set({state:'disconnected',room_id:'',error:'',next_retry_at:null});
      if(old)await old.disconnect().catch(()=>{});
      return snapshot();
    },
  };
}

