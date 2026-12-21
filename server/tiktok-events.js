import { createHash } from 'node:crypto';

// Normalização defensiva: diferentes versões do conector expõem campos distintos.
const bounded = (value, max = 160) => String(value ?? '').trim().slice(0, max);
const positiveInt = (value, fallback = 0) => Number.isSafeInteger(Number(value)) && Number(value) >= 0 ? Number(value) : fallback;
const image = value => {
  const raw = typeof value === 'string' ? value : value?.urlList?.[0] ?? value?.url_list?.[0] ?? '';
  return typeof raw === 'string' && /^https:\/\/[^\s]+$/i.test(raw) && raw.length <= 800 ? raw : '';
};
export function normalizeGift(raw, roomId = '') {
  if (!raw || typeof raw !== 'object') return null;
  const u = raw.user || raw.sender || {};
  const gift = raw.extendedGiftInfo || raw.gift || {};
  const userId = bounded(u.userId || u.id || u.uniqueId, 100);
  const giftId = bounded(raw.giftId || gift.id, 100);
  if (!userId || !giftId) return null;
  const repeat = Math.min(100000, Math.max(1, positiveInt(raw.repeatCount, 1)));
  // Em combos, o conector envia atualizações intermediárias. Só persistimos
  // a confirmação final para não multiplicar um presente indevidamente.
  const streak = Number(raw.giftType ?? gift.type ?? 0) === 1 || raw.streakable === true;
  const finished = raw.repeatEnd === true || raw.repeatEnd === 1 || raw.repeatEnd === '1';
  if (streak && !finished) return null;
  const msgId = bounded(raw.msgId || raw.common?.msgId || raw.messageId || raw.eventId, 150);
  const fallbackIdentity = `${roomId}|${userId}|${giftId}|${bounded(raw.createTime || raw.timestamp || '', 32)}|${repeat}`;
  const key = `${bounded(roomId,80)}:${msgId || createHash('sha256').update(fallbackIdentity).digest('hex')}:${repeat}`;
  const avatar = image(u.profilePictureUrl || u.avatarUrl || u.avatarThumb || u.avatarMedium);
  const cost = positiveInt(gift.diamond_count ?? gift.diamondCount ?? raw.diamondCount, 0);
  return {
    event_key: key.slice(0, 255), source: 'tiktok', viewer_id: userId,
    viewer_handle: bounded(u.uniqueId || u.username || userId, 100),
    viewer_name: bounded(u.nickname || u.displayName || u.uniqueId || 'Espectador', 100),
    avatar_url: avatar,
    gift_id: giftId,
    gift_name: bounded(gift.name || raw.giftName || `Presente #${giftId}`, 100),
    quantity: repeat,
    catalog_units: Math.min(1000000000, cost * repeat),
  };
}


// Only an explicit, free chat command is recognized. No gifts or likes are bids.
export function normalizeChatBid(raw,roomId='') {
  if(!raw||typeof raw!=='object'||!roomId||typeof raw.comment!=='string'||raw.comment.trim().toLowerCase()!=='!lance')return null;
  const u=raw.user||raw.sender||raw;
  const userId=bounded(u.userId||u.id||u.uniqueId,100);
  const msgId=bounded(raw.common?.msgId||raw.msgId||raw.messageId||raw.eventId,150);
  // Fail closed if the connector cannot identify a unique message.
  if(!userId||!msgId||msgId==='0')return null;
  return {source:'chat',command:'!lance',room_id:roomId,event_key:'chat:'+createHash('sha256').update(roomId+'|'+msgId).digest('hex'),
    viewer_id:userId,viewer_handle:bounded(u.uniqueId||u.username||userId,100),
    viewer_name:bounded(u.nickname||u.displayName||u.uniqueId||'Participante',100),
    avatar_url:image(u.profilePictureUrl||u.avatarUrl||u.avatarThumb||u.avatarMedium)};
}
