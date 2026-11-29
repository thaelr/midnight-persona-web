const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const string=(v:unknown)=>typeof v==='string';
const nullable=(v:unknown)=>v===null||string(v);
const optional=(v:unknown,check:(x:unknown)=>boolean)=>v===undefined||check(v);
const boolean=(v:unknown)=>typeof v==='boolean';
const delivery=(v:unknown)=>record(v)&&string(v.delivery_id)&&string(v.video_id)&&
 ['queued','sending','failed','uncertain','delivered'].includes(String(v.status))&&nullable(v.ready_at)&&string(v.access_path)&&
 ['panel_id','scene_session_id','requested_photo_uuid','source_photo_uuid','source_photo_url','source_photo_reveal_at','created_at'].every(key=>optional(v[key],nullable))&&
 optional(v.same_photo,x=>x===null||boolean(x))&&optional(v.video_url,x=>v.status==='delivered'&&string(x))&&optional(v.expires_at,string);
export function validCriticalResponse(path:string,value:unknown,method='GET'):boolean{
 if(!record(value))return false;
 if(path==='/web/commerce/catalog')return Array.isArray(value.products)&&value.products.every(p=>record(p)&&string(p.sku)&&Array.isArray(p.providers)&&boolean(p.show_in_panel)&&optional(p.subscription_action,a=>a==='new'||a==='upgrade'||a==='renew')&&optional(p.free_available,boolean));
 if(path.endsWith('/video'))return method==='POST'?delivery(value):string(value.media_id)&&nullable(value.video_id)&&boolean(value.animation_available)&&boolean(value.direct_available)&&boolean(value.full_active)&&boolean(value.video_pass_active)&&boolean(value.panel_delivered)&&nullable(value.scene_session_id)&&optional(value.gift_available,boolean)&&optional(value.delivery,delivery);
 if(path.startsWith('/web/commerce/video-deliveries/'))return delivery(value);
 if(path.endsWith('/panel'))return string(value.media_id)&&nullable(value.photo_url)&&boolean(value.unlocked)&&(value.unlocked||value.photo_url===null)&&
  string(value.scene_session_id)&&Number.isInteger(value.count)&&Number(value.count)>=0&&
  (value.position===null||Number.isInteger(value.position)&&Number(value.position)>=1&&Number(value.position)<=Number(value.count))&&
  record(value.actions)&&['previous','next','more'].every(key=>boolean((value.actions as Record<string,unknown>)[key]))&&
  optional(value.offer,o=>record(o)&&string(o.media_id)&&string(o.sku)&&record(o.conditions)&&typeof o.conditions.price_required==='number'&&o.photo_url==null);
 if(path.endsWith('/media'))return Array.isArray(value.media)&&value.media.every(m=>record(m)&&string(m.media_id)&&boolean(m.unlocked)&&(m.unlocked||m.photo_url==null))&&optional(value.video_deliveries,v=>Array.isArray(v)&&v.every(delivery));
 if(path.endsWith('/messages')&&method==='GET')return Array.isArray(value.messages)&&value.messages.every(m=>record(m)&&string(m.id)&&string(m.created_at)&&string(m.text)&&['user','assistant'].includes(String(m.role)))&&nullable(value.next_before)&&optional(value.event_cursor,c=>string(c)&&/^\d+$/.test(String(c)));
 if(path==='/web/me'||path==='/web/auth/bootstrap')return string(value.user_id)&&nullable(value.language)&&nullable(value.age_confirmed_at)&&nullable(value.terms_accepted_at)&&typeof value.needs_language_selection==='boolean'&&record(value.entitlements);
 if(path==='/web/commerce/entitlements')return nullable(value.subscription_sku)&&nullable(value.subscription_until)&&record(value.balances)&&Object.values(value.balances).every(n=>typeof n==='number'&&Number.isFinite(n)&&n>=0);
 if(/^\/web\/commerce\/purchases(?:\/[^/]+)?$/.test(path)){
  if('purchase_id'in value)return string(value.purchase_id)&&['created','creating','creation_uncertain','pending','paid','fulfillment_pending','fulfilled','failed','expired'].includes(String(value.status))&&record(value.price)&&string(value.price.amount)&&string(value.price.currency)&&nullable(value.checkout_url)&&optional(value.review_required,boolean)&&optional(value.video_delivery_id,nullable);
  return (value.unlocked===true&&string(value.media_id))||(value.available===true&&boolean(value.fulfilled)&&['scene_unlock','fast_scene_skip','video_pass','video_unlock'].includes(String(value.feature_key))&&optional(value.video_delivery_id,string));
 }
 if(path.endsWith('/events'))return string(value.cursor)&&/^\d+$/.test(value.cursor)&&Array.isArray(value.events)&&value.events.every(e=>record(e)&&string(e.cursor)&&/^\d+$/.test(e.cursor)&&string(e.created_at)&&record(e.data)&&['message','scene','operation_status','quick_replies','media_offer','media_unlocked','video_delivered'].includes(String(e.type))&& (e.type!=='message'||string(e.data.id)&&string(e.data.text)&&['user','assistant'].includes(String(e.data.role)))&&(e.type!=='operation_status'||string(e.data.operation_id)&&string(e.data.status)));
 return true;
}
