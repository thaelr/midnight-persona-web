export type AnalyticsChoice='yes'|'necessary'|'no';
declare global {
 interface Window {
  mpAnalyticsConsent?:{getChoice:()=>AnalyticsChoice|null;choose:(choice:AnalyticsChoice)=>void;canPromptHere:()=>boolean};
 }
}
export const openCookieSettingsEvent='mp-analytics-settings';
export function openCookieSettings(){window.dispatchEvent(new Event(openCookieSettingsEvent));}
export function promptDismissed(){
 try{return sessionStorage.getItem('mp.analytics.dismissed')==='1';}catch{return false;}
}
export function rememberDismissal(){
 try{sessionStorage.setItem('mp.analytics.dismissed','1');}catch{/* Applies within this document. */}
}
