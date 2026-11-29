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

/** Both the sheet and recovery check the latest notification flag under the same lock. */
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
