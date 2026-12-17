import {hasStoredChatDrafts,setActivity} from './lib/activity';
import {QueryClientProvider,useQuery,useInfiniteQuery} from '@tanstack/react-query';
import {queryClient,serverKey,ServerContext} from './lib/queries';
import {ErrorBoundary} from './components/ErrorBoundary';
import {errorText,useAccountSession} from './lib/useAccountSession';
import {useChatTransition} from './lib/useChatTransition';
import type {ChatScrollPositions} from './lib/useChatScroll';
import {usePurchaseRecovery} from './lib/usePurchaseRecovery';
import {legalDocumentsReady} from './legal/content';
import {lazy,Suspense,useMemo,type ReactNode} from 'react';
import {TelegramLink,VotingSheet} from './Community';
import {AuthFlow,useAuthErrorText} from './components/AuthFlow';
import {AccountMergeNotice} from './components/AccountMergeNotice';
import {useAuthContinuity} from './lib/useAuthContinuity';
import type {TurnLimitDetails} from './lib/runtimeContract';
import {WelcomeScreen,type WelcomeContinuation} from './WelcomeScreen';
import {LocalizationProvider,setDocumentLanguage,useCopy,useLocalization} from './lib/localization';
import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {reducedTransition,shortTransition} from './lib/motion';
import type {NotificationKind,Notify} from './lib/notifications';
import {AnimatePresence,LayoutGroup,MotionConfig,motion,type Transition} from 'motion/react';
import {config,safeUrl} from './lib/config';
import type {PurchaseRequest} from './lib/purchaseAttempt';
import {getToken} from './lib/auth';
import {createGateway,type Gateway} from './lib/gateway';
import type {Catalog,WebCharacter,WebChat} from './lib/types';
import {Icon} from './components/Icons';
import {Sheet} from './components/Sheet';
import {SupportWidget} from './components/SupportWidget';
import {BrandHeader} from './components/BrandHeader';
import {CommerceHub} from './components/CommerceHub';
import {DirectPurchase} from './components/DirectPurchase';
import type {PanelSubscription} from './PanelAccess';
import {Background} from './components/Background';
import {Characters} from './Characters';
let preloadedChatView:typeof import('./Chat').ChatView|undefined;
const loadChatView=()=>import('./Chat').then(({ChatView})=>{
 preloadedChatView=ChatView;
 return {default:ChatView};
});
const LazyChatView=lazy(loadChatView);
const preloadChat=()=>{void loadChatView().catch(()=>{});};
const ProfileView=lazy(()=>import('./Account').then(m=>({default:m.ProfileView})));
const PurchaseSheet=lazy(()=>import('./components/PurchaseFlowSheet').then(m=>({default:m.PurchaseFlowSheet})));
const gateway:Gateway=createGateway(getToken);
export function App(){return <QueryClientProvider client={queryClient}><LocalizationProvider gateway={gateway}><AppContent/></LocalizationProvider></QueryClientProvider>;}
const notificationDuration={confirmation:3000,info:5000,error:6000} as const;
type Notification={id:number;message:string;kind:NotificationKind;expiresAt?:number};

function NotificationMessage({message,id,needsAction,reduceMotion,onShown,onDismiss,dismissLabel}:{
 message:string;id?:number;needsAction:boolean;reduceMotion:boolean;
 onShown:(id:number)=>void;onDismiss:(id:number)=>void;dismissLabel:string;
}){
 useEffect(()=>{if(id!==undefined)onShown(id);},[id,onShown]);
 return <motion.div className="notification-dialog" role="status" aria-atomic="true"
  initial={{opacity:0}} animate={{opacity:1,transition:reduceMotion?reducedTransition:{duration:.18}}}
  exit={{opacity:0,transition:reduceMotion?reducedTransition:{duration:.3}}}>
  <Icon name="spark" size={12}/>
  <p dir="auto">{message}</p>
  {needsAction&&id!==undefined&&<button type="button" className="icon-button" aria-label={dismissLabel} onClick={()=>onDismiss(id)}><Icon name="close"/></button>}
 </motion.div>;
}

function AppContent(){
 const t=useCopy();const {language,setLanguage,languages}=useLocalization();
 const [supportOpen,setSupportOpen]=useState(false);
 const openSupport=config.supportWidgetOrigin?()=>setSupportOpen(true):undefined;
 const [preview,setPreview]=useState(new URLSearchParams(location.search).get('preview')==='1');const [sheet,setSheet]=useState<'vote'|'support'|null>(null),[purchase,setPurchase]=useState<PurchaseRequest|null>(null),[notification,setNotification]=useState<Notification|null>(null),[videoStatus,setVideoStatus]=useState<string|null>(null),[otherDialog,setOtherDialog]=useState(false);
 const [commerce,setCommerce]=useState<{view:'access'|'subscriptions';chatCode?:string;panel?:PanelSubscription[]}|null>(null);
 const [directPurchase,setDirectPurchase]=useState<PurchaseRequest|null>(null);
 const directRef=useRef<PurchaseRequest|null>(null);
 const commerceTrigger=useRef<HTMLElement|null>(null);
 const [resumedPosition,setResumedPosition]=useState<{code:string;id:string;top:number}|null>(null);
 const [registrationQuota,setRegistrationQuota]=useState<TurnLimitDetails>();
 const [postRegistrationOffer,setPostRegistrationOffer]=useState<{code:string;id:string}|null>(null);
 const startKey=useRef<Record<number,string>>({});
 const cancelChatOpening=useRef<(()=>void)|null>(null);
 const chatPositions:ChatScrollPositions=useRef({});
 const newChatOpening=useRef<{code:string;scene:string|null;operationId:string}|null>(null);
 const takeNewChatOpening=useCallback((code:string)=>{
   const pending=newChatOpening.current;
   if(pending?.code!==code)return;
   newChatOpening.current=null;
   return pending;
 },[]);
 useEffect(()=>{
   const discardOtherRoute=()=>{
     const pending=newChatOpening.current;
     if(pending&&location.hash!==`#chats/${pending.code}`)newChatOpening.current=null;
   };
   window.addEventListener('hashchange',discardOtherRoute);
   return ()=>window.removeEventListener('hashchange',discardOtherRoute);
 },[]);
 const resetPrivateUI=useCallback(()=>{
   cancelChatOpening.current?.();cancelChatOpening.current=null;
   chatPositions.current={};newChatOpening.current=null;
   setPurchase(null);setCommerce(null);setDirectPurchase(null);directRef.current=null;setNotification(null);setVideoStatus(null);setSheet(null);setRegistrationQuota(undefined);setPostRegistrationOffer(null);setResumedPosition(null);startKey.current={};
 },[]);
 const notificationSequence=useRef(0);
 const notify:Notify=useCallback((message,kind='info')=>{
   const id=++notificationSequence.current;
   setNotification(current=>{
     if(current?.kind==='action'&&kind!=='action')return current;
     if(current?.message===message&&current.kind===kind)return current;
     return {id,message,kind};
   });
 },[]);
 const markNotificationShown=useCallback((id:number)=>{
   const now=Date.now();
   setNotification(current=>current?.id===id&&current.kind!=='action'&&current.expiresAt===undefined
     ?{...current,expiresAt:now+notificationDuration[current.kind]}:current);
 },[]);
 const dismissNotification=useCallback((id:number)=>setNotification(current=>current?.id===id?null:current),[]);
 useEffect(()=>{
   if(!notification?.expiresAt)return;
   const timer=window.setTimeout(()=>dismissNotification(notification.id),notification.expiresAt-Date.now());
   return ()=>window.clearTimeout(timer);
 },[notification,dismissNotification]);
 const account=useAccountSession(gateway,resetPrivateUI,notify);
 const {signedIn,profile,ready,profileReady,owner,isCurrentAccount,updateCurrentProfile,refreshProfile,
   booting,welcome,logout,chooseLanguage,restartBootstrap}=account;
 const {route,nav,resumeRoute,beginChatOpening,transitioning,waitingForChat,reduceMotion,revealWorld}=useChatTransition(ready,preloadChat);
 // Use the preloaded component at the swap without suspending on an already finished import.
 // Keep the component identity for the whole visit, including direct opens that need lazy loading.
 const inChats=route.section==='chats';
 const ChatView=useMemo(()=>inChats?(preloadedChatView??LazyChatView):LazyChatView,[inChats]);
 useEffect(()=>{const check=()=>{const dirty=hasStoredChatDrafts(config.apiBaseUrl+':'+owner);setActivity('stored-drafts',dirty);};check();window.addEventListener('mp-drafts-changed',check);return()=>{window.removeEventListener('mp-drafts-changed',check);setActivity('stored-drafts',false);};},[owner]);
 const refreshChats=useCallback(()=>{void queryClient.invalidateQueries({queryKey:serverKey(owner,language,'chats')});},[owner,language]);
 const load=useCallback(async()=>{await Promise.allSettled(['characters','chats','entitlements','catalog'].map(name=>queryClient.invalidateQueries({queryKey:serverKey(owner,language,name).slice(0,5)})));},[owner,language]);
 const flow=useAuthContinuity(gateway,account,resumeRoute,(i,p,previousEmail)=>{
   if(i.manageEmail){
     notify(previousEmail?t('Email изменён','Email changed'):t('Email добавлен','Email added'),'confirmation');
     return;
   }
   void load();
   if(i.purchase && i.owner===p.user_id){setPurchase(i.purchase);return;}
   if(i.chat&&i.scrollTop!==undefined&&i.method!=='email')setResumedPosition({code:i.chat,id:i.id,top:i.scrollTop});
   const q=p.message_quota;
   if(i.chat&&q&&!q.registration_available&&q.used>=q.limit)setPostRegistrationOffer({code:i.chat,id:i.id});
 });
 const characterQuery=useQuery({queryKey:serverKey(owner,language,'characters'),queryFn:({signal})=>gateway.characters(signal),enabled:ready&&!flow.blocked,staleTime:60_000});
 const chatQuery=useQuery({queryKey:serverKey(owner,language,'chats'),queryFn:({signal})=>gateway.chats(signal),enabled:ready&&!flow.blocked,staleTime:15_000,refetchInterval:20_000,refetchIntervalInBackground:false});
 const publicationQuery=useInfiniteQuery({queryKey:serverKey(owner,language,'publications'),queryFn:({signal,pageParam})=>gateway.publications(pageParam,signal),initialPageParam:undefined as string|undefined,getNextPageParam:p=>p.next_before??undefined,maxPages:20,enabled:ready&&!flow.blocked,staleTime:60_000,refetchInterval:60_000});
 useEffect(()=>{if(postRegistrationOffer&&postRegistrationOffer.code!==route.chat)setPostRegistrationOffer(null);},[route.chat,postRegistrationOffer]);
 useEffect(()=>{if(resumedPosition&&resumedPosition.code!==route.chat)setResumedPosition(null);},[resumedPosition,route.chat]);
 const registerFromChat=(code:string,quota:TurnLimitDetails,scrollTop?:number)=>{
   if(!isCurrentAccount()||code!==route.chat||!quota.registration_available)return;
   setPostRegistrationOffer(null);setRegistrationQuota(quota);setResumedPosition(null);flow.registerFromChat(code,scrollTop);
 };
 const authProblem=useAuthErrorText(flow.error);
 const authMethods={google:account.googleConfigured,telegram:Boolean(config.telegramAuthProvider),email:welcome.emailAvailable};
 const commerceAuth=Boolean(flow.intent?.purchase)&&!flow.blocked;
 const authPanel=flow.intent&&!commerceAuth&&<AuthFlow key={flow.intent.id} flow={flow} profile={profile} methods={authMethods} quota={registrationQuota} bootstrapFailed={Boolean(account.bootstrapError)&&signedIn&&!profileReady&&!booting} retryBootstrap={restartBootstrap}/>;
 const characters=ready?characterQuery.data?.characters??[]:[],chats=ready?chatQuery.data?.chats??[]:[],publications=ready?publicationQuery.data?.pages.flatMap(p=>p.posts)??[]:[];
 const loading=characterQuery.isLoading,dataError=characterQuery.isError?errorText(characterQuery.error,t):null;
 useLayoutEffect(()=>{setDocumentLanguage(language);},[language]);
 useEffect(()=>{const update=()=>setOtherDialog(Boolean(document.querySelector('[role="dialog"],dialog[open]')));update();const observer=new MutationObserver(update);observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['open']});return()=>observer.disconnect();},[]);
 useEffect(()=>{const viewport=window.visualViewport;if(!viewport)return;const update=()=>document.documentElement.style.setProperty('--viewport-height',`${viewport.height}px`);update();viewport.addEventListener('resize',update);return()=>viewport.removeEventListener('resize',update);},[]);
 const wakeConversation=useRef<(()=>void)|null>(null);
 const refreshPurchase=()=>{wakeConversation.current?.();void load();void refreshProfile();};
 const recoveryCurrent=useCallback(()=>!flow.blocked&&isCurrentAccount(),[flow.blocked,isCurrentAccount]);
 const wakeRecovery=usePurchaseRecovery(gateway,owner,recoveryCurrent,notify,refreshPurchase);
 const purchaseServices={registered:profile?.registered===true,isCurrent:isCurrentAccount,wakeRecovery,notify,onComplete:refreshPurchase,language,
   isPhotoPanelCurrent:(request:PurchaseRequest)=>Boolean(request.photoPanelScene&&request.chatCode&&
     route.chat===request.chatCode&&location.hash==='#chats/'+request.chatCode&&chats.some(row=>row.chat_code===request.chatCode&&row.scene_session_id===request.photoPanelScene)),
   onRegister:(request:PurchaseRequest)=>{if(isCurrentAccount())flow.registerForPurchase(request);},
   onResume:(request:PurchaseRequest)=>{
     if(!isCurrentAccount())return;
     if(request.chatCode&&request.chatCode!==route.chat){
       notify(t('Предложение изменилось. Открой его снова в диалоге.','This offer has changed. Reopen it in the chat.'));return;
     }
     setPurchase(request);
   }};
 const openedFromAccessRoute=useRef(false);
 useEffect(()=>{
   if(!ready||flow.blocked)return;
   if(route.access){openedFromAccessRoute.current=true;setCommerce(previous=>previous??{view:'access'});}
   else if(openedFromAccessRoute.current){
     openedFromAccessRoute.current=false;setCommerce(null);setPurchase(null);
   }
 },[route.access,ready,flow.blocked,owner]);
 const closeCommerce=()=>{
   if(route.access)nav('profile');
   setPurchase(null);setCommerce(null);
   const trigger=commerceTrigger.current;commerceTrigger.current=null;
   if(trigger?.isConnected)trigger.focus({preventScroll:true});
 };
 const openCommerce=(chatCode?:string,panel?:PanelSubscription[],trigger?:HTMLElement)=>{
   commerceTrigger.current=trigger??null;
   setPurchase(null);
   setCommerce({view:panel?'subscriptions':'access',chatCode,panel});
 };
 const openPurchase=(request:PurchaseRequest,inline=true)=>{
   if(!isCurrentAccount())return;
   if(inline&&(request.redeem||request.shownCreditPrice)){
     if(!request.redeem&&profile?.registered!==true){
       setPurchase(request);purchaseServices.onRegister(request);return;
     }
     if(directRef.current)return;
     directRef.current=request;setDirectPurchase(request);return;
   }
   setPurchase(request);
 };
 const finishDirect=(fallback=false,message?:string)=>{
   const request=directRef.current;directRef.current=null;setDirectPurchase(null);
   if(!fallback)refreshPurchase();
   if(fallback&&request&&isCurrentAccount()&&(!request.chatCode||route.chat===request.chatCode)){
     if(message)notify(message,'error');
     setPurchase(request);
   }
 };
 const goBack=commerceAuth?()=>{if(flow.intent?.phase==='email')flow.backToMethods();else flow.cancel();}:
   purchase?.returnTo?()=>setPurchase(purchase.returnTo!):purchase&&commerce?()=>setPurchase(null):
   commerce?.view==='subscriptions'&&!commerce.panel?()=>setCommerce({...commerce,view:'access'}):undefined;
 const activePurchase=purchase??flow.intent?.purchase??null;
 const purchaseCatalog=activePurchase
   ?queryClient.getQueryData<Catalog>(serverKey(owner,language,'catalog',activePurchase.chatCode??'account')):undefined;
 const commerceAuthScreen=commerceAuth&&flow.intent?<AuthFlow key={flow.intent.id} flow={flow} profile={profile}
   methods={authMethods} quota={profile?.message_quota} purchase={{reward:purchaseCatalog?.credit_topup?.registration_reward}}
   bootstrapFailed={Boolean(account.bootstrapError)&&signedIn&&!profileReady&&!booting} retryBootstrap={restartBootstrap}/>:null;
 const start=async(c:WebCharacter,mode:'fast'|'roleplay')=>{
   if(c.chat_code){nav(`chats/${c.chat_code}`);return;}
   const opening=beginChatOpening(isCurrentAccount);
   if(!opening)return;
   cancelChatOpening.current=opening.cancel;
   try{
     const id=startKey.current[c.character_i]??=crypto.randomUUID();
     const {chat,operation}=await gateway.createChat({character_i:c.character_i,scene_mode:mode,client_message_id:id});
     if(!isCurrentAccount())return;
     if(startKey.current[c.character_i]===id)delete startKey.current[c.character_i];
     const chatsKey=serverKey(owner,language,'chats');
     const charactersKey=serverKey(owner,language,'characters');
     await Promise.all([queryClient.cancelQueries({queryKey:chatsKey}),queryClient.cancelQueries({queryKey:charactersKey})]);
     if(!isCurrentAccount())return;
     let activeChat=chat;
     queryClient.setQueryData<{chats:WebChat[]}>(chatsKey,current=>{
       const rows=current?.chats??[];
       const existing=rows.find(row=>row.chat_code===chat.chat_code);
       if(!existing)return {...current,chats:[chat,...rows]};
       if(Date.parse(existing.updated_at)>=Date.parse(chat.updated_at)){
         activeChat=existing;
         return current;
       }
       return {...current,chats:rows.map(row=>row===existing?{...row,...chat}:row)};
     });
     queryClient.setQueryData<{characters:WebCharacter[]}>(charactersKey,current=>current&&({
       ...current,characters:current.characters.map(row=>row.character_i===c.character_i&&!row.chat_code
         ?{...row,chat_code:chat.chat_code}:row),
     }));
     if(operation){
       const key=`mp.chat.${encodeURIComponent(config.apiBaseUrl+':'+owner)}.operations.${chat.chat_code}`;
       try{const known=JSON.parse(sessionStorage.getItem(key)??'{}');known[operation.operation_id]={status:operation.status,action:operation.action};sessionStorage.setItem(key,JSON.stringify(known));}catch{ /* The new chat still performs its first events read on mount. */ }
     }
     if(opening.isCurrent()){
       if(activeChat.scene_session_id===chat.scene_session_id&&operation?.action==='scene_start'&&operation.client_message_id===id&&!['failed','stale'].includes(operation.status)){
         newChatOpening.current={code:chat.chat_code,scene:chat.scene_session_id,operationId:operation.operation_id};
       }
       opening.confirm(chat.chat_code);
     }
     void load();
   }catch(error){
     if(!opening.isCurrent())return;
     opening.cancel();
     notify(errorText(error,t),'error');
   }
 };
 const full=Boolean((route.character&&characters.some(c=>c?.character_i===route.character))||route.chat);const legalReady=legalDocumentsReady(language);
 const status=!profileReady&&!welcome.entering?(booting?<div className="entry-loading" role="status"><div className="loading-mark"/>{t("Возвращаемся к твоей истории…","Getting back to your story…")}</div>:signedIn?<div className="welcome-recovery"><h2>{t("Восстанавливаем доступ","Restoring access")}</h2><p>{t("Сессия сохранена. Попробуй снова через некоторое время.","Your session is saved. Try again shortly.")}</p><button className="button secondary" onClick={restartBootstrap}>{t("Повторить","Retry")}</button><button className="text-button" onClick={()=>void logout()}>{t("Выйти","Sign out")}</button></div>:null):null;
 const welcomeEnter:Transition=reduceMotion?{duration:0}:{duration:.16,ease:[.22,1,.36,1]};const catalogEnter:Transition=reduceMotion?{duration:0}:{duration:.16,ease:[.22,1,.36,1]};const welcomeExit:Transition=reduceMotion?{duration:0}:{duration:.1,ease:[.22,1,.36,1]};
 const completingConsent=flow.intent?.operation==='handoff'&&flow.intent.phase==='consent';
 const entered=ready||(preview&&!completingConsent);
 const renderWelcome=(entryStatus:ReactNode,continuation?:WelcomeContinuation)=>
   <WelcomeScreen {...welcome} step={completingConsent&&profileReady&&!profile?.language_confirmed_at?'language':welcome.step}
     error={flow.blocked?'':welcome.error} onOAuth={flow.signIn} status={entryStatus} continuation={continuation}
     languages={languages} language={language} legalReady={legalReady} onPreview={()=>setPreview(true)}/>;

 let blockedEntry;
 if(flow.blocked&&flow.intent){
   const {phase,operation}=flow.intent;
   const handoff=operation==='handoff';
   const bootstrapFailed=Boolean(account.bootstrapError)&&signedIn&&!profileReady&&!booting;
   const cancel={label:t('Отмена','Cancel'),run:flow.cancel};
   if(phase==='telegram-proof'&&flow.intent.authId===account.identity&&flow.intent.owner===owner){
     blockedEntry=<Sheet title={t('Подтвердить Telegram','Confirm Telegram')} onClose={flow.cancel}>
       <TelegramLink key={flow.intent.id+owner} gateway={gateway} onProof={flow.completeTelegramLink}/>
     </Sheet>;
   }else if(phase==='switch'){
     blockedEntry=authPanel;
   }else if(phase==='unavailable'){
     blockedEntry=renderWelcome(null,{
       title:t('Продолжить историю','Continue your story'),
       description:t('Этот диалог недоступен. Можно вернуться к списку чатов.','This conversation is unavailable. You can return to your chats.'),
       action:{label:t('К списку чатов','Go to chats'),run:flow.cancel}
     });
   }else if(phase==='failed'||bootstrapFailed){
     const problem=authProblem||t('Не удалось завершить вход. Попробуй ещё раз.','Could not complete sign-in. Please try again.');
     blockedEntry=renderWelcome(null,{
       title:flow.intent.target==='access'?t('Доступ и кредиты','Access & Credits'):handoff&&flow.intent.target==='chat'?t('Продолжить историю','Continue your story'):t('Войти в аккаунт','Sign in to your account'),
       description:handoff&&flow.intent.target==='chat'?t('Вернись к своему диалогу из Telegram.','Continue your Telegram conversation.'):'',
       problem,
       action:{label:handoff&&!signedIn?t('Войти через Telegram','Sign in with Telegram'):t('Повторить','Retry'),
         run:phase==='failed'?flow.retry:restartBootstrap},
       cancel
     });
   }else{
     blockedEntry=renderWelcome(<><div className="entry-loading" role="status"><div className="loading-mark"/>{t('Проверяем доступ…','Checking access…')}</div>
       <button type="button" className="text-button" onClick={flow.cancel}>{cancel.label}</button></>);
   }
 }
 const notificationInChat=ready&&route.section==='chats'&&Boolean(route.chat);
 const visibleNotification=!sheet&&!activePurchase&&!commerce&&!otherDialog?(notification?.message??videoStatus):null;
 const notificationView=<AnimatePresence mode="wait">
  {visibleNotification&&<NotificationMessage key={notification?.id??'video-status'} id={notification?.id}
   message={visibleNotification} needsAction={notification?.kind==='action'} reduceMotion={Boolean(reduceMotion)}
   onShown={markNotificationShown} onDismiss={dismissNotification} dismissLabel={t("Закрыть уведомление","Dismiss notification")}/>}
 </AnimatePresence>;
 const content=flow.blocked?blockedEntry:<Suspense fallback={<div className="entry-loading" role="status">…</div>}><div className={`app ${entered?'entered':''} ${full?'immersive':''} ${route.chat?'in-chat':''}`} data-chat-transition={transitioning?'true':undefined} inert={transitioning}>
 <AnimatePresence mode="wait" initial={false}>
 {!entered&&<motion.div key="welcome" initial={{opacity:0}} animate={{opacity:1,transition:welcomeEnter}} exit={{opacity:0,transition:welcomeExit}}>
  {renderWelcome(status)}
 </motion.div>}
 {entered&&<motion.div key="catalog" initial={{opacity:0}} animate={{opacity:1,transition:catalogEnter}} exit={{opacity:0,transition:welcomeExit}}>
<BrandHeader language={language} languages={languages} onLanguage={l=>{if(profile)void chooseLanguage(l);else setLanguage(l);}} onHome={()=>nav('characters')}/>
 {preview&&!ready&&<div className="preview-banner"><span><span className="status-dot"/>{t("Предпросмотр интерфейса · сервис не подключён","Interface preview · service is not connected")}</span><button onClick={()=>setPreview(false)}>{t("Ко входу","Back to sign-in")}</button></div>}
 <LayoutGroup><main className={`app-content ${route.section} ${route.chat?'chat-open':''}`}><div hidden={route.section!=='characters'} className="view-container"><ErrorBoundary feature="catalog" locale={language}><Characters characters={characters} language={language} selected={route.character} onSelect={id=>nav(`character/${id}`)} onBack={()=>nav('characters')} onStart={start} onVote={()=>setSheet('vote')} loading={loading} error={dataError} onRetry={()=>void load()} offline={!ready} gateway={gateway}/></ErrorBoundary></div>{ready&&route.section==='chats'?<div hidden={false} className="view-container"><ErrorBoundary feature="chat" locale={language}><Suspense fallback={<div role="status" className="entry-loading">…</div>}><ChatView takeNewChatOpening={takeNewChatOpening} scrollPositions={chatPositions} onWakeRef={wakeConversation} onCommerce={openCommerce} directPurchase={directPurchase} resumedPosition={resumedPosition} onRegisterFromChat={registerFromChat} showOffersAfterRegistration={postRegistrationOffer?.code===route.chat?postRegistrationOffer?.id:undefined} key={`${config.apiBaseUrl}:${profile!.user_id}`} storageScope={`${config.apiBaseUrl}:${profile!.user_id}`} gateway={gateway} characters={characters} chats={chats} chatCode={route.section==='chats'?route.chat:null} language={language} onOpenChat={code=>nav(`chats/${code}`)} onExplore={()=>nav('characters')} onLanguage={chooseLanguage} onClose={()=>nav('chats')} notify={notify} notification={notificationInChat?notificationView:undefined} onVideoStatus={setVideoStatus} onPurchase={openPurchase} onRefreshChats={refreshChats} publications={publications}/></Suspense></ErrorBoundary></div>:route.section==='chats'&&<section className="chat-sidebar"><header className="section-heading"><h1>{t('Твои чаты','Your chats')}</h1></header><div className="chat-preview-empty"><p>{t('Здесь пока тихо.','It’s quiet here.')}</p><button className="text-button" onClick={()=>nav('characters')}>{t('Выбрать персонажа','Pick a character')} <Icon name="arrow" size={16}/></button></div></section>}{route.section==='profile'&&(ready&&profile?<ErrorBoundary feature="profile" locale={language}><Suspense fallback={<div role="status" className="entry-loading">…</div>}><ProfileView onSupport={openSupport} onCommerce={()=>openCommerce()} identity={account.identity} methods={authMethods} onLogout={()=>void logout()} key={`${config.apiBaseUrl}:${profile.user_id}`} gateway={gateway} profile={profile} onProfile={updateCurrentProfile} notify={notify} onAuthMethods={flow.profileMethods} language={language}/></Suspense></ErrorBoundary>:<section className="offline-profile"><span className="eyebrow">{t("ТВОЯ СТОРОНА ИСТОРИИ","YOUR SIDE OF THE STORY")}</span><h1>{t("Профиль","Profile")}<span className="accent-dot">.</span></h1><div className="profile-avatar"><Icon name="profile" size={44}/></div><h2>{t("Давай познакомимся","Let’s get to know you")}</h2><p>{t("Войди, чтобы сохранить своё имя, историю и настройки.","Sign in to save your name, history and preferences.")}</p><button className="button primary" onClick={()=>setPreview(false)}>{t("Перейти ко входу","Go to sign-in")}<Icon name="arrow"/></button><div className="offline-profile-settings"><button onClick={()=>setLanguage(languages[(languages.findIndex(x=>x.locale===language)+1)%languages.length]?.locale??language)}><Icon name="globe"/><span>{t("Язык","Language")}</span><b>{languages.find(l=>l.locale===language)?.display_name??language}</b></button><button onClick={()=>setSheet('support')}><Icon name="chat"/><span>{t("Поддержка","Support")}</span><Icon name="arrow"/></button></div></section>)}</main><AnimatePresence initial={false}>{!full&&<motion.nav initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} transition={shortTransition} className="main-nav" aria-label={t("Главное меню","Main navigation")}>{(['characters','chats','profile'] as const).map((tab,i)=><button key={tab} onClick={()=>nav(tab)} className={route.section===tab?'active':''} aria-current={route.section===tab?'page':undefined}><span className="underline-reveal">{[t('Персонажи','Characters'),t('Чаты','Chats'),t('Профиль','Profile')][i]}</span>{route.section===tab&&<motion.span className="nav-indicator" layoutId="nav-indicator" aria-hidden="true"><Icon name="spark" size={12}/></motion.span>}</button>)}</motion.nav>}</AnimatePresence></LayoutGroup></motion.div>}</AnimatePresence>
 </div><ErrorBoundary feature="overlays" locale={language}><AnimatePresence>{sheet==='vote'?<VotingSheet gateway={gateway} enabled={ready} onClose={()=>setSheet(null)}/>:sheet==='support'?<Sheet title={t('Поддержка','Support')} onClose={()=>setSheet(null)}>{requestClose=><div className="modal-group"><p className="modal-copy">{t('Контакты поддержки','Support contacts')}</p>{openSupport&&<button className="account-primary" onClick={()=>requestClose(openSupport)}>{t('Открыть чат с поддержкой','Open support chat')}</button>}{safeUrl(config.supportTelegram)&&<a className="modal-label" href={safeUrl(config.supportTelegram)} target="_blank" rel="noreferrer">Telegram</a>}{config.supportEmail&&<a className="modal-label" href={`mailto:${config.supportEmail}`}>{config.supportEmail}</a>}{safeUrl(config.faqUrl)&&<a className="modal-label" href={safeUrl(config.faqUrl)} target="_blank" rel="noreferrer">{t('FAQ','FAQ')}</a>}{!openSupport&&!config.supportTelegram&&!config.supportEmail&&!config.faqUrl&&<p className="modal-copy">{t('Контакты поддержки ещё не добавлены.','Support contact details have not been added yet.')}</p>}</div>}</Sheet>:null}</AnimatePresence></ErrorBoundary>{authPanel}<ErrorBoundary feature="purchase" locale={language}><Suspense fallback={null}>
 {ready&&(activePurchase||commerce)&&<PurchaseSheet key={owner} {...purchaseServices} gateway={gateway} request={activePurchase}
  onClose={()=>{if(commerceAuth)flow.cancel();closeCommerce();}} onBack={goBack} onReturn={commerce?()=>setPurchase(null):undefined}
  authScreen={commerceAuthScreen}
  title={commerce?.view==='subscriptions'?(commerce.panel?t('Подписки','Subscriptions'):t('Подписка','Subscription')):t('Доступ и кредиты','Access & Credits')}
  offers={commerce&&<CommerceHub gateway={gateway} chatCode={commerce.chatCode} panel={commerce.panel} view={commerce.view}
    onSelect={request=>openPurchase(request,request.sku!=='credit_topup')} onSubscriptions={()=>setCommerce({...commerce,view:'subscriptions'})}/>}/>}
 {ready&&directPurchase&&<DirectPurchase {...purchaseServices} request={directPurchase} gateway={gateway} activeChat={route.chat??undefined}
  onDone={()=>finishDirect()} onFallback={message=>finishDirect(true,message)}/>}
 </Suspense></ErrorBoundary>{!notificationInChat&&notificationView}</Suspense>;
 return <ServerContext.Provider value={{owner,locale:language,enabled:ready}}><MotionConfig reducedMotion="user">
  <Background covered={Boolean(!flow.blocked&&ready&&route.chat)} onReady={revealWorld}/>
  {content}
  {config.supportWidgetOrigin&&account.authResolved&&<SupportWidget origin={config.supportWidgetOrigin}
   identity={account.identity} open={supportOpen} onOpenChange={setSupportOpen}/>}
  {ready && account.identity && profile?.pending_account_merge && !flow.blocked &&
    <AccountMergeNotice key={`${account.identity}:${owner}:${profile.pending_account_merge.merge_id}`}
      receiptKey={`mp.merge.${config.apiBaseUrl}.${account.identity}.${owner}.${profile.pending_account_merge.merge_id}`}
      canShow={!route.access&&!flow.intent&&!otherDialog&&!sheet&&!activePurchase&&!commerce&&!directPurchase&&!transitioning}
      acknowledge={()=>account.acknowledgeAccountMerge(profile.pending_account_merge!.merge_id)}
      onShow={()=>{
        const selected=profile.pending_account_merge?.selected_chat_id;
        if(selected && !location.hash && !route.character)resumeRoute('chats/'+selected);
      }}/>}
  {waitingForChat&&<div className="entry-loading" role="status" style={{position:'fixed',inset:0}}>
   <div className="loading-mark"/>{t('Возвращаем вашу историю…','Loading your story…')}
  </div>}
 </MotionConfig></ServerContext.Provider>;
}



