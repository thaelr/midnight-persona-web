import {Fragment} from 'react';

export function DialogueText({text}:{text:string}){
 const actions=[...text.matchAll(/(?<![\\*])\*(?![\s*])([^*]+?)(?<![\s\\])\*(?!\*)/gu)];
 if(!actions.length)return text;
 let end=0;
 return <>
  {actions.map(action=>{
   const start=action.index??0;
   const speech=text.slice(end,start);
   end=start+action[0].length;
   return <Fragment key={start}>{speech}<span className="chat-dialogue-action">{action[1]}</span></Fragment>;
  })}
  {text.slice(end)}
 </>;
}
