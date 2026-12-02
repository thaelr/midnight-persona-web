import type {Transition} from 'motion/react';

// Small shared vocabulary: presses settle quickly; spatial moves keep continuity.
export const pressTransition:Transition={type:'spring',stiffness:750,damping:38,mass:.45};
export const sharedTransition:Transition={type:'spring',stiffness:280,damping:31,mass:.9};
export const carouselTransition:Transition={type:'spring',stiffness:300,damping:32,mass:.8};
export const shortTransition:Transition={duration:.16,ease:[.2,.7,.2,1]};
export const reducedTransition:Transition={duration:0};
export const purchaseTransition={exit:80,enter:160,height:160,ease:[.22,1,.36,1]} as const;

// Seconds. The opening mirrors the return, including the spatial easing.
const catalogDetailReturn={
 duration:.55,
 photo:[.1,.55],
 detail:[0,.15],
 stack:[0,.1],
 catalog:[.325,.55],
 crossfade:[.1,.28],
 layoutEase:[.4,0,.2,1],
 opacityEase:[.42,0,.58,1],
} as const;
type CatalogDetailPart='photo'|'detail'|'stack'|'catalog'|'crossfade';
const reverseEase=([x1,y1,x2,y2]:readonly number[]):[number,number,number,number]=>[1-x2,1-y2,1-x1,1-y1];
export const catalogDetailDuration=catalogDetailReturn.duration;
export function catalogDetailTiming(part:CatalogDetailPart,opening:boolean,reduced:boolean|null):Transition{
 if(reduced)return reducedTransition;
 const [start,end]=catalogDetailReturn[part];
 const ease=part==='photo'?catalogDetailReturn.layoutEase:catalogDetailReturn.opacityEase;
 return {type:'tween',duration:end-start,delay:opening?catalogDetailDuration-end:start,ease:opening?reverseEase(ease):ease};
}

// Into the Dark: entering a conversation, the world loses focus before it
// disappears, then the chat resolves out of the dark. The exit mirrors these
// intervals in time, so only the forward choreography is maintained here.
export const chatTransition={
 duration:850,
 uiFade:300,
 worldFadeStart:180,
 worldFadeEnd:550,
 blur:24,
 blurEase:[.25,.5,.45,1],
 opacityEase:[.42,0,.58,1],
} as const;
const cubic=(points:readonly number[])=>`cubic-bezier(${points.join(',')})`;
export const chatTransitionEasing={blur:cubic(chatTransition.blurEase),opacity:cubic(chatTransition.opacityEase),blurReverse:cubic(reverseEase(chatTransition.blurEase))} as const;
const swapIn=chatTransition.worldFadeEnd;
const swapOut=chatTransition.duration-chatTransition.worldFadeEnd;
export const chatTransitionTiming={
 enter:{
  ui:[0,chatTransition.uiFade],
  blur:[0,chatTransition.worldFadeEnd],
  world:[chatTransition.worldFadeStart,chatTransition.worldFadeEnd],
  swap:swapIn,
 },
 // Exit intervals after the swap are relative to the moment the world may
 // reveal, so a slow first frame can delay the reveal without drifting.
 exit:{
  ui:[0,chatTransition.uiFade],
  swap:swapOut,
  blur:[0,chatTransition.worldFadeEnd],
  world:[0,chatTransition.worldFadeEnd-chatTransition.worldFadeStart],
  reveal:[chatTransition.worldFadeEnd-chatTransition.uiFade,chatTransition.worldFadeEnd],
 },
} as const;
