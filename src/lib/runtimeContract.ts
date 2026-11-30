import type {components} from './generated-api';

type Row = Record<string, unknown>;
const record = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v);
const string = (v: unknown): v is string => typeof v === 'string';
const nullable = (v: unknown) => v === null || string(v);
const boolean = (v: unknown) => typeof v === 'boolean';
const optional = (v: unknown, check: (value: unknown) => boolean) => v === undefined || check(v);
const cursor = (v: unknown) => string(v) && /^\d+$/.test(v);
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

function catalog(v: Row) {
  return Array.isArray(v.products) && v.products.every(p => record(p) && string(p.sku) &&
    Array.isArray(p.providers) && boolean(p.show_in_panel) && optional(p.free_available, boolean) &&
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
  return string(v.media_id) && nullable(v.photo_url) && boolean(v.unlocked) && (v.unlocked || v.photo_url === null) &&
    string(v.scene_session_id) && Number.isInteger(v.count) && Number(v.count) >= 0 && validPosition &&
    record(actions) && ['previous', 'next', 'more'].every(key => boolean(actions[key])) &&
    optional(v.offer, o => record(o) && string(o.media_id) && string(o.sku) &&
      record(o.conditions) && typeof o.conditions.price_required === 'number' && o.photo_url == null);
}

function gallery(v: Row) {
  return Array.isArray(v.media) && v.media.every(m => record(m) && string(m.media_id) &&
    boolean(m.unlocked) && (m.unlocked || m.photo_url == null)) &&
    optional(v.video_deliveries, rows => Array.isArray(rows) && rows.every(delivery));
}

function history(v: Row) {
  return Array.isArray(v.messages) && v.messages.every(m => record(m) && string(m.id) &&
    string(m.created_at) && string(m.text) && role(m.role)) &&
    nullable(v.next_before) && optional(v.event_cursor, cursor);
}

function profile(v: Row) {
  return string(v.user_id) && nullable(v.language) && nullable(v.age_confirmed_at) &&
    nullable(v.terms_accepted_at) && boolean(v.needs_language_selection) && record(v.entitlements) &&
    optional(v.registered, boolean) && optional(v.message_quota, validTurnLimit) &&
    optional(v.auth_methods, a => Array.isArray(a) && a.every(m => m === 'email' || m === 'google' || m === 'telegram'));
}

function entitlements(v: Row) {
  return nullable(v.subscription_sku) && nullable(v.subscription_until) && record(v.balances) &&
    Object.values(v.balances).every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0);
}

function purchase(v: Row) {
  if ('purchase_id' in v) {
    const statuses = ['created', 'creating', 'creation_uncertain', 'pending', 'paid', 'fulfillment_pending', 'fulfilled', 'failed', 'expired'];
    return string(v.purchase_id) && statuses.includes(String(v.status)) && record(v.price) &&
      string(v.price.amount) && string(v.price.currency) && nullable(v.checkout_url) &&
      optional(v.review_required, boolean) && optional(v.video_delivery_id, nullable);
  }
  return (v.unlocked === true && string(v.media_id)) || (v.available === true && boolean(v.fulfilled) &&
    ['scene_unlock', 'fast_scene_skip', 'video_pass', 'video_unlock'].includes(String(v.feature_key)) &&
    optional(v.video_delivery_id, string));
}

function event(v: unknown) {
  if (!record(v) || !cursor(v.cursor) || !string(v.created_at) || !record(v.data)) return false;
  if (!['message', 'scene', 'operation_status', 'quick_replies', 'media_offer', 'media_unlocked', 'video_delivered'].includes(String(v.type))) return false;
  if (v.type === 'message') return string(v.data.id) && string(v.data.text) && role(v.data.role);
  if (v.type === 'operation_status') return string(v.data.operation_id) && string(v.data.status);
  return true;
}

export function validCriticalResponse(path: string, value: unknown, method = 'GET'): boolean {
  if (!record(value)) return false;
  if (path === '/web/commerce/catalog') return catalog(value);
  if (path.endsWith('/video')) return method === 'POST' ? delivery(value) : availability(value);
  if (path.startsWith('/web/commerce/video-deliveries/')) return delivery(value);
  if (path.endsWith('/panel')) return !!panel(value);
  if (path.endsWith('/media')) return gallery(value);
  if (path.endsWith('/messages') && method === 'GET') return history(value);
  if (path === '/web/me' || path === '/web/auth/bootstrap') return profile(value);
  if (path === '/web/commerce/entitlements') return entitlements(value);
  if (/^\/web\/commerce\/purchases(?:\/[^/]+)?$/.test(path)) return purchase(value);
  if (path.endsWith('/events')) return cursor(value.cursor) && Array.isArray(value.events) && value.events.every(event);
  return true;
}
