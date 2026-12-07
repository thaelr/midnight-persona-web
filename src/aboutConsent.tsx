// Keep the public About pages static for returning visitors.
import {promptDismissed} from './lib/analyticsPrompt';
if(window.mpAnalyticsConsent?.canPromptHere()&&!window.mpAnalyticsConsent.getChoice()&&!promptDismissed()){
 void Promise.all([import('react-dom/client'),import('./components/AnalyticsConsent')]).then(([{createRoot},{AnalyticsConsent}])=>{
  const host=document.createElement('div');
  document.body.append(host);
  createRoot(host).render(<AnalyticsConsent/>);
 });
}
