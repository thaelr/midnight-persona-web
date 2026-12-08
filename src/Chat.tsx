import {useReducedMotion} from 'motion/react';
import {useChatScroll,type ChatScrollPositions} from './lib/useChatScroll';
import {setActivity} from './lib/activity';
import {useConversation, readStorage, writeStorage} from './lib/useConversation';
import type {TurnLimitDetails} from './lib/runtimeContract';
import {queryClient,ServerContext,serverKey,useServerQuery} from './lib/queries';
import {useCopy,useLocalization} from './lib/localization';
import type {Notify} from './lib/notifications';
import {config} from './lib/config';
import {Icon} from './components/Icons';
import {OpenArrow} from './components/ArrowButton';
import {authorizedPhotos} from './lib/photoViewer';
import {PhotoPanelCard} from './PhotoPanelCard';
import type {OpenPanelSubscriptions,PanelSubscription} from './PanelAccess';
import {PhotoLightbox, type PhotoLightboxSource} from './PhotoLightbox';
import {ChatVideo} from './ChatVideo';
import {SystemFeed} from './Community';
import {profileGallery} from './lib/characterPhotos';
import {Sheet} from './components/Sheet';
import {DialogueText} from './components/DialogueText';
import {MediaConfirmationContext} from './components/InlineMediaAction';
import type {PurchaseRequest} from './lib/purchaseAttempt';
import type {Publication} from './lib/gateway';
import { useCallback,useContext,useEffect,useLayoutEffect,useMemo,useRef,useState } from 'react';
import type { FormEvent,ReactNode } from 'react';
import {ApiError,type Gateway} from './lib/gateway';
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
  scrollPositions: ChatScrollPositions;
  takeNewChatOpening:(code:string)=>{code:string;scene:string|null;operationId:string}|undefined;
  onExplore: () => void;
  onLanguage: (locale: string) => Promise<boolean>;
  notify: Notify;
  notification?:ReactNode;
  onVideoStatus: (message: string | null) => void;
  onPurchase: (request:PurchaseRequest) => void;
  onRefreshChats: () => void;
  onCommerce:(chatCode?:string,panel?:PanelSubscription[],trigger?:HTMLElement)=>void;
  directPurchase?:PurchaseRequest|null;
  resumedPosition?: {code:string;id:string;top:number}|null;
  onRegisterFromChat?: (code: string, quota: TurnLimitDetails, scrollTop?:number) => void;
  showOffersAfterRegistration?: string;
  language?: string;
  publications?:Publication[];
  /** API base + authenticated user ID. The parent also keys this component by it. */
  storageScope?: string;
}
const safeImage = (url: string | null | undefined) => { if (!url) return undefined; try { const u = new URL(url, location.origin); return ['https:', 'http:'].includes(u.protocol) ? u.href : undefined; } catch { return undefined; } };
const sceneModeLabels={
  ru:{fast:'Сделать погорячее',roleplay:'Прожить историю'},
  en:{fast:'Turn up the heat',roleplay:'Let the story unfold'},
  ar:{fast:'خلّها أسخن',roleplay:'عش القصة'},
};
const openingOrder={exposition:0,photo:1,greeting:2};
const greetingDelay=1000;
const openingPhotoTimeout=5000;
type Opening={code:string;scene:string;startedAt:number;mediaReleased?:true};
type OpeningVisit={
  code:string|null;
  established:boolean;
  scenes:Set<string>;
  start:ReturnType<ChatViewProps['takeNewChatOpening']>;
};
function ChatTurn({turnKey,at,label,deferActions=false,children}:{
  turnKey:string;at:string;label:string;deferActions?:boolean;children:(target:HTMLDivElement|null|undefined)=>ReactNode;
}){
  const [actionsHost,setActionsHost]=useState<HTMLDivElement|null>(null);
  return <div className="chat-turn" data-chat-turn={turnKey}>
    <time className="chat-turn-time" dateTime={at}>{label}</time>
    <div className="chat-turn-content">
      {children(deferActions?actionsHost:undefined)}
      {deferActions&&<div className="chat-media chat-turn-actions" ref={setActionsHost}/>}
    </div>
  </div>;
}

export function ChatView(props: ChatViewProps) {
  const { gateway, characters, chats, chatCode, onOpenChat, onClose, notify, onVideoStatus, onPurchase, onRefreshChats, language = 'ru', storageScope } = props;
  useEffect(()=>{onVideoStatus(null);return()=>onVideoStatus(null);},[chatCode,onVideoStatus]);
  const tr = useCopy();
  const locale=language.toLowerCase().split(/[-_]/)[0];
  const modeLabels=locale==='ru'?sceneModeLabels.ru:locale==='ar'?sceneModeLabels.ar:sceneModeLabels.en;
  const reportTitle=tr('Пожаловаться на контент','Report content');
  const isSystem = chatCode === 'system';
  const [videoBusy,setVideoBusy]=useState<string|null>(null);
  const [selectedAction,setSelectedAction]=useState<string|null>(null);
  const [opening,setOpening]=useState<Opening|null>(null);
  const [openingFrame,setOpeningFrame]=useState<{code:string;scene:string;mediaId:string;ready:boolean;at:number}|null>(null);
  const openingVisit=useRef<OpeningVisit|null>(null);
  const onOpeningFrame=useCallback((code:string,scene:string,mediaId:string,ready:boolean)=>{
    const at=performance.now();
    setOpeningFrame(frame=>frame?.code===code&&frame.scene===scene&&frame.mediaId===mediaId&&frame.ready===ready
      ?frame:{code,scene,mediaId,ready,at});
  },[]);
  const {takeNewChatOpening}=props;
  const submittedAction=useRef<string|null>(null);
  const mediaIntent=useRef(0);
  useEffect(()=>{
    const cancelIntent=(event:KeyboardEvent)=>{if(event.key==='Escape')mediaIntent.current++;};
    document.addEventListener('keydown',cancelIntent);
    return ()=>document.removeEventListener('keydown',cancelIntent);
  },[]);
  const selectMediaAction=useCallback((key:string)=>{mediaIntent.current++;setSelectedAction(key);},[]);
  const clearMediaAction=useCallback((key?:string)=>{
    setSelectedAction(current=>!key||current===key?null:current);
  },[]);

  const {languages}=useLocalization();
  const [commandSheet,setCommandSheet]=useState<'language'|'report'|null>(null);
  const [languageBusy,setLanguageBusy]=useState(false);
  const lastOpened=useRef<HTMLButtonElement|null>(null);
  const commandsButton=useRef<HTMLButtonElement>(null);
  const closeCommandSheet=()=>{setCommandSheet(null);commandsButton.current?.focus({preventScroll:true});};
  const [commands, setCommands] = useState(false);
  const rights=useServerQuery('entitlements',signal=>gateway.entitlements(signal),{enabled:Boolean(chatCode&&!isSystem)});
  const balance=rights.data?.credit_balance;
  const openPanelSubscriptions:OpenPanelSubscriptions=(offers,trigger)=>{
    if(chatCode)props.onCommerce(chatCode,offers,trigger);
  };
  const [resetOpen, setResetOpen] = useState(false);
  const [lightbox, setLightbox] = useState<{id:string;chatCode:string;scene:string|null;source:PhotoLightboxSource} | null>(null);
  const [viewerExtras,setViewerExtras]=useState<Record<string,{id:string;url:string;createdAt:string;ownerMediaId:string;scene:string|null}>>({});
  const historyRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const requestResetClose=useRef<(()=>void)|null>(null);
  const mediaBusy = useRef(new Set<string>());
  const mediaRequestIds = useRef<Record<string, string>>({});

  const {current, threads, storagePrefix, writer, draft, changeDraft, resetBusy, resetPending, resetScene, markVisibleRead,
    loadHistory, refreshGallery, mediaRequest, wake, transmit, send, continuing, setContinuing, modeNotice, setModeNotice, reconnect,
    hasReturnedDraft, editReturned} =
    useConversation({gateway, chatCode, chats, storageScope, language, notify, onRefreshChats,
      onPrepend:()=>scroll.capturePrepend(),
      isMessageVisible: id=>{
        const history=historyRef.current;
        if(!scroll.nearBottom.current||!history)return false;
        const selector=CSS.escape(id);
        const message=history.querySelector<HTMLElement>(`[data-chat-message="${selector}"],[data-chat-photo-message="${selector}"]`);
        if(!message)return false;
        const caption=message.dataset.chatPhotoMessage===id?null:message.querySelector('p.chat-media-text,.chat-message > p');
        const target=caption??
          message.querySelector('.chat-media-frame,.chat-video')??message;
        const content=target.getBoundingClientRect(),view=history.getBoundingClientRect();
        return content.height>0&&content.bottom>view.top&&content.top<view.top+history.clientHeight;
      },
      onSend:()=>scroll.returnToLatest(false),
      closeReset:()=>requestResetClose.current?.(),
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
    setCommands(false); setCommandSheet(null);requestResetClose.current=null;setResetOpen(false); setLightbox(null);setViewerExtras({});
  }, [chatCode, loadHistory, refreshGallery]);
  useEffect(() => {
    if (!commands) return;
    const dismiss = (e: PointerEvent) => { if (!menuRef.current?.contains(e.target as Node)) setCommands(false); };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { setCommands(false); commandsButton.current?.focus(); } };
    document.addEventListener('pointerdown', dismiss); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', dismiss); document.removeEventListener('keydown', escape); };
  }, [commands]);

  const chat = chats.find(c => c.chat_code === chatCode);
  const readOnly=chat?.archived_by_merge===true;
  const viewScope=useRef<AbortController|null>(null);
  useLayoutEffect(()=>{
    const controller=new AbortController();
    viewScope.current=controller;
    return ()=>controller.abort();
  },[chatCode,storageScope]);
  const recordView=async(kind:'photo'|'video',contentId:string)=>{
    const signal=viewScope.current?.signal;
    if(!chatCode||!signal||signal.aborted)return;
    const viewId=crypto.randomUUID();
    const record=()=>gateway.recordContentView(chatCode,kind,contentId,viewId,signal);
    try{await record();}catch(error){
      if(!signal.aborted && error instanceof ApiError && (error.status===0||error.status>=500))
        await record().catch(()=>{});
    }
  };
  const character = characters.find(c => c.character_i === chat?.character_i);
  // The open conversation reuses the clean shot of the list row, not the API portrait.
  const portraitGallery = character ? profileGallery(character) : [];
  const portrait = safeImage(portraitGallery[1] ?? portraitGallery[0]);
  const scene=current.sceneSessionId;
  const {owner,locale:catalogLocale}=useContext(ServerContext);
  useEffect(()=>{
    if(chatCode&&scene)void queryClient.invalidateQueries({queryKey:serverKey(owner,catalogLocale,'catalog',chatCode),exact:true});
  },[chatCode,scene,owner,catalogLocale]);
  const openedEyes=useMemo(()=>new Set<string>(),[chatCode,scene,storageScope]);
  useLayoutEffect(()=>{mediaIntent.current++;clearMediaAction();},[clearMediaAction,chatCode,scene,storageScope]);

  const inScene=(id:string|null|undefined)=>readOnly || (scene!==null&&id===scene);
  const visibleOutgoing = readOnly||current.accessDenied?[]:current.outgoing.filter(o => inScene(o.scene_session_id)&&!o.matchedMessageId);
  const sceneMessages=current.messages.filter(m=>inScene(m.scene_session_id));
  useLayoutEffect(()=>{
    if(openingVisit.current?.code!==chatCode){
      openingVisit.current={code:chatCode,established:false,scenes:new Set(),
        start:chatCode?takeNewChatOpening(chatCode):undefined};
      setOpening(null);
    }
    const visit=openingVisit.current;
    if(!chatCode||current.accessDenied){
      visit.start=undefined;
      setOpening(null);
      return;
    }
    if(!visit.established&&!current.loaded)return;
    const start=visit.start;
    const status=start?current.operations[start.operationId]?.status:undefined;
    const initialStart=start&&(!start.scene||start.scene===scene)&&status!=='failed'&&status!=='stale';
    if(scene&&!visit.scenes.has(scene)){
      // A confirmed scene change in an open conversation follows the same path for every initiator.
      visit.scenes.add(scene);
      visit.start=undefined;
      setOpening(visit.established||initialStart?{code:chatCode,scene,startedAt:performance.now()}:null);
    }
    visit.established=true;
  },[chatCode,scene,current.loaded,current.accessDenied,current.operations,takeNewChatOpening]);

  const activeOpening=opening?.code===chatCode&&opening.scene===scene&&!current.accessDenied?opening:null;
  const hasGreeting=sceneMessages.some(message=>message.opening_part==='greeting'||
    (message.role==='assistant'&&!message.opening_part&&!message.media_kind));
  const waitingForPhoto=Boolean(activeOpening&&!activeOpening.mediaReleased);
  const waitingForGreeting=Boolean(activeOpening&&(waitingForPhoto||!hasGreeting));
  const openingPhoto=waitingForPhoto?sceneMessages.find(message=>message.opening_part==='photo'):undefined;
  const photoResult=activeOpening&&openingFrame?.code===chatCode&&openingFrame.scene===scene&&
    openingFrame.mediaId===openingPhoto?.media_id&&openingFrame.at>=activeOpening.startedAt?openingFrame:null;
  const missingPhoto=current.loaded&&(!openingPhoto?.media_id||!safeImage(openingPhoto.photo_url))&&
    (Boolean(openingPhoto)||hasGreeting);
  const showTyping=writer&&!waitingForGreeting;
  useLayoutEffect(()=>{
    if(!activeOpening||activeOpening.mediaReleased)return;
    const releaseMedia=()=>setOpening(value=>value===activeOpening?{...activeOpening,mediaReleased:true}:value);
    if(photoResult?.ready===false||missingPhoto){releaseMedia();return;}
    const photoDeadline=activeOpening.startedAt+openingPhotoTimeout;
    const deadline=photoResult?.ready&&photoResult.at<=photoDeadline?photoResult.at+greetingDelay:photoDeadline;
    const timer=window.setTimeout(releaseMedia,Math.max(0,deadline-performance.now()));
    return ()=>window.clearTimeout(timer);
  },[activeOpening,photoResult,missingPhoto]);

  const sceneGallery=current.gallery.filter(m=>inScene(m.scene_session_id));
  const sceneDeliveries=current.videoDeliveries.filter(d=>inScene(d.scene_session_id));
  // The gallery also feeds the lightbox. Group only the conversation cards by their owned panel.
  const galleryEntry=(id:string,scene:string|null|undefined)=>current.gallery.find(m=>m.media_id===id&&m.scene_session_id===scene);
  // A Web offer belongs to its saved reply, even when the event arrives first or its reply is paged out.
  const anchoredPanels=new Map<string,Gallery['media'][number]>();
  for(const entry of sceneGallery){
    if(readOnly||!entry.anchor_message_id||!entry.scene_session_id||!entry.panel_id)continue;
    const key=JSON.stringify([entry.scene_session_id,entry.panel_id]);
    if(!anchoredPanels.has(key)||entry.media_id===entry.panel_media_id)anchoredPanels.set(key,entry);
  }
  const panelsByReply=new Map<string,Gallery['media']>();
  for(const entry of anchoredPanels.values()){
    const key=JSON.stringify([entry.scene_session_id,entry.anchor_message_id]);
    const entries=panelsByReply.get(key)??[];entries.push(entry);panelsByReply.set(key,entries);
  }
  const isPanelChild=(id:string,scene:string|null|undefined)=>{
    if(readOnly)return false;
    const entry=galleryEntry(id,scene);
    return Boolean(entry?.anchor_message_id||(entry?.panel_id&&entry.panel_media_id!==id&&sceneGallery.some(m=>m.media_id===entry.panel_media_id&&m.panel_id===entry.panel_id)));
  };
  const hasPanel=(d:VideoDelivery)=>anchoredPanels.has(JSON.stringify([d.scene_session_id,d.panel_id]))||Boolean(d.panel_id&&d.requested_photo_uuid&&sceneGallery.some(m=>m.media_id===m.panel_media_id&&m.panel_id===d.panel_id&&(!current.nextBefore||!sceneMessages.length||(m.created_at&&m.created_at>=sceneMessages[0].created_at)||sceneMessages.some(row=>row.media_id===m.media_id))));
  const isPanelMessage=(m:Message)=>!readOnly&&m.media_kind==='photo'&&m.media_id&&
    (m.panel_id!==undefined?m.panel_id!==null:m.source==='web'&&isPanelChild(m.media_id,m.scene_session_id));
  const timelineMessages=sceneMessages.filter(m=>m.opening_part||
    (!isPanelMessage(m)&&!(m.media_kind==='video'&&sceneDeliveries.some(d=>d.delivery_id===m.video_delivery_id&&!readOnly&&hasPanel(d)))));
  const timelineMedia=[...new Map([...current.media.filter(m=>inScene(m.sceneId)),...sceneGallery.filter(m=>m.created_at).map(m=>({id:m.media_id,at:m.created_at!,sceneId:m.scene_session_id??null,...(!m.unlocked?{sku:m.sku}:{})}))].map(m=>[m.id,m])).values()].filter(m=>!isPanelChild(m.id,m.sceneId)&&!timelineMessages.some(message=>message.media_kind==='photo'&&message.media_id===m.id));
  const visibleMedia = current.nextBefore && sceneMessages.length ? timelineMedia.filter(m => m.at >= sceneMessages[0].created_at) : timelineMedia;
  const ungroupedVideos=sceneDeliveries.filter(d=>d.status==='delivered'&&d.created_at&&(readOnly||!hasPanel(d))&&!sceneMessages.some(m=>m.video_delivery_id===d.delivery_id)&&(!current.nextBefore||!sceneMessages.length||d.created_at>=sceneMessages[0].created_at));
  const timeline=[...timelineMessages.map(message=>({kind:'message' as const,at:message.created_at,message})),
    ...visibleMedia.map(media=>({kind:'media' as const,at:media.at,media})),
    ...ungroupedVideos.map(delivery=>({kind:'video' as const,at:delivery.created_at!,delivery}))].sort((a,b)=>{
      const rank=(item:typeof a)=>item.kind==='message'&&item.message.opening_part?openingOrder[item.message.opening_part]:3;
      return rank(a)-rank(b)||a.at.localeCompare(b.at);
    });
  const photoReplies=new Map<string,Message>();
  const attachedReplies=new Set<string>();
  for(let index=1;index<timeline.length;index++){
    const previous=timeline[index-1],next=timeline[index];
    if(previous.kind!=='message'||next.kind!=='message')continue;
    const a=previous.message,b=next.message;
    if(a.opening_part||b.opening_part||a.role!=='assistant'||b.role!=='assistant'||!a.scene_session_id||a.scene_session_id!==b.scene_session_id||
      !Number.isInteger(a.turn_no)||a.turn_no!==b.turn_no)continue;
    const [photo,reply]=a.media_kind==='photo'?[a,b]:[b,a];
    if(photo.media_kind!=='photo'||!photo.media_id||photo.text?.trim()||reply.media_kind||!reply.text?.trim())continue;
    if(photoReplies.has(photo.id)||attachedReplies.has(reply.id)||panelsByReply.has(JSON.stringify([reply.scene_session_id,reply.id])))continue;
    photoReplies.set(photo.id,reply);
    attachedReplies.add(reply.id);
  }
  const turns:(typeof timeline)[]=[];
  for(const item of timeline){
    const group=turns.at(-1);
    const previous=group?.at(-1);
    if(item.kind==='message'&&previous?.kind==='message'){
      const a=previous.message,b=item.message;
      const sameOpening=a.opening_part&&b.opening_part&&a.scene_session_id===b.scene_session_id;
      const sameReply=!a.opening_part&&!b.opening_part&&a.role==='assistant'&&b.role==='assistant'&&
        a.scene_session_id&&a.scene_session_id===b.scene_session_id&&Number.isInteger(a.turn_no)&&a.turn_no===b.turn_no;
      if(sameOpening||sameReply){group!.push(item);continue;}
    }
    turns.push([item]);
  }
  const totalItems=timeline.length+visibleOutgoing.length;
  // Navigation and paired source photos may not have an independent gallery row.
  // Their temporary URL is usable only while the original panel is still authorized.
  const supplementalPhotos=Object.values(viewerExtras).filter(extra=>{
    const owned=galleryEntry(extra.id,extra.scene);
    if(owned)return false;
    const panel=galleryEntry(extra.ownerMediaId,extra.scene);
    return panel?panel.unlocked:current.messages.some(m=>!m.panel_id&&m.media_id===extra.ownerMediaId&&m.scene_session_id===extra.scene&&m.photo_url);
  });
  const selectedOpening=lightbox&&sceneMessages.find(message=>message.opening_part==='photo'&&
    message.media_id===lightbox.id&&message.scene_session_id===lightbox.scene&&safeImage(message.photo_url)===lightbox.source.url);
  const photos=authorizedPhotos(sceneMessages,current.gallery);
  if(selectedOpening?.photo_url&&lightbox)photos.push({id:lightbox.id,url:selectedOpening.photo_url,createdAt:selectedOpening.created_at});
  const lightboxPhotos=[...new Map([...supplementalPhotos,...photos].map(photo=>[photo.id,photo])).values()].filter(photo=>safeImage(photo.url)).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id));
  const selectedAccess=lightbox?galleryEntry(lightbox.id,lightbox.scene):undefined;
  const presentInViewer=selectedAccess?.unlocked!==false&&lightboxPhotos.some(photo=>photo.id===lightbox?.id);
  useEffect(()=>{
    if(supplementalPhotos.length!==Object.keys(viewerExtras).length)setViewerExtras(Object.fromEntries(supplementalPhotos.map(photo=>[photo.id,photo])));
  },[current.gallery,current.messages,viewerExtras]);
  useEffect(()=>{if(lightbox&&!presentInViewer)setLightbox(null);},[lightbox,presentInViewer]);
  const turnKey=(first:(typeof timeline)[number])=>first.kind==='message'
    ?first.message.opening_part?`opening-${first.message.scene_session_id??scene}`:`m-${first.message.id}`
    :first.kind==='video'?first.delivery.delivery_id:first.media.id;
  const latestReply=[...turns].reverse().find(group=>group.some(item=>item.kind==='message'&&
    item.message.role==='assistant'&&!item.message.opening_part));
  const openingTurn=sceneMessages.length&&sceneMessages.every(message=>message.opening_part)&&!visibleOutgoing.length
    ?turns.find(group=>group[0].kind==='message'&&group[0].message.opening_part)
    :undefined;
  const reducedMotion=useReducedMotion();
  const resizeComposer=()=>{
    const textarea=composerRef.current;
    if(!textarea)return;
    textarea.style.height='auto';
    textarea.style.height=`${Math.min(textarea.scrollHeight,132)}px`;
  };
  const scroll=useChatScroll({historyRef,positions:props.scrollPositions,chatCode:isSystem?null:chatCode,scene,loaded:current.loaded,
    windowed:current.windowed,loading:current.loading,latestReply:latestReply?turnKey(latestReply[0]):null,
    openingTurn:openingTurn?turnKey(openingTurn[0]):null,reducedMotion:Boolean(reducedMotion),
    resumedPosition:props.resumedPosition,loadLatest:()=>chatCode?loadHistory(chatCode,undefined,true):Promise.resolve(false),
    markVisibleRead,resizeComposer});
  useLayoutEffect(()=>{
    if(!chatCode)lastOpened.current?.focus({preventScroll:true});
  },[chatCode]);
  useLayoutEffect(resizeComposer,[chatCode,draft]);

  function sendWhenReady(text:string){if(!readOnly&&!waitingForGreeting)send(text);}
  function submit(e: FormEvent) { e.preventDefault(); sendWhenReady(draft); }
  function openOffers() {
    if(!chatCode||isSystem)return;
    setCommands(false);
    setCommandSheet(null);
    props.onCommerce(chatCode,undefined,commandsButton.current??undefined);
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
      if ('unlocked' in result && result.unlocked) { if(result.media_id===mediaId&&owner.accept(result))notify(tr('Фотография открыта.', 'Photo unlocked.'),'confirmation'); }
      else if ('purchase_id' in result) notify(tr('Для фотографии уже создана покупка. Проверь её статус в окне оплаты.', 'A purchase has already been created for this photo. Check its payment status.'),'action');
    } catch (error) {
      if(!owner.isCurrent())return;
      const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
      if (['payment_provider_required','provider_required','payment_required','credit_settlement_required','settlement_required','registration_required','insufficient_credits','price_confirmation_required'].includes(code)) onPurchase({sku,chatCode,mediaId,photoPanelScene:scene??undefined});
      else notify(tr('Не удалось открыть фотографию. Попробуй ещё раз.', 'Could not unlock the photo. Try again.'),'error');
    } finally { mediaBusy.current.delete(mediaId); }
  }
  function openPurchase(request:PurchaseRequest) {
    if(!chatCode)return;
    setCommands(false);
    setResetOpen(false);
    onPurchase(request.sku==='credit_topup'?request:{...request,chatCode});
  }
  async function animatePhoto(state:VideoAvailability){
    if(!chatCode||videoBusy||!inScene(state.scene_session_id)||!state.animation_available||!state.video_id)return;
    const owner=mediaRequest(chatCode),mediaId=state.media_id,videoId=state.video_id;setVideoBusy(mediaId);try{
      if(state.direct_available){
        await gateway.requestVideo(chatCode,mediaId,'video:'+videoId,videoId);
        if(owner.isCurrent()){await refreshGallery(chatCode);await loadHistory(chatCode);}
      }
    }catch{if(owner.isCurrent()){await refreshGallery(chatCode);onVideoStatus(null);notify(tr('Не удалось запросить видео. Повтор использует ту же выдачу.','Could not request the video. Retrying uses the same delivery.'),'error');}}finally{setVideoBusy(null);}
  }
  useEffect(()=>{setActivity('chat-pending',writer||resetBusy||!!videoBusy);return()=>setActivity('chat-pending',false);},[writer,resetBusy,videoBusy]);
  const clock = (date: string) => { try { return new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit' }).format(new Date(date)); } catch { return ''; } };

  function photoCard(mediaId:string,access:Gallery['media'][number]|undefined,photo:string|undefined,text:string|undefined,timestamp:string,openingPhoto=false,actionTarget?:HTMLDivElement|null,messageId?:string,photoMessageId?:string){
    if(!chatCode)return null;
    const deliveries=!readOnly&&access?.panel_id?sceneDeliveries.filter(d=>d.panel_id===access.panel_id):[];
    const key=JSON.stringify([chatCode,scene,access?.panel_id??photoMessageId??mediaId,openingPhoto]);
    return <article key={key} className="chat-media" data-chat-message={messageId} data-chat-photo-message={photoMessageId}><PhotoPanelCard gateway={gateway} chatCode={chatCode} readOnly={readOnly} onVideoView={id=>void recordView('video',id)}
      sceneSessionId={scene} mediaId={mediaId} anchor={access?.panel_media_id}
      photoUrl={photo} openingPhoto={openingPhoto} fastScene={chat?.scene_mode==='fast'} onOpeningFrame={openingPhoto&&waitingForPhoto?onOpeningFrame:undefined} text={text} actionTarget={actionTarget} access={access} gallery={current.gallery}
      deliveries={deliveries} storageScope={storagePrefix} videoBusy={videoBusy!==null} onVideoStatus={onVideoStatus}
      onOpen={(id,url,source)=>{
        if(!galleryEntry(id,scene))setViewerExtras(old=>({...old,[id]:{id,url,createdAt:timestamp,ownerMediaId:mediaId,scene}}));
        setLightbox({id,chatCode,scene,source});
      }}
      onUnlock={unlock} onAnimate={state=>void animatePhoto(state)}
      onPurchase={openPurchase} directPurchase={props.directPurchase}
      onOpenSubscriptions={openPanelSubscriptions} onDisclosure={scroll.openDisclosure} onChanged={()=>void refreshGallery(chatCode)}/></article>;
  }
  const backButton=<button type="button" className="chat-icon chat-back" aria-label={tr('Закрыть диалог','Close conversation')} onClick={onClose}><Icon name="back"/></button>;
  const chatBackButton=<button type="button" className="chat-back-button" aria-label={tr('Закрыть диалог','Close conversation')} onClick={onClose}><OpenArrow className="chat-arrow" direction="back"/></button>;
  return <MediaConfirmationContext.Provider value={{
    selected:selectedAction,pending:props.directPurchase?.chatCode===chatCode?submittedAction.current:null,
    openedEyes,revision:mediaIntent,select:selectMediaAction,clear:clearMediaAction,
    submit:(id,action)=>{mediaIntent.current++;submittedAction.current=id;clearMediaAction();action();},
  }}><section className={`chat-shell ${chatCode ? 'chat-has-active' : ''}`} aria-label={tr('Чаты', 'Chats')}
   onClickCapture={event=>{
    if(!(event.target instanceof Element))return;
    const button=event.target.closest('button');
    if(button?.closest('.chat-media-actions,.chat-media-nav,.chat-media-nav-row'))scroll.holdPanel();
    if(event.target.closest('button,a')&&!event.target.closest('[data-media-action]')){
      mediaIntent.current++;
      if(!button?.closest('.chat-media-nav,.chat-media-nav-row'))clearMediaAction();
    }
   }}
   onKeyDown={event=>{
    if(event.key==='Escape'&&selectedAction&&!event.defaultPrevented){clearMediaAction();event.stopPropagation();}
   }}>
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
            <span className="chat-list-text"><strong>{person?.name || tr('Персонаж', 'Character')}{item.archived_by_merge?' · '+tr('Архив','Archive'):''}</strong><span>{last?.media_kind==='video'?tr('Видео','Video'):last?.media_kind==='photo'?tr('Фотография','Photo'):last?.text || tr('Открыть переписку', 'Open conversation')}</span></span>
            <span className="chat-list-meta"><time>{clock(last?.created_at || item.updated_at)}</time>{!!item.unread_count && <span className="chat-unread" aria-label={tr('Непрочитанные сообщения', 'Unread messages')}>{item.unread_count}</span>}</span>
          </button>;
        })}
      </div>
    </div>
    {chatCode&&<div className={isSystem?'chat-main':'chat-main chat-main-dialogue'}>
      {isSystem?<><header className="chat-header">{backButton}<div className="chat-title"><strong>Midnight Persona</strong><span>{tr('Новости и публикации','News and publications')}</span></div></header><div className="chat-notification-anchor">{props.notification}</div><SystemFeed gateway={gateway} initialPosts={props.publications??[]}/></>:<>
        <header className="chat-header chat-header-dialogue">
          {chatBackButton}
          <span className="chat-avatar chat-avatar-small">{portrait ? <img src={portrait} alt="" /> : character?.name.slice(0, 1)}</span>
          <div className="chat-title"><strong>{character?.name || tr('Переписка', 'Conversation')}</strong>{readOnly?<span>{tr('Архив','Archive')}</span>:(showTyping || chat?.scene_mode === 'fast' || chat?.scene_mode === 'roleplay') && <span>{showTyping ? tr('Печатает…', 'Typing…') : modeLabels[chat?.scene_mode==='fast'?'fast':'roleplay']}</span>}</div>
          {balance!=null&&<button type="button" className="chat-credit-balance" aria-label={tr('Пополнить кредиты','Top up credits')}
            onClick={()=>openPurchase({sku:'credit_topup'})}><bdi>{new Intl.NumberFormat(language).format(balance)} CRD +</bdi></button>}
          <div className="chat-command-anchor" ref={menuRef}>
            {commands && <div id="chat-actions" className="chat-command-menu" role="group" aria-label={tr('Действия', 'Actions')}>
              {!readOnly&&<button type="button" onClick={()=>{setCommands(false);setResetOpen(true);}}>{tr('Новая сцена','New scene')}</button>}
              {!readOnly&&<button type="button" onClick={()=>void openOffers()}>{tr('Доступ и кредиты','Access & Credits')}</button>}
              <button type="button" onClick={()=>{setCommands(false);setCommandSheet('language');}}>{tr('Язык','Language')}</button>
              <button type="button" onClick={()=>{setCommands(false);setCommandSheet('report');}}>{reportTitle}</button>
            </div>}
            <button type="button" ref={commandsButton} className="chat-command-button" aria-controls={commands?'chat-actions':undefined} aria-expanded={commands} aria-label={tr('Открыть меню команд', 'Open actions menu')} onClick={()=>setCommands(open=>!open)}><Icon name="more"/></button>
          </div>
        </header>
        <div className="chat-notification-anchor">{props.notification}</div>
        {modeNotice&&<div className="chat-connection" role="status">{modeNotice==='fast'?tr('Выбран режим «Погорячее»','The “Hotter” mode is selected'):tr('Выбран режим «История»','The “Story” mode is selected')}<button onClick={()=>setModeNotice(null)}>{tr('Закрыть','Close')}</button></div>}{current.error && <div className="chat-connection" role="status">{current.error}<button onClick={() => reconnect()}>{tr('Повторить', 'Retry')}</button></div>}
        {continuing&&<div className="chat-connection" role="status">{tr('Продолжаем вашу историю из Telegram.','Continuing your story from Telegram.')}<button onClick={()=>setContinuing(false)}>{tr('Закрыть','Close')}</button></div>}
        <div className="chat-history" ref={historyRef} role="log" aria-label={tr('История сообщений', 'Message history')} aria-live="polite" aria-relevant="additions text" tabIndex={0}
          onScroll={scroll.onScroll} onWheel={event=>{if(event.deltaY&&!event.ctrlKey)scroll.userScroll();}}
          onTouchMove={event=>{if(event.touches.length===1)scroll.userScroll();}}
          onPointerDown={event=>{
            const history=event.currentTarget;
            if(event.target===history&&event.clientX>=history.getBoundingClientRect().right-
              (history.offsetWidth-history.clientWidth)/2)scroll.userScroll();
          }} onKeyDown={event=>{
            if(!event.defaultPrevented&&['ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' '].includes(event.key)&&
              !(event.target instanceof Element&&event.target.closest(event.key===' '
                ?'input,textarea,select,[contenteditable],button,a':'input,textarea,select,[contenteditable]')))scroll.userScroll();
          }}>
          <div className="chat-history-inner" ref={scroll.innerRef}>
            {current.nextBefore && <button className="chat-history-more" disabled={current.loading} onClick={() => {
              scroll.holdPanel();void loadHistory(chatCode,current.nextBefore||undefined);
            }}>{current.loading ? tr('Загружаем…', 'Loading…') : tr('Ранние сообщения ↑', 'Earlier messages ↑')}</button>}
            {!current.loaded && current.loading && <div className="chat-loading" role="status">{tr('Возвращаем вашу историю…', 'Loading your story…')}</div>}
            {current.loaded && !totalItems && <div className="chat-conversation-start"><span>✳</span><p>{tr('Ваша история начинается здесь.', 'Your story begins here.')}</p></div>}
            {turns.map(group=>{
              const first=group[0];
              const visible=group.filter(item=>item.kind!=='message'||!attachedReplies.has(item.message.id));
              const message=first.kind==='message'?first.message:undefined;
              const key=turnKey(first);
              const deferActions=visible.length>1||Boolean(message&&
                (panelsByReply.get(JSON.stringify([message.scene_session_id,message.id]))?.length??0)>1);
              return <ChatTurn key={key} turnKey={key} at={first.at} label={clock(first.at)} deferActions={deferActions}>
                {actionTarget=>visible.map(item=>{
                  if(waitingForGreeting&&item.kind==='message'&&item.message.opening_part==='greeting')return null;
                  if(item.kind==='video')return <article key={item.delivery.delivery_id} className="chat-media"><ChatVideo gateway={gateway} deliveryId={item.delivery.delivery_id} onView={id=>void recordView('video',id)}/></article>;
                  if(item.kind==='message'&&item.message.media_kind==='video'&&item.message.video_delivery_id)return <article key={item.message.id} className="chat-media" data-chat-message={item.message.id}>
                    <ChatVideo gateway={gateway} deliveryId={item.message.video_delivery_id} onView={id=>void recordView('video',id)}/>
                    {item.message.text?.trim()&&<p className="chat-media-text" dir="auto"><DialogueText text={item.message.text}/></p>}
                  </article>;
                  if(item.kind==='message'&&!item.message.opening_part&&!item.message.media_kind&&item.message.role==='assistant'){
                    const row=item.message,panels=panelsByReply.get(JSON.stringify([row.scene_session_id,row.id]));
                    if(panels)return panels.map((entry,index)=>photoCard(entry.media_id,entry,entry.unlocked?safeImage(entry.photo_url):undefined,index===0?row.text:undefined,row.created_at,false,actionTarget,index===0?row.id:undefined));
                  }
                  if(item.kind==='message'&&!item.message.media_kind)return <article key={`m-${item.message.id}`} className={`chat-message chat-message-${item.message.role}`} data-chat-message={item.message.id}>
                    <p className={item.message.opening_part==='exposition'?'chat-exposition':undefined} dir="auto"><DialogueText text={item.message.text}/></p>
                  </article>;
                  const mediaId=item.kind==='message'?item.message.media_id!:item.media.id;
                  const entry=galleryEntry(mediaId,item.kind==='message'?item.message.scene_session_id:item.media.sceneId);
                  const opening=item.kind==='message'&&item.message.opening_part==='photo';
                  const independent=item.kind==='message'&&(opening||item.message.panel_id===null||item.message.source==='telegram');
                  const access=independent&&entry?.panel_id?undefined:entry;
                  const photo=opening?safeImage(item.message.photo_url):access?.unlocked?safeImage(access.photo_url):item.kind==='message'?safeImage(item.message.photo_url):undefined;
                  const reply=item.kind==='message'?photoReplies.get(item.message.id):undefined;
                  return photoCard(mediaId,access,photo,reply?.text??(item.kind==='message'?item.message.text:undefined),reply?.created_at??item.at,opening,actionTarget,reply?.id,item.kind==='message'?item.message.id:undefined);
                })}
              </ChatTurn>;
            })}
            {visibleOutgoing.map(item=><ChatTurn key={item.id} turnKey={item.id} at={item.createdAt} label={clock(item.createdAt)}>
              {()=> <article className="chat-message chat-message-user chat-outgoing">
                <p dir="auto"><DialogueText text={item.text}/></p>
                <div className="chat-send-state"><span>{item.status === 'failed' ? tr('Отправка не подтверждена', 'Delivery unconfirmed') : item.status === 'sending' ? tr('Отправляем…', 'Sending…') : tr('Доставляется', 'Delivering')}</span>{item.status === 'failed' && !resetPending && <button onClick={() => void transmit(chatCode, item)}>{tr('Повторить', 'Retry')}</button>}</div>
              </article>}
            </ChatTurn>)}
            {showTyping && <div className="chat-typing" role="status" aria-label={tr('Персонаж печатает', 'Character is typing')}><i /><i /><i /></div>}
          </div>
        </div>
        <div className="chat-composer-area">
          {!readOnly && hasReturnedDraft && <button type="button" className="text-button" onClick={() => {editReturned(); composerRef.current?.focus();}}>{tr('Открыть сохранённый черновик', 'Open saved draft')}</button>}
          {scroll.showArrow&&<button type="button" className="chat-back-button chat-return-latest" disabled={current.windowed&&current.loading}
            aria-label={tr('К последним сообщениям','Back to latest messages')} onClick={()=>scroll.returnToLatest()}>
            <OpenArrow className="chat-arrow" direction="down"/>
          </button>}
          {!readOnly&&!waitingForGreeting&&current.loaded&&!!current.quick?.options.length && inScene(current.quick.scene_session_id) && <div className="chat-quick-replies" aria-label={tr('Быстрые ответы', 'Quick replies')}>{current.quick.options.map((reply, index) => {
            const text = typeof reply === 'string' ? reply : reply.reply_text;
            return <button key={`${current.quick!.turn_no}-${index}`} dir="auto" disabled={resetPending} onClick={() => sendWhenReady(text)}><DialogueText text={text}/></button>;
          })}</div>}
          {readOnly?<p className="chat-composer-foot">{tr('Этот диалог доступен для чтения.','This conversation is read-only.')}</p>:<form className="chat-composer" onSubmit={submit}>
            <label className="chat-composer-label"><span className="chat-sr-only">{tr('Твоё сообщение', 'Your message')}</span><textarea dir="auto" ref={composerRef} value={draft} rows={1} maxLength={4000} placeholder={tr('Напиши что-нибудь…', 'Say something…')} onChange={e=>changeDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); sendWhenReady(draft); } }} /></label>
            <button className="chat-send" type="submit" disabled={waitingForGreeting||!draft.trim()||current.accessDenied||resetPending||!current.loaded||!scene} aria-label={tr('Отправить сообщение', 'Send message')}><OpenArrow className="chat-arrow" direction="up"/></button>
          </form>}
          <span className="chat-composer-foot">{tr('Персонажи созданы с помощью ИИ.', 'Characters are created with AI.')}</span>
        </div>
      </>}
    </div>}
    {commandSheet==='language'&&<Sheet title={tr('Язык','Language')} onClose={closeCommandSheet}><div className="command-list">{languages.map(item=><button type="button" key={item.locale} disabled={languageBusy} className="command-row" aria-pressed={item.locale===language} onClick={()=>void changeLanguage(item.locale)}>{item.display_name}{item.locale===language&&<Icon name="check" size={18}/>}</button>)}</div></Sheet>}
    {commandSheet==='report'&&<Sheet title={reportTitle} onClose={closeCommandSheet}>
      <div className="chat-report-content">
        <p className="modal-copy">{tr('Опиши ситуацию и приложи соответствующие материалы, отправив письмо на нашу почту:','Please describe the situation and include any relevant materials in an email to:')}</p>
        {config.supportEmail&&<a className="modal-label" href={`mailto:${config.supportEmail}`}><bdi dir="ltr">{config.supportEmail}</bdi></a>}
      </div>
    </Sheet>}
    {resetOpen&&<Sheet title={tr('Новая сцена','A new scene')} onClose={()=>{
      requestResetClose.current=null;setResetOpen(false);commandsButton.current?.focus({preventScroll:true});
    }}>{requestClose=><div className="modal-stack">
      <p className="modal-copy">{tr('Начни заново с той же девушкой. История текущего чата будет удалена','Start again with the same girl. Your current chat history will be deleted')}</p>
      <div className="command-list">{(['fast','roleplay'] as const).map(mode=>
       <button key={mode} className="command-row" type="button" disabled={resetBusy} onClick={()=>{
        requestResetClose.current=requestClose;void resetScene(mode);
       }}>{modeLabels[mode]}</button>)}</div>
      <button className="account-primary" type="button" onClick={()=>requestClose()}>{tr('Хочу продолжить текущий диалог','Continue this conversation')}</button>
    </div>}</Sheet>}
    {lightbox&&presentInViewer&&lightbox.chatCode===chatCode&&<PhotoLightbox photos={lightboxPhotos} selectedId={lightbox.id} source={lightbox.source} onView={id=>void recordView('photo',id)} onSelect={id=>{const scene=current.gallery.find(row=>row.media_id===id&&row.unlocked)?.scene_session_id??viewerExtras[id]?.scene??null;setLightbox(item=>item?{...item,id,scene}:null);}} onClose={()=>setLightbox(null)}/>}
  </section></MediaConfirmationContext.Provider>;
}



