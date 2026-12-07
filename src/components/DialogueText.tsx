import {Fragment} from 'react';

export function DialogueText({text}:{text:string}){
 const paragraphs:{text:string;action:boolean}[][]=[[]];
 const append=(value:string,action=false)=>{
  value.split(/(?:\r?\n[^\S\r\n]*)+\r?\n/u).forEach((part,index)=>{
   if(index)paragraphs.push([]);
   if(part)paragraphs.at(-1)!.push({text:part,action});
  });
 };
 let end=0;
 for(const action of text.matchAll(/(?<![\\*])\*(?![\s*])([^*]+?)(?<![\s\\])\*(?!\*)/gu)){
  append(text.slice(end,action.index));
  append(action[1],true);
  end=action.index+action[0].length;
 }
 append(text.slice(end));
 return <>{paragraphs.filter(paragraph=>paragraph.length).map((paragraph,index)=>
  <span key={index} className="chat-dialogue-paragraph">{paragraph.map((part,i)=>{
   if(part.action)return <span key={i} className="chat-dialogue-action">{part.text}</span>;
   const afterAction=paragraph[i-1]?.action&&/^[^\S\r\n]*\S/u.test(part.text);
   const beforeAction=paragraph[i+1]?.action&&/\S[^\S\r\n]*(?![\s\S])/u.test(part.text);
   let speech=part.text;
   if(afterAction)speech=speech.replace(/^[^\S\r\n]+/u,'');
   if(beforeAction)speech=speech.replace(/[^\S\r\n]+$/u,'');
   return <Fragment key={i}>
    {afterAction&&<span className="chat-dialogue-separator"> </span>}
    {speech}
    {beforeAction&&<span className="chat-dialogue-separator"> </span>}
   </Fragment>;
  })}</span>)}</>;
}
