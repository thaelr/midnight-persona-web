import {setActivity} from './lib/activity';
import {QueryClientProvider,useQuery,useInfiniteQuery} from '@tanstack/react-query';
import {queryClient,serverKey,ServerContext,clearPrivateQueries} from './lib/queries';
import {ErrorBoundary} from './components/ErrorBoundary';
import {reportError} from './lib/diagnostics';
import {legalDocumentsReady} from './legal/content';
import {startPolling} from './lib/polling';
import {lazy,Suspense} from 'react';
import {flushSync} from 'react-dom';
import {consumeOAuthError} from './lib/oauthCallback';
import {recoverPurchases} from './lib/purchaseRecovery';
import {VotingSheet} from './Community';
import type {Publication} from './lib/gateway';
import {WelcomeScreen,type WelcomeStep} from './WelcomeScreen';
import {LocalizationProvider,setDocumentLanguage,useCopy,useLocalization} from './lib/localization';
import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {Session} from '@supabase/supabase-js';
import {shortTransition} from './lib/motion';
import {AnimatePresence,LayoutGroup,MotionConfig,motion,useReducedMotion,type Transition} from 'motion/react';
import {config,isConfigured,safeUrl} from './lib/config';
import {auth,getToken,getSignInProviders,telegramProvider} from './lib/auth';
import {createGateway,type Gateway,ApiError} from './lib/gateway';
import type {WebCharacter,WebChat,WebProfile} from './lib/types';
import {Icon} from './components/Icons';
import {Sheet} from './components/Sheet';
import {BrandHeader} from './components/BrandHeader';
import {Background} from './components/Background';
import {Characters} from './Characters';
const ChatView=lazy(()=>import('./Chat').then(m=>({default:m.ChatView})));
const ProfileView=lazy(()=>import('./Account').then(m=>({default:m.ProfileView})));
const PurchaseSheet=lazy(()=>import('./Account').then(m=>({default:m.PurchaseSheet})));
type Route={section:'characters'|'chats'|'profile';character:number|null;chat:string|null};
function readRoute():Route{const [section,id]=location.hash.slice(1).split('/');if(section==='character')return {section:'characters',character:Number(id)||null,chat:null};if(section==='chats')return {section:'chats',character:null,chat:id||null};return {section:section==='profile'?'profile':'characters',character:null,chat:null};}
const gateway:Gateway=createGateway(getToken);
function errorText(error:unknown,t:(ru:string,en:string)=>string){if(error instanceof ApiError){if(error.status===401)return t("Сессия истекла. Войди ещё раз.","Your session expired. Please sign in again.");if(error.status===403)return t("Для продолжения нужно подтвердить возраст и условия.","Please confirm your age and accept the terms.");if(error.code==='network_error'||error.code==='request_timeout')return t("Не удалось связаться с сервисом. Проверь соединение и попробуй ещё раз.","Could not reach the service. Check your connection and try again.");}return t("Не удалось выполнить действие. Попробуй ещё раз.","That did not work. Please try again.");}
export function App(){return <QueryClientProvider client={queryClient}><LocalizationProvider gateway={gateway}><AppContent/></LocalizationProvider></QueryClientProvider>;}
function AppContent(){
 const t=useCopy();const {language,setLanguage,languages}=useLocalization();
 const [session,setSession]=useState<Session|null>(null),[booting,setBooting]=useState(isConfigured()),[authBusy,setAuthBusy]=useState(false),[authError,setAuthError]=useState('');
 const [authResolved,setAuthResolved]=useState(!isConfigured());
 const ru=language==='ru';
 const [route,setRoute]=useState(readRoute);
 const [destination,setDestination]=useState(readRoute);
 const coverRef=useRef<HTMLDivElement>(null);
 const displayedRoute=useRef(route);
 const coverAnimation=useRef<Animation|null>(null);
 const revealDeadline=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
 const revealWorld=useCallback(()=>{
   const cover=coverRef.current;
   if(cover?.dataset.moving!=='hold')return;
   clearTimeout(revealDeadline.current);
   cover.dataset.moving='out';
   coverAnimation.current?.play();
 },[]);
 const reduceMotion=useReducedMotion()??false;
 const [preview,setPreview]=useState(new URLSearchParams(location.search).get('preview')==='1');const [sheet,setSheet]=useState<'vote'|'support'|null>(null),[purchase,setPurchase]=useState<{sku:string;chatCode?:string;mediaId?:string;subscriptionChange?:'upgrade'|'renew';animateMediaId?:string;videoId?:string}|null>(null),[notifications,setNotifications]=useState<string[]>([]),[videoStatus,setVideoStatus]=useState<string|null>(null),[otherDialog,setOtherDialog]=useState(false);
 const [consentChecked,setConsentChecked]=useState(false),[inviteDone,setInviteDone]=useState(false),[entering,setEntering]=useState(false);const startKey=useRef<Record<number,string>>({}),enterRef=useRef(false);
 const [profileOwner,setProfileOwner]=useState<string|null>(null),[bootAttempt,setBootAttempt]=useState(0);const identity=session?.user.id??null;const identityRef=useRef(identity);identityRef.current=identity;const accountEpoch=useRef(0);
 const profileQuery=useQuery({queryKey:['private',config.apiBaseUrl,identity,'profile'],queryFn:({signal})=>gateway.me(signal),enabled:!!identity&&profileOwner===identity,staleTime:60_000});
 const profile=profileQuery.error instanceof ApiError&&[401,403].includes(profileQuery.error.status)?null:profileQuery.data??null;const profileRef=useRef(profile);profileRef.current=profile;
 const profileReady=Boolean(identity&&profileOwner===identity&&profile);
 const setProfile=(p:WebProfile|null)=>{if(p)queryClient.setQueryData(['private',config.apiBaseUrl,identity,'profile'],p);else queryClient.removeQueries({queryKey:['private',config.apiBaseUrl,identity,'profile']});};
 const ready=Boolean(identity&&profileOwner===identity&&profile?.language_confirmed_at&&profile?.age_confirmed_at&&profile?.terms_accepted_at);const entered=ready||preview;
 const notify=useCallback((message:string)=>setNotifications(q=>q.includes(message)?q:[...q.slice(-19),message]),[]);
 const nav=useCallback((hash:string)=>{location.hash=hash;},[]);
 const onProfile=useCallback((p:WebProfile)=>{queryClient.setQueryData(['private',config.apiBaseUrl,identity,'profile'],p);},[identity]);
 const owner=profile?.user_id??'';
 const characterQuery=useQuery({queryKey:serverKey(owner,language,'characters'),queryFn:({signal})=>gateway.characters(signal),enabled:ready,staleTime:60_000});
 const chatQuery=useQuery({queryKey:serverKey(owner,language,'chats'),queryFn:({signal})=>gateway.chats(signal),enabled:ready,staleTime:15_000,refetchInterval:20_000,refetchIntervalInBackground:false});
 const publicationQuery=useInfiniteQuery({queryKey:serverKey(owner,language,'publications'),queryFn:({signal,pageParam})=>gateway.publications(pageParam,signal),initialPageParam:undefined as string|undefined,getNextPageParam:p=>p.next_before??undefined,maxPages:20,enabled:ready,staleTime:60_000,refetchInterval:60_000});
 useEffect(()=>{const check=()=>{let dirty=false;try{const value=JSON.parse(sessionStorage.getItem('mp.chat.'+encodeURIComponent(config.apiBaseUrl+':'+owner)+'.drafts')||'{}');dirty=Object.values(value).some(Boolean);}catch{}setActivity('stored-drafts',dirty);};check();window.addEventListener('mp-drafts-changed',check);return()=>{window.removeEventListener('mp-drafts-changed',check);setActivity('stored-drafts',false);};},[owner]);
 useEffect(()=>{setActivity('initialization',!authResolved||Boolean(session&&(booting||profileOwner!==identity)));},[authResolved,booting,identity,profileOwner]);
 const refreshChats=useCallback(()=>{void queryClient.invalidateQueries({queryKey:serverKey(owner,language,'chats')});},[owner,language]);
 const load=useCallback(async()=>{await Promise.allSettled(['characters','chats','entitlements','catalog'].map(name=>queryClient.invalidateQueries({queryKey:serverKey(owner,language,name).slice(0,5)})));},[owner,language]);
 const characters=ready?characterQuery.data?.characters??[]:[],chats=ready?chatQuery.data?.chats??[]:[],publications=ready?publicationQuery.data?.pages.flatMap(p=>p.posts)??[]:[];
 const loading=characterQuery.isLoading,dataError=characterQuery.isError?errorText(characterQuery.error,t):null;
 useEffect(()=>{const handler=()=>setDestination(readRoute());window.addEventListener('hashchange',handler);return()=>window.removeEventListener('hashchange',handler);},[]);
 useLayoutEffect(()=>{
   const cover=coverRef.current!;
   const previous=displayedRoute.current;
   const entering=Boolean(destination.chat);
   const moving=coverAnimation.current;
   const waitForWorld=!entering&&(Boolean(previous.chat)||cover.dataset.moving==='hold');
   clearTimeout(revealDeadline.current);
   const from=moving?new DOMMatrixReadOnly(getComputedStyle(cover).transform).m42:previous.chat?0:cover.offsetHeight;
   moving?.cancel();
   coverAnimation.current=null;
   const showDestination=()=>{displayedRoute.current=destination;setRoute(destination);};
   if(!ready||reduceMotion||(!moving&&Boolean(previous.chat)===entering)){
     delete cover.dataset.moving;
     showDestination();
     return;
   }
   // Keep the previous screen until the film reaches the top. On exit the
   // destination and its video are ready underneath before the first frame.
   if(!entering)showDestination();
   if(entering)void import('./Chat').catch(()=>{});
   cover.dataset.moving=entering?'in':'out';
   const end=entering?0:cover.offsetHeight;
   const distance=Math.min(1,Math.abs(end-from)/Math.max(1,cover.offsetHeight));
   const animation=cover.animate(
     [{transform:`translateY(${from}px)`},{transform:`translateY(${end}px)`}],
     {duration:220*distance,easing:'cubic-bezier(.32,0,.24,1)',fill:'forwards'}
   );
   coverAnimation.current=animation;
   if(waitForWorld){
     // An interrupted MP4 range may need new metadata and a seek before its
     // first decoded frame. The poster can stand in if the network stalls.
     cover.dataset.moving='hold';
     animation.pause();
     animation.currentTime=0;
     revealDeadline.current=setTimeout(revealWorld,2000);
   }
   animation.onfinish=()=>{
     if(coverAnimation.current!==animation)return;
     if(entering)flushSync(showDestination);
     delete cover.dataset.moving;
     animation.cancel();
     coverAnimation.current=null;
   };
 },[destination,ready,reduceMotion,revealWorld]);
 useEffect(()=>()=>{clearTimeout(revealDeadline.current);coverAnimation.current?.cancel();},[]);
 useLayoutEffect(()=>{if(profile?.language&&profile.language_confirmed_at)setLanguage(profile.language);},[profile?.language,profile?.language_confirmed_at,setLanguage]);
 useLayoutEffect(()=>{setDocumentLanguage(language);},[language]);
 useEffect(()=>{if(!isConfigured())return;let active=true;const {data:{subscription}}=auth().auth.onAuthStateChange((_event,s)=>{if(active)setSession(s);});auth().auth.getSession().then(({data,error})=>{if(!active)return;if(error)setAuthError(errorText(error,t));setSession(data.session);if(!data.session)setBooting(false);}).catch(error=>{if(active){setAuthError(errorText(error,t));setBooting(false);}}).finally(()=>{if(active)setAuthResolved(true);});return()=>{active=false;subscription.unsubscribe();};},[]);
 useEffect(()=>{accountEpoch.current++;const epoch=accountEpoch.current;setProfileOwner(null);setPurchase(null);setNotifications([]);setVideoStatus(null);setSheet(null);startKey.current={};setConsentChecked(false);const clearing=clearPrivateQueries(gateway);if(!session){setBooting(false);return;}let active=true;setBooting(true);setAuthError('');clearing.then(()=>gateway.bootstrap()).then(p=>{if(!active||epoch!==accountEpoch.current)return;setProfileOwner(session.user.id);onProfile(p);}).catch(e=>{if(active&&epoch===accountEpoch.current){setAuthError(errorText(e,t));reportError('auth','bootstrap',e);enterRef.current=false;setEntering(false);}}).finally(()=>active&&setBooting(false));return()=>{active=false;};},[identity,bootAttempt]);
 useEffect(()=>{if(!session){enterRef.current=false;setEntering(false);setInviteDone(false);return;}if(!enterRef.current)setInviteDone(true);},[session]);
 useEffect(()=>{if(profileReady&&inviteDone){enterRef.current=false;setEntering(false);}},[profileReady,inviteDone]);
 const logout=async()=>{accountEpoch.current++;await clearPrivateQueries(gateway);setSession(null);setProfileOwner(null);await auth().auth.signOut();};
 useEffect(()=>{const lost=()=>{accountEpoch.current++;void clearPrivateQueries(gateway);setProfileOwner(null);setBooting(false);setAuthError(t('Сессия истекла. Войди ещё раз.','Your session expired. Please sign in again.'));};window.addEventListener('mp-session-expired',lost);return()=>window.removeEventListener('mp-session-expired',lost);},[]);
 useEffect(()=>{const update=()=>setOtherDialog(Boolean(document.querySelector('[role="dialog"]:not(.notification-dialog),dialog[open]')));const observer=new MutationObserver(update);observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['open']});return()=>observer.disconnect();},[]);
 useEffect(()=>{const viewport=window.visualViewport;if(!viewport)return;const update=()=>document.documentElement.style.setProperty('--viewport-height',`${viewport.height}px`);update();viewport.addEventListener('resize',update);return()=>viewport.removeEventListener('resize',update);},[]);
 useEffect(()=>{if(!ready||!profile)return;const epoch=accountEpoch.current;return startPolling(async()=>{return recoverPurchases({...gateway,purchase:id=>queryClient.fetchQuery({queryKey:serverKey(profile.user_id,'','receipt',id),queryFn:()=>gateway.purchase(id),staleTime:3000})},localStorage,`mp:purchase:${encodeURIComponent(config.apiBaseUrl)}:${profile.user_id}:`,p=>{if(epoch!==accountEpoch.current)return;notify(p.animation_error?t('Подписка активирована, но исходная фотопанель уже недоступна для нового видео.','Your subscription is active, but the original photo panel no longer supports a new video.'):p.review_required?t('Оплата требует проверки поддержки.','This payment needs support review.'):p.status==='fulfilled'?t('Покупка выполнена','Purchase completed'):t('Покупка не завершена','Purchase did not complete'));void load();void profileQuery.refetch();},()=>epoch===accountEpoch.current);},e=>reportError('commerce','recovery',e));},[ready,profile?.user_id]);
 useEffect(()=>{const result=consumeOAuthError(new URL(location.href));if(!result.code)return;history.replaceState(history.state,'',result.cleanUrl);const linked=['identity_already_exists','email_exists','email_conflict_identity_not_deletable'].includes(result.code);const text=linked?t('Этот Google-аккаунт уже привязан к другому профилю','This Google account is already linked to another profile'):t('Не удалось завершить вход. Попробуй ещё раз.','Could not complete sign-in. Please try again.');setAuthError(text);notify(text);},[]);
 const providers=useQuery({queryKey:['public',config.supabaseUrl,'auth-providers'],queryFn:({signal})=>getSignInProviders(signal),enabled:authResolved&&!session&&isConfigured(),staleTime:300_000});
 const signIn=async(provider:'google'|'telegram')=>{
  if(session||authBusy||enterRef.current)return;
  setAuthBusy(true);setAuthError('');
  try{const {error}=await auth().auth.signInWithOAuth({provider:provider==='google'?'google':telegramProvider(config.telegramAuthProvider),options:{redirectTo:location.origin+'/'}});if(error)throw error;}
  catch(e){setAuthError(errorText(e,t));setAuthBusy(false);}
 };
 const enter=async()=>{if(enterRef.current)return;if(session){setInviteDone(true);return;}enterRef.current=true;setEntering(true);setInviteDone(false);setAuthError('');if(!isConfigured()){enterRef.current=false;setEntering(false);return;}setAuthBusy(true);try{const {error}=await auth().auth.signInAnonymously();if(error)throw error;}catch(error){setAuthError(errorText(error,t));enterRef.current=false;setEntering(false);}finally{setAuthBusy(false);}};
 const enterSettled=useCallback(()=>setInviteDone(true),[]);
 const consent=async()=>{const epoch=accountEpoch.current;setAuthBusy(true);setAuthError('');try{if(!profile?.age_confirmed_at)await gateway.confirmAge();const p=await gateway.acceptTerms();if(epoch===accountEpoch.current)onProfile(p);}catch(e){setAuthError(errorText(e,t));}finally{setAuthBusy(false);}};
 const chooseLanguage=async(l:string)=>{
   const epoch=accountEpoch.current;setAuthError('');setAuthBusy(true);
   try {
     const p=await gateway.updateProfile({language:l});
     if(epoch!==accountEpoch.current)return false;
     onProfile(p);return true;
   } catch(e) {
     const message=errorText(e,t);
     if(ready)notify(message);else setAuthError(message);
     return false;
   } finally {setAuthBusy(false);}
 };
 const start=async(c:WebCharacter,mode:'fast'|'roleplay')=>{if(c.chat_code){nav(`chats/${c.chat_code}`);return;}try{const id=startKey.current[c.character_i]??=crypto.randomUUID();const result=await gateway.createChat({character_i:c.character_i,scene_mode:mode,client_message_id:id});delete startKey.current[c.character_i];await load();nav(`chats/${result.chat.chat_code}`);}catch(error){notify(errorText(error,t));}};
 const linkGoogle=async()=>{try{const identities=session?.user.identities??[];if(identities.some(i=>i.provider==='google')){notify(t("Google уже привязан.","Google is already linked."));return;}const {error}=await auth().auth.linkIdentity({provider:'google',options:{redirectTo:location.origin+'/#profile'}});if(error){if(['identity_already_exists','email_exists','email_conflict_identity_not_deletable'].includes(error.code??''))notify(t("Этот Google-аккаунт уже привязан к другому профилю","This Google account is already linked to another profile"));else throw error;}}catch(e){notify(errorText(e,t));}};
 const full=Boolean((route.character&&characters.some(c=>c?.character_i===route.character))||route.chat);const legalReady=legalDocumentsReady(language);
 const step:WelcomeStep=!profileReady?'invitation':!profile?.language_confirmed_at?(inviteDone?'language':'invitation'):'consent';
 const status=!profileReady&&!entering?(booting?<div className="entry-loading" role="status"><div className="loading-mark"/>{t("Возвращаемся к твоей истории…","Getting back to your story…")}</div>:session?<div className="welcome-recovery"><h2>{t("Восстанавливаем доступ","Restoring access")}</h2><p>{t("Сессия сохранена. Попробуй снова через некоторое время.","Your session is saved. Try again shortly.")}</p><button className="button secondary" onClick={()=>setBootAttempt(n=>n+1)}>{t("Повторить","Retry")}</button><button className="text-button" onClick={()=>void logout()}>{t("Выйти","Sign out")}</button></div>:null):null;
 const welcomeEnter:Transition=reduceMotion?{duration:0}:{duration:.16,ease:[.22,1,.36,1]};const catalogEnter:Transition=reduceMotion?{duration:0}:{duration:.16,ease:[.22,1,.36,1]};const welcomeExit:Transition=reduceMotion?{duration:0}:{duration:.1,ease:[.22,1,.36,1]};
 return <ServerContext.Provider value={{owner,locale:language,enabled:ready}}><MotionConfig reducedMotion="user"><Background covered={Boolean(ready&&route.chat)} onReady={revealWorld}/><div className="dialogue-cover" ref={coverRef} aria-hidden="true"/><Suspense fallback={<div className="entry-loading" role="status">…</div>}><div className={`app ${entered?'entered':''} ${full?'immersive':''} ${route.chat?'in-chat':''}`}>
 <AnimatePresence mode="wait" initial={false}>
 {!entered&&<motion.div key="welcome" initial={{opacity:0}} animate={{opacity:1,transition:welcomeEnter}} exit={{opacity:0,transition:welcomeExit}}>
  <WelcomeScreen step={step} status={status} languages={languages} language={language} busy={authBusy} entering={entering} enterAvailable={isConfigured()&&providers.data?.guest!==false} googleAvailable={!session&&isConfigured()&&providers.data?.google!==false} telegramAvailable={!session&&isConfigured()&&Boolean(config.telegramAuthProvider)} onOAuth={provider=>void signIn(provider)} error={authError} consentChecked={consentChecked} legalReady={legalReady} onEnter={()=>void enter()} onEnterSettled={enterSettled} onLanguage={l=>void chooseLanguage(l)} onConsent={()=>void consent()} onConsentChange={setConsentChecked} onPreview={()=>setPreview(true)}/>
 </motion.div>}
 {entered&&<motion.div key="catalog" initial={{opacity:0}} animate={{opacity:1,transition:catalogEnter}} exit={{opacity:0,transition:welcomeExit}}>
<BrandHeader language={language} onLanguage={()=>{const l=languages[(languages.findIndex(x=>x.locale===language)+1)%languages.length]?.locale??language;if(profile)void chooseLanguage(l);else{setLanguage(l);}}} onHome={()=>nav('characters')}/>
 {preview&&!ready&&<div className="preview-banner"><span><span className="status-dot"/>{t("Предпросмотр интерфейса · сервис не подключён","Interface preview · service is not connected")}</span><button onClick={()=>setPreview(false)}>{t("Ко входу","Back to sign-in")}</button></div>}
 <LayoutGroup><main className={`app-content ${route.section} ${route.chat?'chat-open':''}`}><div hidden={route.section!=='characters'} className="view-container"><ErrorBoundary feature="catalog" locale={language}><Characters characters={characters} language={language} selected={route.character} onSelect={id=>nav(`character/${id}`)} onBack={()=>nav('characters')} onStart={start} onVote={()=>setSheet('vote')} loading={loading} error={dataError} onRetry={()=>void load()} offline={!ready} gateway={gateway}/></ErrorBoundary></div>{ready&&route.section==='chats'?<div hidden={false} className="view-container"><ErrorBoundary feature="chat" locale={language}><Suspense fallback={<div role="status" className="entry-loading">…</div>}><ChatView key={`${config.apiBaseUrl}:${profile!.user_id}`} storageScope={`${config.apiBaseUrl}:${profile!.user_id}`} gateway={gateway} characters={characters} chats={chats} chatCode={route.section==='chats'?route.chat:null} language={language} onOpenChat={code=>nav(`chats/${code}`)} onExplore={()=>nav('characters')} onLanguage={chooseLanguage} onClose={()=>nav('chats')} notify={notify} onVideoStatus={setVideoStatus} onPurchase={(sku,chatCode,mediaId,subscriptionChange,animateMediaId,videoId)=>setPurchase({sku,chatCode,mediaId,subscriptionChange,animateMediaId,videoId})} onRefreshChats={refreshChats} publications={publications}/></Suspense></ErrorBoundary></div>:route.section==='chats'&&<section className="chat-sidebar"><header className="section-heading"><h1>{t('Твои чаты','Your chats')}</h1></header><div className="chat-preview-empty"><p>{t('Здесь пока тихо.','It’s quiet here.')}</p><button className="text-button" onClick={()=>nav('characters')}>{t('Выбрать персонажа','Pick a character')} <Icon name="arrow" size={16}/></button></div></section>}{route.section==='profile'&&(ready&&profile?<ErrorBoundary feature="profile" locale={language}><Suspense fallback={<div role="status" className="entry-loading">…</div>}><ProfileView onLogout={()=>void logout()} key={`${config.apiBaseUrl}:${profile.user_id}`} gateway={gateway} profile={profile} onProfile={p=>{if(profileRef.current?.user_id===p.user_id)onProfile(p);}} onPurchase={(sku,chatCode,mediaId,subscriptionChange,animateMediaId)=>setPurchase({sku,chatCode,mediaId,subscriptionChange,animateMediaId})} notify={notify} onLinkGoogle={()=>void linkGoogle()} language={language} chats={chats} onLinked={()=>{setProfileOwner(null);setBootAttempt(n=>n+1);}}/></Suspense></ErrorBoundary>:<section className="offline-profile"><span className="eyebrow">{t("ТВОЯ СТОРОНА ИСТОРИИ","YOUR SIDE OF THE STORY")}</span><h1>{t("Профиль","Profile")}<span className="accent-dot">.</span></h1><div className="profile-avatar"><Icon name="profile" size={44}/></div><h2>{t("Давай познакомимся","Let’s get to know you")}</h2><p>{t("Войди, чтобы сохранить своё имя, историю и настройки.","Sign in to save your name, history and preferences.")}</p><button className="button primary" onClick={()=>setPreview(false)}>{t("Перейти ко входу","Go to sign-in")}<Icon name="arrow"/></button><div className="offline-profile-settings"><button onClick={()=>setLanguage(languages[(languages.findIndex(x=>x.locale===language)+1)%languages.length]?.locale??language)}><Icon name="globe"/><span>{t("Язык","Language")}</span><b>{languages.find(l=>l.locale===language)?.display_name??language}</b></button><button onClick={()=>setSheet('support')}><Icon name="chat"/><span>{t("Поддержка","Support")}</span><Icon name="arrow"/></button></div></section>)}</main><AnimatePresence initial={false}>{!full&&<motion.nav initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} transition={shortTransition} className="main-nav" aria-label={t("Главное меню","Main navigation")}>{(['characters','chats','profile'] as const).map((tab,i)=><button key={tab} onClick={()=>nav(tab)} className={route.section===tab?'active':''} aria-current={route.section===tab?'page':undefined}><span>{[t('Персонажи','Characters'),t('Чаты','Chats'),t('Профиль','Profile')][i]}</span>{route.section===tab&&<motion.i layoutId="nav-indicator"/>}</button>)}</motion.nav>}</AnimatePresence></LayoutGroup></motion.div>}</AnimatePresence>
 </div><ErrorBoundary feature="overlays" locale={language}><AnimatePresence>{sheet==='vote'?<VotingSheet gateway={gateway} enabled={ready} onClose={()=>setSheet(null)}/>:sheet==='support'?<Sheet title={t('Поддержка','Support')} onClose={()=>setSheet(null)}><p>{t('Контакты поддержки','Support contacts')}</p>{safeUrl(config.supportTelegram)&&<a href={safeUrl(config.supportTelegram)} target="_blank" rel="noreferrer">Telegram</a>}{config.supportEmail&&<a href={`mailto:${config.supportEmail}`}>{config.supportEmail}</a>}{safeUrl(config.faqUrl)&&<a href={safeUrl(config.faqUrl)} target="_blank" rel="noreferrer">{t('FAQ','FAQ')}</a>}{!config.supportTelegram&&!config.supportEmail&&!config.faqUrl&&<p>{t('Контакты поддержки ещё не добавлены.','Support contact details have not been added yet.')}</p>}</Sheet>:null}</AnimatePresence></ErrorBoundary><ErrorBoundary feature="purchase" locale={language}><Suspense fallback={null}>{purchase&&<PurchaseSheet gateway={gateway} request={purchase} onClose={()=>setPurchase(null)} notify={notify} onComplete={()=>{void load();gateway.me().then(p=>{if(profileRef.current?.user_id===p.user_id)onProfile(p);}).catch(()=>{});}} language={language}/>}</Suspense></ErrorBoundary>{videoStatus&&!sheet&&!purchase&&!otherDialog&&<div className="notification-dialog" role="status"><p>{videoStatus}</p></div>}{!videoStatus&&notifications.length>0&&!sheet&&!purchase&&!otherDialog&&<div className="notification-dialog" role="status"><p>{notifications[0]}</p><button className="icon-button" aria-label={t("Закрыть уведомление","Dismiss notification")} onClick={()=>setNotifications(q=>q.slice(1))}><Icon name="close"/></button></div>}</Suspense></MotionConfig></ServerContext.Provider>;
}



