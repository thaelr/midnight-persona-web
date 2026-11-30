import {isArabic,useCopy,copyText} from './lib/localization';
import {useEffect,useLayoutEffect,useState,useRef,useCallback,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {motion,AnimatePresence,LayoutGroup,animate,motionValue,useMotionValue,useMotionValueEvent,useTransform,useReducedMotion,useIsPresent,type MotionProps,type MotionValue,type PanInfo,type Target,type Transition} from 'motion/react';
import {useQuery} from '@tanstack/react-query';
import type {WebCharacter} from './lib/types';
import {config,safeUrl} from './lib/config';
import {catalogPhoto,profileGallery} from './lib/characterPhotos';
import {cardDescription,characterBiography,descriptionBody} from './lib/cardDescription';
import type {Gateway} from './lib/gateway';
import {Icon} from './components/Icons';
import {OpenArrow} from './components/ArrowButton';
import {carouselTransition,sharedTransition,reducedTransition,catalogDetailDuration,catalogDetailTiming} from './lib/motion';
import './catalog-motion.css';

type Props={characters:WebCharacter[];language:string;selected:number|null;onSelect:(id:number)=>void;onBack:()=>void;onStart:(c:WebCharacter,mode:'fast'|'roleplay')=>void;onVote:()=>void;loading:boolean;error:string|null;onRetry:()=>void;offline?:boolean;gateway:Gateway};
type Mode='swipe'|'grid';
type Handoff={id:number|null;layoutId:string|undefined;opening:boolean};
type FadePart=Parameters<typeof catalogDetailTiming>[0];
const catalogPhotoId=(id:number,group:number)=>`catalog-photo-${id}${group?'-'+group:''}`;
const galleryPhotoId=(character:number,cover:string,visit:number,slot:number)=>slot===0?cover:`catalog-photo-${character}-gallery-${visit}-${slot}`;
function sceneFade(part:FadePart,opening:boolean,reduced:boolean|null,property:'opacity'|'--detail-interface-opacity'='opacity'):MotionProps{
 const value=(opacity:number):Target=>property==='opacity'?{opacity}:{'--detail-interface-opacity':opacity};
 return {
  initial:value(reduced?1:0),
  animate:{...value(1),transition:catalogDetailTiming(part,opening,reduced)},
  exit:{...value(0),transition:catalogDetailTiming(part,!opening,reduced)},
 };
}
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
/** Numeric role sizes come from the canonical stylesheet, not duplicated TS literals. */
const typePx=(name:string)=>{
 if(typeof document==='undefined')return 0;
 const value=parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
 return Number.isFinite(value)?value:0;
};
const readTypeSizes=()=>({display:typePx('--type-display-size'),sideCard:typePx('--type-side-card-size')});
const keyOf=(c:WebCharacter)=>String(c.character_i);
const ages:Record<number,number>={1:26,2:23,3:25,4:39};
const storyTitles:Partial<Record<number,readonly [string,string]>>={
 1:['Ночь в отеле','Night at the Hotel'],
 2:['Вечеринка на вилле','Party at the Villa'],
 3:['Сегодня без тату','No Tattoos Tonight'],
 4:['Полночная доставка','Midnight Delivery'],
};
function visible(node:HTMLElement|null,container?:HTMLElement|null){if(!node?.isConnected)return false;const r=node.getBoundingClientRect(),c=container?.getBoundingClientRect();return r.width>0&&r.height>0&&r.bottom>Math.max(0,c?.top??0)&&r.top<Math.min(innerHeight,c?.bottom??innerHeight)&&r.right>0&&r.left<innerWidth;}
const canInteract=(node:HTMLElement|null)=>Boolean(node?.closest('[data-catalog-present="true"][data-catalog-switching="false"]'));
function DetailBackButton({label,onClick,animation}:{label:string;onClick:()=>void;animation:MotionProps}){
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
   layer.style.setProperty('--detail-return-presence',control.style.opacity||'1');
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
 const adaptive=Boolean(backdrop);
 return <>
  <motion.button ref={button} type="button" className="detail-return" {...animation} onUpdate={values=>contrast.current?.style.setProperty('--detail-return-presence',String(values.opacity??1))} aria-label={label} onClick={onClick} data-motion-press data-adaptive-contrast={adaptive||undefined}>
   {!adaptive&&<OpenArrow className="detail-return-default" direction="back"/>}
   <OpenArrow className="detail-return-arrow" direction="back"/>
  </motion.button>
  {backdrop&&createPortal(<OpenArrow ref={contrast} className="detail-return-contrast" direction="back"/>,backdrop)}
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
function Photo({character,layoutId,url=character.image_url,decorative,animation,layoutTransition}:{character:WebCharacter;layoutId?:string;url?:string|null;decorative?:boolean;animation?:MotionProps;layoutTransition?:Transition}){
 const reduce=useReducedMotion(),source=safeUrl(url),[failed,setFailed]=useState(false);useEffect(()=>setFailed(false),[source]);
 const transition=reduce?reducedTransition:sharedTransition;
 return <motion.div className="portrait" layoutId={layoutId} {...animation} transition={layoutTransition?{...transition,layout:layoutTransition}:transition} data-photo-id={character.character_i} aria-hidden={decorative||undefined}>{source&&!failed?<img src={source} alt={decorative?'':character.name} draggable={false} onError={()=>setFailed(true)}/>:<div className="portrait-empty"><span>{character.name.slice(0,1)}</span><small>Midnight Persona</small></div>}</motion.div>;
}
/** One photo in the detail stack. The front card exits sideways while the back card settles in. */
function GalleryLayer({character,url,index,count,position,width,axis,front,layoutId}:{character:WebCharacter;url:string|null;index:number;count:number;position:MotionValue<number>;width:number;axis:number;front:boolean;layoutId?:string}){
 const reduce=useReducedMotion();
 const d=useTransform(position,p=>galleryDistance(index,p,count));
 const x=useTransform(d,[-1,0,1],[-width*.85*axis,0,Math.min(width*.05808,24.2)*axis]);
 const scale=useTransform(d,[-1,0,1],[.98,1,.96]);
 const rotate=useTransform(d,[-1,0,1],[-4*axis,0,1.25*axis]);
 const y=useTransform(d,[-1,0,1],[0,0,4]);
 const opacity=useTransform(d,[-1,-.5,0,1,1.2],[0,1,1,1,0]);
 const zIndex=useTransform(d,v=>Math.round(v<=0?100+v*10:80-v*10));
 // Only the initial front slot gets the opening timing. Changes to the front
 // slot during a swipe must leave its resting opacity and shade untouched.
 const openingFront=useRef(front).current;
 const openingPart=openingFront?(layoutId?'photo':'crossfade'):'stack';
 const enter=catalogDetailTiming(openingPart,true,reduce);
 const photoAnimation:MotionProps={
  initial:{opacity:reduce||openingFront&&layoutId?1:0,'--detail-photo-shade':reduce||!openingFront?1:0},
  animate:{opacity:1,'--detail-photo-shade':1,transition:enter},
  variants:{leave:(handoff:Handoff)=>{
   const hero=Boolean(front&&layoutId===handoff?.layoutId&&layoutId&&!handoff?.opening);
   const timing=catalogDetailTiming(front?(hero?'photo':'crossfade'):'stack',false,reduce);
   return {opacity:hero?1:0,'--detail-photo-shade':hero?0:1,transition:timing};
  }},
  exit:'leave',
 };
 return <motion.div className="gallery-layer" style={{x,y,scale,rotate,opacity,zIndex}}><Photo key={layoutId??'still'} character={character} url={url} layoutId={layoutId} decorative={!front} animation={photoAnimation} layoutTransition={catalogDetailTiming('photo',true,reduce)}/></motion.div>;
}
function CatalogScreen({children,className,entering,onEscape,screenRef}:{children:ReactNode;className:string;entering:boolean;onEscape?:()=>void;screenRef?:{current:HTMLElement|null}}){
 const present=useIsPresent(),reduce=useReducedMotion(),[settled,setSettled]=useState(!entering);
 const localRef=useRef<HTMLElement>(null);
 const nodeRef=screenRef??localRef;
 useLayoutEffect(()=>{
  const node=nodeRef.current;
  if(!present){setSettled(false);return;}
  if(!node)return;
  // The app shell changes height when the route changes. Preserve the outgoing
  // scrollport in viewport coordinates for the whole handoff.
  const measure=()=>{
   const bounds=node.getBoundingClientRect();
   if(!bounds.width||!bounds.height)return;
   for(const side of ['top','left','width','height'] as const)node.style.setProperty(`--catalog-exit-${side}`,`${bounds[side]}px`);
   const headerOffset=getComputedStyle(node).getPropertyValue('--detail-header-offset').trim();
   if(headerOffset)node.style.setProperty('--catalog-exit-header-offset',headerOffset);
   else node.style.removeProperty('--catalog-exit-header-offset');
  };
  measure();
  const observer=new ResizeObserver(measure);
  observer.observe(node);
  return()=>observer.disconnect();
 },[nodeRef,present]);
 const switching=present&&entering&&!settled&&!reduce;
 useLayoutEffect(()=>{
  const node=nodeRef.current;
  if(!switching||!node)return;
  const scrollport=node.querySelector<HTMLElement>('.characters-scroll')??node;
  const {overflowY,scrollbarGutter,touchAction}=scrollport.style;
  // Keep the original gutter on classic scrollbars while blocking user scroll.
  // Unlike overflow: clip, hidden still permits restoring scrollTop in code.
  if(scrollport.scrollHeight>scrollport.clientHeight&&getComputedStyle(scrollport).scrollbarGutter==='auto'){
   scrollport.style.scrollbarGutter='stable';
  }
  scrollport.style.overflowY='hidden';
  scrollport.style.touchAction='none';
  const blockWheel=(event:WheelEvent)=>{if(!event.ctrlKey){event.preventDefault();event.stopPropagation();}};
  node.addEventListener('wheel',blockWheel,{capture:true,passive:false});
  return()=>{
   scrollport.style.overflowY=overflowY;
   scrollport.style.scrollbarGutter=scrollbarGutter;
   scrollport.style.touchAction=touchAction;
   node.removeEventListener('wheel',blockWheel,true);
  };
 },[nodeRef,switching]);
 const duration=reduce?0:catalogDetailDuration;
 return <motion.section ref={nodeRef} tabIndex={screenRef?-1:undefined} layoutScroll className={className} inert={!present} aria-hidden={!present?true:undefined}
  data-catalog-present={present} data-catalog-switching={switching} style={{pointerEvents:present?'auto':'none'}}
  onClickCapture={event=>{if(switching&&!(event.target as Element).closest('.detail-return')){event.preventDefault();event.stopPropagation();}}}
  onKeyDownCapture={event=>{
   if(!present)return;
   if(event.key==='Escape'&&onEscape){event.preventDefault();event.stopPropagation();onEscape();}
   else if(switching&&!event.altKey&&!event.ctrlKey&&!event.metaKey&&(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown','Home','End','Tab'].includes(event.key)||
    event.key===' '&&!(event.target as Element).closest('.detail-return'))){event.preventDefault();event.stopPropagation();}
  }}
  variants={{start:{'--catalog-progress':0},settled:{'--catalog-progress':1},leaving:{'--catalog-progress':0}}}
  initial={entering?'start':false} animate="settled" exit="leaving" transition={{duration}}
  onAnimationComplete={definition=>{if(present&&definition==='settled')setSettled(true);}}>
  {children}
 </motion.section>;
}
/** The same entity stays mounted while crossing centre. Only offscreen slots recycle. */
function Card({character,index,count,position,width,mobile,axis,mode,active,shared,photoId,returning,typeSizes,onOpen,onStep,onVote,onFocus}:{character?:WebCharacter;index:number;count:number;position:MotionValue<number>;width:number;mobile:boolean;axis:number;mode:Mode;active:boolean;shared:boolean;photoId?:string;returning:Handoff|null;typeSizes:{display:number;sideCard:number};onOpen:(c:WebCharacter,source:HTMLButtonElement)=>void;onStep:(direction:number)=>void;onVote:()=>void;onFocus:()=>void}){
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
 const chosen=Boolean(character&&character.character_i===returning?.id);
 const hero=chosen&&Boolean(returning?.layoutId);
 const transition=catalogDetailTiming(chosen&&!hero?'crossfade':'catalog',false,reduce);
 const layoutId=shared&&!reduce&&(mode==='grid'||active)?photoId:undefined;
 return <motion.div layout={Boolean(shared&&!reduce)} layoutDependency={mode} style={mode==='swipe'?{zIndex}:undefined}
  initial={returning&&!reduce?{opacity:hero?1:0,'--catalog-caption-opacity':hero?0:1}:false}
  animate={{opacity:1,'--catalog-caption-opacity':1,transition}}
  variants={{depart:(handoff:Handoff)=>{
   const chosen=Boolean(character&&character.character_i===handoff?.id&&handoff.opening);
   const hero=chosen&&Boolean(handoff.layoutId);
   return {opacity:hero?1:0,'--catalog-caption-opacity':hero?0:1,transition:catalogDetailTiming(chosen&&!hero?'crossfade':'catalog',true,reduce)};
  }}} exit="depart"
  transition={reduce?reducedTransition:sharedTransition} className={`catalog-slot ${active?'catalog-selected':''}`} data-catalog-id={character?keyOf(character):'vote'} data-selected={active?'true':'false'}>
  <motion.div className="catalog-card-motion" style={transform}>
   {character?<button className={mode==='grid'?'grid-card':'swipe-card'} data-catalog-source={keyOf(character)} tabIndex={mode==='grid'||active?0:-1} aria-hidden={mode==='swipe'&&!active?true:undefined} onFocus={()=>mode==='grid'&&onFocus()} onClick={choose}>
    <Photo key={layoutId??'still'} character={character} url={catalogPhoto(character)} layoutId={layoutId} layoutTransition={hero?catalogDetailTiming('photo',false,reduce):undefined}/>
    {mode==='grid'?<div className="grid-caption"><h2>{name}</h2></div>:<div className="swipe-caption"><div className="swipe-caption-inner">
     <motion.h2 initial={false} animate={{y:active?0:45,fontSize:active?typeSizes.display:typeSizes.sideCard}} transition={reduce?reducedTransition:sharedTransition}>{name}</motion.h2>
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
 const [typeSizes,setTypeSizes]=useState(readTypeSizes);
 useEffect(()=>{setTypeSizes(readTypeSizes());},[mobile,p.language]);
 const [galleryIndex,setGalleryIndex]=useState(0),[galleryMoving,setGalleryMoving]=useState(false),[galleryWidth,setGalleryWidth]=useState(0);
 const root=useRef<HTMLElement>(null),scroll=useRef<HTMLDivElement>(null),stage=useRef<HTMLDivElement>(null),scrollPositions=useRef({grid:0,swipe:0});
 const revealInGrid=useRef(false);
 const selection=useRef(read('mp.characterId')??''),keys=p.characters.map(keyOf).concat('vote'),count=keys.length,signature=keys.join(','),at=wrap(center,count),activeKey=keys[at];
 const countRef=useRef(count);countRef.current=count;const keysRef=useRef(keys);keysRef.current=keys;
 const animation=useRef<ReturnType<typeof animate>|null>(null),gesture=useRef({start:initial,horizontal:false,vertical:false,engaged:false,cancelled:false}),suppressClick=useRef(false);
 const origin=useRef<{id:string;url:string|null;mode:Mode;width:number;height:number;scrollTop:number;available:boolean}|null>(null),previousDetail=useRef<number|null>(null),mounted=useRef(true);
 const gallery=useRef<HTMLDivElement>(null),detailScreen=useRef<HTMLElement>(null);
 const galleryCaption=useRef<HTMLDivElement>(null);
 const galleryTarget=useRef(0),galleryAnimation=useRef<ReturnType<typeof animate>|null>(null),galleryGesture=useRef({start:0,horizontal:false,vertical:false,engaged:false,cancelled:false});
 const current=p.characters.find(c=>c.character_i===p.selected);
 const detailId=current?.character_i??null;
 const [visit,setVisit]=useState(()=>({
  id:detailId,number:0,position:motionValue(0),handoff:null as Handoff|null,returning:false,
  catalogGroup:0,cover:null as {id:number;layoutId:string}|null,
 }));
 const photoId=(id:number)=>visit.cover?.id===id?visit.cover.layoutId:catalogPhotoId(id,visit.catalogGroup);
 const galleryPosition=visit.position;
 const activeGalleryPosition=useRef(galleryPosition);
 const wheel=useRef({timer:0});
 if(visit.id!==detailId){
  const source=origin.current;
  const character=current??p.characters.find(c=>c.character_i===visit.id);
  const opening=detailId!==null;
  const fromCatalog=opening&&visit.id===null;
  const geometryMatches=source?.available&&source.mode===mode&&source.width===innerWidth&&source.height===innerHeight;
  const shots=character?profileGallery(character):[];
  const opticalPosition=galleryPosition.get();
  const settled=Math.abs(opticalPosition-Math.round(opticalPosition))<.001&&!galleryGesture.current.engaged&&galleryIndex===Math.round(opticalPosition);
  const shot=shots.length?shots[opening?0:wrap(galleryIndex,shots.length)]:null;
  const sourceCard=fromCatalog&&source?root.current?.querySelector<HTMLElement>(`[data-catalog-source="${source.id}"]`):null;
  const sourceVisible=visible(sourceCard??null,scroll.current)&&(mode==='grid'||activeKey===source?.id);
  const coverId=fromCatalog&&character?photoId(character.character_i):visit.handoff?.layoutId;
  const canShare=Boolean(!reduce&&character&&source?.id===keyOf(character)&&geometryMatches&&shot&&shot===source.url&&shot===catalogPhoto(character)
   &&(fromCatalog?sourceVisible:!opening&&settled&&visible(gallery.current,detailScreen.current)));
  // Two-photo galleries render a second pair for the cyclic swipe. Each copy
  // keeps its projection identity so an exiting slot can never acquire another's.
  const slotCount=shots.length===2?4:shots.length;
  const layoutId=canShare&&coverId&&character
   ?galleryPhotoId(character.character_i,coverId,visit.number,opening?0:wrap(galleryIndex,slotCount))
   :undefined;
  const catalogId=character&&(layoutId||mode==='grid'&&source?.id===keyOf(character))?character.character_i:Number(activeKey)||null;
  setVisit({
   id:detailId,number:visit.number+1,position:opening?motionValue(0):galleryPosition,returning:!opening,
   // After a crossfade, Motion can still have a snapshot of the outgoing
   // gallery. Give the catalogue fresh IDs before its first paint.
   catalogGroup:!opening&&!layoutId?visit.number+1:visit.catalogGroup,
   cover:!opening&&layoutId&&character?{id:character.character_i,layoutId}:null,
   handoff:{id:catalogId,layoutId,opening},
  });
  if(opening){setGalleryIndex(0);setGalleryMoving(false);}
 }
 const telegram=useQuery({queryKey:['public',config.apiBaseUrl,'copy',p.language,'telegram'],queryFn:({signal})=>p.gateway.localization(p.language,'telegram',signal),enabled:Boolean(current)&&Boolean(config.apiBaseUrl),staleTime:60_000,gcTime:300_000});
 const telegramCopy=telegram.data?.locale===p.language&&telegram.data.namespace==='telegram'?telegram.data.copy:{};
 const photos=current?profileGallery(current):[];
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
 const titleCopy=current?storyTitles[current.character_i]:undefined;
 const storyTitle=titleCopy?t(...titleCopy):undefined;
 const biography=current?characterBiography(current,ages[current.character_i]):null;
 const frontPhoto=layers[frontLayer]??current?.image_url;
 const sharedPhoto=Boolean(current&&visit.handoff?.layoutId&&!reduce&&origin.current?.id===keyOf(current)&&origin.current.url===frontPhoto);
 const stop=useCallback(()=>{animation.current?.stop();animation.current=null;},[]);
 const stopGallery=useCallback(()=>{galleryAnimation.current?.stop();galleryAnimation.current=null;},[]);
 useMotionValueEvent(position,'change',value=>{const next=Math.round(value);setCenter(old=>old===next?old:next);selection.current=keysRef.current[wrap(next,countRef.current)]??'';});
 useMotionValueEvent(galleryPosition,'change',value=>{const next=Math.round(value);setGalleryIndex(old=>old===next?old:next);});
 useLayoutEffect(()=>{
  if(!p.characters.length)return;const index=keys.indexOf(selection.current),next=index<0?wrap(center,count):index;
  gesture.current.cancelled=true;gesture.current.horizontal=false;gesture.current.engaged=false;stop();target.current=next;position.set(next);setCenter(next);selection.current=keys[next];setMoving(false);
 },[signature]);
 useEffect(()=>{try{localStorage.setItem('mp.view',mode);if(p.characters.length){localStorage.setItem('mp.characterIndex',String(at));localStorage.setItem('mp.characterId',activeKey);}}catch{}},[mode,at,activeKey,p.characters.length]);
 useEffect(()=>{const query=matchMedia('(max-width:600px)');const resize=()=>{setMobile(query.matches);if(current&&origin.current&&(origin.current.width!==innerWidth||origin.current.height!==innerHeight))origin.current.available=false;if(gesture.current.engaged||animation.current){gesture.current.cancelled=true;gesture.current.engaged=false;stop();const next=Math.round(position.get());target.current=next;position.set(next);setMoving(false);}};query.addEventListener('change',resize);window.addEventListener('resize',resize);return()=>{query.removeEventListener('change',resize);window.removeEventListener('resize',resize);};},[current?.character_i]);
 useLayoutEffect(()=>{const node=stage.current;if(!node)return;const measure=()=>setWidth(node.clientWidth);measure();const observer=new ResizeObserver(measure);observer.observe(node);return()=>observer.disconnect();},[Boolean(current),p.loading,p.characters.length]);
 useLayoutEffect(()=>{const node=gallery.current;if(!node)return;const measure=()=>setGalleryWidth(node.clientWidth);measure();const observer=new ResizeObserver(measure);observer.observe(node);return()=>observer.disconnect();},[current?.character_i]);
 useLayoutEffect(()=>{
  const node=gallery.current,caption=galleryCaption.current;
  if(!node||!caption)return;
  const measure=()=>node.style.setProperty('--detail-caption-height',`${caption.getBoundingClientRect().height}px`);
  measure();
  const observer=new ResizeObserver(measure);
  observer.observe(caption);
  return()=>observer.disconnect();
 },[current?.character_i,situation,storyTitle]);
 useLayoutEffect(()=>{
  const returning=previousDetail.current!==null&&!current;
  if(!current&&scroll.current){
   const source=origin.current;
   scroll.current.scrollTop=returning&&source?.mode===mode?source.scrollTop:scrollPositions.current[mode];
   if(returning&&source)root.current?.querySelector<HTMLButtonElement>(`[data-catalog-source="${source.id}"]`)?.focus({preventScroll:true});
  }
  if(detailId!==previousDetail.current){
   stopGallery();
   activeGalleryPosition.current=galleryPosition;
   if(current){
    window.clearTimeout(wheel.current.timer);
    gesture.current.cancelled=true;
    gesture.current.engaged=false;
    stop();
    setMoving(false);
    galleryTarget.current=0;
    galleryGesture.current={start:0,horizontal:false,vertical:false,engaged:false,cancelled:false};
    suppressClick.current=false;
    detailScreen.current?.focus({preventScroll:true});
   }else galleryGesture.current.cancelled=true;
  }
  previousDetail.current=detailId;
 },[detailId,mode,galleryPosition,stop,stopGallery]);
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
 const snap=useCallback((next:number,velocity=position.getVelocity())=>{window.clearTimeout(wheel.current.timer);stop();target.current=next;if(reduce){position.set(next);setMoving(false);return;}setMoving(true);animation.current=animate(position,next,{...carouselTransition,velocity,onComplete:()=>{animation.current=null;if(mounted.current)setMoving(false);}});},[position,reduce,stop]);
 const step=(delta:number)=>snap(target.current+delta);
 const panStart=()=>{if(!canInteract(stage.current))return;gesture.current={start:position.get(),horizontal:false,vertical:false,engaged:false,cancelled:false};suppressClick.current=false;};
 const pan=(_:PointerEvent,info:PanInfo)=>{
  if(!canInteract(stage.current))return;
  if(Math.hypot(info.offset.x,info.offset.y)>8)suppressClick.current=true;
  const g=gesture.current;if(g.vertical||g.cancelled)return;
  if(!g.horizontal){if(Math.abs(info.offset.y)>Math.abs(info.offset.x)*1.2&&Math.abs(info.offset.y)>8){g.vertical=true;return;}if(Math.abs(info.offset.x)<8||Math.abs(info.offset.x)<=Math.abs(info.offset.y)*1.2)return;g.horizontal=true;g.engaged=true;stop();g.start=position.get();target.current=Math.round(g.start);setMoving(true);}
  position.set(g.start-axis*info.offset.x/Math.max(1,width*(mobile?.82:.33)));
 };
 const panEnd=(_:PointerEvent,info:PanInfo)=>{const g=gesture.current;if(!canInteract(stage.current)||!g.horizontal||g.cancelled)return;suppressClick.current=true;g.horizontal=false;const stride=Math.max(1,width*(mobile?.82:.33)),velocity=-axis*info.velocity.x/stride;
  const projected=position.get()+clamp(velocity*.16,-.75,.75);snap(Math.round(projected),velocity);
 };
 const panCancel=()=>{if(!canInteract(stage.current))return;const g=gesture.current;g.cancelled=true;if(g.engaged){g.horizontal=false;g.engaged=false;suppressClick.current=true;snap(Math.round(g.start),0);}};
 useEffect(()=>{
  const node=stage.current;if(detailId!==null||!node||mode!=='swipe')return;
  const stride=Math.max(1,width*(mobile?.82:.33));
  const onWheel=(event:WheelEvent)=>{
   if(event.ctrlKey||!canInteract(node))return;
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
 },[axis,mode,mobile,width,snap,stop,position,p.characters.length,detailId]);
 const selectGrid=(index:number)=>{selection.current=keys[index];target.current=index;position.set(index);setCenter(index);};
 const sourceNode=()=>root.current?.querySelector<HTMLElement>(`[data-catalog-source="${activeKey}"]`)??null;
 const toggle=()=>{suppressClick.current=false;stop();const next=Math.round(position.get());target.current=next;selection.current=keys[wrap(next,count)];setCenter(next);setMoving(false);setShared(visible(sourceNode(),scroll.current));if(scroll.current)scrollPositions.current[mode]=scroll.current.scrollTop;position.set(next);revealInGrid.current=mode==='swipe';setMode(value=>value==='swipe'?'grid':'swipe');};
 const open=(c:WebCharacter,source:HTMLButtonElement)=>{
  const available=shared&&visible(source,scroll.current)&&!gesture.current.engaged&&Math.abs(position.get()-Math.round(position.get()))<.001
   &&Boolean(source.querySelector<HTMLImageElement>('.portrait img')?.naturalWidth);
  stop();const index=p.characters.findIndex(item=>item.character_i===c.character_i);target.current=index;position.set(index);setCenter(index);selection.current=keyOf(c);setMoving(false);
  setShared(true);origin.current={id:keyOf(c),url:catalogPhoto(c),mode,width:innerWidth,height:innerHeight,scrollTop:scroll.current?.scrollTop??0,available};if(scroll.current)scrollPositions.current[mode]=scroll.current.scrollTop;
  p.onSelect(c.character_i);
 };
 const back=()=>{if(current)p.onBack();};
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
 const canUseGallery=()=>galleryPosition===activeGalleryPosition.current&&canInteract(gallery.current);
 const galleryPointerDown=()=>{if(!canUseGallery())return;galleryGesture.current={start:galleryPosition.get(),horizontal:false,vertical:false,engaged:false,cancelled:false};suppressClick.current=false;};
 const galleryPan=(_:PointerEvent,info:PanInfo)=>{
  if(!canUseGallery()||photos.length<2)return;
  if(Math.hypot(info.offset.x,info.offset.y)>8)suppressClick.current=true;
  const g=galleryGesture.current;if(g.vertical||g.cancelled||galleryWidth<1)return;
  if(!g.horizontal){if(Math.abs(info.offset.y)>Math.abs(info.offset.x)*1.2&&Math.abs(info.offset.y)>8){g.vertical=true;return;}if(Math.abs(info.offset.x)<8||Math.abs(info.offset.x)<=Math.abs(info.offset.y)*1.2)return;g.horizontal=true;g.engaged=true;stopGallery();g.start=galleryPosition.get();galleryTarget.current=Math.round(g.start);setGalleryMoving(true);}
  const stride=Math.max(1,galleryWidth*.85);
  if(!reduce)galleryPosition.set(clamp(g.start-axis*info.offset.x/stride,g.start-1,g.start+1));
 };
 const galleryPanEnd=(_:PointerEvent,info:PanInfo)=>{const g=galleryGesture.current;if(!canUseGallery()||!g.horizontal||g.cancelled)return;suppressClick.current=true;g.horizontal=false;g.engaged=false;
  const stride=Math.max(1,galleryWidth*.85),velocity=-axis*info.velocity.x/stride;
  const finalPosition=reduce?g.start-axis*info.offset.x/stride:galleryPosition.get();
  const originStep=Math.round(g.start),projected=finalPosition+clamp(velocity*.16,-.75,.75);
  gallerySnap(clamp(Math.round(projected),originStep-1,originStep+1),velocity);
 };
 const galleryCancel=()=>{if(!canUseGallery())return;const g=galleryGesture.current;g.cancelled=true;if(g.engaged){g.horizontal=false;g.engaged=false;suppressClick.current=true;gallerySnap(Math.round(g.start),0);}};
 const modeRow=(value:'fast'|'roleplay')=>{
  const name=copyText(telegramCopy,['scene_mode',`${value}_button`])??(value==='fast'?t('Fast','Fast'):t('Roleplay','Roleplay'));
  const html=copyText(telegramCopy,['character_gallery','characters',`character_${current?.character_i}`,`${value}_description_html`]);
  const body=html?descriptionBody(html):'';
  const hint=body||(value==='fast'?t('Сразу к знакомству','Straight to the moment'):t('Твоя история, твой темп','Your story, your pace'));
  return {name:name.replace(/^\s*[🔥🌙][\uFE0E\uFE0F]?\s*/u,''),hint};
 };
 const fade=sceneFade('detail',true,reduce);
 const catalogFade=sceneFade('catalog',false,reduce);
 if(!visit.returning)catalogFade.initial=false;
 return <LayoutGroup id="catalog"><section ref={root} className="catalog-motion-root" data-catalog-mode={mode} data-catalog-active={activeKey} data-catalog-moving={moving?'true':'false'} data-catalog-detail={current?.character_i??''}>
 <AnimatePresence initial={false} mode="sync" custom={visit.handoff}
  onExitComplete={()=>setVisit(value=>value.number===visit.number&&value.returning?{...value,handoff:null,returning:false}:value)}>
 {current?<CatalogScreen key={`detail-${current.character_i}`} className="character-detail catalog-detail" screenRef={detailScreen} entering={Boolean(visit.handoff?.opening)} onEscape={back}>
  <div className="detail-column">
   <div className="detail-gallery-block">
    <DetailBackButton label={t('Назад к выбору','Back to characters')} animation={fade} onClick={back}/>
    <motion.div ref={gallery} className="character-gallery" data-shared-transition={sharedPhoto?'true':'false'} data-gallery-index={photoIndex} data-gallery-count={photoCount} data-gallery-moving={galleryMoving?'true':'false'} onPointerDown={galleryPointerDown} onPan={galleryPan} onPanEnd={galleryPanEnd} onPointerCancel={galleryCancel}>
     <div className="character-gallery-stack">
      {layers.map((url,index)=><GalleryLayer key={`${current.character_i}-${index}`} character={current} url={url} index={index} count={layers.length} position={galleryPosition} width={galleryWidth} axis={axis} front={index===frontLayer} layoutId={visit.handoff?.layoutId&&url===origin.current?.url?galleryPhotoId(current.character_i,visit.handoff.layoutId,visit.number,index):undefined}/>)}
     </div>
     {photos.length>1&&<button className="character-gallery-photo" onClick={event=>{if(event.detail!==0&&suppressClick.current){suppressClick.current=false;return;}galleryStep(1);}} onKeyDown={e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();galleryStep(e.key==='ArrowRight'?axis:-axis);}}} aria-label={t('Следующая фотография','Next photo')}/>}
     <motion.div className="character-gallery-overlay" {...fade}>
      {photos.length>1&&<div className="character-gallery-progress" aria-hidden="true"><motion.span style={{scaleX:progress}}/></div>}
      {(storyTitle||situation)&&<div ref={galleryCaption} className="character-gallery-caption">
       {storyTitle&&<h2 className="character-gallery-title"><Icon name="spark" size={18}/><span>{storyTitle}</span></h2>}
       {situation&&<p className="character-gallery-situation">{situation}</p>}
      </div>}
     </motion.div>
    </motion.div>
   </div>
   <motion.div className="detail-information" {...sceneFade('detail',true,reduce,'--detail-interface-opacity')}>
    <div className="detail-modes">
     {current.chat_code
      ? <ModeAction icon="roleplay" name={t('Продолжить диалог','Continue conversation')} busy={busy} onClick={()=>startConversation(current.modes[0]??'fast')}/>
      : current.modes.map(value=><ModeAction key={value} icon={value} {...modeRow(value)} busy={busy} onClick={()=>startConversation(value)}/>)}
    </div>
    {biography&&<div className="detail-bio">
     <h1>{biography.heading}</h1>
     <p>{biography.description}</p>
    </div>}
   </motion.div>
  </div>
 </CatalogScreen>:p.loading?<section key="loading" className="empty-view" aria-busy="true"><div className="loading-mark"/><h2>{t('Кое-кто уже на пути','Someone is on the way')}</h2><p>{t('Загружаем персонажей…','Loading characters…')}</p></section>:!p.characters.length?<section key="empty" className="empty-view"><div className="empty-art"><Icon name="people" size={70}/><span>*</span></div><span className="eyebrow">{t('МЕСТО ДЛЯ НОВЫХ ЗНАКОМСТВ','ROOM FOR NEW CONNECTIONS')}</span><h1>{t('Всё начинается\nс «привет».','It starts\nwith hello.')}</h1><p>{p.error||(p.offline?t('Персонажи появятся здесь после подключения сервиса.','Characters will appear when the service is connected.'):t('Пока здесь никого нет. Загляни чуть позже.','No characters yet. Come back soon.'))}</p>{!p.offline&&<button className="button secondary" onClick={p.onRetry}>{t('Обновить','Refresh')}<Icon name="arrow"/></button>}</section>:<CatalogScreen key="catalog" className={`characters-view ${mode}`} entering={visit.returning}>
  <motion.header className="section-heading" {...catalogFade}><h1>{t('Кто сегодня?','Who tonight?')}</h1><button className="view-toggle icon-button" aria-label={mode==='swipe'?t('Открыть каталог','Open catalog'):t('Перейти к свайпу','Open carousel')} aria-pressed={mode==='grid'} onClick={toggle}><Icon name={mode==='swipe'?'grid':'card'} size={20}/></button></motion.header>
  <motion.div ref={scroll} layoutScroll className="characters-scroll" onScroll={e=>{scrollPositions.current[mode]=e.currentTarget.scrollTop;}}>
   <motion.div ref={stage} className={`catalog-stage ${mode==='grid'?'character-grid':'carousel'}`} data-shared-transition={shared?'true':'false'} onPointerDown={panStart} onPointerCancel={mode==='swipe'?panCancel:undefined} onPan={mode==='swipe'?pan:undefined} onPanEnd={mode==='swipe'?panEnd:undefined} onClickCapture={e=>{if(suppressClick.current){e.preventDefault();e.stopPropagation();suppressClick.current=false;}}} onKeyDown={e=>{if(mode==='swipe'&&(e.key==='ArrowRight'||e.key==='ArrowLeft')){e.preventDefault();step(e.key==='ArrowRight'?axis:-axis);}}} tabIndex={mode==='swipe'?0:undefined} aria-roledescription={mode==='swipe'?t('carousel','carousel'):undefined} aria-label={t('Выбор персонажа','Choose a character')}>
    {keys.map((key,index)=>({key,index})).filter(({index})=>mode==='grid'?index<p.characters.length:Math.abs(distance(index,center,count))<=2).map(({key,index})=><Card key={key} character={p.characters[index]} index={index} count={count} position={position} width={width} mobile={mobile} axis={axis} mode={mode} active={index===at} shared={shared} photoId={p.characters[index]?photoId(p.characters[index].character_i):undefined} returning={visit.returning?visit.handoff:null} typeSizes={typeSizes} onOpen={open} onStep={step} onVote={p.onVote} onFocus={()=>selectGrid(index)}/>)}
   </motion.div>
   {mode==='grid'&&<motion.div className="catalog-vote-row" {...catalogFade}><button className="catalog-vote-action" data-catalog-source="vote" onFocus={()=>selectGrid(count-1)} onClick={p.onVote}><Icon name="spark" size={18}/><span>{t('Кого пригласим следующим?','Who should join next?')}</span><Icon name="arrow" size={16}/></button></motion.div>}
   {mode==='swipe'&&<motion.div className="carousel-controls" {...catalogFade}><button className="icon-button" onClick={()=>step(-1)} aria-label={t('Предыдущий персонаж','Previous character')}><Icon name="back"/></button><span className="mono" aria-live="polite">{String(at+1).padStart(2,'0')} <i>/ {String(count).padStart(2,'0')}</i></span><button className="icon-button" onClick={()=>step(1)} aria-label={t('Следующий персонаж','Next character')}><Icon name="arrow"/></button></motion.div>}
  </motion.div>
 </CatalogScreen>}</AnimatePresence>
 </section></LayoutGroup>;
}
