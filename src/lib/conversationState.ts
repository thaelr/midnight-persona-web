import type { Gallery, History, Message, QuickRepliesData, VideoDelivery, WebEvent } from './types';

export type Outgoing = { id: string; text: string; createdAt: string; scene_session_id?: string; status: 'sending' | 'accepted' | 'failed'; operationId?: string; matchedMessageId?: string };
type TimelineMedia = { id: string; at: string; sceneId: string | null; sku?: string };
export type ThreadState = {
  sceneSessionId: string | null; messages: Message[]; nextBefore: string | null; loaded: boolean; loading: boolean; error: string | null;
  cursor: string; replayed: boolean; accessDenied?:boolean; quick: QuickRepliesData | null; media: TimelineMedia[];
  gallery: Gallery['media']; operations: Record<string, { status: string; action: string }>;
  videoDeliveries:VideoDelivery[];
  outgoing: Outgoing[]; unread: number;windowed:boolean;
};
export const fresh = (): ThreadState => ({ sceneSessionId: null, messages: [], nextBefore: null, loaded: false, loading: false, error: null,
  cursor: '0', replayed: false, quick: null, media: [], gallery: [], videoDeliveries:[],operations: {}, outgoing: [], unread: 0,windowed:false });
export function denyConversationRead(state:ThreadState,error:string):ThreadState {
  return {...fresh(),cursor:state.cursor,outgoing:state.outgoing,operations:state.operations,accessDenied:true,error};
}
export const terminal = new Set(['completed', 'failed', 'stale']);
const order = (a: Message, b: Message) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);
export function mergeMessages(left: Message[], right: Message[]) {
  const merged=new Map(left.map(message=>[message.id,message]));
  for(const message of right){
    const panelId=merged.get(message.id)?.panel_id;
    merged.set(message.id,message.panel_id===undefined&&panelId!==undefined?{...message,panel_id:panelId}:message);
  }
  return [...merged.values()].sort(order);
}

function reconcileOutgoing(outgoing: Outgoing[], messages: Message[]): Outgoing[] {
  // Current rows reconcile by the original client ID. Legacy rows without it
  // use a one-to-one text/time fallback; writes always retain their original ID.
  const used = new Set(outgoing.flatMap(x => x.matchedMessageId ? [x.matchedMessageId] : []));
  return outgoing.flatMap(item => {
    if (item.matchedMessageId) return [item];
    const exact=messages.find(m=>m.client_message_id===item.id);
    const match = exact??messages.find(m => m.scene_session_id===item.scene_session_id&&!m.client_message_id&&m.role === 'user' && m.source === 'web' && m.text === item.text &&
      !used.has(m.id) && Date.parse(m.created_at) >= Date.parse(item.createdAt) - 2000);
    if (!match) return [item];
    used.add(match.id);
    // A canonical row with the original client ID also acknowledges a lost POST response.
    if(exact)return [];
    return [{ ...item, matchedMessageId: match.id }];
  });
}

function pendingOutgoing(state: ThreadState, messages: Message[]) {
  return reconcileOutgoing(state.outgoing, messages).filter(item =>
    !item.matchedMessageId || !item.operationId || state.operations[item.operationId]?.status !== 'completed');
}

export function switchScene(state:ThreadState, sceneSessionId:string|null):ThreadState {
  if(state.sceneSessionId===sceneSessionId)return state;
  return {...state,sceneSessionId,messages:[],media:[],quick:null,nextBefore:null,loaded:false,loading:false,windowed:false,unread:0};
}

export function applyHistory(state: ThreadState, page: History, before?: string, rebase = false, chatScene?: string|null, galleryAtRequest=state.gallery, archived=false): ThreadState {
  const scene=page.scene_session_id===undefined
    ? page.messages.at(-1)?.scene_session_id??state.sceneSessionId??chatScene??null : page.scene_session_id;
  if(scene!==state.sceneSessionId&&(before||(state.loaded&&!rebase)))return {...state,loading:false};
  state=switchScene(state,scene);
  const messages = mergeMessages(rebase ? [] : state.messages, archived?page.messages:page.messages.filter(row=>scene!=null&&row.scene_session_id===scene));
  const snapshot = !before && (!state.loaded || rebase);
  return {
    ...state,
    messages: before ? messages.slice(0, 1000) : messages.slice(-1000),
    gallery: page.panel_media?.length
      ? reconcileGallery(state.gallery,galleryAtRequest,archived?page.panel_media:page.panel_media.filter(row=>row.scene_session_id===scene),'partial')
      : state.gallery,
    windowed: !rebase && (Boolean(before && messages.length > 1000) || state.windowed),
    cursor: snapshot ? page.event_cursor ?? state.cursor : state.cursor,
    quick: snapshot ? page.quick_replies?.scene_session_id===scene?page.quick_replies:null : state.quick,
    nextBefore: before || !state.loaded || rebase ? page.next_before : state.nextBefore,
    loaded: true, loading: false, outgoing: pendingOutgoing(state, messages),
  };
}

type GalleryRow = Gallery['media'][number];
const samePhoto = (a:GalleryRow,b:GalleryRow) => a.media_id===b.media_id && a.scene_session_id===b.scene_session_id;

export function applyPhotoAccess(state:ThreadState, entry:GalleryRow):ThreadState {
  const previous=state.gallery.find(row=>samePhoto(row,entry));
  if(previous?.unlocked && !entry.unlocked)return state;
  const priorGrant=previous?.unlocked&&entry.unlocked?previous:undefined;
  const next={...priorGrant,...entry,created_at:priorGrant?priorGrant.created_at:previous?.created_at??entry.created_at,
    panel_id:entry.panel_id??previous?.panel_id,panel_media_id:entry.panel_media_id??previous?.panel_media_id,
    anchor_message_id:entry.anchor_message_id??previous?.anchor_message_id};
  const unchanged=previous?.unlocked&&next.unlocked&&Object.entries(next).every(([key,value])=>Reflect.get(previous,key)===value);
  if(unchanged&&!state.media.some(row=>row.id===entry.media_id&&row.sceneId===entry.scene_session_id))return state;
  return {...state,gallery:unchanged?state.gallery:previous?state.gallery.map(row=>row===previous?next:row):[...state.gallery,next],
    media:state.media.filter(row=>row.id!==entry.media_id||row.sceneId!==entry.scene_session_id)};
}

// Results that arrived after this GET started take precedence over its older snapshot.
// A later authoritative read (including revocation) replaces them normally.
export function reconcileGallery(current:GalleryRow[],atRequest:GalleryRow[],snapshot:GalleryRow[],scope:'full'|'partial'='full') {
  const key=(row:GalleryRow)=>JSON.stringify([row.scene_session_id??null,row.media_id]);
  const before=new Map(atRequest.map(row=>[key(row),row]));
  const latest=new Map(current.map(row=>[key(row),row]));
  const reads=new Map(snapshot.map(row=>[key(row),row]));
  const merged=scope==='partial'?new Map([...latest,...reads]):new Map(reads);
  for(const [id,row] of latest){
    const prior=before.get(id),read=reads.get(id);
    if(row===prior)continue;
    const sameGrant=prior?.unlocked&&row.unlocked&&prior.photo_url===row.photo_url;
    const offerWithServerGrant=read?.unlocked&&!row.unlocked&&!prior?.unlocked;
    if(sameGrant||offerWithServerGrant){
      // Offers and panel metadata do not override a server access decision.
      if(read)merged.set(id,{...read,panel_id:read.panel_id??row.panel_id,panel_media_id:read.panel_media_id??row.panel_media_id,
        anchor_message_id:read.anchor_message_id??row.anchor_message_id});
    }else if(read){
      merged.set(id,{...row,panel_id:row.panel_id??read.panel_id,panel_media_id:row.panel_media_id??read.panel_media_id,
        anchor_message_id:row.anchor_message_id??read.anchor_message_id});
    }else merged.set(id,row);
  }
  // A full read can remove a known photo while an older request is still in flight.
  for(const id of before.keys())if(!latest.has(id))merged.delete(id);
  return [...merged.values()];
}

export function addressedPhoto(event:WebEvent):GalleryRow|undefined {
  if(event.type!=='media_offer'&&event.type!=='media_unlocked')return;
  const d=event.data;
  if(!d.scene_session_id||!d.panel_id||!d.panel_media_id||!d.anchor_message_id)return;
  const common={media_kind:'photo' as const,media_id:d.media_id,scene_session_id:d.scene_session_id,
    panel_id:d.panel_id,panel_media_id:d.panel_media_id,anchor_message_id:d.anchor_message_id,created_at:event.created_at};
  if(event.type==='media_unlocked'){
    if(typeof event.data.photo_url!=='string'||!event.data.photo_url)return;
    return {...common,unlocked:true,photo_url:event.data.photo_url};
  }
  if(!event.data.sku)return;
  return {...common,unlocked:false,sku:event.data.sku,conditions:{price:event.data.price??null,
    price_required:typeof event.data.price_required==='number'?event.data.price_required:null}};
}

export function applyConversationEvent(s: ThreadState, event: WebEvent, active: boolean): ThreadState {
  if(event.type==='scene')return switchScene(s,event.data.scene_session_id);
  if (event.type === 'message') {
    if (!s.sceneSessionId || event.data.scene_session_id!==s.sceneSessionId) return s;
    const isNew = !s.messages.some(m => m.id === event.data.id);
    const messages = mergeMessages(s.messages, [event.data]);
    return { ...s, messages:s.windowed?messages.slice(0,1000):messages.slice(-1000), outgoing: pendingOutgoing(s, messages),
      quick: event.data.role === 'user' ? null : s.quick,
      unread: !active && isNew && event.data.role === 'assistant' ? s.unread + 1 : s.unread };
  }
  if (event.type === 'quick_replies') return s.loaded&&event.data.scene_session_id===s.sceneSessionId ? {...s,quick:event.data} : s;
  if (event.type === 'media_offer' || event.type === 'media_unlocked') {
    if (!s.sceneSessionId || event.data.scene_session_id!==s.sceneSessionId) return s;
    const addressed=addressedPhoto(event);
    if(addressed)return applyPhotoAccess(event.type==='media_offer'?{...s,quick:null}:s,addressed);
    const item = { id: event.data.media_id, at: event.created_at, sceneId: event.data.scene_session_id,
      ...(event.type === 'media_offer' ? { sku: event.data.sku } : {}) };
    return { ...s, quick:event.type==='media_offer'?null:s.quick, media: s.media.some(m => m.id === item.id) ? s.media.map(m => m.id === item.id ? { ...m, ...item, at: m.at } : m) : [...s.media, item] };
  }
  if (event.type === 'operation_status') {
    const { operation_id: id, status, action } = event.data;
    const outgoing = s.outgoing.flatMap(item => item.operationId === id && status === 'completed' && item.matchedMessageId ? [] :
      [{ ...item, ...(item.operationId === id && ['failed', 'stale'].includes(status) ? { status: 'failed' as const } : {}) }]);
    return { ...s, operations: { ...s.operations, [id]: { status, action } }, outgoing };
  }
  return s;
}
