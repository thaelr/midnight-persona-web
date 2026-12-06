import {useEffect,useRef,useState} from 'react';
import type {Gateway} from './gateway';
import type {Gallery,PhotoPanel,VideoDelivery} from './types';
import {useCopy} from './localization';

type Props={gateway:Gateway;chatCode:string;sceneSessionId:string|null;mediaId:string;anchor?:string;photoUrl?:string;openingPhoto?:boolean;access?:Gallery['media'][number];gallery:Gallery['media'];deliveries:VideoDelivery[];storageScope:string|null;onChanged:()=>void};

export function usePhotoPanel(p:Props,near:boolean){
 const t=useCopy();
 const [panel,setPanel]=useState<PhotoPanel|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [positions,setPositions]=useState<Record<string,number>>({});
 const acting=useRef(false),generation=useRef(0),alive=useRef(true),authorized=useRef(p.access?.unlocked?p.mediaId:undefined);
 const requestIds=useRef<Record<string,string>>({});
 const scene=panel?.scene_session_id??p.access?.scene_session_id??(p.openingPhoto?p.sceneSessionId:undefined);
 const offerId=panel?.offer?.media_id;
 const confirmedOffer=offerId?p.gallery.find(item=>item.scene_session_id===scene&&item.media_id===offerId&&item.unlocked):undefined;
 // Keep the authorized frame visible while the server advertises a different locked photo.
 const retained=panel?.offer&&!panel.unlocked&&authorized.current!==offerId
  ?p.gallery.find(item=>item.scene_session_id===scene&&item.media_id===authorized.current&&item.unlocked):undefined;
 const selectedId=confirmedOffer?.media_id??retained?.media_id??panel?.media_id??p.mediaId;
 const selectedAccess=p.gallery.find(item=>item.media_id===selectedId&&item.scene_session_id===scene);
 const unlocked=selectedAccess?.unlocked??panel?.unlocked??Boolean(p.photoUrl);
 const panelUrl=panel?.media_id===selectedId&&panel.unlocked?panel.photo_url:undefined;
 const openingUrl=p.openingPhoto&&selectedId===p.mediaId?p.photoUrl:undefined;
 const photoUrl=unlocked?(openingUrl??(selectedAccess?.unlocked?selectedAccess.photo_url:undefined)??panelUrl??p.photoUrl):undefined;
 const activePanel=Boolean(p.sceneSessionId&&scene===p.sceneSessionId);
 const latest=p.deliveries.at(-1);
 const remember=(value:PhotoPanel)=>{if(value.position!=null){const pos=value.position;setPositions(old=>old[value.media_id]===pos?old:{...old,[value.media_id]:pos});}};
 const accept=(value:PhotoPanel)=>{if(!alive.current)return;if(value.unlocked)authorized.current=value.media_id;remember(value);setPanel(value);setError('');};
 const reload=async(current?:string)=>{if(!p.anchor)return;const version=++generation.current;try{const result=await p.gateway.photoPanel(p.chatCode,p.anchor,current??authorized.current);if(version===generation.current)accept(result);}catch{if(alive.current&&version===generation.current)setError(t('Не удалось обновить фотопанель.','Could not refresh the photo panel.'));}};
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;generation.current++;};},[]);
 useEffect(()=>{if(near&&p.anchor&&p.access?.unlocked)void reload(latest?.requested_photo_uuid??p.mediaId);},[near,p.gateway,p.chatCode,p.anchor,p.mediaId,p.access?.unlocked,latest?.delivery_id,p.sceneSessionId]);
 useEffect(()=>{const target=panel?.offer?.media_id??(panel&&!panel.unlocked?panel.media_id:undefined);if(target&&p.gallery.some(m=>m.scene_session_id===scene&&m.media_id===target&&m.unlocked))void reload(target);},[p.gallery]);

 // Resolve only previously animated positions. Ordinary ordering belongs to the panel API.
 const earlierAnchors=Array.from(new Set(p.deliveries.slice(0,-1).map(d=>d.requested_photo_uuid).filter((id):id is string=>!!id))).join(',');
 useEffect(()=>{let live=true;if(near&&p.anchor)for(const id of earlierAnchors.split(',').filter(Boolean)){
  if(positions[id]!=null||id===latest?.requested_photo_uuid)continue;
  void p.gateway.photoPanel(p.chatCode,p.anchor,id).then(value=>{if(live)remember(value);}).catch(()=>{});
 }return()=>{live=false;};},[earlierAnchors,near,p.gateway,p.chatCode,p.anchor]);

 const serverAction=async(kind:'photo_prev'|'photo_next'|'photo_regen',onSelect:(id:string)=>void)=>{
  const fromId=authorized.current;
  if(!p.anchor||acting.current||(kind==='photo_regen'&&!activePanel))return;acting.current=true;setBusy(true);setError('');const version=++generation.current;
  try{
   if(panel&&!panel.unlocked&&kind==='photo_prev'&&authorized.current){const result=await p.gateway.photoPanel(p.chatCode,p.anchor,authorized.current);if(version===generation.current)accept(result);return;}
   const key=[p.storageScope??'mp','photo-action',p.chatCode,p.anchor,fromId??'',kind].join('.');
   let id:string|null=requestIds.current[key]??null;if(!id)try{id=sessionStorage.getItem(key);}catch{}if(!id){id=crypto.randomUUID();try{sessionStorage.setItem(key,id);}catch{}}requestIds.current[key]=id;
   const result=await p.gateway.photoPanelAction(p.chatCode,p.anchor,{client_message_id:id,action:kind,...(fromId?{current_media_id:fromId}:{})});
   if(version===generation.current){accept(result);onSelect(result.media_id);delete requestIds.current[key];try{sessionStorage.removeItem(key);}catch{}p.onChanged();}
  }catch{if(alive.current&&version===generation.current)setError(t('Действие не подтверждено. Повтор использует тот же запрос.','The action is unconfirmed. Retrying uses the same request.'));}
  finally{acting.current=false;if(alive.current)setBusy(false);}
 };
 return {panel,busy,error,setError,positions,selectedId,unlocked,photoUrl,activePanel,latest,reload,serverAction};
}
