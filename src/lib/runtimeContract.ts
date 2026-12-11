import type {components} from './generated-api';

type Row = Record<string, unknown>;
const record = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v);
const string = (v: unknown): v is string => typeof v === 'string';
const nullable = (v: unknown) => v === null || string(v);
const boolean = (v: unknown) => typeof v === 'boolean';
const optional = (v: unknown, check: (value: unknown) => boolean) => v === undefined || check(v);
const cursor = (v: unknown) => string(v) && /^\d+$/.test(v);
const openingPart=(v:unknown)=>v==='exposition'||v==='photo'||v==='greeting';
const role = (v: unknown) => ['user', 'assistant'].includes(String(v));

export type TurnLimitDetails = components['schemas']['MessageQuota'];

export function validTurnLimit(v: unknown): v is TurnLimitDetails {
  if (!record(v)) return false;
  return typeof v.used === 'number' && Number.isSafeInteger(v.used) && v.used >= 0 &&
    typeof v.limit === 'number' && Number.isSafeInteger(v.limit) && v.limit > 0 &&
    typeof v.registered_limit === 'number' && Number.isSafeInteger(v.registered_limit) &&
    v.registered_limit >= v.limit && typeof v.registration_available === 'boolean';
}

function delivery(v: unknown) {
  if (!record(v)) return false;
  const optionalText = ['panel_id', 'scene_session_id', 'requested_photo_uuid', 'source_photo_uuid',
    'source_photo_url', 'source_photo_reveal_at', 'created_at'];
  return string(v.delivery_id) && string(v.video_id) && nullable(v.ready_at) && string(v.access_path) &&
    ['queued', 'sending', 'failed', 'uncertain', 'delivered'].includes(String(v.status)) &&
    optionalText.every(key => optional(v[key], nullable)) &&
    optional(v.same_photo, x => x === null || boolean(x)) &&
    optional(v.video_url, x => v.status === 'delivered' && string(x)) && optional(v.expires_at, string);
}

const integer=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const money=(v:unknown)=>record(v)&&typeof v.amount==='string'&&/^\d+(?:\.\d+)?$/.test(v.amount)&&typeof v.currency==='string';
function creditConfig(v:unknown) {
  return record(v) && v.sku==='credit_topup' && integer(v.min_base) && v.min_base>0 &&
    integer(v.max_base) && v.max_base>=v.min_base && integer(v.registration_reward) && record(v.quotes) &&
    Object.values(v.quotes).every(rate=>record(rate)&&integer(rate.unit_minor)&&rate.unit_minor>0 &&
      rate.minor_digits===2 && ['RUB','USD','USDT'].includes(String(rate.currency)) &&
      (rate.custom_rounding==='none'||rate.custom_rounding==='ceil_major') &&
      Array.isArray(rate.checkout_modes)&&rate.checkout_modes.every(mode=>mode==='package'||mode==='custom') &&
      record(rate.min_payment)&&money(rate.min_payment)&&rate.min_payment.currency===rate.currency &&
      record(rate.max_payment)&&money(rate.max_payment)&&rate.max_payment.currency===rate.currency &&
      Array.isArray(rate.packages)&&rate.packages.every(pack=>record(pack)&&integer(pack.base_credits)&&
        pack.base_credits>=Number(v.min_base)&&pack.base_credits<=Number(v.max_base)&&integer(pack.bonus_credits)&&
        integer(pack.total_credits)&&pack.total_credits===pack.base_credits+pack.bonus_credits&&
        record(pack.price)&&money(pack.price)&&pack.price.currency===rate.currency));
}

function catalog(v: Row) {
  return optional(v.credit_topup,creditConfig) && optional(v.credit_price_reference,reference=>
    record(reference) && ['photo_unlock','fast_scene_skip','video_unlock','scene_unlock','video_pass']
      .every(key=>{const amount=reference[key];return amount===null||integer(amount)&&amount>0&&amount<=2147483647;})
  ) && Array.isArray(v.products) && v.products.every(p => record(p) && string(p.sku) &&
    Array.isArray(p.providers) && p.providers.every(string) && optional(p.credit_price,x=>integer(x)&&x>0) &&
    optional(p.credit_original_price,x=>x===null||integer(x)&&x>0) && optional(p.credit_promo_key,nullable) &&
    optional(p.credit_upgrade,x=>x===null||record(x)&&string(x.base_sku)&&integer(x.days)&&record(x.price)&&money(x.price)&&x.price.currency==='CRD') &&
    optional(p.external_prices,x=>record(x)&&Object.values(x).every(money)) &&
    optional(p.settlement_methods,x=>Array.isArray(x)&&x.every(m=>m==='credits'||m==='external')) && boolean(p.show_in_panel) && optional(p.free_available, boolean) &&
    optional(p.subscription_action, a => a === 'new' || a === 'upgrade' || a === 'renew'));
}

function availability(v: Row) {
  return string(v.media_id) && nullable(v.video_id) && nullable(v.scene_session_id) &&
    ['animation_available', 'direct_available', 'full_active', 'video_pass_active', 'panel_delivered'].every(k => boolean(v[k])) &&
    optional(v.gift_available, boolean) && optional(v.delivery, delivery);
}

function panel(v: Row) {
  const actions = v.actions;
  const validPosition = v.position === null || (Number.isInteger(v.position) &&
    Number(v.position) >= 1 && Number(v.position) <= Number(v.count));
  return string(v.media_id) && optional(v.sku,string) && nullable(v.photo_url) && boolean(v.unlocked) && (v.unlocked || v.photo_url === null) &&
    string(v.scene_session_id) && Number.isInteger(v.count) && Number(v.count) >= 0 && validPosition &&
    record(actions) && ['previous', 'next', 'more'].every(key => boolean(actions[key])) &&
    optional(v.offer, o => record(o) && string(o.media_id) && string(o.sku) &&
      record(o.conditions) && typeof o.conditions.price_required === 'number' && o.photo_url == null);
}

function panelIdentity(v:Row) {
  return ['panel_id','panel_media_id','anchor_message_id'].every(key=>optional(v[key],nullable));
}

const galleryPhoto=(m:unknown)=>record(m)&&string(m.media_id)&&panelIdentity(m)&&boolean(m.unlocked)&&
  (m.unlocked?optional(m.photo_url,nullable):m.photo_url==null);

function gallery(v: Row) {
  return Array.isArray(v.media) && v.media.every(galleryPhoto) &&
    optional(v.video_deliveries, rows => Array.isArray(rows) && rows.every(delivery));
}

function historyMessages(v:Row) {
  return Array.isArray(v.messages) && v.messages.every(m=>record(m)&&string(m.id)&&
    string(m.created_at) && string(m.text) && role(m.role) && nullable(m.scene_session_id) &&
    optional(m.opening_part,openingPart)&&optional(m.panel_id,nullable)&&optional(m.photo_url,nullable)) &&
    optional(v.panel_media,rows=>Array.isArray(rows)&&rows.every(m=>record(m)&&galleryPhoto(m)&&m.media_kind==='photo'&&
      string(m.scene_session_id)&&string(m.panel_id)&&string(m.panel_media_id)&&string(m.anchor_message_id)&&nullable(m.created_at)&&
      (m.unlocked?nullable(m.photo_url):string(m.sku)&&record(m.conditions)&&
       (m.conditions.price===null||money(m.conditions.price))&&(m.conditions.price_required===null||typeof m.conditions.price_required==='number'))));
}

function history(v: Row) {
  return historyMessages(v)&&optional(v.scene_session_id,nullable)&&nullable(v.next_before)&&optional(v.event_cursor,cursor);
}

function profile(v: Row) {
  return string(v.user_id) && nullable(v.language) && nullable(v.age_confirmed_at) &&
    nullable(v.terms_accepted_at) && boolean(v.needs_language_selection) && record(v.entitlements) &&
    optional(v.registered, boolean) && optional(v.message_quota, validTurnLimit) &&
    optional(v.pending_account_merge, m => m === null || (record(m) && string(m.merge_id) && m.merge_id.length > 0 &&
      string(m.previous_user_id) && m.previous_user_id.length > 0 && (m.selected_chat_id === null ||
      string(m.selected_chat_id) && /^c[a-z0-9]{7}$/.test(m.selected_chat_id)))) &&
    optional(v.auth_methods, a => Array.isArray(a) && a.every(m => m === 'email' || m === 'google' || m === 'telegram'));
}

function entitlements(v: Row) {
  return optional(v.credit_balance,integer) && optional(v.credit_eligible,boolean) && optional(v.credit_hold,boolean) &&
    nullable(v.subscription_sku) && nullable(v.subscription_until) && record(v.balances) &&
    Object.values(v.balances).every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0);
}

function purchase(v: Row) {
  if ('purchase_id' in v) {
    const statuses = ['created', 'creating', 'creation_uncertain', 'pending', 'paid', 'fulfillment_pending', 'fulfilled', 'failed', 'expired'];
    return string(v.purchase_id) && statuses.includes(String(v.status)) && record(v.price) &&
      string(v.price.amount) && string(v.price.currency) && nullable(v.checkout_url) &&
      optional(v.base_credits,integer) && optional(v.bonus_credits,integer) &&
      optional(v.settlement,x=>x==='credits'||x==='external') && optional(v.review_required, boolean) && optional(v.video_delivery_id, nullable);
  }
  return (v.unlocked === true && string(v.media_id)) || (v.available === true && boolean(v.fulfilled) &&
    ['scene_unlock', 'fast_scene_skip', 'video_pass', 'video_unlock'].includes(String(v.feature_key)) &&
    optional(v.video_delivery_id, string));
}

function event(v: unknown) {
  if (!record(v) || !cursor(v.cursor) || !string(v.created_at) || !record(v.data)) return false;
  if (!['message', 'scene', 'operation_status', 'quick_replies', 'media_offer', 'media_unlocked', 'video_delivered'].includes(String(v.type))) return false;
  if (v.type === 'message') return string(v.data.id) && string(v.data.text) && role(v.data.role) && optional(v.data.opening_part,openingPart);
  if (v.type === 'scene') return nullable(v.data.scene_session_id);
  if(v.type==='media_offer'||v.type==='media_unlocked')return string(v.data.media_id)&&panelIdentity(v.data)&&
    (v.type==='media_offer'?v.data.photo_url==null:optional(v.data.photo_url,nullable));
  if (v.type === 'operation_status') return string(v.data.operation_id) && string(v.data.status);
  return true;
}

export function validCriticalResponse(path: string, value: unknown, method = 'GET'): boolean {
  if (!record(value)) return false;
  if (path === '/web/commerce/catalog') return catalog(value);
  if (path.endsWith('/video')) return method === 'POST' ? delivery(value) : availability(value);
  if (path.startsWith('/web/commerce/video-deliveries/')) return delivery(value);
  if(path.endsWith('/unlock')&&value.unlocked===true)return string(value.media_id)&&panelIdentity(value)&&optional(value.photo_url,nullable);
  if (path.endsWith('/panel')) return !!panel(value);
  if (path.endsWith('/media')) return gallery(value);
  if (path.endsWith('/messages') && method === 'GET') return history(value);
  if (path.endsWith('/continuation')) return historyMessages(value);
  if (path === '/web/me' || path === '/web/auth/bootstrap') return profile(value);
  if (path === '/web/me/account-merge/ack') return value.acknowledged === true;
  if (path.endsWith('/content-views')) return value.recorded === true;
  if (path === '/web/commerce/entitlements') return entitlements(value);
  if (/^\/web\/commerce\/purchases(?:\/[^/]+)?$/.test(path)) return purchase(value);
  if (path.endsWith('/events')) return cursor(value.cursor) && Array.isArray(value.events) && value.events.every(event);
  return true;
}
