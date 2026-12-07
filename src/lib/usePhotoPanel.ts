import {useEffect,useRef,useState} from 'react';
import {ApiError,type Gateway} from './gateway';
import type {Gallery,PhotoPanel,VideoDelivery} from './types';
import {useCopy} from './localization';

type Props={gateway:Gateway;chatCode:string;sceneSessionId:string|null;mediaId:string;anchor?:string;photoUrl?:string;openingPhoto?:boolean;access?:Gallery['media'][number];gallery:Gallery['media'];deliveries:VideoDelivery[];storageScope:string|null;onChanged:()=>void};
export type PhotoPanelAction='photo_prev'|'photo_next'|'photo_regen';

export function usePhotoPanel(p:Props,near:boolean){
 const t=useCopy();
 const [panel,setPanel]=useState<PhotoPanel|null>(null);
 const [busyAction,setBusyAction]=useState<PhotoPanelAction|null>(null);
 const [error,setError]=useState('');
 const [deniedId,setDeniedId]=useState<string>();
 const [positions,setPositions]=useState<Record<string,number>>({});
 const acting=useRef(false),alive=useRef(true),refreshPending=useRef(false);
 const read=useRef<AbortController|null>(null);
 const panelRef=useRef<PhotoPanel|null>(null);
 const authorized=useRef(p.access?.unlocked?p.mediaId:undefined);
 const current=useRef(p);current.current=p;
 const requestIds=useRef<Record<string,string>>({});
 const scene=panel?.scene_session_id??p.access?.scene_session_id??(p.openingPhoto?p.sceneSessionId:undefined);
 const selectedId=panel?.media_id??p.mediaId;
 const selectedAccess=p.gallery.find(item=>item.media_id===selectedId&&item.scene_session_id===scene);
 const unlocked=selectedId!==deniedId&&(selectedAccess?.unlocked??panel?.unlocked??Boolean(p.photoUrl));
 const panelUrl=panel?.media_id===selectedId&&panel.unlocked?panel.photo_url:undefined;
 const openingUrl=p.openingPhoto&&selectedId===p.mediaId?p.photoUrl:undefined;
 const photoUrl=unlocked?(openingUrl??(selectedAccess?.unlocked?selectedAccess.photo_url:undefined)??panelUrl??(selectedId===p.mediaId?p.photoUrl:undefined)):undefined;
 const activePanel=Boolean(p.sceneSessionId&&scene===p.sceneSessionId);
 const latest=p.deliveries.at(-1);
 const remember=(value:PhotoPanel)=>{
  if(value.position!=null){const pos=value.position;setPositions(old=>old[value.media_id]===pos?old:{...old,[value.media_id]:pos});}
 };
 const accept=(value:PhotoPanel)=>{
  if(!alive.current||value.scene_session_id!==current.current.sceneSessionId)return false;
  if(value.unlocked)authorized.current=value.media_id;
  panelRef.current=value;
  setPanel(value);remember(value);setDeniedId(undefined);setError('');
  return true;
 };
 const refreshTarget=(state:Props)=>{
  const offer=panelRef.current?.offer?.media_id;
  const granted=offer&&state.gallery.find(item=>item.media_id===offer&&item.scene_session_id===state.sceneSessionId&&item.unlocked);
  return granted?granted.media_id:panelRef.current
   ?authorized.current??panelRef.current.media_id
   :state.deliveries.at(-1)?.requested_photo_uuid??authorized.current??state.mediaId;
 };
 const reload=async()=>{
  const state=current.current;
  if(!state.anchor)return;
  if(acting.current){refreshPending.current=true;return;}
  read.current?.abort();
  const controller=new AbortController();read.current=controller;
  const target=refreshTarget(state);
  const valid=()=>alive.current&&!controller.signal.aborted&&read.current===controller;
  try{
   const result=await state.gateway.photoPanel(state.chatCode,state.anchor,target,controller.signal);
   if(!valid())return;
   const priorOffer=panelRef.current?.offer;
   accept(priorOffer&&result.actions.more&&result.media_id!==priorOffer.media_id&&!result.offer
     ?{...result,offer:priorOffer}:result);
  }catch(failure){
   if(!valid())return;
   if(failure instanceof ApiError&&(failure.status===403||failure.code==='media_not_unlocked')){
    setDeniedId(target);if(authorized.current===target)authorized.current=undefined;
   }
   setError(t('Не удалось обновить фотопанель.','Could not refresh the photo panel.'));
  }finally{if(read.current===controller)read.current=null;}
 };
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;read.current?.abort();};},[]);
 useEffect(()=>{if(near&&p.anchor&&p.access?.unlocked)void reload();},[near,p.gateway,p.chatCode,p.anchor,p.access?.unlocked,latest?.delivery_id,p.sceneSessionId]);
 const grant=p.gallery.find(item=>item.media_id===panel?.offer?.media_id&&item.scene_session_id===scene&&item.unlocked);
 useEffect(()=>{if(grant)void reload();},[grant?.media_id]);

 // Resolve only previously animated positions. Ordinary ordering belongs to the panel API.
 const earlierAnchors=Array.from(new Set(p.deliveries.slice(0,-1).map(d=>d.requested_photo_uuid).filter((id):id is string=>!!id))).join(',');
 useEffect(()=>{const controller=new AbortController();
  if(near&&p.anchor&&!acting.current)for(const id of earlierAnchors.split(',').filter(Boolean)){
   if(positions[id]!=null||id===latest?.requested_photo_uuid)continue;
   void p.gateway.photoPanel(p.chatCode,p.anchor,id,controller.signal).then(value=>{
    if(!controller.signal.aborted&&!acting.current&&alive.current)remember(value);
   }).catch(()=>{});
  }
  return()=>controller.abort();
 },[earlierAnchors,near,p.gateway,p.chatCode,p.anchor]);

 const serverAction=async(kind:PhotoPanelAction,fromId=authorized.current)=>{
  if(!p.anchor||acting.current||(kind==='photo_regen'&&!activePanel))return;
  if(read.current){refreshPending.current=true;read.current.abort();}
  acting.current=true;setBusyAction(kind);setError('');
  try{
   const key=[p.storageScope??'mp','photo-action',p.chatCode,p.anchor,fromId??'',kind].join('.');
   let id:string|null=requestIds.current[key]??null;
   if(!id)try{id=sessionStorage.getItem(key);}catch{}
   if(!id){id=crypto.randomUUID();try{sessionStorage.setItem(key,id);}catch{}}
   requestIds.current[key]=id;
   const result=await p.gateway.photoPanelAction(p.chatCode,p.anchor,{client_message_id:id,action:kind,...(fromId?{current_media_id:fromId}:{})});
   if(!accept(result))return;
   delete requestIds.current[key];try{sessionStorage.removeItem(key);}catch{}
   p.onChanged();
   return result;
  }catch{
   if(alive.current)setError(t('Действие не подтверждено. Повтор использует тот же запрос.','The action is unconfirmed. Retrying uses the same request.'));
  }finally{
   acting.current=false;
   if(alive.current){
    setBusyAction(null);
    if(refreshPending.current){refreshPending.current=false;void reload();}
   }
  }
 };
 return {panel,busyAction,error,setError,positions,selectedId,unlocked,photoUrl,activePanel,latest,reload,serverAction,deniedId};
}
