import {createContext,useRef,useState,type ReactNode,type Ref,type SyntheticEvent} from 'react';
import {Drawer} from '@base-ui/react/drawer';
import {useCopy} from '../lib/localization';
import {useOverlayBack} from '../lib/overlayBack';
import {Icon} from './Icons';
import './sheet.css';
import './popup-offer.css';

// Apply the library's exclusion before it considers a touch/pen gesture. This also
// covers controls rendered later by purchase/profile content without changing it.
function ignoreControlSwipe(event:SyntheticEvent<HTMLDivElement>){
 const target=event.target instanceof Element?event.target:null;
 const control=target?.closest('button,a,input,textarea,select,label,[role="button"],[contenteditable="true"]');
 if(control&&event.currentTarget.contains(control)&&!control.hasAttribute('data-base-ui-swipe-ignore'))control.setAttribute('data-base-ui-swipe-ignore','');
}

type RequestClose = (afterClose?:()=>void)=>void;
export const SheetPopoverContext=createContext<{
 open:boolean;
 setPopoverActive:(active:boolean)=>void;
}|null>(null);

type SheetProps = {
 title:string;
 onClose:()=>void;
 children:ReactNode|((requestClose:RequestClose,leaveBeforeNavigation:(next:()=>void)=>void,open:boolean)=>ReactNode);
 layout?:'voting';
 blur?:boolean;
 titleRef?:Ref<HTMLHeadingElement>;
 closeLabel?:string;
 initialFocus?:Drawer.Popup.Props['initialFocus'];
 finalFocus?:Drawer.Popup.Props['finalFocus'];
 checkoutHeader?:{onBack?:()=>void;backRef?:Ref<HTMLButtonElement>;hideTitle?:boolean};
};

export function Sheet({title,onClose,children,layout,blur=true,titleRef,closeLabel,initialFocus,finalFocus,checkoutHeader}:SheetProps){
 const t=useCopy();
 const [open,setOpen]=useState(true);
 const [popoverActive,setPopoverActive]=useState(false);
 const closing=useRef(false),closed=useRef(false),close=useRef(onClose),afterClose=useRef<(()=>void)|undefined>(undefined);
 close.current=onClose;
 const requestClose:RequestClose=callback=>{
  if(closing.current)return;
  closing.current=true;
  afterClose.current=callback;
  setOpen(false);
 };
 const voting=layout==='voting';
 const guardSwipe=(event:SyntheticEvent<HTMLDivElement>)=>{
  if(!voting)event.currentTarget.toggleAttribute('data-base-ui-swipe-ignore',matchMedia('(min-width:601px)').matches);
  ignoreControlSwipe(event);
 };
 // History remains owned by this hook through the exit. Base UI owns focus,
 // scroll locking and gesture arbitration, and never writes our history entry.
 const leaveBeforeNavigation=useOverlayBack(true,requestClose);
 return <Drawer.Root open={open} swipeDirection="down" disablePointerDismissal={popoverActive} onOpenChange={next=>{if(!next)requestClose();}} onOpenChangeComplete={next=>{
   if(!next&&!closed.current){closed.current=true;close.current();afterClose.current?.();}
  }}>
  <Drawer.VirtualKeyboardProvider><Drawer.Portal>
   <Drawer.Backdrop className="drawer-sheet-backdrop" data-layout={layout} data-no-blur={blur?undefined:''}/>
   <Drawer.Viewport className="drawer-sheet-viewport" data-layout={layout}>
    <Drawer.Popup className="modal-sheet" data-layout={layout} initialFocus={initialFocus} finalFocus={finalFocus} onPointerDownCapture={guardSwipe} onTouchStartCapture={guardSwipe}>
     <div className="sheet-grip" aria-hidden="true"/>
     <header className={checkoutHeader?'sheet-checkout-header':undefined}>
      {checkoutHeader?.onBack&&<button type="button" ref={checkoutHeader.backRef} className="icon-button sheet-checkout-back" aria-label={t('Назад','Back')} onClick={checkoutHeader.onBack} data-base-ui-swipe-ignore><Icon name="back" size={18}/></button>}
      <Drawer.Title render={<h2 ref={titleRef} tabIndex={titleRef?-1:undefined} className={checkoutHeader?.hideTitle?'sheet-checkout-name':undefined}/>}>{title}</Drawer.Title>
      <Drawer.Close className="icon-button" aria-label={closeLabel??t('Закрыть','Close')} data-base-ui-swipe-ignore><Icon name="close" size={voting?22:18}/></Drawer.Close>
     </header>
     <Drawer.Content className="sheet-content" data-base-ui-swipe-ignore="x">
      <SheetPopoverContext.Provider value={{open,setPopoverActive}}>{typeof children==='function'?children(requestClose,leaveBeforeNavigation,open):children}</SheetPopoverContext.Provider>
     </Drawer.Content>
    </Drawer.Popup>
   </Drawer.Viewport>
  </Drawer.Portal></Drawer.VirtualKeyboardProvider>
 </Drawer.Root>;
}
