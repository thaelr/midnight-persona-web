import {useEffect,useRef,useState} from 'react';
import {Menu} from '@base-ui/react/menu';
import {isArabic,useCopy,type EnabledLanguage} from '../lib/localization';
import {Icon} from './Icons';

type BrandHeaderProps={language:string;languages:EnabledLanguage[];onLanguage:(locale:string)=>void;onHome:()=>void};

/** Moon-only header. Hover reveals the wordmark on fine pointers; touch toggles it. */
export function BrandHeader({language,languages,onLanguage,onHome}:BrandHeaderProps){
 const t=useCopy(),ref=useRef<HTMLButtonElement>(null),[open,setOpen]=useState(false);
 const [coarse,setCoarse]=useState(()=>typeof matchMedia==='function'&&matchMedia('(hover: none)').matches);
 useEffect(()=>{const query=matchMedia('(hover: none)');const update=()=>setCoarse(query.matches);query.addEventListener('change',update);return()=>query.removeEventListener('change',update);},[]);
 useEffect(()=>{if(!open)return;const close=(event:PointerEvent)=>{if(!ref.current?.contains(event.target as Node))setOpen(false);};document.addEventListener('pointerdown',close);return()=>document.removeEventListener('pointerdown',close);},[open]);
 const activate=()=>{if(coarse){setOpen(value=>!value);return;}onHome();};
 return <header className="app-header">
  <button ref={ref} type="button" className={`brand-mark${open?' is-open':''}`} onClick={activate} aria-label="Midnight Persona" aria-expanded={coarse?open:undefined}>
   <span className="brand-wordmark" aria-hidden="true"><img src="/assets/midnight-persona.svg" alt=""/></span>
   <span className="brand-moon" aria-hidden="true"><img src="/assets/moon.svg" alt=""/></span>
  </button>
  <div className="header-right"><Menu.Root modal={false}>
   <Menu.Trigger type="button" className="language-switch" aria-label={t('Изменить язык','Change language')}>{language.toUpperCase()}<Icon name="globe" size={16}/></Menu.Trigger>
   <Menu.Portal>
    <Menu.Positioner className="language-menu-positioner" side="bottom" align={isArabic(language)?'start':'end'} sideOffset={8} collisionPadding={12}>
     <Menu.Popup className="language-menu">
      <Menu.RadioGroup value={language}>
       {languages.map(({locale,display_name})=><Menu.RadioItem key={locale} value={locale} closeOnClick className="language-menu-item" onClick={()=>{if(locale!==language)onLanguage(locale);}}>
        <span className="language-menu-name">{display_name}</span>
        <span className="language-menu-indicator" aria-hidden="true">{locale===language?<Icon name="check" size={14}/>:null}</span>
       </Menu.RadioItem>)}
      </Menu.RadioGroup>
     </Menu.Popup>
    </Menu.Positioner>
   </Menu.Portal>
  </Menu.Root></div>
 </header>;
}
