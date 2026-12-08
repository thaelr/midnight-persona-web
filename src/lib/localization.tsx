import arabicWeb from '../../localization/ar/web.json';
import arabicCommerce from '../../localization/ar/commerce.json';
import englishWeb from '../../localization/en/web.json';
import englishCommerce from '../../localization/en/commerce.json';
import russianWeb from '../../localization/ru/web.json';
import russianCommerce from '../../localization/ru/commerce.json';
import {createContext,useCallback,useContext,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {useQuery} from '@tanstack/react-query';
import type {Gateway} from './gateway';
import {config} from './config';
import {localeLanguage} from './auth';
import {homeChooserCopy,homeCopy,homeLocales,homeOrigin} from '../homeCopy';
export type EnabledLanguage={locale:string;display_name:string};
type Dictionary=Record<string,unknown>;
const fallback=[{locale:'ru',display_name:'Русский'},{locale:'en',display_name:'English'},{locale:'ar',display_name:'العربية'}];
type LocaleState={language:string;setLanguage:(v:string,manual?:boolean)=>void;manual:boolean;languages:EnabledLanguage[];languagesReady:boolean;languageError:boolean;retryLanguages:()=>void;copies:Record<string,Dictionary>};
const LocaleContext=createContext<LocaleState>({language:'en',setLanguage:()=>{},manual:false,languages:fallback,languagesReady:true,languageError:false,retryLanguages:()=>{},copies:{}});
const bundledCopy:Record<string,Record<string,Dictionary>>={
 ru:{web:russianWeb,commerce:russianCommerce},
 en:{web:englishWeb,commerce:englishCommerce},
 ar:{web:arabicWeb,commerce:arabicCommerce},
};
export const isArabic=(language:string)=>language.toLowerCase().split(/[-_]/)[0]==='ar';
export function setDocumentLanguage(language:string){
 document.documentElement.lang=language;
 document.documentElement.dir=isArabic(language)?'rtl':'ltr';
}
function homeLanguage(pathname:string){
 return homeLocales.find(locale=>pathname==='/'+locale+'/'||pathname==='/'+locale||pathname==='/'+locale+'/index.html');
}
export function initialLanguage(){
 const fixed=homeLanguage(location.pathname);
 if(fixed)return fixed;
 try{
  const saved=localStorage.getItem('mp.language');
  if(saved)return saved;
 }catch{/* Browser preferences also work when storage is disabled. */}
 return localeLanguage(navigator.language)||'en';
}
function rememberLanguage(language:string){
 try{localStorage.setItem('mp.language',language);}catch{/* The current tab can still switch languages. */}
}
function updateHomePath(pathname:string){
 if(location.pathname===pathname)return;
 history.replaceState(history.state,'',pathname+location.search+location.hash);
 window.dispatchEvent(new Event('mp-home-path'));
}
function updateHomeMetadata(language:string){
 const fixed=homeLanguage(location.pathname);
 if(!fixed&&location.pathname!=='/'&&location.pathname!=='/index.html')return;
 const active=homeLocales.find(locale=>locale===language)??'en';
 const copy=fixed?homeCopy[fixed]:homeChooserCopy[active];
 document.title=copy.title;
 document.querySelector('meta[name="description"]')?.setAttribute('content',copy.description);
 document.querySelector('link[rel="canonical"]')?.setAttribute('href',homeOrigin+(fixed?'/'+fixed+'/':'/'));
}
export function translatePair(locale:string,copy:Dictionary,ru:string,en:string,namespace='web'):string{
 const value=copy[en];
 if(typeof value==='string'&&value.trim())return value;
 const language=locale.toLowerCase().split(/[-_]/)[0];
 const bundled=bundledCopy[language]?.[namespace]?.[en];
 if(typeof bundled==='string'&&bundled.trim())return bundled;
 return language==='ru'?ru:en;
}
export function LocalizationProvider({gateway,children}:{gateway:Gateway;children:ReactNode}){
 const [manual,setManual]=useState(()=>{try{return !!localStorage.getItem('mp.language');}catch{return false;}});
 const [language,change]=useState(initialLanguage);
 const chosenPath=useRef<string|null>(null);
 useLayoutEffect(()=>{
  const initial=homeLanguage(location.pathname);
  if(initial)rememberLanguage(initial);
  updateHomeMetadata(initialLanguage());
  // Closing a sheet or going back through app tabs can restore an older same-document URL.
  // Public language links do a full navigation and get their own document.
  const restorePath=()=>{if(chosenPath.current)updateHomePath(chosenPath.current);};
  window.addEventListener('popstate',restorePath,true);
  return ()=>window.removeEventListener('popstate',restorePath,true);
 },[]);
 const setLanguage=useCallback((value:string,explicit=true)=>{
  const fixed=homeLanguage(location.pathname);
  if(fixed&&!explicit)return;
  if(explicit&&(fixed||location.pathname==='/'||location.pathname==='/index.html')){
   const locale=homeLocales.find(locale=>locale===value);
   chosenPath.current=locale?'/'+locale+'/':'/';
   updateHomePath(chosenPath.current);
  }
  updateHomeMetadata(value);
  change(value);
  setManual(true);
  rememberLanguage(value);
 },[]);
 const list=useQuery({queryKey:['public',config.apiBaseUrl,'languages'],queryFn:({signal})=>gateway.localizations(signal),enabled:!!config.apiBaseUrl,staleTime:300_000,gcTime:600_000,refetchInterval:60_000});
 const web=useQuery({queryKey:['public',config.apiBaseUrl,'copy',language,'web'],queryFn:({signal})=>gateway.localization(language,'web',signal),enabled:!!config.apiBaseUrl,staleTime:60_000,gcTime:300_000});
 const commerce=useQuery({queryKey:['public',config.apiBaseUrl,'copy',language,'commerce'],queryFn:({signal})=>gateway.localization(language,'commerce',signal),enabled:!!config.apiBaseUrl,staleTime:60_000,gcTime:300_000});
 const configured=Array.isArray(list.data?.languages)?list.data.languages.filter(l=>typeof l?.locale==='string'&&/^[a-z][a-z0-9-]*$/.test(l.locale)&&typeof l.display_name==='string'):[];
 const languages=configured.length?configured:fallback;
 const copies=useMemo(()=>({
  web:web.data?.locale===language&&web.data.namespace==='web'?web.data.copy:{},
  commerce:commerce.data?.locale===language&&commerce.data.namespace==='commerce'?commerce.data.copy:{}
 }),[language,web.data,commerce.data]);
 return <LocaleContext.Provider value={{language,setLanguage,manual,languages,languagesReady:true,languageError:list.isError,retryLanguages:()=>void list.refetch(),copies}}>{children}</LocaleContext.Provider>;
}
export const useLocalization=()=>useContext(LocaleContext);
type ProductTypeCopy=Record<string,unknown>&{panel?:Record<string,string>;title?:string;compact_title?:string;description?:string};
const objectCopy=(value:unknown):Dictionary|undefined=>value&&typeof value==='object'&&!Array.isArray(value)?value as Dictionary:undefined;
/** Server Web product copy overrides the bundled fallback, including contextual panel titles. */
export function productTypeCopy(language:string,copy:Dictionary,type:string):ProductTypeCopy|undefined{
 const languageKey=language.toLowerCase().split(/[-_]/)[0];
 const server=objectCopy(objectCopy(copy.product_types)?.[type]);
 const bundled=objectCopy(objectCopy(bundledCopy[languageKey]?.web?.product_types)?.[type]);
 if(!server&&!bundled)return undefined;
 const merged:ProductTypeCopy={...bundled,...server} as ProductTypeCopy;
 const panel={...objectCopy(bundled?.panel),...objectCopy(server?.panel)};
 if(Object.keys(panel).length)merged.panel=panel as Record<string,string>;
 return merged;
}
export function fillDays(value:string|undefined,days:number|string|null|undefined):string|undefined{
 return value?.replaceAll('{days}',String(days??''));
}
/** Reads a nested string from a server copy tree; missing or blank values stay absent. */
export function copyText(copy:Dictionary,path:readonly string[]):string|undefined{
 let value:unknown=copy;
 for(const key of path){
  if(typeof value!=='object'||value===null)return undefined;
  value=(value as Record<string,unknown>)[key];
 }
 return typeof value==='string'&&value.trim()?value:undefined;
}
export function useCopy(namespace='web'){const {language,copies}=useLocalization();return useMemo(()=>(ru:string,en:string)=>translatePair(language,copies[namespace]??{},ru,en,namespace),[language,copies,namespace]);}
