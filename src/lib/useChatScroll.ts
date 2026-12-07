import {useLayoutEffect,useRef,useState} from 'react';
import type {RefObject} from 'react';

const followingDistance=96;
const distance=(history:HTMLElement)=>Math.max(0,history.scrollHeight-history.scrollTop-history.clientHeight);
type Position={scene:string|null;top:number;following:boolean};
export type ChatScrollPositions=RefObject<Record<string,Position>>;
type Options={
 historyRef:RefObject<HTMLDivElement|null>;
 positions:ChatScrollPositions;
 chatCode:string|null;scene:string|null;loaded:boolean;windowed:boolean;loading:boolean;
 latestReply:string|null;openingTurn:string|null;reducedMotion:boolean;
 resumedPosition?:{code:string;id:string;top:number}|null;
 loadLatest:()=>Promise<boolean>;markVisibleRead:()=>void;resizeComposer:()=>void;
};

export function useChatScroll(options:Options){
 const {historyRef,positions,chatCode,scene,loaded,windowed,loading,latestReply,openingTurn,resumedPosition}=options;
 const innerRef=useRef<HTMLDivElement>(null);
 const nearBottom=useRef(true);
 const active=useRef<{code:string;scene:string|null;initialized:boolean;reply:string|null;opening:string|null;watch:string|null}|null>(null);
 const disclosure=useRef<HTMLElement|null>(null);
 const prepend=useRef<{history:HTMLElement;turn:HTMLElement;offset:number}|null>(null);
 const latest=useRef<{scope:string;animate:boolean;started:boolean}|null>(null);
 const userScrollUntil=useRef(0);
 const smoothUntil=useRef(0);
 const appliedResume=useRef<string|null>(null);
 const [showArrow,setShowArrow]=useState(false);
 const records=useRef(options);
 records.current=options;
 const scope=JSON.stringify([chatCode,scene]);

 function reportPosition(){
  const history=historyRef.current,state=active.current;
  if(!history||!state?.initialized)return;
  const gap=distance(history);
  positions.current[state.code]={scene:state.scene,top:history.scrollTop,following:nearBottom.current};
  setShowArrow(shown=>gap>(shown?followingDistance:Math.max(160,history.clientHeight*.45)));
  records.current.markVisibleRead();
 }

 function setFollowing(following:boolean){
  nearBottom.current=following;
  historyRef.current?.toggleAttribute('data-following',following);
  if(!following&&active.current)active.current.watch=null;
 }

 function goToEnd(animate=false){
  const history=historyRef.current;
  if(!history)return;
  setFollowing(true);
  const gap=distance(history);
  const smooth=animate&&!records.current.reducedMotion&&gap>1&&gap<=2*history.clientHeight;
  smoothUntil.current=smooth?performance.now()+600:0;
  history.scrollTo({top:history.scrollHeight,behavior:smooth?'smooth':'instant'});
  reportPosition();
 }

 function revealBranch(history:HTMLElement,branch:HTMLElement){
  if(!history.contains(branch)){disclosure.current=null;return;}
  const view=history.getBoundingClientRect();
  const target=branch.getBoundingClientRect();
  const end=view.top+history.clientHeight;
  const delta=target.height>history.clientHeight
   ?(target.top<view.top||target.top>=end?target.top-view.top:0)
   :target.top<view.top?target.top-view.top:Math.max(0,target.bottom-end);
  if(Math.abs(delta)>1)history.scrollTop+=delta;
 }

 function syncLayout(){
  const history=historyRef.current,visit=active.current;
  if(!history||!visit?.initialized||performance.now()<userScrollUntil.current)return;
  const selection=window.getSelection();
  if(selection&&!selection.isCollapsed&&selection.containsNode(history,true))return;
  if(disclosure.current)revealBranch(history,disclosure.current);
  if(nearBottom.current&&!records.current.windowed&&performance.now()>=smoothUntil.current){
   const turn=visit.watch&&innerRef.current?.querySelector<HTMLElement>(`[data-chat-turn="${CSS.escape(visit.watch)}"]`);
   if(turn&&turn.getBoundingClientRect().height>history.clientHeight){
    setFollowing(false);
    history.scrollTop+=turn.getBoundingClientRect().top-history.getBoundingClientRect().top;
   }else if(distance(history)>0)history.scrollTop=history.scrollHeight;
  }
  reportPosition();
 }

 function loadLatest(){
  const request=latest.current;
  if(!request||request.started||records.current.loading)return;
  request.started=true;
  void records.current.loadLatest().then(applied=>{
   if(!applied&&latest.current===request)latest.current=null;
  });
 }

 function returnToLatest(animate=true){
  const visit=active.current;
  if(visit)visit.watch=null;
  disclosure.current=null;
  userScrollUntil.current=0;
  if(!records.current.windowed){goToEnd(animate);return;}
  if(latest.current)return;
  latest.current={scope,animate,started:false};
  loadLatest();
 }

 function userScroll(){
  if(smoothUntil.current){
   const history=historyRef.current;
   history?.scrollTo({top:history.scrollTop,behavior:'instant'});
   smoothUntil.current=0;
  }
  latest.current=null;
  disclosure.current=null;
  userScrollUntil.current=performance.now()+250;
 }

 function onScroll(){
  if(performance.now()<userScrollUntil.current){
   const history=historyRef.current;
   if(history)setFollowing(distance(history)<=followingDistance&&!records.current.windowed);
   userScrollUntil.current=performance.now()+250;
  }
  reportPosition();
 }

 function holdPanel(){
  disclosure.current=null;
  latest.current=null;
  if(smoothUntil.current){
   const history=historyRef.current;
   history?.scrollTo({top:history.scrollTop,behavior:'instant'});
   smoothUntil.current=0;
  }
  setFollowing(false);
  reportPosition();
 }

 function capturePrepend(){
  const history=historyRef.current;
  if(!history)return;
  const top=history.getBoundingClientRect().top;
  const turn=Array.from(innerRef.current?.querySelectorAll<HTMLElement>('.chat-turn')??[])
   .find(item=>item.getBoundingClientRect().bottom>top);
  if(!turn)return;
  // The browser may leave scrollTop at zero for a prepend. Preserve the visible
  // turn explicitly for this commit and leave ordinary resizing to scroll anchoring.
  prepend.current={history,turn,offset:turn.getBoundingClientRect().top-top};
  history.setAttribute('data-prepending','');
 }

 function openDisclosure(branch:HTMLElement|null){
  holdPanel();
  if(!branch)return;
  disclosure.current=branch;
  requestAnimationFrame(()=>{
   if(disclosure.current!==branch)return;
   syncLayout();
   const animations=branch.querySelector('.panel-disclosure')?.getAnimations()??[];
   void Promise.allSettled(animations.map(animation=>animation.finished)).then(()=>{
    if(disclosure.current!==branch)return;
    syncLayout();
    disclosure.current=null;
   });
  });
 }

 useLayoutEffect(()=>{
  const history=historyRef.current;
  if(!history||!chatCode){active.current=null;return;}
  let visit=active.current;
  if(visit?.code!==chatCode||visit.scene!==scene){
   if(visit?.code===chatCode&&visit.initialized)delete positions.current[chatCode];
   active.current=visit={code:chatCode,scene,initialized:false,reply:null,opening:null,watch:null};
   latest.current=null;disclosure.current=null;userScrollUntil.current=0;smoothUntil.current=0;
   setShowArrow(false);
   setFollowing(false);
   if(!loaded)history.scrollTop=0;
  }
  if(!loaded)return;
  if(!visit.initialized){
   const saved=positions.current[chatCode];
   const matching=saved?.scene===scene?saved:undefined;
   visit.initialized=true;
   visit.reply=latestReply;
   visit.opening=openingTurn;
   visit.watch=matching?null:openingTurn;
   setFollowing(matching?.following??!windowed);
   if(matching&&!matching.following)history.scrollTop=matching.top;
   syncLayout();
   if(matching?.following&&windowed)returnToLatest(false);
  }else if(latestReply&&visit.reply!==latestReply){
   visit.reply=latestReply;
   if(nearBottom.current&&!windowed)visit.watch=latestReply;
   syncLayout();
  }else if(!visit.reply&&openingTurn&&visit.opening!==openingTurn){
   visit.opening=openingTurn;
   if(nearBottom.current)visit.watch=openingTurn;
   syncLayout();
  }
  if(resumedPosition?.code===chatCode&&resumedPosition.id!==appliedResume.current){
   appliedResume.current=resumedPosition.id;
   history.scrollTop=resumedPosition.top;
   setFollowing(distance(history)<=followingDistance&&!windowed);
   reportPosition();
  }
  const request=latest.current;
  if(request?.scope===scope&&!windowed){
   latest.current=null;
   goToEnd(request.animate);
  }else if(request?.scope===scope&&!loading)loadLatest();
 },[chatCode,scene,loaded,windowed,loading,latestReply,openingTurn,resumedPosition]);

 useLayoutEffect(()=>{
  const saved=prepend.current,history=historyRef.current;
  if(!saved)return;
  prepend.current=null;
  if(history===saved.history&&history.contains(saved.turn)){
   history.scrollTop+=saved.turn.getBoundingClientRect().top-history.getBoundingClientRect().top-saved.offset;
   reportPosition();
  }
  saved.history.removeAttribute('data-prepending');
 });

 useLayoutEffect(()=>{
  const history=historyRef.current,inner=innerRef.current;
  if(!history||!inner)return;
  let width=history.clientWidth;
  const observer=new ResizeObserver(()=>{
   if(history.clientWidth!==width){
    width=history.clientWidth;
    records.current.resizeComposer();
   }
   syncLayout();
  });
  observer.observe(inner);
  observer.observe(history);
  const scrollEnd=()=>{
   smoothUntil.current=0;userScrollUntil.current=0;
   syncLayout();
  };
  history.addEventListener('scrollend',scrollEnd);
  return ()=>{observer.disconnect();history.removeEventListener('scrollend',scrollEnd);};
 },[chatCode,historyRef]);

 return {innerRef,nearBottom,showArrow:windowed||showArrow,onScroll,userScroll,returnToLatest,holdPanel,openDisclosure,capturePrepend};
}
