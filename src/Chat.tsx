import {setActivity} from './lib/activity';
import {useConversation, readStorage, writeStorage} from './lib/useConversation';
import type {TurnLimitDetails} from './lib/runtimeContract';
import {queryClient,serverKey,ServerContext,useServerQuery} from './lib/queries';
import {useContext} from 'react';
import {useCopy,useLocalization} from './lib/localization';
import {config} from './lib/config';
import {Icon} from './components/Icons';
import {OpenArrow} from './components/ArrowButton';
import {useOverlayBack} from './lib/overlayBack';
import {authorizedPhotos} from './lib/photoViewer';
import {PhotoPanelCard} from './PhotoPanelCard';
import type {OpenPanelSubscriptions,PanelSubscription} from './PanelAccess';
import {OfferButton,subscriptionOffers} from './components/OfferButton';
import {PhotoLightbox, type PhotoLightboxSource} from './PhotoLightbox';
import {ChatVideo} from './ChatVideo';
import {SystemFeed} from './Community';
import {profileGallery} from './lib/characterPhotos';
import {Sheet} from './components/Sheet';
import {PurchaseFlowSheet} from './components/PurchaseFlowSheet';
import type {PurchaseServices} from './components/PurchaseContent';
import type {PurchaseRequest} from './lib/purchaseAttempt';
import type {Publication} from './lib/gateway';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { Gateway } from './lib/gateway';
import type { Character, Chat, Gallery, Message, VideoDelivery,VideoAvailability } from './lib/types';
import './account.css';
import './chat.css';

export interface ChatViewProps {
  gateway: Gateway;
  characters: Character[];
  chats: Chat[];
  chatCode: string | null;
  onOpenChat: (code: string) => void;
  onWakeRef?:{current:(()=>void)|null};
  onClose: () => void;
  onExplore: () => void;
  onLanguage: (locale: string) => Promise<boolean>;
  notify: (message: string) => void;
  onVideoStatus: (message: string | null) => void;
  onPurchase: (request:PurchaseRequest) => void;
  onRefreshChats: () => void;
  purchaseServices:PurchaseServices;
  resumedPosition?: {code:string;id:string;top:number}|null;
  onRegisterFromChat?: (code: string, quota: TurnLimitDetails, scrollTop?:number) => void;
  showOffersAfterRegistration?: string;
  language?: string;
  publications?:Publication[];
  /** API base + authenticated user ID. The parent also keys this component by it. */
  storageScope?: string;
}
const safeImage = (url: string | null | undefined) => { if (!url) return undefined; try { const u = new URL(url, location.origin); return ['https:', 'http:'].includes(u.protocol) ? u.href : undefined; } catch { return undefined; } };
export function ChatView(props: ChatViewProps) {
  const { gateway, characters, chats, chatCode, onOpenChat, onClose, notify, onVideoStatus, onPurchase, onRefreshChats, language = 'ru', storageScope } = props;
  useEffect(()=>{onVideoStatus(null);return()=>onVideoStatus(null);},[chatCode,onVideoStatus]);
  const scope=useContext(ServerContext);
  const tr = useCopy();
  const reportTitle=tr('Пожаловаться на контент','Report content');
  const isSystem = chatCode === 'system';
  const [videoBusy,setVideoBusy]=useState<string|null>(null);
  const activeRef = useRef(chatCode); activeRef.current = chatCode;
  const {languages}=useLocalization();
  const [commandSheet,setCommandSheet]=useState<'offers'|'language'|'report'|null>(null);
  const [panelSubscriptions,setPanelSubscriptions]=useState<{chatCode:string;offers:PanelSubscription[];trigger:HTMLButtonElement}|null>(null);
  const [purchaseRequest,setPurchaseRequest]=useState<PurchaseRequest|null>(null);
  const panelOffers=panelSubscriptions?.chatCode===chatCode?panelSubscriptions:null;
  const openPanelSubscriptions:OpenPanelSubscriptions=(offers,trigger)=>{
    if(!chatCode)return;
    setCommandSheet(null);setPurchaseRequest(null);
    setPanelSubscriptions({chatCode,offers,trigger});
  };
  const closePanelSubscriptions=()=>{
    setPanelSubscriptions(null);setPurchaseRequest(null);setCommandSheet(null);
    if(panelOffers?.trigger.isConnected)panelOffers.trigger.focus({preventScroll:true});
  };
  const [languageBusy,setLanguageBusy]=useState(false);
  const lastOpened=useRef<HTMLButtonElement|null>(null);
  const commandsButton=useRef<HTMLButtonElement>(null);
  const closeCommandSheet=()=>{setCommandSheet(null);setPurchaseRequest(null);commandsButton.current?.focus({preventScroll:true});};
  const [commands, setCommands] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const offerCatalog=useServerQuery('catalog',signal=>gateway.catalog(chatCode??undefined,signal),{context:chatCode??'',enabled:false});
  const catalogProducts=offerCatalog.isError?[]:offerCatalog.data?.products??[];
  const products=[...catalogProducts.filter(p=>p.kind==='feature'&&p.feature_key!=='video_unlock'),...subscriptionOffers(catalogProducts)];
  const [subscriptionStatus,setSubscriptionStatus]=useState('');
  const [resetOpen, setResetOpen] = useState(false);
  const [lightbox, setLightbox] = useState<{id:string;chatCode:string;scene:string|null;source:PhotoLightboxSource} | null>(null);
  const [viewerExtras,setViewerExtras]=useState<Record<string,{id:string;url:string;createdAt:string;ownerMediaId:string;scene:string|null}>>({});
  const [newMessages, setNewMessages] = useState(false);
  useOverlayBack(resetOpen,()=>setResetOpen(false));
  const historyRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const resetRef = useRef<HTMLDialogElement>(null);
  const nearBottom = useRef(true);
  const positions = useRef<Record<string, number>>({});
  const appliedResume = useRef<string|null>(null);
  const prepend = useRef<{ code: string; height: number; top: number } | null>(null);
  const lastRenderedCode = useRef<string | null>(null);
  const mediaBusy = useRef(new Set<string>());
  const mediaRequestIds = useRef<Record<string, string>>({});

  const {current, threads, storagePrefix, writer, draft, changeDraft, resetBusy, resetScene, markVisibleRead,
    loadHistory, refreshGallery, mediaRequest, wake, transmit, send, continuing, setContinuing, modeNotice, setModeNotice, reconnect,
    hasReturnedDraft, editReturned} =
    useConversation({gateway, chatCode, chats, storageScope, language, notify, onRefreshChats,
      onPrepend: code => {
        const history = historyRef.current;
        if (history) prepend.current = {code, height: history.scrollHeight, top: history.scrollTop};
      },
      atBottom: () => nearBottom.current,
      onNewMessage: () => setNewMessages(true),
      onSend: () => {nearBottom.current = true; setNewMessages(false);},
      closeReset: () => setResetOpen(false),
      onTurnLimit: (code, quota) => {
        if (quota?.registration_available && props.onRegisterFromChat) props.onRegisterFromChat(code, quota, historyRef.current ? Math.max(0,Math.round(historyRef.current.scrollTop)) : undefined);
        else void openOffers();
      },
    });
  useEffect(()=>{
    if(!props.onWakeRef||!chatCode)return;
    const ref=props.onWakeRef;ref.current=wake;
    return()=>{if(ref.current===wake)ref.current=null;};
  },[props.onWakeRef,chatCode,wake]);
  useEffect(() => {
    setCommands(false); setCommandSheet(null);setPanelSubscriptions(null);setPurchaseRequest(null);setResetOpen(false); setLightbox(null);setViewerExtras({}); setNewMessages(false);
  }, [chatCode, loadHistory, refreshGallery]);
  useEffect(() => {
    const dialog = resetRef.current;
    if (resetOpen && dialog && !dialog.open) dialog.showModal();
    if (!resetOpen && dialog?.open) dialog.close();
  }, [resetOpen]);
  useEffect(() => {
    if (!commands) return;
    const dismiss = (e: PointerEvent) => { if (!menuRef.current?.contains(e.target as Node)) setCommands(false); };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { setCommands(false); commandsButton.current?.focus(); } };
    document.addEventListener('pointerdown', dismiss); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', dismiss); document.removeEventListener('keydown', escape); };
  }, [commands]);

  const chat = chats.find(c => c.chat_code === chatCode);
  const character = characters.find(c => c.character_i === chat?.character_i);
  // The open conversation reuses the clean shot of the list row, not the API portrait.
  const portraitGallery = character ? profileGallery(character) : [];
  const portrait = safeImage(portraitGallery[1] ?? portraitGallery[0]);
  const visibleOutgoing = current.accessDenied?[]:current.outgoing.filter(o => !o.matchedMessageId);
  // The gallery also feeds the lightbox. Group only the conversation cards by their owned panel.
  const galleryEntry=(id:string,scene:string|null|undefined)=>current.gallery.find(m=>m.media_id===id&&m.scene_session_id===scene);
  // A Web offer belongs to its saved reply, even when the event arrives first or its reply is paged out.
  const anchoredPanels=new Map<string,Gallery['media'][number]>();
  for(const entry of current.gallery){
    if(!entry.anchor_message_id||!entry.scene_session_id||!entry.panel_id)continue;
    const key=JSON.stringify([entry.scene_session_id,entry.panel_id]);
    if(!anchoredPanels.has(key)||entry.media_id===entry.panel_media_id)anchoredPanels.set(key,entry);
  }
  const panelsByReply=new Map<string,Gallery['media']>();
  for(const entry of anchoredPanels.values()){
    const key=JSON.stringify([entry.scene_session_id,entry.anchor_message_id]);
    const entries=panelsByReply.get(key)??[];entries.push(entry);panelsByReply.set(key,entries);
  }
  const isPanelChild=(id:string,scene:string|null|undefined)=>{
    const entry=galleryEntry(id,scene);
    return Boolean(entry?.anchor_message_id||(entry?.panel_id&&entry.panel_media_id!==id&&current.gallery.some(m=>m.media_id===entry.panel_media_id&&m.panel_id===entry.panel_id&&m.scene_session_id===entry.scene_session_id)));
  };
  const hasPanel=(d:VideoDelivery)=>anchoredPanels.has(JSON.stringify([d.scene_session_id,d.panel_id]))||Boolean(d.panel_id&&d.requested_photo_uuid&&current.gallery.some(m=>m.media_id===m.panel_media_id&&m.panel_id===d.panel_id&&m.scene_session_id===d.scene_session_id&&(!current.nextBefore||!current.messages.length||(m.created_at&&m.created_at>=current.messages[0].created_at)||current.messages.some(row=>row.media_id===m.media_id&&row.scene_session_id===m.scene_session_id))));
  const timelineMessages=current.messages.filter(m=>!(m.media_kind==='photo'&&m.media_id&&isPanelChild(m.media_id,m.scene_session_id))&&!(m.media_kind==='video'&&current.videoDeliveries.some(d=>d.delivery_id===m.video_delivery_id&&hasPanel(d))));
  const timelineMedia=[...new Map([...current.media,...current.gallery.filter(m=>m.created_at).map(m=>({id:m.media_id,at:m.created_at!,sceneId:m.scene_session_id??null,...(!m.unlocked?{sku:m.sku}:{})}))].map(m=>[m.id,m])).values()].filter(m=>!isPanelChild(m.id,m.sceneId)&&!timelineMessages.some(message=>message.media_kind==='photo'&&message.media_id===m.id));
  const visibleMedia = current.nextBefore && current.messages.length ? timelineMedia.filter(m => m.at >= current.messages[0].created_at) : timelineMedia;
  const ungroupedVideos=current.videoDeliveries.filter(d=>d.status==='delivered'&&d.created_at&&!hasPanel(d)&&!current.messages.some(m=>m.video_delivery_id===d.delivery_id)&&(!current.nextBefore||!current.messages.length||d.created_at>=current.messages[0].created_at));
  const timeline=[...timelineMessages.map(message=>({kind:'message' as const,at:message.created_at,message})),
    ...visibleMedia.map(media=>({kind:'media' as const,at:media.at,media})),
    ...ungroupedVideos.map(delivery=>({kind:'video' as const,at:delivery.created_at!,delivery}))].sort((a,b)=>a.at.localeCompare(b.at));
  const photoReplies=new Map<string,Message>();
  const attachedReplies=new Set<string>();
  for(let index=1;index<timeline.length;index++){
    const previous=timeline[index-1],next=timeline[index];
    if(previous.kind!=='message'||next.kind!=='message')continue;
    const a=previous.message,b=next.message;
    if(a.role!=='assistant'||b.role!=='assistant'||!a.scene_session_id||a.scene_session_id!==b.scene_session_id||
      !Number.isInteger(a.turn_no)||a.turn_no!==b.turn_no)continue;
    const [photo,reply]=a.media_kind==='photo'?[a,b]:[b,a];
    if(photo.media_kind!=='photo'||!photo.media_id||photo.text?.trim()||reply.media_kind||!reply.text?.trim())continue;
    if(photoReplies.has(photo.id)||attachedReplies.has(reply.id)||panelsByReply.has(JSON.stringify([reply.scene_session_id,reply.id])))continue;
    photoReplies.set(photo.id,reply);
    attachedReplies.add(reply.id);
  }
  const totalItems=timeline.length+visibleOutgoing.length;
  // Navigation and paired source photos may not have an independent gallery row.
  // Their temporary URL is usable only while the original panel is still authorized.
  const supplementalPhotos=Object.values(viewerExtras).filter(extra=>{
    const owned=galleryEntry(extra.id,extra.scene);
    if(owned)return false;
    const panel=galleryEntry(extra.ownerMediaId,extra.scene);
    return panel?panel.unlocked:current.messages.some(m=>m.media_id===extra.ownerMediaId&&m.scene_session_id===extra.scene&&m.photo_url);
  });
  const lightboxPhotos=[...new Map([...supplementalPhotos,...authorizedPhotos(current.messages,current.gallery)].map(photo=>[photo.id,photo])).values()].filter(photo=>safeImage(photo.url)).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id));
  const selectedAccess=lightbox?galleryEntry(lightbox.id,lightbox.scene):undefined;
  const presentInViewer=selectedAccess?.unlocked!==false&&lightboxPhotos.some(photo=>photo.id===lightbox?.id);
  useEffect(()=>{
    if(supplementalPhotos.length!==Object.keys(viewerExtras).length)setViewerExtras(Object.fromEntries(supplementalPhotos.map(photo=>[photo.id,photo])));
  },[current.gallery,current.messages,viewerExtras]);
  useEffect(()=>{if(lightbox&&!presentInViewer)setLightbox(null);},[lightbox,presentInViewer]);
  useLayoutEffect(() => {
    const element = historyRef.current;
    if (!chatCode) {
      lastRenderedCode.current=null;
      lastOpened.current?.focus({preventScroll:true});
      return;
    }
    if (!element) return;
    const resumed=props.resumedPosition;
    if(resumed?.code===chatCode && resumed.id!==appliedResume.current && current.loaded){
      element.scrollTop=resumed.top;lastRenderedCode.current=chatCode;appliedResume.current=resumed.id;
      nearBottom.current=element.scrollHeight-element.scrollTop-element.clientHeight<96;
      return;
    }
    if (lastRenderedCode.current !== chatCode) {
      element.scrollTop = positions.current[chatCode] ?? element.scrollHeight;
      lastRenderedCode.current = chatCode;
      nearBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 96;
    } else if (prepend.current?.code === chatCode) {
      element.scrollTop = prepend.current.top + element.scrollHeight - prepend.current.height; prepend.current = null;
    } else if (nearBottom.current) element.scrollTop = element.scrollHeight;
  }, [chatCode, totalItems, current.loaded, writer, props.resumedPosition]);

  function submit(e: FormEvent) { e.preventDefault(); send(draft); }
  async function openOffers() {
    if (!chatCode) return;
    const code=chatCode;
    setCommands(false);
    setCommandSheet('offers');
    setSubscriptionStatus('');
    setCatalogLoading(true);
    try {
      const [catalog,rights]=await Promise.all([
        queryClient.fetchQuery({queryKey:serverKey(scope.owner,language,'catalog',code),queryFn:({signal})=>gateway.catalog(code,signal),staleTime:0}),
        queryClient.fetchQuery({queryKey:serverKey(scope.owner,language,'entitlements'),queryFn:({signal})=>gateway.entitlements(signal),staleTime:0}).catch(()=>undefined),
      ]);
      if(activeRef.current!==code)return;
      if(rights?.subscription_active){
        const plan=catalog.products.find(p=>p.sku===rights.subscription_sku);
        setSubscriptionStatus((plan?.title??tr('Подписка','Subscription'))+' · '+tr('Активна','Active'));
      }
    } catch {
      if(activeRef.current===code) notify(tr('Не удалось загрузить доступные действия.', 'Could not load available actions.'));
    } finally {
      if(activeRef.current===code) setCatalogLoading(false);
    }
  }
  async function changeLanguage(locale:string) {
    setLanguageBusy(true);
    try { if(await props.onLanguage(locale)) closeCommandSheet(); }
    finally { setLanguageBusy(false); }
  }
  const lastOfferAfterRegistration = useRef<string | undefined>(undefined);
  useEffect(() => {
    const id = props.showOffersAfterRegistration;
    if (!chatCode || !id || lastOfferAfterRegistration.current === id) return;
    lastOfferAfterRegistration.current = id;
    void openOffers();
  }, [chatCode, props.showOffersAfterRegistration]);
  async function unlock(mediaId: string, sku: string) {
    if (!chatCode || mediaBusy.current.has(mediaId)) return;
    const owner=mediaRequest(chatCode);
    mediaBusy.current.add(mediaId);
    const key=`${storagePrefix}.unlock.${chatCode}.${mediaId}`;mediaRequestIds.current[mediaId] ||= readStorage<string|null>(key,null)??crypto.randomUUID();writeStorage(key,mediaRequestIds.current[mediaId]);
    try {
      const result = await gateway.unlockMedia(chatCode, mediaId, { client_message_id: mediaRequestIds.current[mediaId] },owner.signal);
      if(!owner.isCurrent())return;
      if ('unlocked' in result && result.unlocked) { if(result.media_id===mediaId&&owner.accept(result))notify(tr('Фотография открыта.', 'Photo unlocked.')); }
      else if ('purchase_id' in result) notify(tr('Для фотографии уже создана покупка. Проверь её статус в окне оплаты.', 'A purchase has already been created for this photo. Check its payment status.'));
    } catch (error) {
      if(!owner.isCurrent())return;
      const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
      if (['payment_provider_required','provider_required','payment_required','credit_settlement_required','settlement_required','registration_required','insufficient_credits','price_confirmation_required'].includes(code)) onPurchase({sku,chatCode,mediaId,photoPanelScene:chat?.scene_session_id??undefined});
      else notify(tr('Не удалось открыть фотографию. Попробуй ещё раз.', 'Could not unlock the photo. Try again.'));
    } finally { mediaBusy.current.delete(mediaId); }
  }
  function openPurchase(sku: string, mediaId?: string,subscriptionChange?:'upgrade'|'renew',animateMediaId?:string,videoId?:string) { if (chatCode) { setCommands(false); setResetOpen(false); onPurchase({sku,chatCode,mediaId,subscriptionChange,animateMediaId,videoId}); } }
  async function animatePhoto(state:VideoAvailability){
    if(!chatCode||videoBusy||!state.animation_available||!state.video_id)return;
    const mediaId=state.media_id,videoId=state.video_id;setVideoBusy(mediaId);try{
      if(state.direct_available){
        await gateway.requestVideo(chatCode,mediaId,'video:'+videoId,videoId);
        await refreshGallery(chatCode);await loadHistory(chatCode);
      }
    }catch{await refreshGallery(chatCode);onVideoStatus(null);notify(tr('Не удалось запросить видео. Повтор использует ту же выдачу.','Could not request the video. Retrying uses the same delivery.'));}finally{setVideoBusy(null);}
  }
  useEffect(()=>{setActivity('chat-pending',writer||resetBusy||!!videoBusy);return()=>setActivity('chat-pending',false);},[writer,resetBusy,videoBusy]);
  const clock = (date: string) => { try { return new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit' }).format(new Date(date)); } catch { return ''; } };

  function photoCard(mediaId:string,access:Gallery['media'][number]|undefined,photo:string|undefined,text:string|undefined,timestamp:string){
    if(!chatCode)return null;
    const deliveries=access?.panel_id?current.videoDeliveries.filter(d=>d.panel_id===access.panel_id&&d.scene_session_id===access.scene_session_id):[];
    const key=JSON.stringify([chatCode,access?.scene_session_id,access?.panel_id??mediaId]);
    return <article key={key} className="chat-media"><PhotoPanelCard gateway={gateway} chatCode={chatCode}
      sceneSessionId={chat?.scene_session_id??null} mediaId={mediaId} anchor={access?.panel_media_id}
      photoUrl={photo} text={text} timestamp={timestamp} timeLabel={clock(timestamp)} access={access} gallery={current.gallery}
      deliveries={deliveries} storageScope={storagePrefix} videoBusy={videoBusy!==null} onVideoStatus={onVideoStatus}
      onOpen={(id,url,source)=>{
        const scene=access?.scene_session_id??current.messages.find(m=>m.media_id===mediaId)?.scene_session_id??null;
        if(!galleryEntry(id,scene))setViewerExtras(old=>({...old,[id]:{id,url,createdAt:timestamp,ownerMediaId:mediaId,scene}}));
        setLightbox({id,chatCode,scene,source});
      }}
      onUnlock={unlock} onAnimate={state=>void animatePhoto(state)}
      onPurchase={r=>openPurchase(r.sku,r.mediaId,r.subscriptionChange,r.animateMediaId,r.videoId)}
      onOpenSubscriptions={openPanelSubscriptions} onChanged={()=>void refreshGallery(chatCode)}/></article>;
  }
  const backButton=<button type="button" className="chat-icon chat-back" aria-label={tr('Закрыть диалог','Close conversation')} onClick={onClose}><Icon name="back"/></button>;
  const chatBackButton=<button type="button" className="chat-back-button" aria-label={tr('Закрыть диалог','Close conversation')} onClick={onClose}><OpenArrow className="chat-arrow" direction="back"/></button>;
  return <section className={`chat-shell ${chatCode ? 'chat-has-active' : ''}`} aria-label={tr('Чаты', 'Chats')}>
    <div className="chat-sidebar" hidden={Boolean(chatCode)}>
      <header className="section-heading"><h1>{tr('Твои чаты','Your chats')}</h1></header>
      <div className="chat-conversations">{Boolean(props.publications?.length)&&<button className={`chat-list-item ${isSystem?'chat-list-active':''}`} onClick={event=>{lastOpened.current=event.currentTarget;onOpenChat('system');}}><span className="chat-avatar">M</span><span className="chat-list-text"><strong>Midnight Persona</strong><span>{props.publications?.[0]?.title}</span></span></button>}
        {chats.length === 0 ? <div className="chat-empty-list"><p>{tr('Здесь пока тихо.','It’s quiet here.')}</p><button className="text-button" onClick={props.onExplore}>{tr('Выбрать персонажа','Pick a character')} <Icon name="arrow" size={16}/></button></div> : chats.map(item => {
          const person = characters.find(p => p.character_i === item.character_i);
          const state = threads[item.chat_code];
          const last = item.last_message??state?.messages.at(-1);
          const gallery = person ? profileGallery(person) : [];
          const portrait = safeImage(gallery[1] ?? gallery[0]);
          return <button key={item.chat_code} className={`chat-list-item ${item.chat_code === chatCode ? 'chat-list-active' : ''}`} onClick={event => {lastOpened.current=event.currentTarget;onOpenChat(item.chat_code);}} aria-current={item.chat_code === chatCode ? 'page' : undefined}>
            <span className="chat-avatar">{portrait ? <img src={portrait} alt="" loading="lazy" /> : <span>{person?.name.slice(0, 1) || 'M'}</span>}</span>
            <span className="chat-list-text"><strong>{person?.name || tr('Персонаж', 'Character')}</strong><span>{last?.media_kind==='video'?tr('Видео','Video'):last?.media_kind==='photo'?tr('Фотография','Photo'):last?.text || tr('Открыть переписку', 'Open conversation')}</span></span>
            <span className="chat-list-meta"><time>{clock(last?.created_at || item.updated_at)}</time>{!!item.unread_count && <span className="chat-unread" aria-label={tr('Непрочитанные сообщения', 'Unread messages')}>{item.unread_count}</span>}</span>
          </button>;
        })}
      </div>
    </div>
    {chatCode&&<div className="chat-main">
      {isSystem?<><header className="chat-header">{backButton}<div className="chat-title"><strong>Midnight Persona</strong><span>{tr('Новости и публикации','News and publications')}</span></div></header><SystemFeed gateway={gateway} initialPosts={props.publications??[]}/></>:<>
        <header className="chat-header chat-header-dialogue">
          {chatBackButton}
          <span className="chat-avatar chat-avatar-small">{portrait ? <img src={portrait} alt="" /> : character?.name.slice(0, 1)}</span>
          <div className="chat-title"><strong>{character?.name || tr('Переписка', 'Conversation')}</strong>{(writer || chat?.scene_mode === 'fast' || chat?.scene_mode === 'roleplay') && <span>{writer ? tr('Печатает…', 'Typing…') : chat?.scene_mode === 'fast' ? tr('Fast','Fast') : tr('Roleplay','Roleplay')}</span>}</div>
          <div className="chat-command-anchor" ref={menuRef}>
            {commands && <div id="chat-actions" className="chat-command-menu" role="group" aria-label={tr('Действия', 'Actions')}>
              <button type="button" onClick={()=>{setCommands(false);setResetOpen(true);}}>{tr('Новая сцена','New scene')}</button>
              <button type="button" onClick={()=>void openOffers()}>{tr('Подписка и оплата','Subscription and payment')}</button>
              <button type="button" onClick={()=>{setCommands(false);setCommandSheet('language');}}>{tr('Язык','Language')}</button>
              <button type="button" onClick={()=>{setCommands(false);setCommandSheet('report');}}>{reportTitle}</button>
            </div>}
            <button type="button" ref={commandsButton} className="chat-command-button" aria-controls={commands?'chat-actions':undefined} aria-expanded={commands} aria-label={tr('Открыть меню команд', 'Open actions menu')} onClick={()=>setCommands(open=>!open)}><Icon name="more"/></button>
          </div>
        </header>
        {modeNotice&&<div className="chat-connection" role="status">{modeNotice==='fast'?tr('Выбран режим «Погорячее»','The “Hotter” mode is selected'):tr('Выбран режим «История»','The “Story” mode is selected')}<button onClick={()=>setModeNotice(null)}>{tr('Закрыть','Close')}</button></div>}{current.error && <div className="chat-connection" role="status">{current.error}<button onClick={() => reconnect()}>{tr('Повторить', 'Retry')}</button></div>}
        {continuing&&<div className="chat-connection" role="status">{tr('Продолжаем вашу историю из Telegram.','Continuing your story from Telegram.')}<button onClick={()=>setContinuing(false)}>{tr('Закрыть','Close')}</button></div>}
        <div className="chat-history" ref={historyRef} role="log" aria-label={tr('История сообщений', 'Message history')} aria-live="polite" aria-relevant="additions text" onScroll={e => {
          const el = e.currentTarget; positions.current[chatCode] = el.scrollTop;
          nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 96;
          if (nearBottom.current) {setNewMessages(false);markVisibleRead();}
        }}>
          <div className="chat-history-inner">
            {current.windowed&&<button className="chat-history-more" onClick={()=>void loadHistory(chatCode,undefined,true)}>{tr("К последним сообщениям","Back to latest messages")}</button>}{current.nextBefore && <button className="chat-history-more" disabled={current.loading} onClick={() => void loadHistory(chatCode, current.nextBefore || undefined)}>{current.loading ? tr('Загружаем…', 'Loading…') : tr('Ранние сообщения ↑', 'Earlier messages ↑')}</button>}
            {!current.loaded && current.loading && <div className="chat-loading" role="status">{tr('Возвращаем вашу историю…', 'Loading your story…')}</div>}
            {current.loaded && !totalItems && <div className="chat-conversation-start"><span>✳</span><p>{tr('Ваша история начинается здесь.', 'Your story begins here.')}</p></div>}
            {timeline.map(item => {
              if(item.kind==='message'&&attachedReplies.has(item.message.id))return null;
              if(item.kind==='video')return <article key={item.delivery.delivery_id} className="chat-media"><ChatVideo gateway={gateway} deliveryId={item.delivery.delivery_id}/><time dateTime={item.at}>{clock(item.at)}</time></article>;
              if(item.kind==='message'&&item.message.media_kind==='video'&&item.message.video_delivery_id)return <article key={item.message.id} className="chat-media"><ChatVideo gateway={gateway} deliveryId={item.message.video_delivery_id}/>{item.message.text?.trim()&&<p className="chat-media-text" dir="auto">{item.message.text}</p>}<time dateTime={item.at}>{clock(item.at)}</time></article>;
              if(item.kind==='message'&&!item.message.media_kind&&item.message.role==='assistant'){
                const row=item.message,panels=panelsByReply.get(JSON.stringify([row.scene_session_id,row.id]));
                if(panels)return panels.map((entry,index)=>photoCard(entry.media_id,entry,entry.unlocked?safeImage(entry.photo_url):undefined,index===0?row.text:undefined,row.created_at));
              }
              if (item.kind === 'message'&&!item.message.media_kind) return <article key={`m-${item.message.id}`} className={`chat-message chat-message-${item.message.role}`}><p dir="auto">{item.message.text}</p><time dateTime={item.at}>{clock(item.at)}</time></article>;
              const mediaId=item.kind==='message'?item.message.media_id!:item.media.id;
              const access = galleryEntry(mediaId,item.kind==='message'?item.message.scene_session_id:item.media.sceneId);
              const photo = access?.unlocked ? safeImage(access.photo_url) : item.kind==='message'?safeImage(item.message.photo_url):undefined;
              const reply=item.kind==='message'?photoReplies.get(item.message.id):undefined;
              const timestamp=reply?.created_at??item.at;
              return photoCard(mediaId,access,photo,reply?.text??(item.kind==='message'?item.message.text:undefined),timestamp);
            })}
            {visibleOutgoing.map(item => <article key={item.id} className="chat-message chat-message-user chat-outgoing">
              {!item.matchedMessageId && <p dir="auto">{item.text}</p>}<div className="chat-send-state"><time dateTime={item.createdAt}>{clock(item.createdAt)}</time><span>{item.status === 'failed' ? tr('Отправка не подтверждена', 'Delivery unconfirmed') : item.status === 'sending' ? tr('Отправляем…', 'Sending…') : tr('Доставляется', 'Delivering')}</span>{item.status === 'failed' && <button onClick={() => void transmit(chatCode, item)}>{tr('Повторить', 'Retry')}</button>}</div>
            </article>)}
            {writer && <div className="chat-typing" role="status" aria-label={tr('Персонаж печатает', 'Character is typing')}><i /><i /><i /></div>}
          </div>
        </div>
        <div className="chat-composer-area">
          {hasReturnedDraft && <button type="button" className="text-button" onClick={() => {editReturned(); composerRef.current?.focus();}}>{tr('Открыть сохранённый черновик', 'Open saved draft')}</button>}
          {newMessages && <button className="chat-new-messages" onClick={() => { historyRef.current?.scrollTo({ top: historyRef.current.scrollHeight, behavior: 'smooth' }); nearBottom.current = true; setNewMessages(false); }}>{tr('Новые сообщения ↓', 'New messages ↓')}</button>}
          {!!current.quick?.options.length && current.quick.scene_session_id === chat?.scene_session_id && <div className="chat-quick-replies" aria-label={tr('Быстрые ответы', 'Quick replies')}>{current.quick.options.map((reply, index) => {
            const text = typeof reply === 'string' ? reply : reply.reply_text;
            return <button key={`${current.quick!.turn_no}-${index}`} dir="auto" onClick={() => send(text)}>{text}</button>;
          })}</div>}
          <form className="chat-composer" onSubmit={submit}>
            <label className="chat-composer-label"><span className="chat-sr-only">{tr('Твоё сообщение', 'Your message')}</span><textarea dir="auto" ref={composerRef} value={draft} rows={1} maxLength={4000} placeholder={tr('Напиши что-нибудь…', 'Say something…')} onChange={e => { changeDraft(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(e.target.scrollHeight, 132)}px`; }} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); send(draft); } }} /></label>
            <button className="chat-send" type="submit" disabled={!draft.trim()||current.accessDenied} aria-label={tr('Отправить сообщение', 'Send message')}><OpenArrow className="chat-arrow" direction="up"/></button>
          </form>
          <span className="chat-composer-foot">{tr('Персонажи созданы с помощью ИИ.', 'Characters are created with AI.')}</span>
        </div>
      </>}
    </div>}
    {panelOffers&&<PurchaseFlowSheet variant="profile" title={tr('Подписки','Subscriptions')}
      {...props.purchaseServices} gateway={gateway} request={purchaseRequest?.chatCode===chatCode?purchaseRequest:null}
      onClose={closePanelSubscriptions} onBack={()=>setPurchaseRequest(null)} offers={<div className="popup-offer-list">
      {panelOffers.offers.map(({product,request})=>
        <OfferButton key={product.sku} product={product} variant="popup" onSelect={()=>setPurchaseRequest(request)}/>)}
    </div>}/>}
    {!panelOffers&&commandSheet==='offers'&&chatCode&&<PurchaseFlowSheet title={tr('Подписка и оплата','Subscription and payment')}
      {...props.purchaseServices} gateway={gateway} request={purchaseRequest?.chatCode===chatCode?purchaseRequest:null}
      onClose={closeCommandSheet} onBack={()=>setPurchaseRequest(null)} offers={<>
      {subscriptionStatus&&<p className="account-hint">{subscriptionStatus}</p>}
      {catalogLoading?<p role="status">{tr('Загружаем…','Loading…')}</p>:products.length?<div className="popup-offer-list">{products.map(p=>
        <OfferButton key={p.sku} product={p} variant="popup" actionLabel={p.subscription_action==='upgrade'?tr('Улучшить подписку','Upgrade subscription'):undefined}
          onSelect={()=>setPurchaseRequest({sku:p.sku,chatCode,subscriptionChange:p.subscription_action==='upgrade'?'upgrade':undefined})}/>
      )}</div>:!subscriptionStatus&&<p>{tr('Сейчас нет доступных предложений.','There are no available offers right now.')}</p>}
    </>}/>}
    {!panelOffers&&commandSheet==='language'&&<Sheet title={tr('Язык','Language')} onClose={closeCommandSheet}><div className="account-language">{languages.map(item=><button type="button" key={item.locale} disabled={languageBusy} className={item.locale===language?'selected':''} aria-pressed={item.locale===language} onClick={()=>void changeLanguage(item.locale)}>{item.display_name}{item.locale===language&&<Icon name="check" size={16}/>}</button>)}</div></Sheet>}
    {!panelOffers&&commandSheet==='report'&&<Sheet variant="profile" title={reportTitle} onClose={closeCommandSheet}>
      <div className="chat-report-content">
        <p>{tr('Опиши ситуацию и приложи соответствующие материалы, отправив письмо на нашу почту:','Please describe the situation and include any relevant materials in an email to:')}</p>
        {config.supportEmail&&<a href={`mailto:${config.supportEmail}`}><bdi dir="ltr">{config.supportEmail}</bdi></a>}
      </div>
    </Sheet>}
    <dialog className="chat-dialog" aria-labelledby="reset-scene-title" onClose={()=>commandsButton.current?.focus({preventScroll:true})} ref={resetRef} onCancel={() => setResetOpen(false)} onClick={e => { if (e.target === e.currentTarget) setResetOpen(false); }}>
      <div className="chat-dialog-content"><div className="chat-dialog-title"><h2 id="reset-scene-title">{tr('Новая сцена', 'A new scene')}</h2><button className="chat-icon" onClick={() => setResetOpen(false)} aria-label={tr('Закрыть', 'Close')}>×</button></div><p>{tr('Начни заново с тем же персонажем. Переписка останется в истории.', 'Start again with the same character. Your messages stay in history.')}</p><div className="chat-reset-modes">{(['fast', 'roleplay'] as const).map(mode => <button key={mode} disabled={resetBusy} onClick={() => void resetScene(mode)}>{mode === 'fast' ? tr('Fast','Fast') : tr('Roleplay','Roleplay')}<span>{tr('Начать новую сцену', 'Start a new scene')}</span></button>)}</div><button className="chat-continue" onClick={() => setResetOpen(false)}>{tr('Хочу продолжить текущий диалог', 'Continue this conversation')}</button></div>
    </dialog>
    {lightbox&&presentInViewer&&lightbox.chatCode===chatCode&&<PhotoLightbox photos={lightboxPhotos} selectedId={lightbox.id} source={lightbox.source} onSelect={id=>{const scene=current.gallery.find(row=>row.media_id===id&&row.unlocked)?.scene_session_id??viewerExtras[id]?.scene??null;setLightbox(item=>item?{...item,id,scene}:null);}} onClose={()=>setLightbox(null)}/>}
  </section>;
}



