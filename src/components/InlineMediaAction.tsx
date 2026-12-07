import {createContext,useContext,useId,useLayoutEffect,useRef,type ReactNode,type RefObject} from 'react';
import type {Money} from '../lib/types';
import {useCopy,useLocalization} from '../lib/localization';
import {Icon} from './Icons';

export const MediaConfirmationContext=createContext<{
 selected:string|null;
 pending:string|null;
 openedEyes:Set<string>;
 revision:RefObject<number>;
 select:(id:string)=>void;
 clear:(id?:string)=>void;
 submit:(id:string,action:()=>void)=>void;
}|null>(null);

export function InlineMediaAction({identity,price,disabled,onSelect,children,offer,sku,autoSelect}:{
 identity:string;
 price?:Money;
 disabled?:boolean;
 onSelect:()=>void;
 children:ReactNode;
 offer?:boolean;
 sku?:string;
 autoSelect?:number;
}){
 const confirmation=useContext(MediaConfirmationContext)!;
 const t=useCopy(),{language}=useLocalization(),id=useId(),button=useRef<HTMLButtonElement>(null);
 const key=id+identity;
 const {clear,select,revision}=confirmation;
 const armed=!!price&&confirmation.selected===key;
 const pending=confirmation.pending===key;
 useLayoutEffect(()=>()=>clear(key),[clear,key]);
 useLayoutEffect(()=>{
  if(price&&autoSelect!==undefined&&revision.current===autoSelect)select(key);
 },[autoSelect,key,price,revision,select]);
 const pay=price&&t('Оплатить {amount} CRD','Pay {amount} CRD')
  .replace('{amount}',new Intl.NumberFormat(language).format(Number(price.amount)));
 const cancel=()=>{
  revision.current++;
  clear(key);
  button.current?.focus({preventScroll:true});
 };
 return <div className="inline-media-action" data-media-action onKeyDown={event=>{
  if(event.key!=='Escape'||!armed)return;
  event.preventDefault();event.stopPropagation();cancel();
 }}>
  <button ref={button} type="button" className={offer?'command-row popup-offer popup-offer--inline':'panel-action'}
   data-offer-sku={sku} disabled={disabled||pending} aria-busy={pending||undefined}
   {...(armed||pending?{'data-confirming':'','aria-label':pending?t('Подождём…','One moment…'):pay}: {})}
   onClick={()=>{
    if(price&&!armed){confirmation.select(key);return;}
    confirmation.submit(key,onSelect);
   }}>
   {children}
   {(armed||pending)&&<span className="inline-media-confirmation" aria-hidden="true">
    {pending?t('Подождём…','One moment…'):pay}
   </span>}
  </button>
  {armed&&!pending&&<button type="button" className="inline-media-cancel" aria-label={t('Отмена','Cancel')} onClick={cancel}>
   <Icon name="close" size={18}/>
  </button>}
 </div>;
}
