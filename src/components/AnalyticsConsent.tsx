import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {translatePair} from '../lib/localization';
import {openCookieSettingsEvent,promptDismissed,rememberDismissal,type AnalyticsChoice} from '../lib/analyticsPrompt';
import {Icon} from './Icons';
import {Sheet} from './Sheet';
import './analytics-consent.css';

const lang=()=>document.documentElement.lang||'en';
function watchLanguage(notify:()=>void){
 const observer=new MutationObserver(notify);
 observer.observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
 return ()=>observer.disconnect();
}
export function AnalyticsConsent(){
 const api=window.mpAnalyticsConsent;
 const [open,setOpen]=useState(false);
 const seen=useRef(false);
 const trigger=useRef<HTMLElement|null>(null);
 const title=useRef<HTMLHeadingElement>(null);
 const locale=useSyncExternalStore(watchLanguage,lang);
 const t=(ru:string,en:string)=>translatePair(locale,{},ru,en);
 useEffect(()=>{
  if(!api)return;
  const show=()=>{
   seen.current=true;
   trigger.current=document.activeElement instanceof HTMLElement&&document.activeElement!==document.body?document.activeElement:null;
   setOpen(true);
  };
  window.addEventListener(openCookieSettingsEvent,show);
  // Let the visitor read the privacy policy and finish callbacks and existing sheets first.
  const pending=!api.getChoice()&&!promptDismissed()&&location.pathname!=='/privacy';
  let observer:MutationObserver|undefined;
  const attempt=()=>{
   if(seen.current||api.getChoice()){observer?.disconnect();return;}
   if(!api.canPromptHere())return;
   if(document.querySelector('[role="dialog"],[aria-modal="true"],dialog[open]')||history.state?.mpOverlayPath?.length){
    if(!observer){
     observer=new MutationObserver(attempt);
     observer.observe(document.body,{childList:true,subtree:true});
    }
    return;
   }
   observer?.disconnect();
   show();
  };
  if(pending){
   window.addEventListener('hashchange',attempt);
   window.addEventListener('popstate',attempt);
   attempt();
  }
  return ()=>{
   observer?.disconnect();
   window.removeEventListener(openCookieSettingsEvent,show);
   window.removeEventListener('hashchange',attempt);
   window.removeEventListener('popstate',attempt);
  };
 },[api]);
 if(!api||!open)return null;
 const close=()=>{
  if(!api.getChoice())rememberDismissal();
  setOpen(false);
 };
 const focusBack=()=>trigger.current?.isConnected?trigger.current:
  document.querySelector<HTMLElement>('.welcome button:not(:disabled),.about-brand,.legal-page nav button,.app-header button')||true;
 return <Sheet title={t('Настройки cookie','Cookie settings')} titleRef={title} initialFocus={title}
   finalFocus={focusBack} closeLabel={t('Закрыть','Close')} onClose={close}>
  {(requestClose,leaveBeforeNavigation)=><ConsentOptions locale={locale} close={requestClose}
    viewPolicy={()=>{rememberDismissal();leaveBeforeNavigation(()=>location.assign('/privacy?lang='+encodeURIComponent(locale)+'#cookies'));}}/>}
 </Sheet>;
}

function ConsentOptions({locale,close,viewPolicy}:{locale:string;close:()=>void;viewPolicy:()=>void}){
 const api=window.mpAnalyticsConsent!;
 const t=(ru:string,en:string)=>translatePair(locale,{},ru,en);
 useEffect(()=>{
  const changed=()=>{if(api.getChoice())close();};
  window.addEventListener('mp-analytics-choice',changed);
  return ()=>window.removeEventListener('mp-analytics-choice',changed);
 },[api,close]);
 const options:[AnalyticsChoice,string][]=[
  ['yes',t('Принять','Accept')],
  ['necessary',t('Принять только необходимые','Accept only necessary')],
  ['no',t('Отклонить','Decline')]
 ];
 return <div className="modal-stack cookie-preferences">
  <div className="modal-group">
   <p className="modal-copy">{t('Необходимые cookie нужны для работы сайта. С вашего разрешения мы также собираем статистику посещений. Без неё нам сложнее замечать, где у посетителей возникают трудности, и улучшать сайт.','Necessary cookies keep the site working. With your permission, we also collect visit statistics. Without them, it’s harder for us to spot problems and improve the site.')}</p>
   {location.pathname!=='/privacy'&&<a className="cookie-policy-link modal-supporting" href={'/privacy?lang='+encodeURIComponent(locale)+'#cookies'}
     onClick={event=>{if(event.button===0&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!event.altKey){event.preventDefault();viewPolicy();}}}>
     {t('Политика конфиденциальности','Privacy Policy')}
   </a>}
  </div>
  <div className="command-list">{options.map(([value,label])=>
   <button key={value} type="button" className="command-row" aria-pressed={api.getChoice()===value}
     onClick={()=>api.choose(value)}><span>{label}</span>{api.getChoice()===value&&<Icon name="check" size={18}/>}</button>)}</div>
 </div>;
}
