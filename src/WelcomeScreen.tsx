import {useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {AnimatePresence,motion,useReducedMotion,type Transition} from 'motion/react';
import {config,safeUrl} from './lib/config';
import {isArabic,useCopy,type EnabledLanguage} from './lib/localization';
import {Icon} from './components/Icons';
import {HomeIntro, HomeLinks} from './components/PublicHome';
import type {HomeLocale} from './homeCopy';
import './welcome.css';

export type WelcomeStep='invitation'|'language'|'consent';

export type WelcomeContinuation={
 title:string;
 description:string;
 problem?:string|null;
 action:{label:string;run:()=>void};
 cancel?:{label:string;run:()=>void};
};

type WelcomeScreenProps={
 step:WelcomeStep;
 continuation?:WelcomeContinuation;
 status:ReactNode;
 languages:EnabledLanguage[];
 language:string;
 busy:boolean;
 entering:boolean;
 enterAvailable:boolean;
 googleAvailable:boolean;
 telegramAvailable:boolean;
 emailAvailable:boolean;
 onOAuth:(provider:'google'|'telegram'|'email')=>void;
 error:string;
 consentChecked:boolean;
 legalReady:boolean;
 onEnter:()=>void;
 onEnterSettled:()=>void;
 onLanguage:(locale:string)=>void;
 onConsent:()=>void;
 onConsentChange:(value:boolean)=>void;
 onPreview:()=>void;
};

const ENTER_DURATION=400;

function WelcomeMethods({children}:{children:ReactNode}){
 const group=useRef<HTMLDivElement>(null);
 const [stacked,setStacked]=useState(false);
 useLayoutEffect(()=>{
  const element=group.current;
  if(!element)return;
  const buttons=Array.from(element.children);
  const fit=()=>{
   const gap=parseFloat(getComputedStyle(element).columnGap);
   const width=buttons.reduce((total,button)=>total+button.getBoundingClientRect().width,0);
   setStacked(width+Math.max(0,buttons.length-1)*gap>element.clientWidth);
  };
  const observer=new ResizeObserver(fit);
  observer.observe(element);buttons.forEach(button=>observer.observe(button));fit();
  return ()=>observer.disconnect();
 },[children]);
 return <div className="welcome-methods" ref={group} data-stacked={stacked}>{children}</div>;
}

function WelcomeName(){
 return <h1 className="welcome-name" aria-label="Midnight Persona"><span className="welcome-name-inner wordmark-art" aria-hidden="true"/></h1>;
}

/** Presentation only: session, consent, language and routing stay in App. */
export function WelcomeScreen({step,status,continuation,languages,language,busy,entering,enterAvailable,googleAvailable,telegramAvailable,emailAvailable,onOAuth,error,consentChecked,legalReady,onEnter,onEnterSettled,onLanguage,onConsent,onConsentChange,onPreview}:WelcomeScreenProps){
 const t=useCopy(),reduce=useReducedMotion()??false;
 const homeLocale:HomeLocale=language==='ru'||language==='ar'?language:'en';
 const [glitching,setGlitching]=useState(false);
 const busyRef=useRef(false),timer=useRef<number|undefined>(undefined);
 useEffect(()=>()=>{if(timer.current!==undefined)window.clearTimeout(timer.current);},[]);
 const enter=()=>{
  if(busyRef.current||entering)return;
  busyRef.current=true;setGlitching(true);onEnter();
  const settle=()=>{busyRef.current=false;setGlitching(false);onEnterSettled();};
  if(reduce)settle();else timer.current=window.setTimeout(settle,ENTER_DURATION);
 };
 const enterTransition:Transition=reduce?{duration:0}:{duration:.16,ease:[.22,1,.36,1]};
 const exitTransition:Transition=reduce?{duration:0}:{duration:.1,ease:[.22,1,.36,1]};
 const legalUrl=(value:string)=>{const safe=safeUrl(value);if(!safe)return undefined;const url=new URL(safe);if(url.pathname==='/terms'||url.pathname==='/privacy')url.searchParams.set('lang',language);return url.href;};
 const legalLinks=<div className="legal-links">{legalUrl(config.termsUrl)?<a href={legalUrl(config.termsUrl)} target="_blank" rel="noreferrer">{t("Условия сервиса","Terms of service")}</a>:<span>{t("Условия пока недоступны","Terms are not available yet")}</span>}{legalUrl(config.privacyUrl)?<a href={legalUrl(config.privacyUrl)} target="_blank" rel="noreferrer">{t("Конфиденциальность","Privacy policy")}</a>:<span>{t("Политика пока недоступна","Privacy policy is not available yet")}</span>}</div>;
 return <main className={continuation?'welcome welcome-with-continuation':'welcome'}>
  {!config.introVideo&&!config.ambientVideo&&<div className="welcome-media" aria-hidden="true"><img src="/assets/midnight-violet-hero.webp" alt="" fetchPriority="high"/></div>}
  <div className="welcome-stage">
   {continuation?<div className="welcome-step welcome-continuation">
     <WelcomeName/>
     <h2>{continuation.title}</h2>
     {continuation.description&&<p>{continuation.description}</p>}
     {continuation.problem&&<p role="alert">{continuation.problem}</p>}
     <button type="button" className="continue-button" onClick={continuation.action.run}><span>{continuation.action.label}</span></button>
     {continuation.cancel&&<button type="button" className="text-button" onClick={continuation.cancel.run}>{continuation.cancel.label}</button>}
   </div>:status?<div className="welcome-status">{status}</div>:<AnimatePresence mode="wait" initial={false}>
    {step==='invitation'&&<motion.div key="invitation" initial={{opacity:0}} animate={{opacity:1,transition:enterTransition}} exit={{opacity:0,transition:exitTransition}} className="welcome-step invitation">
     <HomeIntro locale={homeLocale} chooser={location.pathname==='/'}/>
     <button type="button" className={`enter ${glitching?'is-glitching':''}`} data-motion-press aria-busy={entering||glitching} disabled={!enterAvailable||busy||entering} aria-label={t('ENTER','ENTER')+' · '+t('Не хочу оставлять данные','Continue as a guest')} onClick={enter}><span className="enter-text">{t('ENTER','ENTER')}</span></button>
     {(googleAvailable||telegramAvailable||emailAvailable)&&<WelcomeMethods>
      {googleAvailable&&<button type="button" aria-label={t('Продолжить с Google','Continue with Google')} disabled={busy||entering} onClick={()=>onOAuth('google')}>{t('Google','Google')}</button>}
      {telegramAvailable&&<button type="button" aria-label={t('Продолжить с Telegram','Continue with Telegram')} disabled={busy||entering} onClick={()=>onOAuth('telegram')}>{t('Telegram','Telegram')}</button>}
      {emailAvailable&&<button type="button" aria-label={t('Войти по Email','Sign in with email')} disabled={busy||entering} onClick={()=>onOAuth('email')}>{t('Email','Email')}</button>}
     </WelcomeMethods>}
     {!enterAvailable&&<button type="button" className="text-button preview-button" onClick={onPreview}>{t("Посмотреть интерфейс","Explore the interface")}<Icon name="arrow" size={16}/></button>}
     <HomeLinks locale={homeLocale} activePath={location.pathname}/>
    </motion.div>}
    {step==='language'&&<motion.div key="language" initial={{opacity:0}} animate={{opacity:1,transition:enterTransition}} exit={{opacity:0,transition:exitTransition}} className="welcome-step language-step">
     <div className="language-options">{languages.map(l=><button key={l.locale} type="button" lang={l.locale} className="language-option" disabled={busy} aria-pressed={language===l.locale} onClick={()=>onLanguage(l.locale)}><span>{l.display_name}</span></button>)}</div>
    </motion.div>}
    {step==='consent'&&<motion.div key="consent" initial={{opacity:0}} animate={{opacity:1,transition:enterTransition}} exit={{opacity:0,transition:exitTransition}} className="welcome-step">
     <div className="consent-checks">
      <label className="check-row">
       <input type="checkbox" checked={consentChecked} onChange={e=>onConsentChange(e.target.checked)}/>
       <span className="consent-box" aria-hidden="true"><span className="consent-cross"/></span>
       <span>{t("Мне есть 18 лет, и я принимаю условия сервиса.","I'm 18 or older and agree to the Terms of Service.")}</span>
      </label>
     </div>
     <button type="button" className="continue-button" disabled={!consentChecked||!legalReady||busy} onClick={onConsent}><span>{t('BEGIN','BEGIN')}</span></button>
     {!legalReady&&<p className="welcome-note" role="status">{t("Владелец ещё не добавил утверждённые тексты документов.","The owner has not added the approved documents yet.")}</p>}
     {isArabic(language)&&legalReady&&<p className="welcome-note">{t('Утверждённые документы доступны на английском языке.','The approved documents are available in English.')}</p>}
     {legalLinks}
    </motion.div>}
   </AnimatePresence>}
   {error&&<p className="welcome-error" role="alert">{error}<button type="button" className="text-button" onClick={()=>location.reload()}>{t("Повторить","Retry")}</button></p>}
  </div>
 </main>;
}
