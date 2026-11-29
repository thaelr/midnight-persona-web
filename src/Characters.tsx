import {isArabic,useCopy,copyText} from './lib/localization';
import {useEffect,useLayoutEffect,useState,useRef,useCallback,useId,type ReactNode,type Ref} from 'react';
import {createPortal} from 'react-dom';
import {motion,AnimatePresence,LayoutGroup,animate,useMotionValue,useMotionValueEvent,useTransform,useReducedMotion,useIsPresent,type MotionProps,type MotionValue,type PanInfo,type Transition} from 'motion/react';
import {useQuery} from '@tanstack/react-query';
import type {WebCharacter} from './lib/types';
import {config,safeUrl} from './lib/config';
import {cardDescription,characterBiography,descriptionBody} from './lib/cardDescription';
import type {Gateway} from './lib/gateway';
import {Icon} from './components/Icons';
import {carouselTransition,sharedTransition,shortTransition,reducedTransition} from './lib/motion';
import './catalog-motion.css';

type Props={characters:WebCharacter[];language:string;selected:number|null;onSelect:(id:number)=>void;onBack:()=>void;onStart:(c:WebCharacter,mode:'fast'|'roleplay')=>void;onVote:()=>void;loading:boolean;error:string|null;onRetry:()=>void;offline?:boolean;gateway:Gateway};
type Mode='swipe'|'grid';
const wrap=(n:number,count:number)=>((n%count)+count)%count;
const clamp=(value:number,min:number,max:number)=>Math.min(max,Math.max(min,value));
const distance=(index:number,position:number,count:number)=>wrap(index-position+count/2,count)-count/2;
/** Nearest cyclic offset; at exactly half a cycle the photo ahead is the back card. */
const galleryDistance=(index:number,position:number,count:number)=>{
 if(count<1)return index-position;
 const raw=index-position;
 let value=raw-Math.round(raw/count)*count;
 if(Math.abs(value+count/2)<1e-9)value+=count;
 return value;
};
const read=(key:string)=>{try{return localStorage.getItem(key);}catch{return null;}};
const webGallery='https://wkwxefckzwdlfrariqqn.supabase.co/storage/v1/object/public/menu_gallery/';
const webMain:Record<number,string>={1:'Vivian_web_main.webp',2:'Yuffie_web_main.webp',3:'Eva_web_main.webp',4:'Nicole_web_main.webp'};
const webCharacter:Record<number,string>={1:'Vivian_web_character.webp',2:'Yuffie_web_character.webp',3:'Eva_web_character.webp',4:'Nicole_web_character.webp'};
const keyOf=(c:WebCharacter)=>String(c.character_i);
const catalogPhoto=(c:WebCharacter)=>webMain[c.character_i]?webGallery+webMain[c.character_i]:c.image_url;
const ages:Record<number,number>={1:26,2:23,3:25,4:39};
function visible(node:HTMLElement|null,container?:HTMLElement|null){if(!node?.isConnected)return false;const r=node.getBoundingClientRect(),c=container?.getBoundingClientRect();return r.width>0&&r.height>0&&r.bottom>Math.max(0,c?.top??0)&&r.top<Math.min(innerHeight,c?.bottom??innerHeight)&&r.right>0&&r.left<innerWidth;}
function OpenArrow({className,direction='upRight',ref}:{className:string;direction?:'upRight'|'back';ref?:Ref<HTMLSpanElement>}){
 const maskId=useId();
 const backHover=className==='detail-return-arrow';
 const icon=<Icon name={direction} size={backHover?26:18} style={{strokeWidth:2.8}}/>;
 return <span ref={ref} className={`catalog-open-arrow ${className}`} aria-hidden="true">
  {!backHover&&icon}
  {(backHover||className==='detail-mode-open')&&<svg className={backHover?'detail-return-fill':'detail-arrow-fill'} viewBox={backHover?'0 0 48 48':undefined} aria-hidden="true">
   <defs>
    <mask id={maskId} x="0" y="0" width="100%" height="100%" maskContentUnits="userSpaceOnUse">
     <rect width="100%" height="100%" fill="white"/>
     <g className={backHover?'detail-return-cutout':'detail-arrow-cutout'} transform={backHover?'translate(11 11)':undefined}>{icon}</g>
    </mask>
   </defs>
   <rect width="100%" height="100%" rx={backHover?6:undefined} fill="currentColor" mask={`url(#${maskId})`}/>
  </svg>}
  {direction==='back'&&<svg className="detail-return-outline" viewBox="0 0 48 48" aria-hidden="true">
   <rect x=".75" y=".75" width="46.5" height="46.5" rx="5.25" fill="none" stroke="currentColor" strokeWidth="1.5"/>
  </svg>}
  {className==='detail-mode-open'&&<svg className="detail-mode-outline" viewBox="0 0 32 32" aria-hidden="true">
   <rect x=".75" y=".75" width="30.5" height="30.5" rx="5.25" fill="none" stroke="currentColor" strokeWidth="1.5"/>
  </svg>}
 </span>;
}
function DetailBackButton({label,onClick,animation}:{label:string;onClick:()=>void;animation:Pick<MotionProps,'initial'|'animate'|'transition'>}){
 const present=useIsPresent(),button=useRef<HTMLButtonElement>(null),contrast=useRef<HTMLSpanElement>(null);
 const [backdrop,setBackdrop]=useState<HTMLElement|null>(null);
 useLayoutEffect(()=>{
  if(CSS.supports('mix-blend-mode','difference'))setBackdrop(document.getElementById('ambient-backdrop'));
 },[]);
 useLayoutEffect(()=>{
  const control=button.current,layer=contrast.current,positioner=control?.parentElement,scrollport=control?.closest('.catalog-detail');
  if(!control||!layer||!positioner||!scrollport)return;
  // Paint beside the video while keeping the actual control in the scrolling detail view.
  const align=()=>{
   const bounds=control.getBoundingClientRect(),clip=scrollport.getBoundingClientRect();
   layer.style.left=`${bounds.left}px`;
   layer.style.top=`${bounds.top}px`;
   layer.style.width=`${bounds.width}px`;
   layer.style.height=`${bounds.height}px`;
   layer.style.clipPath=`inset(${Math.max(0,clip.top-bounds.top)}px ${Math.max(0,bounds.right-clip.right)}px ${Math.max(0,bounds.bottom-clip.bottom)}px ${Math.max(0,clip.left-bounds.left)}px)`;
  };
  align();
  const observer=new ResizeObserver(align);
  observer.observe(scrollport);
  observer.observe(positioner);
  scrollport.addEventListener('scroll',align,{passive:true});
  window.addEventListener('resize',align);
  return()=>{
   observer.disconnect();
   scrollport.removeEventListener('scroll',align);
   window.removeEventListener('resize',align);
  };
 },[backdrop,present]);
 const adaptive=Boolean(backdrop&&present);
 return <>
  <motion.button ref={button} type="button" className="detail-return" {...animation} aria-label={label} onClick={onClick} data-motion-press data-adaptive-contrast={adaptive||undefined}>
   {!adaptive&&<OpenArrow className="detail-return-default" direction="back"/>}
   <OpenArrow className="detail-return-arrow" direction="back"/>
  </motion.button>
  {backdrop&&present&&createPortal(<OpenArrow ref={contrast} className="detail-return-contrast" direction="back"/>,backdrop)}
 </>;
}
function ModeAction({icon,name,hint,busy,onClick}:{icon:'fast'|'roleplay';name:string;hint?:string;busy:boolean;onClick:()=>void}){
 return <button className={hint?'detail-mode detail-mode-with-description':'detail-mode'} disabled={busy} onClick={onClick}>
  <img className="detail-mode-icon" src={`/assets/mode-${icon}.svg`} alt="" width={40} height={40}/>
  <span className="detail-mode-copy">
   <span className="detail-mode-name">{name}</span>
   {hint&&<span className="detail-mode-description">{hint}</span>}
  </span>
  <OpenArrow className="detail-mode-open"/>
 </button>;
}
function Photo({character,layoutId,url=character.image_url,decorative}:{character:WebCharacter;layoutId?:string;url?:string|null;decorative?:boolean}){
 const reduce=useReducedMotion(),source=safeUrl(url),[failed,setFailed]=useState(false);useEffect(()=>setFailed(false),[source]);
 return <motion.div className="portrait" layoutId={layoutId} transition={reduce?reducedTransition:sharedTransition} data-photo-id={character.character_i} aria-hidden={decorative||undefined}>{source&&!failed?<img src={source} alt={decorative?'':character.name} draggable={false} onError={()=>setFailed(true)}/>:<div className="portrait-empty"><span>{character.name.slice(0,1)}</span><small>Midnight Persona</small></div>}</motion.div>;
}
/** One photo in the detail stack. The front card exits sideways while the back card settles in. */
function GalleryLayer({character,url,index,count,position,width,axis,front,layoutId}:{character:WebCharacter;url:string|null;index:number;count:number;position:MotionValue<number>;width:number;axis:number;front:boolean;layoutId?:string}){
 const d=useTransform(position,p=>galleryDistance(index,p,count));
 const x=useTransform(d,[-1,0,1],[-width*.85*axis,0,Math.min(width*.05808,24.2)*axis]);
 const scale=useTransform(d,[-1,0,1],[.98,1,.96]);
 const rotate=useTransform(d,[-1,0,1],[-4*axis,0,1.25*axis]);
 const y=useTransform(d,[-1,0,1],[0,0,4]);
 const opacity=useTransform(d,[-1,-.5,0,1,1.2],[0,1,1,1,0]);
 const zIndex=useTransform(d,v=>Math.round(v<=0?100+v*10:80-v*10));
 return <motion.div className="gallery-layer" style={{x,y,scale,rotate,opacity,zIndex}}><Photo character={character} url={url} layoutId={layoutId} decorative={!front}/></motion.div>;
}
function CatalogScreen({children,className,shared=false,onEscape,ref}:{children:ReactNode;className:string;shared?:boolean;onEscape?:()=>void;ref?:Ref<HTMLElement>}){const present=useIsPresent(),reduce=useReducedMotion();return <motion.section ref={ref} tabIndex={ref?-1:undefined} layoutScroll className={className} inert={!present} aria-hidden={!present?true:undefined} data-catalog-present={present?'true':'false'} style={{pointerEvents:present?'auto':'none'}} onKeyDown={event=>{if(present&&event.key==='Escape'&&onEscape){event.preventDefault();event.stopPropagation();onEscape();}}} initial={false} animate={{opacity:1}} exit={{opacity:shared?1:0}} transition={reduce?reducedTransition:shortTransition}>{children}</motion.section>;}
/** The same entity stays mounted while crossing centre. Only offscreen slots recycle. */
function Card({character,index,count,position,width,mobile,axis,mode,active,shared,onOpen,onStep,onVote,onFocus}:{character?:WebCharacter;index:number;count:number;position:MotionValue<number>;width:number;mobile:boolean;axis:number;mode:Mode;active:boolean;shared:boolean;onOpen:(c:WebCharacter,source:HTMLButtonElement)=>void;onStep:(direction:number)=>void;onVote:()=>void;onFocus:()=>void}){
 const t=useCopy(),reduce=useReducedMotion();const d=useTransform(position,p=>distance(index,p,count));
 const x=useTransform(d,v=>axis*v*(width*(mobile?.82:.33)+(mobile?0:24)));
 const scale=useTransform(d,v=>1-Math.min(Math.abs(v),1.8)*(mobile?.04:.226));
 const rotateY=useTransform(d,v=>reduce?0:-Math.max(-1.5,Math.min(1.5,v))*13*axis);
 const opacity=useTransform(d,v=>mode==='grid'?1:mobile?Math.max(0,1-Math.abs(v)):Math.max(0,Math.min(1,(Math.min(1.8,count/2-.05)-Math.abs(v))/.45)));
 const zIndex=useTransform(d,v=>100-Math.round(Math.abs(v)*20));
 const pointerEvents=useTransform(d,v=>mode==='swipe'&&mobile&&Math.abs(v)>=.999?'none':'auto');
 const transform=mode==='swipe'?{x,scale,rotateY,opacity,pointerEvents}:{};
 const age=character?ages[character.character_i]:undefined;
 const blurb=character?cardDescription(character,age):undefined;
 const name=character?`${character.name}${age?`, ${age}`:''}`:'';
 const blurbTransition:Transition=reduce?reducedTransition:{duration:.22,ease:[.22,1,.36,1],delay:.07};
 const blurbExit:Transition=reduce?reducedTransition:{duration:.16};
 const choose=(e:React.MouseEvent<HTMLButtonElement>)=>{if(mode==='swipe'&&!active){onStep(distance(index,position.get(),count)<0?-1:1);return;}if(character)onOpen(character,e.currentTarget);else onVote();};
 return <motion.div layout={Boolean(shared&&!reduce)} layoutDependency={mode} style={mode==='swipe'?{zIndex}:undefined} transition={reduce?reducedTransition:sharedTransition} className={`catalog-slot ${active?'catalog-selected':''}`} data-catalog-id={character?keyOf(character):'vote'} data-selected={active?'true':'false'}>
  <motion.div className="catalog-card-motion" style={transform}>
   {character?<button className={mode==='grid'?'grid-card':'swipe-card'} data-catalog-source={keyOf(character)} tabIndex={mode==='grid'||active?0:-1} aria-hidden={mode==='swipe'&&!active?true:undefined} onFocus={()=>mode==='grid'&&onFocus()} onClick={choose}>
    <Photo character={character} url={catalogPhoto(character)} layoutId={shared&&(mode==='grid'||active)?`catalog-photo-${character.character_i}`:undefined}/>
    {mode==='grid'?<div className="grid-caption"><h2>{name}</h2></div>:<div className="swipe-caption"><div className="swipe-caption-inner">
     <motion.h2 initial={false} animate={{y:active?0:45,fontSize:active?32:22}} transition={reduce?reducedTransition:sharedTransition}>{name}</motion.h2>
     <AnimatePresence initial={false}>{active&&blurb?<motion.p key="blurb" initial={reduce?false:{opacity:0,y:8}} animate={{opacity:1,y:0,transition:blurbTransition}} exit={{opacity:0,y:-6,transition:blurbExit}}>{blurb}</motion.p>:null}</AnimatePresence>
    </div></div>}
    {mode==='swipe'&&active?<OpenArrow className="card-open"/>:null}
   </button>:<button className="vote-card" data-catalog-source="vote" tabIndex={active?0:-1} aria-hidden={!active?true:undefined} onClick={choose}>
    <Icon name="spark" size={60}/><span className="eyebrow">{t('ПРОДОЛЖЕНИЕ СЛЕДУЕТ','TO BE CONTINUED')}</span><h2>{t('Кого-то\nне хватает?','Someone\nmissing?')}</h2><p>{t('Помоги выбрать следующего персонажа.','Help us choose the next character.')}</p><span className="circle-link"><Icon name="arrow"/></span>
   </button>}
  </motion.div>
 </motion.div>;
}
export function Characters(p:Props){
 const axis=isArabic(p.language)?-1:1;
 const t=useCopy(),reduce=useReducedMotion();const [mode,setMode]=useState<Mode>(()=>read('mp.view')==='grid'?'grid':'swipe');
 const initial=Number(read('mp.characterIndex'))||0;const [center,setCenter]=useState(initial),position=useMotionValue(initial),target=useRef(initial);
 const [mobile,setMobile]=useState(()=>matchMedia('(max-width:600px)').matches),[width,setWidth]=useState(0),[moving,setMoving]=useState(false),[shared,setShared]=useState(true),[busy,setBusy]=useState(false);
 const [galleryIndex,setGalleryIndex]=useState(0),[galleryMoving,setGalleryMoving]=useState(false),[galleryWidth,setGalleryWidth]=useState(0);
 const root=useRef<HTMLElement>(null),scroll=useRef<HTMLDivElement>(null),stage=useRef<HTMLDivElement>(null),scrollPositions=useRef({grid:0,swipe:0});
 const revealInGrid=useRef(false);
 const selection=useRef(read('mp.characterId')??''),keys=p.characters.map(keyOf).concat('vote'),count=keys.length,signature=keys.join(','),at=wrap(center,count),activeKey=keys[at];
 const countRef=useRef(count);countRef.current=count;const keysRef=useRef(keys);keysRef.current=keys;
 const animation=useRef<ReturnType<typeof animate>|null>(null),gesture=useRef({start:initial,horizontal:false,vertical:false,engaged:false,cancelled:false}),suppressClick=useRef(false);
 const origin=useRef<{id:string;url:string|null;mode:Mode;width:number;height:number;scrollTop:number}|null>(null),previousDetail=useRef<number|null>(null),mounted=useRef(true);
 const gallery=useRef<HTMLDivElement>(null),detailScreen=useRef<HTMLElement>(null);
 const gallerySituation=useRef<HTMLParagraphElement>(null);
 const galleryPosition=useMotionValue(0),galleryTarget=useRef(0),galleryAnimation=useRef<ReturnType<typeof animate>|null>(null),galleryGesture=useRef({start:0,horizontal:false,vertical:false,engaged:false,cancelled:false});
 const current=p.characters.find(c=>c.character_i===p.selected);
 const telegram=useQuery({queryKey:['public',config.apiBaseUrl,'copy',p.language,'telegram'],queryFn:({signal})=>p.gateway.localization(p.language,'telegram',signal),enabled:Boolean(current)&&Boolean(config.apiBaseUrl),staleTime:60_000,gcTime:300_000});
 const telegramCopy=telegram.data?.locale===p.language&&telegram.data.namespace==='telegram'?telegram.data.copy:{};
 const photos=current?(webMain[current.character_i]&&webCharacter[current.character_i]?[webGallery+webMain[current.character_i],webGallery+webCharacter[current.character_i]]:[...new Set([current.image_url,...(current.gallery_photos??[]),current.gallery_photo_url,current.menu_photo_url].filter((url):url is string=>Boolean(url&&safeUrl(url))))]):[];
 const photoCount=photos.length||1;
 // With two photos, the exiting and upcoming rear cards show the same image.
 // Keeping both slots lets each move independently across the wrap.
 const layers:Array<string|null>=photoCount===2?[...photos,...photos]:photos.length?photos:[null];
 const frontLayer=wrap(galleryIndex,layers.length);
 const photoIndex=wrap(galleryIndex,photoCount);
 const photoCountRef=useRef(photoCount);photoCountRef.current=photoCount;
 /** Follows the same MotionValue across the cyclic boundary instead of jumping back. */
 const progress=useTransform(galleryPosition,value=>{
  const total=Math.max(photoCountRef.current,1);if(total<2)return 1;
  const base=Math.floor(value),fraction=value-base;
  const from=(wrap(base,total)+1)/total,to=(wrap(base+1,total)+1)/total;
  return from+(to-from)*fraction;
 });
 const situation=current?copyText(telegramCopy,['character_gallery','characters',`character_${current.character_i}`,'mode_intro']):undefined;
 const biography=current?characterBiography(current,ages[current.character_i]):null;
 const frontPhoto=layers[frontLayer]??current?.image_url;
 const sharedPhoto=Boolean(current&&shared&&!reduce&&origin.current?.id===keyOf(current)&&origin.current.url===frontPhoto);
 const stop=useCallback(()=>{animation.current?.stop();animation.current=null;},[]);
 const stopGallery=useCallback(()=>{galleryAnimation.current?.stop();galleryAnimation.current=null;},[]);
 useMotionValueEvent(position,'change',value=>{const next=Math.round(value);setCenter(old=>old===next?old:next);selection.current=keysRef.current[wrap(next,countRef.current)]??'';});
 useMotionValueEvent(galleryPosition,'change',value=>{const next=Math.round(value);setGalleryIndex(old=>old===next?old:next);});
 useLayoutEffect(()=>{
  if(!p.characters.length)return;const index=keys.indexOf(selection.current),next=index<0?wrap(center,count):index;
  gesture.current.cancelled=true;gesture.current.horizontal=false;gesture.current.engaged=false;stop();target.current=next;position.set(next);setCenter(next);selection.current=keys[next];setMoving(false);
 },[signature]);
 useEffect(()=>{try{localStorage.setItem('mp.view',mode);if(p.characters.length){localStorage.setItem('mp.characterIndex',String(at));localStorage.setItem('mp.characterId',activeKey);}}catch{}},[mode,at,activeKey,p.characters.length]);
 useEffect(()=>{const query=matchMedia('(max-width:600px)');const resize=()=>{setMobile(query.matches);if(current&&origin.current&&(origin.current.width!==innerWidth||origin.current.height!==innerHeight))setShared(false);if(gesture.current.engaged||animation.current){gesture.current.cancelled=true;gesture.current.engaged=false;stop();const next=Math.round(position.get());target.current=next;position.set(next);setMoving(false);}};query.addEventListener('change',resize);window.addEventListener('resize',resize);return()=>{query.removeEventListener('change',resize);window.removeEventListener('resize',resize);};},[current?.character_i]);
 useLayoutEffect(()=>{const node=stage.current;if(!node)return;const measure=()=>setWidth(node.clientWidth);measure();const observer=new ResizeObserver(measure);observer.observe(node);return()=>observer.disconnect();},[Boolean(current),p.loading,p.characters.length]);
 useLayoutEffect(()=>{const node=gallery.current;if(!node)return;const measure=()=>setGalleryWidth(node.clientWidth);measure();const observer=new ResizeObserver(measure);observer.observe(node);return()=>observer.disconnect();},[current?.character_i]);
 useLayoutEffect(()=>{
  const node=gallery.current,caption=gallerySituation.current;
  if(!node||!caption)return;
  const measure=()=>node.style.setProperty('--detail-situation-height',`${caption.getBoundingClientRect().height}px`);
  measure();
  const observer=new ResizeObserver(measure);
  observer.observe(caption);
  return()=>observer.disconnect();
 },[current?.character_i,situation]);
 useLayoutEffect(()=>{
  const returning=previousDetail.current!==null&&!current;
  if(!current&&scroll.current){
   const source=origin.current;
   scroll.current.scrollTop=returning&&source?.mode===mode?source.scrollTop:scrollPositions.current[mode];
   if(returning&&source)root.current?.querySelector<HTMLButtonElement>(`[data-catalog-source="${source.id}"]`)?.focus({preventScroll:true});
  }
  if(current?.character_i!==previousDetail.current){
   stopGallery();galleryTarget.current=0;galleryPosition.set(0);setGalleryIndex(0);setGalleryMoving(false);
   if(current)detailScreen.current?.focus({preventScroll:true});
  }
  previousDetail.current=current?.character_i??null;
 },[current?.character_i,mode,stopGallery]);
 useLayoutEffect(()=>{
  if(!revealInGrid.current||mode!=='grid'||!scroll.current)return;
  revealInGrid.current=false;
  const list=scroll.current;
  const item=stage.current?.querySelector<HTMLElement>(`[data-catalog-id="${activeKey}"]`)??list.querySelector<HTMLElement>('.catalog-vote-row');
  if(!item)return;
  const top=item.offsetTop,bottom=top+item.offsetHeight;
  if(top<list.scrollTop||bottom>list.scrollTop+list.clientHeight)list.scrollTop=top-(list.clientHeight-item.offsetHeight)/2;
 },[mode,activeKey]);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;stop();stopGallery();};},[stop,stopGallery]);
 useEffect(()=>{if(!current||!photos.length)return;for(const url of photos){const image=new Image();image.src=url;}},[current?.character_i]);
 const wheel=useRef({timer:0});
 const snap=useCallback((next:number,velocity=position.getVelocity())=>{window.clearTimeout(wheel.current.timer);stop();target.current=next;if(reduce){position.set(next);setMoving(false);return;}setMoving(true);animation.current=animate(position,next,{...carouselTransition,velocity,onComplete:()=>{animation.current=null;if(mounted.current)setMoving(false);}});},[position,reduce,stop]);
 const step=(delta:number)=>snap(target.current+delta);
 const panStart=()=>{gesture.current={start:position.get(),horizontal:false,vertical:false,engaged:false,cancelled:false};suppressClick.current=false;};
 const pan=(_:PointerEvent,info:PanInfo)=>{
  if(Math.hypot(info.offset.x,info.offset.y)>8)suppressClick.current=true;
  const g=gesture.current;if(g.vertical||g.cancelled)return;
  if(!g.horizontal){if(Math.abs(info.offset.y)>Math.abs(info.offset.x)*1.2&&Math.abs(info.offset.y)>8){g.vertical=true;return;}if(Math.abs(info.offset.x)<8||Math.abs(info.offset.x)<=Math.abs(info.offset.y)*1.2)return;g.horizontal=true;g.engaged=true;stop();g.start=position.get();target.current=Math.round(g.start);setMoving(true);}
  position.set(g.start-axis*info.offset.x/Math.max(1,width*(mobile?.82:.33)));
 };
 const panEnd=(_:PointerEvent,info:PanInfo)=>{const g=gesture.current;if(!g.horizontal||g.cancelled)return;suppressClick.current=true;g.horizontal=false;const stride=Math.max(1,width*(mobile?.82:.33)),velocity=-axis*info.velocity.x/stride;
  const projected=position.get()+clamp(velocity*.16,-.75,.75);snap(Math.round(projected),velocity);
 };
 const panCancel=()=>{const g=gesture.current;g.cancelled=true;if(g.engaged){g.horizontal=false;g.engaged=false;suppressClick.current=true;snap(Math.round(g.start),0);}};
 useEffect(()=>{
  const node=stage.current;if(!node||mode!=='swipe')return;
  const stride=Math.max(1,width*(mobile?.82:.33));
  const onWheel=(event:WheelEvent)=>{
   if(event.ctrlKey)return;
   if(Math.abs(event.deltaX)<=Math.abs(event.deltaY)*1.2||Math.abs(event.deltaX)<=1)return;
   event.preventDefault();
   const unit=event.deltaMode===1?16:event.deltaMode===2?stride:1;
   const current=position.get(),centre=Math.round(current);
   const next=Math.max(centre-1,Math.min(centre+1,current+axis*event.deltaX*unit/stride));
   stop();setMoving(true);position.set(next);
   window.clearTimeout(wheel.current.timer);
   wheel.current.timer=window.setTimeout(()=>snap(Math.round(position.get())),140);
  };
  node.addEventListener('wheel',onWheel,{passive:false});
  return()=>{node.removeEventListener('wheel',onWheel);window.clearTimeout(wheel.current.timer);};
 },[axis,mode,mobile,width,snap,stop,position,p.characters.length]);
 const selectGrid=(index:number)=>{selection.current=keys[index];target.current=index;position.set(index);setCenter(index);};
 const sourceNode=()=>root.current?.querySelector<HTMLElement>(`[data-catalog-source="${activeKey}"]`)??null;
 const toggle=()=>{suppressClick.current=false;stop();const next=Math.round(position.get());target.current=next;selection.current=keys[wrap(next,count)];setCenter(next);setMoving(false);setShared(visible(sourceNode(),scroll.current));if(scroll.current)scrollPositions.current[mode]=scroll.current.scrollTop;position.set(next);revealInGrid.current=mode==='swipe';setMode(value=>value==='swipe'?'grid':'swipe');};
 const open=(c:WebCharacter,source:HTMLButtonElement)=>{
  stop();const index=p.characters.findIndex(item=>item.character_i===c.character_i);target.current=index;position.set(index);setCenter(index);selection.current=keyOf(c);setMoving(false);
  setShared(visible(source,scroll.current));origin.current={id:keyOf(c),url:catalogPhoto(c),mode,width:innerWidth,height:innerHeight,scrollTop:scroll.current?.scrollTop??0};if(scroll.current)scrollPositions.current[mode]=scroll.current.scrollTop;
  p.onSelect(c.character_i);
 };
 const back=()=>{if(!current)return;stopGallery();setShared(Boolean(shared&&origin.current?.id===keyOf(current)&&origin.current.url===frontPhoto&&origin.current.width===innerWidth&&origin.current.height===innerHeight));p.onBack();};
 const startConversation=(mode:'fast'|'roleplay')=>{
  if(busy||!current)return;
  setBusy(true);
  Promise.resolve(p.onStart(current,mode)).finally(()=>{if(mounted.current)setBusy(false);});
 };
 const gallerySnap=useCallback((next:number,velocity=0)=>{
  stopGallery();galleryTarget.current=next;
  if(reduce){galleryPosition.set(next);setGalleryMoving(false);return;}
  setGalleryMoving(true);
  galleryAnimation.current=animate(galleryPosition,next,{...carouselTransition,velocity,onComplete:()=>{galleryAnimation.current=null;if(mounted.current)setGalleryMoving(false);}});
 },[galleryPosition,reduce,stopGallery]);
 const galleryStep=(delta:number)=>{if(photos.length<2)return;gallerySnap(galleryTarget.current+delta);};
 const galleryPointerDown=()=>{galleryGesture.current={start:galleryPosition.get(),horizontal:false,vertical:false,engaged:false,cancelled:false};suppressClick.current=false;};
 const galleryPan=(_:PointerEvent,info:PanInfo)=>{
  if(photos.length<2)return;
  if(Math.hypot(info.offset.x,info.offset.y)>8)suppressClick.current=true;
  const g=galleryGesture.current;if(g.vertical||g.cancelled||galleryWidth<1)return;
  if(!g.horizontal){if(Math.abs(info.offset.y)>Math.abs(info.offset.x)*1.2&&Math.abs(info.offset.y)>8){g.vertical=true;return;}if(Math.abs(info.offset.x)<8||Math.abs(info.offset.x)<=Math.abs(info.offset.y)*1.2)return;g.horizontal=true;g.engaged=true;stopGallery();g.start=galleryPosition.get();galleryTarget.current=Math.round(g.start);setGalleryMoving(true);}
  const stride=Math.max(1,galleryWidth*.85);
  if(!reduce)galleryPosition.set(clamp(g.start-axis*info.offset.x/stride,g.start-1,g.start+1));
 };
 const galleryPanEnd=(_:PointerEvent,info:PanInfo)=>{const g=galleryGesture.current;if(!g.horizontal||g.cancelled)return;suppressClick.current=true;g.horizontal=false;g.engaged=false;
  const stride=Math.max(1,galleryWidth*.85),velocity=-axis*info.velocity.x/stride;
  const finalPosition=reduce?g.start-axis*info.offset.x/stride:galleryPosition.get();
  const originStep=Math.round(g.start),projected=finalPosition+clamp(velocity*.16,-.75,.75);
  gallerySnap(clamp(Math.round(projected),originStep-1,originStep+1),velocity);
 };
 const galleryCancel=()=>{const g=galleryGesture.current;g.cancelled=true;if(g.engaged){g.horizontal=false;g.engaged=false;suppressClick.current=true;gallerySnap(Math.round(g.start),0);}};
 const modeRow=(value:'fast'|'roleplay')=>{
  const name=copyText(telegramCopy,['scene_mode',`${value}_button`])??(value==='fast'?t('Fast','Fast'):t('Roleplay','Roleplay'));
  const html=copyText(telegramCopy,['character_gallery','characters',`character_${current?.character_i}`,`${value}_description_html`]);
  const body=html?descriptionBody(html):'';
  const hint=body||(value==='fast'?t('Сразу к знакомству','Straight to the moment'):t('Твоя история, твой темп','Your story, your pace'));
  return {name:name.replace(/^\s*[🔥🌙][\uFE0E\uFE0F]?\s*/u,''),hint};
 };
 const fade={initial:{opacity:0},animate:{opacity:1},transition:reduce?reducedTransition:{...shortTransition,delay:.1}};
 return <LayoutGroup id="catalog"><section ref={root} className="catalog-motion-root" data-catalog-mode={mode} data-catalog-active={activeKey} data-catalog-moving={moving?'true':'false'} data-catalog-detail={current?.character_i??''}>
 <AnimatePresence initial={false} mode="sync">{current?<CatalogScreen key={`detail-${current.character_i}`} className="character-detail catalog-detail" ref={detailScreen} shared={shared} onEscape={back}>
  <div className="detail-column">
   <div className="detail-gallery-block">
    <DetailBackButton label={t('Назад к выбору','Back to characters')} animation={fade} onClick={back}/>
    <motion.div ref={gallery} className="character-gallery" data-shared-transition={sharedPhoto?'true':'false'} data-gallery-index={photoIndex} data-gallery-count={photoCount} data-gallery-moving={galleryMoving?'true':'false'} onPointerDown={galleryPointerDown} onPan={galleryPan} onPanEnd={galleryPanEnd} onPointerCancel={galleryCancel}>
     <motion.div className="character-gallery-stack" initial={sharedPhoto||reduce?false:{opacity:0}} animate={{opacity:1}} transition={reduce?reducedTransition:shortTransition}>
      {layers.map((url,index)=><GalleryLayer key={`${current.character_i}-${index}`} character={current} url={url} index={index} count={layers.length} position={galleryPosition} width={galleryWidth} axis={axis} front={index===frontLayer} layoutId={index===frontLayer&&sharedPhoto?`catalog-photo-${current.character_i}`:undefined}/>)}
     </motion.div>
     {photos.length>1&&<button className="character-gallery-photo" onClick={event=>{if(event.detail!==0&&suppressClick.current){suppressClick.current=false;return;}galleryStep(1);}} onKeyDown={e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();galleryStep(e.key==='ArrowRight'?axis:-axis);}}} aria-label={t('Следующая фотография','Next photo')}/>}
     <motion.div className="character-gallery-overlay" {...fade}>
      {photos.length>1&&<div className="character-gallery-progress" aria-hidden="true"><motion.span style={{scaleX:progress}}/></div>}
      {situation&&<p ref={gallerySituation} className="character-gallery-situation">{situation}</p>}
     </motion.div>
    </motion.div>
   </div>
   <div className="detail-information">
    <motion.div className="detail-modes" {...fade}>
     {current.chat_code
      ? <ModeAction icon="roleplay" name={t('Продолжить диалог','Continue conversation')} busy={busy} onClick={()=>startConversation(current.modes[0]??'fast')}/>
      : current.modes.map(value=><ModeAction key={value} icon={value} {...modeRow(value)} busy={busy} onClick={()=>startConversation(value)}/>)}
    </motion.div>
    {biography&&<motion.div className="detail-bio" {...fade}>
     <h1>{biography.heading}</h1>
     <p>{biography.description}</p>
    </motion.div>}
   </div>
  </div>
 </CatalogScreen>:p.loading?<section key="loading" className="empty-view" aria-busy="true"><div className="loading-mark"/><h2>{t('Кое-кто уже на пути','Someone is on the way')}</h2><p>{t('Загружаем персонажей…','Loading characters…')}</p></section>:!p.characters.length?<section key="empty" className="empty-view"><div className="empty-art"><Icon name="people" size={70}/><span>*</span></div><span className="eyebrow">{t('МЕСТО ДЛЯ НОВЫХ ЗНАКОМСТВ','ROOM FOR NEW CONNECTIONS')}</span><h1>{t('Всё начинается\nс «привет».','It starts\nwith hello.')}</h1><p>{p.error||(p.offline?t('Персонажи появятся здесь после подключения сервиса.','Characters will appear when the service is connected.'):t('Пока здесь никого нет. Загляни чуть позже.','No characters yet. Come back soon.'))}</p>{!p.offline&&<button className="button secondary" onClick={p.onRetry}>{t('Обновить','Refresh')}<Icon name="arrow"/></button>}</section>:<CatalogScreen key="catalog" className={`characters-view ${mode}`} shared={shared}>
  <header className="section-heading"><h1>{t('Кто сегодня?','Who tonight?')}</h1><button className="view-toggle icon-button" aria-label={mode==='swipe'?t('Открыть каталог','Open catalog'):t('Перейти к свайпу','Open carousel')} aria-pressed={mode==='grid'} onClick={toggle}><Icon name={mode==='swipe'?'grid':'card'} size={20}/></button></header>
  <div ref={scroll} className="characters-scroll" onScroll={e=>{scrollPositions.current[mode]=e.currentTarget.scrollTop;}}>
   <motion.div ref={stage} className={`catalog-stage ${mode==='grid'?'character-grid':'carousel'}`} data-shared-transition={shared?'true':'false'} onPointerDown={panStart} onPointerCancel={mode==='swipe'?panCancel:undefined} onPan={mode==='swipe'?pan:undefined} onPanEnd={mode==='swipe'?panEnd:undefined} onClickCapture={e=>{if(suppressClick.current){e.preventDefault();e.stopPropagation();suppressClick.current=false;}}} onKeyDown={e=>{if(mode==='swipe'&&(e.key==='ArrowRight'||e.key==='ArrowLeft')){e.preventDefault();step(e.key==='ArrowRight'?axis:-axis);}}} tabIndex={mode==='swipe'?0:undefined} aria-roledescription={mode==='swipe'?t('carousel','carousel'):undefined} aria-label={t('Выбор персонажа','Choose a character')}>
    {keys.map((key,index)=>({key,index})).filter(({index})=>mode==='grid'?index<p.characters.length:Math.abs(distance(index,center,count))<=2).map(({key,index})=><Card key={key} character={p.characters[index]} index={index} count={count} position={position} width={width} mobile={mobile} axis={axis} mode={mode} active={index===at} shared={shared} onOpen={open} onStep={step} onVote={p.onVote} onFocus={()=>selectGrid(index)}/>)}
   </motion.div>
   {mode==='grid'&&<div className="catalog-vote-row"><button className="catalog-vote-action" data-catalog-source="vote" onFocus={()=>selectGrid(count-1)} onClick={p.onVote}><Icon name="spark" size={18}/><span>{t('Кого пригласим следующим?','Who should join next?')}</span><Icon name="arrow" size={16}/></button></div>}
   {mode==='swipe'&&<div className="carousel-controls"><button className="icon-button" onClick={()=>step(-1)} aria-label={t('Предыдущий персонаж','Previous character')}><Icon name="back"/></button><span className="mono" aria-live="polite">{String(at+1).padStart(2,'0')} <i>/ {String(count).padStart(2,'0')}</i></span><button className="icon-button" onClick={()=>step(1)} aria-label={t('Следующий персонаж','Next character')}><Icon name="arrow"/></button></div>}
  </div>
 </CatalogScreen>}</AnimatePresence>
 </section></LayoutGroup>;
}
