/** Older stored receipts may only have a purchaseId. */
export interface PurchaseAttempt {
  clientMessageId?: string;
  provider?: string;
  purchaseId?: string;
  finished?: boolean;
  operationId?: string;
  pendingFeature?: boolean;
  submittedSku?: string;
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

export type PurchaseRequest = {sku:string;chatCode?:string;mediaId?:string;subscriptionChange?:'upgrade'|'renew';animateMediaId?:string;videoId?:string};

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
    if (value.lookupAfter !== undefined && !Number.isFinite(value.lookupAfter)) return null;
    if (!value.purchaseId && !(value.clientMessageId && typeof value.provider === 'string')) return null;
    return value;
  } catch { return null; }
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
