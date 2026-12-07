import {LegalPage} from './LegalPage';
import {registerPwa} from './lib/pwa';
import {setActivity} from './lib/activity';
import React from 'react';
import {createRoot} from 'react-dom/client';
import {loadConfig} from './lib/config';
import {App} from './App';
import {AnalyticsConsent} from './components/AnalyticsConsent';
import {setDocumentLanguage,translatePair} from './lib/localization';
import './styles.css';
// A restored tab may already have a waiting worker. Read identity/drafts before voting.
setActivity('initialization',true);
async function bootstrap(){
 const path=location.pathname;
 const legalDocument=path==='/terms'?'terms':path==='/privacy'?'privacy':null;
 if(!legalDocument)await loadConfig();
 createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
   {legalDocument?<LegalPage document={legalDocument}/>:<App/>}
   <AnalyticsConsent/>
  </React.StrictMode>,
 );
 if('serviceWorker' in navigator&&import.meta.env.PROD)void registerPwa();
}

bootstrap().catch(()=>{
 let language='en';
 try{language=localStorage.getItem('mp.language')||navigator.language;}catch{}
 setDocumentLanguage(language);
 const t=(ru:string,en:string)=>translatePair(language,{},ru,en);
 const el=document.getElementById('root')!;
 el.className='fatal';
 const h=document.createElement('h1');
 h.textContent='Midnight Persona';
 const p=document.createElement('p');
 p.textContent=t('Не удалось загрузить настройки приложения. Попробуй обновить страницу.','Could not load the app settings. Please reload the page.');
 const retry=document.createElement('button');
 retry.textContent=t('Повторить','Retry');
 retry.onclick=()=>location.reload();
 el.replaceChildren(h,p,retry);
});
import './integration.css';
