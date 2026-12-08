import type {Notify} from './notifications';
import {useCallback, useContext, useEffect, useRef, useState} from 'react';
import {ApiError, type Gateway} from './gateway';
import {startPolling} from './polling';
import {reportError} from './diagnostics';
import {setActivity} from './activity';
import {queryClient, serverKey, ServerContext} from './queries';
import {useCopy} from './localization';
import {addressedPhoto, applyConversationEvent, applyHistory, applyPhotoAccess, denyConversationRead, reconcileGallery, fresh, mergeMessages, switchScene, terminal, type Outgoing, type ThreadState} from './conversationState';
import type {Chat, MediaAccess, WebEvent} from './types';
import {validTurnLimit, type TurnLimitDetails} from './runtimeContract';

interface ConversationOptions {
  gateway: Gateway;
  chatCode: string | null;
  chats: Chat[];
  storageScope?: string;
  language: string;
  notify: Notify;
  onRefreshChats: () => void;
  onPrepend: () => void;
  isMessageVisible: (id:string) => boolean;
  onSend: () => void;
  closeReset: () => void;
  onTurnLimit: (code: string, quota: TurnLimitDetails | null) => void;
}

export const readStorage = <T,>(key: string, fallback: T): T => { try { return JSON.parse(sessionStorage.getItem(key) || 'null') ?? fallback; } catch { return fallback; } };
const readPersistent=(key:string)=>{try{return localStorage.getItem(key);}catch{return null;}};
export const writeStorage = (key: string, value: unknown) => { try { sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* Private mode may disallow storage. */ } };

export function useConversation(options: ConversationOptions) {
  const {gateway, chatCode, chats, storageScope, language, notify, onRefreshChats} = options;
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const scope=useContext(ServerContext);
  const alive=useRef(true),readAbort=useRef(new AbortController());
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;readAbort.current.abort();};},[]);
  const storagePrefix = storageScope ? `mp.chat.${encodeURIComponent(storageScope)}` : null;
  const tr = useCopy(),copyRef=useRef(tr);copyRef.current=tr;const isSystem=chatCode==='system';
  const [continuing,setContinuing]=useState(false);
  const [modeNotice,setModeNotice]=useState<string|null>(null);const [reconnect,setReconnect]=useState(0);
  const [threads, setThreads] = useState<Record<string, ThreadState>>({});
  const threadsRef = useRef(threads);
  const activeRef = useRef(chatCode); activeRef.current = chatCode;
  const archived=chats.find(chat=>chat.chat_code===chatCode)?.archived_by_merge===true;
  const [drafts, setDrafts] = useState<Record<string, string>>(() => storagePrefix ? readStorage(`${storagePrefix}.drafts`, {}) : {});
  const draftRef = useRef(drafts);
  const [returned, setReturned] = useState<Record<string, string[]>>(() => storagePrefix ? readStorage(`${storagePrefix}.returnedDrafts`, {}) : {});
  const returnedRef = useRef(returned);

  function saveDraft(code: string, text: string) {
    draftRef.current = {...draftRef.current, [code]:text};
    if (storagePrefix) writeStorage(`${storagePrefix}.drafts`, draftRef.current);
    setDrafts(draftRef.current);
  }
  function keepReturned(code: string, texts: string[]) {
    returnedRef.current = {...returnedRef.current, [code]:texts};
    if (storagePrefix) writeStorage(`${storagePrefix}.returnedDrafts`, returnedRef.current);
    setReturned(returnedRef.current);
  }
  function restoreRejected(code: string, text: string) {
    const currentDraft = draftRef.current[code];
    if (!currentDraft) saveDraft(code, text);
    else if (currentDraft !== text) keepReturned(code, [...(returnedRef.current[code] ?? []), text]);
  }
  function editReturned() {
    if (!chatCode) return;
    const [text, ...remaining] = returnedRef.current[chatCode] ?? [];
    if (!text) return;
    const editing = draftRef.current[chatCode];
    keepReturned(chatCode, editing ? [...remaining, editing] : remaining);
    saveDraft(chatCode, text);
  }
  const [resetBusy, setResetBusy] = useState(false);
  const resetting=useRef(false);
  const resetIds = useRef<Record<string, string>>({});
  const sendingIds = useRef(new Set<string>());
  const loadBusy = useRef(new Map<string,AbortSignal>());
  const pollWake=useRef<(()=>void)|null>(null);
  const renewSceneReads=useCallback(()=>{
    readAbort.current.abort();
    readAbort.current=new AbortController();
  },[]);
  const clearResetIntent=useCallback((code:string)=>{
    delete resetIds.current[code];
    if(storagePrefix){
      writeStorage(`${storagePrefix}.reset.${code}`,null);
      writeStorage(`${storagePrefix}.resetmode.${code}`,null);
    }
  },[storagePrefix]);
  const pendingReset=(code:string)=>Object.values(threadsRef.current[code]?.operations??{}).some(op=>op.action==='reset'&&!terminal.has(op.status));
  const isArchived=(code:string)=>optionsRef.current.chats.some(chat=>chat.chat_code===code&&chat.archived_by_merge);
  const sendingBlocked=(code:string)=>isArchived(code)||resetting.current||pendingReset(code)||Boolean(resetIds.current[code]||
    (storagePrefix&&readStorage(`${storagePrefix}.reset.${code}`,null)));
  const mediaDirty = useRef(new Set<string>());
  const update = useCallback((code: string, fn: (state: ThreadState) => ThreadState) => {
    if(!alive.current)return;
    let previous = threadsRef.current[code];
    const key = storagePrefix && `${storagePrefix}.outbox.${code}`;
    if (!previous) {
      const saved = key ? readStorage<Outgoing[]>(key, []) : [];
      previous = {
        ...fresh(),
        operations: storagePrefix ? readStorage(`${storagePrefix}.operations.${code}`, {}) : {},
        cursor: storagePrefix ? readStorage(`${storagePrefix}.cursor.${code}`, '0') : '0',
        outgoing: saved.map(item => item.status === 'sending' ? {...item, status:'failed'} : item),
      };
    }
    const next = fn(previous);
    const entries = Object.entries(next.operations);
    const completed = entries.filter(([, op]) => terminal.has(op.status)).slice(-50);
    const pending = entries.filter(([, op]) => !terminal.has(op.status));
    const state = {...next, operations:Object.fromEntries([...completed, ...pending])};
    threadsRef.current = {...threadsRef.current, [code]:state};
    setThreads(threadsRef.current);
    if (storagePrefix && key) {
      writeStorage(key, state.outgoing);
      writeStorage(`${storagePrefix}.cursor.${code}`, state.cursor);
      writeStorage(`${storagePrefix}.operations.${code}`, state.operations);
    }
  }, [storagePrefix]);

  const denyConversation=useCallback((code:string)=>{
    readAbort.current.abort();mediaDirty.current.delete(code);
    update(code,state=>denyConversationRead(state,copyRef.current('Не удалось загрузить переписку. Повтори попытку.','Could not load this conversation. Try again.')));
  },[update]);
  const pendingDeliveries=useRef(new Map<string,{readyAt:string;code:string}>());
  const galleryReads=useRef(new Map<string,AbortSignal>());
  const refreshGallery = useCallback(async (code:string)=>{
    const generation = readAbort.current.signal;
    if(generation.aborted||activeRef.current!==code)return;
    if(galleryReads.current.get(code)===generation){mediaDirty.current.add(code);return;}
    galleryReads.current.set(code,generation);
    mediaDirty.current.delete(code);
    const atRequest=threadsRef.current[code]?.gallery??[];
    try {
      const result = await queryClient.fetchQuery({queryKey:serverKey(scope.owner, language, 'gallery', code),
        queryFn:({signal}) => gateway.gallery(code,AbortSignal.any([generation,signal])), staleTime:0});
      if (generation.aborted || !alive.current || activeRef.current !== code) return;
      const deliveries = result.video_deliveries ?? [];
      update(code, s => ({...s, gallery:reconcileGallery(s.gallery,atRequest,result.media), videoDeliveries:deliveries}));
      for (const delivery of deliveries) {
        if (delivery.status === 'queued' || delivery.status === 'sending') {
          pendingDeliveries.current.set(delivery.delivery_id,{readyAt:delivery.ready_at ?? new Date().toISOString(),code});
        } else pendingDeliveries.current.delete(delivery.delivery_id);
      }
    } catch (error) {
      if (generation.aborted || activeRef.current !== code) return;
      if (error instanceof ApiError && [401,403].includes(error.status)) {
        denyConversation(code);
      }
      else mediaDirty.current.add(code);
      reportError('chat','gallery',error);
    } finally {if(galleryReads.current.get(code)===generation)galleryReads.current.delete(code);}
  },[gateway,update,scope.owner,language,denyConversation]);

  const wake=useCallback(()=>pollWake.current?.(),[]);
  function mediaRequest(code:string) {
    const signal=readAbort.current.signal,scene=threadsRef.current[code]?.sceneSessionId;
    const isCurrent=()=>!signal.aborted&&alive.current&&activeRef.current===code&&scene===threadsRef.current[code]?.sceneSessionId;
    return {signal,isCurrent,accept:(access:MediaAccess)=>{
      if(!isCurrent()||(access.scene_session_id && scene!==access.scene_session_id))return false;
      update(code,state=>applyPhotoAccess(state,{...access,scene_session_id:access.scene_session_id??scene}));
      pollWake.current?.();
      return true;
    }};
  }
  const loadHistory = useCallback(async (code: string, before?: string,rebase=false) => {
    const signal=readAbort.current.signal;
    if (loadBusy.current.get(code)===signal||signal.aborted||activeRef.current!==code) return false;
    loadBusy.current.set(code,signal);
    const atRequest=threadsRef.current[code]?.gallery??[];
    update(code, s => ({ ...s, loading: true, error: null }));
    try {
      const result = await gateway.messages(code, { before, limit: 50 },signal);
      if(signal.aborted||!alive.current||activeRef.current!==code)return false;
      const state=threadsRef.current[code]??fresh();
      const descriptor=optionsRef.current.chats.find(chat=>chat.chat_code===code);
      const next=applyHistory(state,result,before,rebase,descriptor?.scene_session_id,atRequest,descriptor?.archived_by_merge);
      const switched=next.sceneSessionId!==state.sceneSessionId&&state.loaded;
      if(switched){
        renewSceneReads();
        clearResetIntent(code);
        setContinuing(false);
      }
      if(before&&next.messages!==state.messages)optionsRef.current.onPrepend();
      update(code, () => next);
      if(switched)void refreshGallery(code);
      return true;
    } catch {
      if(signal.aborted||activeRef.current!==code)return false;
      update(code, s => ({ ...s, loading: false, error: copyRef.current('Не удалось загрузить переписку. Повтори попытку.', 'Could not load this conversation. Try again.') }));
      return false;
    } finally { if(loadBusy.current.get(code)===signal)loadBusy.current.delete(code); }
  }, [gateway, update, renewSceneReads, clearResetIntent, refreshGallery]);

  useEffect(() => {
    if(!chatCode||chatCode==='system')return;
    const code=chatCode;let stopped=false;renewSceneReads();
    // Only the visible conversation owns a history/event chain. Outbox/cursor stay owner-scoped.
    threadsRef.current={};setThreads({});update(code,s=>s);
    if(archived){
      void loadHistory(code);
      void refreshGallery(code);
      return ()=>readAbort.current.abort();
    }
    const stop=startPolling(async()=>{
      if(readAbort.current.signal.aborted)return false;
      if(!threadsRef.current[code]?.loaded){await loadHistory(code);if(!threadsRef.current[code]?.loaded)throw new ApiError(0,'history_unavailable');void refreshGallery(code);}
      let refreshMedia=false,refreshHistory=false;
      try{for(let page=0;page<6&&!stopped;page++){
        if(document.visibilityState==='hidden'||!navigator.onLine)break;
        const state=threadsRef.current[code];const cursor=state?.cursor??'0';
        const ids=Object.entries(state?.operations??{}).filter(([,v])=>!terminal.has(v.status)).map(([id])=>id).slice(0,50);
        const signal=readAbort.current.signal;
        const result=await gateway.events(code,{after:cursor,limit:100,...(ids.length?{operation_ids:ids.join(',')}:{})},signal);
        if(stopped||signal.aborted)return false;
        const lastScene=[...result.events].reverse().find(event=>event.type==='scene');
        const switched=lastScene&&lastScene.data.scene_session_id!==state?.sceneSessionId;
        if(switched){
          renewSceneReads();
          clearResetIntent(code);
          setContinuing(false);
          update(code,s=>switchScene(s,lastScene.data.scene_session_id));
          optionsRef.current.onRefreshChats();
        }
        for(const event of result.events){
          if(event.type==='scene'||(switched&&event.type!=='operation_status'))continue;
          if(event.type==='video_delivered'||((event.type==='media_offer'||event.type==='media_unlocked')&&!addressedPhoto(event)))refreshMedia=true;
          if(event.type==='video_delivered'&&!event.data.requested_photo_uuid&&event.data.scene_session_id===state?.sceneSessionId)refreshHistory=true;
          applyEvent(code,event);
        }
        for(const op of result.operations??[])applyEvent(code,{cursor:result.cursor,created_at:new Date().toISOString(),type:'operation_status',data:{...op,error_code:null}});
        if(switched){
          await loadHistory(code,undefined,true);
          void refreshGallery(code);
          return true;
        }
        update(code,s=>({...s,cursor:result.cursor,replayed:true,error:null}));
        if(result.events.length<100||result.cursor===cursor)break;
      }}catch(error){if(error instanceof ApiError&&['event_cursor_gap','invalid_event_cursor','invalid_cursor'].includes(error.code)){await loadHistory(code,undefined,true);void refreshGallery(code);optionsRef.current.onRefreshChats();return true;}throw error;}
      if(refreshMedia||(mediaDirty.current.has(code)&&!galleryReads.current.has(code)))void refreshGallery(code);
      const state=threadsRef.current[code];
      if(refreshHistory||state?.outgoing.some(o=>o.scene_session_id===state.sceneSessionId&&o.operationId&&!o.matchedMessageId&&state.operations[o.operationId]?.status==='completed'))await loadHistory(code);
      for(const [id,delivery] of [...pendingDeliveries.current].filter(([,v])=>v.code===code&&Date.parse(v.readyAt)<=Date.now()).slice(0,10)){try{const value=await gateway.videoDelivery(id);if(value.status==='delivered'){pendingDeliveries.current.delete(id);await loadHistory(code);void refreshGallery(code);}}catch(error){delivery.readyAt=new Date(Date.now()+30_000).toISOString();reportError('chat','video_delivery',error);}}
      return Object.values(threadsRef.current[code]?.operations??{}).some(op=>!terminal.has(op.status))||state?.outgoing.some(item=>item.status==='sending')===true||resetting.current||pendingDeliveries.current.size>0||mediaDirty.current.has(code);
    },error=>{if(!stopped){
      if(readAbort.current.signal.aborted)return;
      if(error instanceof ApiError&&[401,403].includes(error.status)){denyConversation(code);return;}
      update(code,s=>({...s,error:tr('Связь прервана. Переподключаемся…','Connection lost. Reconnecting…')}));reportError('chat','events',error);}},undefined,500);
    pollWake.current=stop.wake;
    function applyEvent(code: string, event: WebEvent) {
      update(code, state => {
        const active = activeRef.current === code;
        if (event.type === 'operation_status' && ['failed', 'stale'].includes(event.data.status) &&
            state.operations[event.data.operation_id]?.status !== event.data.status) {
          queueMicrotask(() => {
            if (alive.current) optionsRef.current.notify(tr('Операция не завершилась. Данные диалога обновлены.','The operation did not complete. Conversation state has been refreshed.'),'error');
          });
        }
        return applyConversationEvent(state, event, active);
      });
    }
    return()=>{stopped=true;pollWake.current=null;stop();readAbort.current.abort();pendingDeliveries.current.clear();mediaDirty.current.clear();};
  },[chatCode,archived,gateway,loadHistory,refreshGallery,update,reconnect,renewSceneReads,clearResetIntent,denyConversation]);

  const noticeChat = useRef<string | null>(null);
  useEffect(() => {
    if (noticeChat.current !== chatCode) {
      noticeChat.current = chatCode;
      setModeNotice(null);
    }
    if (!chatCode || chatCode === 'system') {
      readAbort.current.abort();
      return;
    }
    const generation = readAbort.current.signal;
    const atRequest=threadsRef.current[chatCode]?.gallery??[];
    update(chatCode, s => ({...s, unread:0}));
    setContinuing(false);
    if(archived)return;
    void gateway.continuation(chatCode).then(result => {
      if (generation.aborted || activeRef.current !== chatCode) return;
      setContinuing(result.offered);
      if (result.messages.length) update(chatCode, s => s.sceneSessionId
        ? {...s,messages:mergeMessages(s.messages,result.messages.filter(message=>message.scene_session_id===s.sceneSessionId)),
          gallery:result.panel_media?.length
            ?reconcileGallery(s.gallery,atRequest,result.panel_media.filter(row=>row.scene_session_id===s.sceneSessionId),'partial')
            :s.gallery}:s);
    }).catch(() => {});
  }, [gateway, chatCode, archived, loadHistory, refreshGallery, update]);
  useEffect(() => {
    if (!chatCode || !storagePrefix) return;
    const imported = chats.find(c => c.chat_code === chatCode);
    const marker = storagePrefix + '.mode.' + chatCode;
    if (imported?.archived_by_merge || imported?.origin !== 'telegram' || !imported.scene_mode || readPersistent(marker)) return;
    setModeNotice(imported.scene_mode);
    try { localStorage.setItem(marker, '1'); } catch { /* Storage is optional. */ }
  }, [chatCode, chats, storagePrefix]);
  useEffect(() => { if (storagePrefix) window.dispatchEvent(new Event('mp-drafts-changed')); }, [drafts, returned, storagePrefix]);
  const current = chatCode ? threads[chatCode] || fresh() : fresh();
  const draft = chatCode ? drafts[chatCode] || '' : '';
  const resetPending = Boolean(chatCode&&sendingBlocked(chatCode));
  const writer = !current.accessDenied&&Object.values(current.operations).some(op => ['message', 'scene_start', 'reset'].includes(op.action) && !terminal.has(op.status));
  async function transmit(code: string, outgoing: Outgoing) {
    if (activeRef.current!==code||!outgoing.scene_session_id||
        outgoing.scene_session_id!==threadsRef.current[code]?.sceneSessionId||sendingBlocked(code)||sendingIds.current.has(outgoing.id)) return;
    sendingIds.current.add(outgoing.id);
    update(code, s => ({ ...s, outgoing: s.outgoing.map(x => x.id === outgoing.id ? { ...x, status: 'sending' } : x) }));
    if(activeRef.current===code)pollWake.current?.();
    try {
      const operation = await gateway.sendMessage(code, { client_message_id: outgoing.id, text: outgoing.text });
      update(code, s => {
        const known = s.operations[operation.operation_id];
        const status = known && terminal.has(known.status) ? known.status : operation.status;
        return { ...s, operations: { ...s.operations, [operation.operation_id]: { status, action: operation.action } },
          outgoing: s.outgoing.flatMap(x => x.id !== outgoing.id ? [x] : status === 'completed' && x.matchedMessageId ? [] :
            [{ ...x, operationId: operation.operation_id, status: ['failed', 'stale'].includes(status) ? 'failed' as const : 'accepted' as const }]) };
      });
      if(activeRef.current===code)pollWake.current?.();
      if(outgoing.scene_session_id===threadsRef.current[code]?.sceneSessionId)void loadHistory(code);
    } catch (error) {
      if (!alive.current) return;
      if (error instanceof ApiError && error.status === 429 && error.code === 'turn_limit') {
        if(outgoing.scene_session_id!==threadsRef.current[code]?.sceneSessionId)return;
        restoreRejected(code, outgoing.text);
        update(code, s => ({...s, outgoing:s.outgoing.filter(item => item.id !== outgoing.id)}));
        if (activeRef.current === code) optionsRef.current.onTurnLimit(code, validTurnLimit(error.details) ? error.details : null);
        return;
      }
      update(code, s => ({ ...s, outgoing: s.outgoing.map(x => x.id === outgoing.id ? { ...x, status: 'failed' } : x) }));
    } finally { sendingIds.current.delete(outgoing.id); }
  }
  function send(text: string) {
    if (!chatCode || !text.trim()||sendingBlocked(chatCode)) return;
    const state=threadsRef.current[chatCode];
    if(!state?.sceneSessionId||!state.loaded||state.accessDenied)return;
    if(state.outgoing.filter(item=>item.scene_session_id===state.sceneSessionId).length>=50){notify(tr('Дождись завершения отправленных сообщений.','Wait for the sent messages to finish.'));return;}
    const item: Outgoing = { id: crypto.randomUUID(), text: text.trim(), scene_session_id:state.sceneSessionId, createdAt: new Date().toISOString(), status: 'sending' };
    update(chatCode, s => ({ ...s, quick: null, outgoing: [...s.outgoing, item] }));
    saveDraft(chatCode, '');
    optionsRef.current.onSend();
    void transmit(chatCode, item);
  }
  async function resetScene(mode:'fast'|'roleplay') {
    if (!chatCode || isSystem || isArchived(chatCode) || resetting.current || pendingReset(chatCode)) return;
    const pendingMode=storagePrefix?readStorage<string|null>(`${storagePrefix}.resetmode.${chatCode}`,null):null;
    if(pendingMode&&pendingMode!==mode){notify(tr('Предыдущий сброс ещё не подтверждён. Повтори выбранный для него режим.','The previous reset is unconfirmed. Retry its selected mode.'),'action');return;}
    setResetBusy(true);resetting.current=true;pollWake.current?.();
    resetIds.current[chatCode] ||= storagePrefix ? readStorage<string | null>(`${storagePrefix}.reset.${chatCode}`, null) || crypto.randomUUID() : crypto.randomUUID();
    if (storagePrefix) writeStorage(`${storagePrefix}.reset.${chatCode}`, resetIds.current[chatCode]);
    if (storagePrefix) writeStorage(`${storagePrefix}.resetmode.${chatCode}`,mode);
    try {
      const operation = await gateway.reset(chatCode, { client_message_id: resetIds.current[chatCode],scene_mode:mode });
      update(chatCode, s => ({ ...s, operations: { ...s.operations,
        [operation.operation_id]: s.operations[operation.operation_id] && terminal.has(s.operations[operation.operation_id].status) ? s.operations[operation.operation_id] : { status: operation.status, action: operation.action } } }));
      if(activeRef.current===chatCode)pollWake.current?.();
      clearResetIntent(chatCode);
      optionsRef.current.closeReset(); onRefreshChats();
      if (['failed', 'stale'].includes(operation.status)) notify(tr('Сервис не смог начать новую сцену.', 'The service could not start the new scene.'),'error');
    } catch (error) {
      const rejected=error instanceof ApiError&&error.status>=400&&error.status<500&&error.status!==408;
      if(rejected)clearResetIntent(chatCode);
      optionsRef.current.closeReset();
      notify(rejected?tr('Сервис не смог начать новую сцену.', 'The service could not start the new scene.'):
        tr('Не удалось начать сцену. Повторная попытка сохранит идентификатор операции.', 'Could not start the scene. Retrying will use the same operation ID.'),'error');
    }
    finally { resetting.current=false;setResetBusy(false); }
  }
  const readId=useRef<Record<string,string>>({});
  const pendingRead=useRef<Record<string,string>>({});
  const markVisibleRead=useCallback(()=>{
    if(!chatCode||isSystem||document.visibilityState!=='visible')return;
    const state=threadsRef.current[chatCode],last=state?.messages.at(-1);
    if(!state?.loaded||state.windowed||!last||readId.current[chatCode]===last.id||
      pendingRead.current[chatCode]===last.id||!optionsRef.current.isMessageVisible(last.id))return;
    pendingRead.current[chatCode]=last.id;
    void gateway.markRead(chatCode,last.id).then(()=>{
      if(pendingRead.current[chatCode]===last.id)readId.current[chatCode]=last.id;
      onRefreshChats();
    }).catch(()=>{}).finally(()=>{
      if(pendingRead.current[chatCode]===last.id)delete pendingRead.current[chatCode];
    });
  },[chatCode,isSystem,gateway,onRefreshChats]);
  useEffect(()=>{markVisibleRead();const visible=()=>markVisibleRead();document.addEventListener('visibilitychange',visible);return()=>document.removeEventListener('visibilitychange',visible);},[markVisibleRead,current.messages]);
  useEffect(()=>{setActivity('chat-draft',Object.values(drafts).some(Boolean) || Object.values(returned).some(text => text.length > 0));return()=>setActivity('chat-draft',false);},[drafts,returned]);

  function changeDraft(text: string) {
    if (chatCode) saveDraft(chatCode, text);
  }
  return {current, threads, storagePrefix, writer, draft, changeDraft, resetBusy, resetPending, resetScene, markVisibleRead,
    loadHistory, refreshGallery, mediaRequest, wake, transmit, send, continuing, setContinuing, modeNotice, setModeNotice,
    hasReturnedDraft: Boolean(chatCode && returned[chatCode]?.length), editReturned, reconnect: () => setReconnect(n => n + 1)};
}
