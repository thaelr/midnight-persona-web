import {useCallback,useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import {motion,useDragControls} from 'motion/react';
import {config} from '../lib/config';
import {isArabic,translatePair,useCopy,useLocalization} from '../lib/localization';
import {useOverlayBack} from '../lib/overlayBack';
import {Icon} from './Icons';
import './support-widget.css';

type Props={origin:string;identity:string|null;open:boolean;onOpenChange:(open:boolean)=>void};
type Language='ru'|'en';
const compactKey='support-panel',fullKey='support-chat';

// This random storage namespace is not a session credential. The product ID
// stays on this origin and the fragment never reaches the support server.
function storageScope(identity:string|null){
 const key='mp.support.scope.'+(identity??'guest');
 const scope=crypto.randomUUID();
 try{
  const saved=localStorage.getItem(key);
  if(saved&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(saved))return saved;
  localStorage.setItem(key,scope);
 }catch{ /* Storage blocked: isolate this visit in memory. */ }
 return scope;
}

function SupportMark(){
 return <svg width="32" height="32" viewBox="0 0 32 32" fill="currentColor" aria-hidden="true">
  <path d="M16.3 3.5a12 12 0 0 0-10 19L4.7 29l6.7-2.2A12 12 0 0 0 28 15.5a9 9 0 1 1-11.7-12Z"/>
  <path className="support-spark" d="M22 3c.9 5 2 6.1 7 7-5 .9-6.1 2-7 7-.9-5-2-6.1-7-7 5-.9 6.1-2 7-7Z"/>
 </svg>;
}

export function SupportWidget({origin,identity,open,onOpenChange}:Props){
 const id=useId();
 const launcher=useRef<HTMLButtonElement>(null);
 const panel=useRef<HTMLDialogElement>(null);
 const drag=useDragControls();
 const frame=useRef<HTMLIFrameElement>(null);
 const [expanded,setExpanded]=useState(false);
 const [src,setSrc]=useState('');
 const [attempt,setAttempt]=useState(0);
 const [status,setStatus]=useState<'loading'|'ready'|'error'>('loading');
 const [chosen,setChosen]=useState<Language>();
 const {language}=useLocalization();
 const siteCopy=useCopy();
 const locale=chosen??language;
 const t=chosen?(ru:string,en:string)=>translatePair(chosen,{},ru,en):siteCopy;
 const hint=locale.startsWith('ru')?'ru':'en';
 const email=/^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/.test(config.supportEmail)?config.supportEmail:null;
 const close=useCallback(()=>{setExpanded(false);onOpenChange(false);},[onOpenChange]);
 const back=useCallback(()=>expanded?setExpanded(false):close(),[expanded,close]);

 // Keep the product route under both entries. Back collapses before dismissing.
 useLayoutEffect(()=>{
  const restore=()=>{
   const key=history.state?.mpOverlay;
   if(key!==compactKey&&key!==fullKey)return false;
   onOpenChange(true);
   setExpanded(key===fullKey);
   return true;
  };
  const url=new URL(location.href);
  if(!restore()&&url.searchParams.get('support')==='chat'){
   url.searchParams.delete('support');
   history.replaceState(history.state,'',url);
   onOpenChange(true);
   setExpanded(true);
  }
  window.addEventListener('popstate',restore);
  return ()=>window.removeEventListener('popstate',restore);
 },[onOpenChange]);
 useOverlayBack(open,close,compactKey);
 useOverlayBack(expanded,()=>setExpanded(false),fullKey);
 useEffect(()=>{
  if(!expanded)return;
  const url=new URL(location.href);
  url.searchParams.set('support','chat');
  history.replaceState(history.state,'',url);
 },[expanded]);

 useLayoutEffect(()=>{
  const node=panel.current!;
  if(!open)return;
  node.showModal();
  return ()=>{
   node.close();
   if(document.activeElement===document.body)launcher.current?.focus({preventScroll:true});
  };
 },[open]);

 // Mount only on demand. Keeping this frame preserves the draft and the support session.
 useLayoutEffect(()=>{
  setSrc('');
  setStatus('loading');
  setChosen(undefined);
 },[identity]);
 useEffect(()=>{
  if(open&&!src)setSrc(origin+'/support/widget/?embed=1&lang='+hint+'#'+storageScope(identity));
 },[open,src,origin,hint,identity]);
 const informFrame=useCallback(()=>{
  frame.current?.contentWindow?.postMessage({type:'mp-support:visibility',active:open,lang:hint},origin);
 },[origin,open,hint]);
 useLayoutEffect(()=>{
  if(!src)return;
  const receive=(event:MessageEvent)=>{
   if(event.origin!==origin||!event.source||event.source!==frame.current?.contentWindow)return;
   const data=event.data;
   if(data?.type==='mp-support:ready')setStatus('ready');
   if(data?.type==='mp-support:language'&&(data.lang==='ru'||data.lang==='en')){
    setStatus('ready');
    setChosen(data.lang);
   }
   if(open&&data?.type==='mp-support:escape')back();
  };
  window.addEventListener('message',receive);
  return ()=>window.removeEventListener('message',receive);
 },[src,origin,open,back]);
 useEffect(()=>{if(status==='ready')informFrame();},[status,informFrame]);
 useEffect(()=>{
  // Browsers fire iframe load even on DNS and frame policy failures.
  if(!open||!src||status!=='loading')return;
  const timer=window.setTimeout(()=>setStatus('error'),10000);
  return ()=>clearTimeout(timer);
 },[open,src,status,attempt]);

 return <>
  <button ref={launcher} type="button" className="support-launch" aria-haspopup="dialog"
   aria-controls={id} aria-expanded={open} aria-label={siteCopy('Открыть чат с поддержкой','Open support chat')}
   onClick={()=>onOpenChange(true)}><SupportMark/></button>
  <motion.dialog ref={panel} id={id} aria-labelledby={id+'-title'} lang={locale} dir={isArabic(locale)?'rtl':'ltr'}
   className="support-panel" data-expanded={expanded}
   drag="y" dragControls={drag} dragListener={false} dragConstraints={{top:0,bottom:0}}
   dragElastic={{top:0,bottom:1}} dragMomentum={false} dragSnapToOrigin
   onDragEnd={(_,info)=>{if(info.offset.y>96||info.offset.y>24&&info.velocity.y>650)close();}}
   onCancel={event=>{event.preventDefault();back();}}
   onClick={event=>{if(event.target===event.currentTarget)close();}}>
   <header className="support-toolbar" onPointerDown={event=>{
    if(expanded||!matchMedia('(max-width:600px)').matches||(event.target as Element).closest('button'))return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.start(event);
   }}>
    <h2 id={id+'-title'}>{t('Поддержка','Support')}</h2>
    <button type="button" className="support-resize" onClick={()=>setExpanded(!expanded)}>
     <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={expanded?'M20 4l-6 6m0-6v6h6M4 20l6-6m-6 0h6v6':'M14 4h6v6m0-6-7 7M10 20H4v-6m0 6 7-7'}/>
     </svg>
     <span>{expanded?t('Свернуть чат','Collapse chat'):t('Развернуть чат','Expand chat')}</span>
    </button>
    <button type="button" aria-label={t('Закрыть чат','Close chat')} onClick={close}><Icon name="close" size={20}/></button>
   </header>
   <div className="support-body">
    {src&&<iframe ref={frame} key={attempt} title={t('Поддержка','Support')} src={src}
     sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer" onLoad={informFrame} hidden={status!=='ready'}/>}
    {status!=='ready'&&<div className="support-status">
     <p role="status">{status==='loading'?t('Подключаемся к поддержке…','Connecting to support…'):t('Не удалось открыть чат с поддержкой.','Could not open the support chat.')}</p>
     {status==='error'&&<>
      <button type="button" onClick={()=>{setAttempt(attempt+1);setStatus('loading');}}>{t('Повторить','Retry')}</button>
      {email&&<a href={'mailto:'+email} dir="ltr">{email}</a>}
     </>}
    </div>}
   </div>
  </motion.dialog>
 </>;
}
