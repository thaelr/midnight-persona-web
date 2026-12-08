import {useEffect,useRef,useState} from 'react';
import {Sheet} from './Sheet';
import {useCopy} from '../lib/localization';

type Props={
  receiptKey:string;
  canShow:boolean;
  onShow:()=>void;
  acknowledge:()=>Promise<void>;
};

// A closed notice remains retryable until the account-scoped server receipt arrives.
export function AccountMergeNotice({receiptKey,canShow,onShow,acknowledge}:Props){
  const t=useCopy();
  const [phase,setPhase]=useState<'waiting'|'open'|'closed'>(()=>{
    try{return sessionStorage.getItem(receiptKey)==='closed'?'closed':'waiting';}catch{return 'waiting';}
  });
  const latest=useRef({onShow,acknowledge});latest.current={onShow,acknowledge};
  const shown=useRef(false);
  useEffect(()=>{
    if(phase!=='waiting'||!canShow)return;
    const show=()=>{
      if(document.visibilityState!=='visible'||shown.current)return;
      shown.current=true;latest.current.onShow();setPhase('open');
    };
    show();document.addEventListener('visibilitychange',show);
    return ()=>document.removeEventListener('visibilitychange',show);
  },[canShow,phase]);
  useEffect(()=>{
    if(phase!=='closed')return;
    let live=true,busy=false;
    const send=async()=>{
      if(!live||busy)return;
      busy=true;
      try{await latest.current.acknowledge();}
      catch{/* The server keeps the notice pending until a retry succeeds. */}
      finally{busy=false;}
    };
    void send();
    const timer=window.setTimeout(send,5_000);
    window.addEventListener('online',send);window.addEventListener('focus',send);
    return ()=>{live=false;clearTimeout(timer);window.removeEventListener('online',send);window.removeEventListener('focus',send);};
  },[phase]);
  if(phase!=='open')return null;
  return <Sheet title={t('Мы нашли два ваших аккаунта и объединили их в один','We found your two accounts and merged them into one')} onClose={()=>{
    try{sessionStorage.setItem(receiptKey,'closed');}catch{/* Server can still acknowledge this dismissal. */}
    setPhase('closed');
  }}>
    {close=><button type="button" className="account-primary" onClick={()=>close()}>{t('Понятно','Got it')}</button>}
  </Sheet>;
}
