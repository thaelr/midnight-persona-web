import {useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {isArabic,useCopy,type EnabledLanguage} from '../lib/localization';
import {Icon} from './Icons';

type BrandHeaderProps={language:string;languages:EnabledLanguage[];onLanguage:(locale:string)=>void;onHome:()=>void};

/** Moon-only header. Hover reveals the wordmark on fine pointers; touch toggles it. */
export function BrandHeader({language,languages,onLanguage,onHome}:BrandHeaderProps){
 const t=useCopy(),ref=useRef<HTMLButtonElement>(null),[open,setOpen]=useState(false);
 const languageControl=useRef<HTMLDivElement>(null),languageTrigger=useRef<HTMLButtonElement>(null);
 const languageOptions=useRef<HTMLDivElement>(null),languageContrast=useRef<HTMLDivElement>(null);
 const [languageOpen,setLanguageOpen]=useState(false),languageOptionsId=useId();
 const [backdrop,setBackdrop]=useState<HTMLElement|null>(null);
 const direction=isArabic(language)?'rtl':'ltr';
 const [coarse,setCoarse]=useState(()=>typeof matchMedia==='function'&&matchMedia('(hover: none)').matches);
 useEffect(()=>{const query=matchMedia('(hover: none)');const update=()=>setCoarse(query.matches);query.addEventListener('change',update);return()=>query.removeEventListener('change',update);},[]);
 useEffect(()=>{if(!open)return;const close=(event:PointerEvent)=>{if(!ref.current?.contains(event.target as Node))setOpen(false);};document.addEventListener('pointerdown',close);return()=>document.removeEventListener('pointerdown',close);},[open]);
 useLayoutEffect(()=>{
  if(CSS.supports('mix-blend-mode','difference'))setBackdrop(document.getElementById('ambient-backdrop'));
 },[]);
 useLayoutEffect(()=>{
  const options=languageOptions.current,contrast=languageContrast.current;
  if(!options||!contrast)return;
  // Blend the decorative text with the video outside the header's stacking context.
  const align=()=>{
   const bounds=options.getBoundingClientRect();
   contrast.style.left=`${bounds.left}px`;
   contrast.style.top=`${bounds.top}px`;
   contrast.style.visibility=bounds.width&&bounds.height?'visible':'hidden';
  };
  align();
  const frame=requestAnimationFrame(align);
  const observer=new ResizeObserver(align);
  observer.observe(options);
  window.addEventListener('resize',align);
  return()=>{
   cancelAnimationFrame(frame);
   observer.disconnect();
   window.removeEventListener('resize',align);
  };
 },[backdrop,direction]);
 useEffect(()=>{
  if(!languageOpen)return;
  const dismiss=(event:PointerEvent)=>{if(!languageControl.current?.contains(event.target as Node))setLanguageOpen(false);};
  const escape=(event:KeyboardEvent)=>{
   if(event.key!=='Escape'||event.defaultPrevented)return;
   event.preventDefault();
   setLanguageOpen(false);
   languageTrigger.current?.focus();
  };
  document.addEventListener('pointerdown',dismiss);
  document.addEventListener('keydown',escape);
  return()=>{
   document.removeEventListener('pointerdown',dismiss);
   document.removeEventListener('keydown',escape);
  };
 },[languageOpen]);
 const activate=()=>{if(coarse){setOpen(value=>!value);return;}onHome();};
 const selectLanguage=(locale:string)=>{
  setLanguageOpen(false);
  languageTrigger.current?.focus();
  if(locale!==language)onLanguage(locale);
 };
 const languageLabel=t('Изменить язык','Change language');
 return <header className="app-header">
  <button ref={ref} type="button" className={`brand-mark${open?' is-open':''}`} onClick={activate} aria-label="Midnight Persona" aria-expanded={coarse?open:undefined}>
   <span className="brand-wordmark wordmark-art" aria-hidden="true"/>
   <span className="brand-moon" aria-hidden="true">
    <svg viewBox="0 0 64 64" focusable="false">
     <path d="M49 37A23 23 0 0 1 27 15a22 22 0 1 0 22 22Z" fill="var(--accent)"/>
     <circle cx="46" cy="17" r="3" fill="var(--paper)"/>
    </svg>
   </span>
  </button>
  <div className="header-right">
   <div ref={languageControl} className="language-reveal" data-open={languageOpen}>
    <button ref={languageTrigger} type="button" className="language-switch" data-motion-press aria-label={languageLabel}
     aria-expanded={languageOpen} aria-controls={languageOptionsId} onClick={()=>setLanguageOpen(value=>!value)}>
     <span className="language-switch-code" dir="ltr" aria-hidden="true">{language.toUpperCase()}</span>
     <Icon name="globe" size={16}/>
    </button>
    <div key={`language-options:${direction}`} ref={languageOptions} id={languageOptionsId} className="language-reveal-options"
     role="group" aria-label={languageLabel} inert={!languageOpen} data-adaptive-contrast={backdrop?true:undefined}>
     {languages.map(({locale,display_name})=><button key={locale} type="button" lang={locale} dir="ltr"
      aria-label={display_name} aria-pressed={locale===language} onClick={()=>selectLanguage(locale)}>
      <span className="underline-reveal">{locale.toUpperCase()}</span>
     </button>)}
    </div>
    {backdrop&&createPortal(
     <div ref={languageContrast} className="language-reveal-options language-reveal-contrast" aria-hidden="true"
      dir={direction} data-open={languageOpen}>
      {languages.map(({locale})=><span className="language-reveal-code" key={locale} lang={locale} dir="ltr"
       data-active={locale===language}>{locale.toUpperCase()}</span>)}
     </div>,backdrop,`language-contrast:${direction}`)}
   </div>
  </div>
 </header>;
}
