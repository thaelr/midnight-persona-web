import type {TopupSelection} from './creditQuote';
import type {Money,Product} from './types';

/** Older stored receipts may only have a purchaseId. */
export interface PurchaseAttempt {
  clientMessageId?: string;
  provider?: string;
  purchaseId?: string;
  finished?: boolean;
  operationId?: string;
  pendingFeature?: boolean;
  submittedSku?: string;
  settlement?: 'credits'|'external';
  expectedPrice?:Money;
  topupCredits?:number;
  topupSelection?:TopupSelection;
  expectedBonus?:number;
  expectedScene?:string;
  expectedVariant?:Product['purchase_variant'];
  origin?:PurchaseRequest;
  animateMediaId?: string;
  videoId?: string;
  chatCode?: string;
  animationDeliveryId?: string;
  receiptNotified?: boolean;
  deliveryCompleted?: boolean;
  animationError?: string;
  animationErrorNotified?: boolean;
  lookupAfter?: number;
}

type OfferRequest = {sku:string;chatCode?:string;mediaId?:string;photoPanelScene?:string;subscriptionChange?:'upgrade'|'renew';animateMediaId?:string;videoId?:string;expectedScene?:string;expectedVariant?:Product['purchase_variant']};
export type PurchaseRequest = OfferRequest & {topupSelection?:TopupSelection;topupProvider?:string;returnTo?:OfferRequest;shownCreditPrice?:Money;redeem?:boolean};
function validTopupSelection(value:unknown):value is TopupSelection {
  if (!value || typeof value!=='object') return false;
  const row=value as Record<string,unknown>;
  return row.mode==='package' ? typeof row.base==='number'&&Number.isSafeInteger(row.base)&&row.base>0
    : row.mode==='custom'&&typeof row.amount==='string'&&row.amount.length<=16;
}

export function validPurchaseRequest(value:unknown):value is PurchaseRequest {
  if (!value || typeof value!=='object') return false;
  const row=value as Record<string,unknown>;
  return typeof row.sku==='string' && row.sku.length>0 && row.sku.length<=120 &&
    ['chatCode','mediaId','photoPanelScene','animateMediaId','videoId','expectedScene'].every(key=>row[key]===undefined || typeof row[key]==='string') &&
    (row.subscriptionChange===undefined || row.subscriptionChange==='renew' || row.subscriptionChange==='upgrade') &&
    (row.expectedVariant===undefined || row.expectedVariant==='standard' || row.expectedVariant==='scene_unlock_upgrade') &&
    (row.topupSelection===undefined||validTopupSelection(row.topupSelection)) &&
    (row.topupProvider===undefined||typeof row.topupProvider==='string') &&
    (row.returnTo===undefined||typeof row.returnTo==='object'&&row.returnTo!==null&&
      !Object.hasOwn(row.returnTo,'returnTo')&&validPurchaseRequest(row.returnTo));
}

export function purchaseAttemptKeys(apiBaseUrl:string, owner:string, request:PurchaseRequest,
  item:{feature_key?:string|null;scene_session_id?:string|null;purchase_variant?:string|null}) {
  const legacy = `mp:purchase:${encodeURIComponent(apiBaseUrl)}:${owner}:${request.chatCode??'account'}:${request.sku}:${request.mediaId??''}:${request.subscriptionChange??'renew'}`;
  let key = legacy;
  if(item.feature_key==='video_pass' && item.scene_session_id)key+=`:${item.scene_session_id}:${item.purchase_variant??'standard'}`;
  if(request.videoId && request.mediaId)key+=':'+request.videoId;
  if(item.feature_key==='fast_scene_skip' && item.scene_session_id)key+=':'+item.scene_session_id;
  return {key,legacy};
}

export function readAttempt(storage: Storage, key: string): PurchaseAttempt | null {
  try {
    const value = JSON.parse(storage.getItem(key) || 'null');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    for (const field of ['clientMessageId','provider','purchaseId','operationId','submittedSku','animateMediaId','videoId','chatCode','animationDeliveryId','animationError']) {
      if (value[field] !== undefined && typeof value[field] !== 'string') return null;
    }
    for (const field of ['finished','pendingFeature','receiptNotified','deliveryCompleted','animationErrorNotified']) {
      if (value[field] !== undefined && typeof value[field] !== 'boolean') return null;
    }
    if (value.settlement!==undefined && value.settlement!=='credits' && value.settlement!=='external') return null;
    if(value.topupSelection!==undefined&&!validTopupSelection(value.topupSelection))return null;
    if (value.topupCredits!==undefined && (!Number.isSafeInteger(value.topupCredits)||value.topupCredits<=0)) return null;
    if (value.expectedBonus!==undefined && (!Number.isSafeInteger(value.expectedBonus)||value.expectedBonus<0)) return null;
    if (value.expectedPrice!==undefined && (!value.expectedPrice || typeof value.expectedPrice.amount!=='string' || typeof value.expectedPrice.currency!=='string')) return null;
    if (value.origin!==undefined && !validPurchaseRequest(value.origin)) return null;
    if (value.lookupAfter !== undefined && !Number.isFinite(value.lookupAfter)) return null;
    if (!value.purchaseId && !(value.clientMessageId && typeof value.provider === 'string')) return null;
    return value;
  } catch { return null; }
}

/** A tab reload may reopen an already submitted top-up. Only its owner's saved attempt is read. */
export function topupResumeKey(api:string,owner:string) { return 'mp:topup-view:'+encodeURIComponent(api)+':'+owner; }
export function rememberTopup(api:string,owner:string,key:string) {
  try {sessionStorage.setItem(topupResumeKey(api,owner),JSON.stringify({key,route:location.hash}));} catch {}
}
export function readTopupView(api:string,owner:string):PurchaseRequest|null {
  try {
    const marker=JSON.parse(sessionStorage.getItem(topupResumeKey(api,owner))??'null');
    if(!marker || marker.route!==location.hash || marker.key!==purchaseAttemptKeys(api,owner,{sku:'credit_topup'},{}).key)return null;
    const saved=readAttempt(localStorage,marker.key);
    return saved?.submittedSku==='credit_topup' && saved.settlement==='external' ? {sku:saved.submittedSku,returnTo:saved.origin}:null;
  } catch {return null;}
}
export function forgetTopupView(api:string,owner:string){
  try {sessionStorage.removeItem(topupResumeKey(api,owner));} catch {}
}

export function sameAttempt(current: PurchaseAttempt | null, expected: PurchaseAttempt | null) {
  if (!current || !expected) return current === expected;
  if (current.clientMessageId !== expected.clientMessageId) return false;
  if (expected.purchaseId || !expected.clientMessageId) return current.purchaseId === expected.purchaseId;
  return true; // The original POST may have acquired its receipt since this read.
}

export function currentAttempt(storage: Storage, key: string, expected: PurchaseAttempt, isCurrent: () => boolean) {
  if (!isCurrent()) return null;
  const latest = readAttempt(storage, key);
  return sameAttempt(latest, expected) ? latest : null;
}

/** Compare before changing the record and retain fields written since the previous read. */
export function updateAttempt(storage: Storage, key: string, expected: PurchaseAttempt | null, patch: PurchaseAttempt | null, isCurrent: () => boolean) {
  if (!isCurrent()) return null;
  const latest = readAttempt(storage, key);
  if (!sameAttempt(latest, expected)) return null;
  if (!patch) { storage.removeItem(key); return null; }
  if (latest?.purchaseId && patch.purchaseId && latest.purchaseId !== patch.purchaseId) return null;
  const next = {...latest, ...patch};
  storage.setItem(key, JSON.stringify(next));
  return next;
}

export async function withPurchaseLock<T>(key: string, task: () => T | Promise<T>): Promise<T> {
  if (globalThis.navigator?.locks) return navigator.locks.request('mp-commerce:' + key, task);
  return Promise.resolve().then(task);
}

/** A concurrent recovery must see the previous notification before delivering another. */
export function settleAttempt(storage: Storage, key: string, expected: PurchaseAttempt, isCurrent: () => boolean, notify: () => void, completed?: boolean, animationError?: string) {
  return withPurchaseLock(key, () => {
    const latest = currentAttempt(storage, key, expected, isCurrent);
    if (!latest) return;
    if (!latest.receiptNotified || (animationError && !latest.animationErrorNotified)) notify();
    updateAttempt(storage, key, latest, {
      receiptNotified: true,
      deliveryCompleted: latest.deliveryCompleted === true || (completed ?? false),
      ...(animationError ? {animationError, animationErrorNotified: true} : {})
    }, isCurrent);
  });
}
