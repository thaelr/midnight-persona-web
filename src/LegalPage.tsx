import {useEffect,useLayoutEffect,useState} from 'react';
import {legalContent,legalEdition} from './legal/content';
import {localeLanguage} from './lib/auth';
import {setActivity} from './lib/activity';
import {setDocumentLanguage,translatePair} from './lib/localization';
import {openCookieSettings} from './lib/analyticsPrompt';

const languages=['ru','en','ar'];
function readLanguage(){
 const query=new URLSearchParams(location.search).get('lang');
 if(query&&languages.includes(query))return query;
 try{return localeLanguage(localStorage.getItem('mp.language')||navigator.language)||'en';}catch{return 'en';}
}

export function LegalPage({document}:{document:'terms'|'privacy'}){
 const [language,setLanguage]=useState(readLanguage);
 const edition=legalEdition(language);
 const content=legalContent[document][edition];
 const t=(ru:string,en:string)=>translatePair(language,{},ru,en);
 const titles={terms:t('Пользовательское соглашение','Terms of Service'),privacy:t('Политика конфиденциальности','Privacy Policy')};
 const other=document==='terms'?'privacy':'terms';
 useLayoutEffect(()=>setDocumentLanguage(language),[language]);
 useEffect(()=>{setActivity('initialization',false);const back=()=>setLanguage(readLanguage());window.addEventListener('popstate',back);return()=>window.removeEventListener('popstate',back);},[]);
 const select=(locale:string)=>{
  const url=new URL(location.href);url.searchParams.set('lang',locale);history.pushState(null,'',url);
  setLanguage(locale);try{localStorage.setItem('mp.language',locale);}catch{}
 };
 return <main className="legal-page">
  <a href="/">Midnight Persona</a>
  <nav aria-label={t('Язык','Language')}>{languages.map(l=><button key={l} lang={l} aria-pressed={language===l} onClick={()=>select(l)}>{l==='ar'?'العربية':l.toUpperCase()}</button>)}</nav>
  <h1>{titles[document]}</h1>
  {document==='privacy'&&window.mpAnalyticsConsent&&<section id="cookies" className="modal-group cookie-policy-settings">
   <button type="button" aria-haspopup="dialog" onClick={openCookieSettings}>{t('Настройки cookie','Cookie settings')}</button>
   <p>{t('Если разрешить аналитические cookie, статистику посещений получают','If you allow analytics cookies, visit statistics are shared with')}{' '}
    <a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noopener noreferrer"><bdi dir="ltr">Google Analytics</bdi></a>{' '}
    {t('и','and')}{' '}<a href="https://yandex.ru/legal/confidential/" target="_blank" rel="noopener noreferrer">{t('Яндекс Метрика','Yandex Metrica')}</a>.
   </p>
  </section>}
  {content.trim()?<>{language!==edition&&<p>{t('Утверждённые документы доступны на английском языке.','The approved documents are available in English.')}</p>}<article lang={edition} dir="ltr">{content}</article></>:
   <p role="status">{t('Утверждённый текст ещё не добавлен владельцем. Документ пока не опубликован.','The owner has not added the approved text yet. This document is not published yet.')}</p>}
  <a href={`/${other}?lang=${language}`}>{titles[other]}</a>
 </main>;
}
