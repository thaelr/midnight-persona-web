import type {Gateway} from './gateway';
import type {Purchase} from './types';
import {currentAttempt, readAttempt, settleAttempt, updateAttempt, withPurchaseLock, type PurchaseAttempt} from './purchaseAttempt';

const rotations = new Map<string, number>();
const terminalAnimationErrors = new Set(['stale_scene','video_unavailable','stale_video_offer','video_context_changed','media_offer_not_found']);
const submittedId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type Notice = (purchase: Purchase & {animation_error?: string}) => void;

function canLookUp(attempt: PurchaseAttempt) {
  return !attempt.finished && !attempt.pendingFeature && attempt.submittedSku && (attempt.provider || attempt.settlement==='credits') &&
    attempt.clientMessageId && submittedId.test(attempt.clientMessageId) && (attempt.lookupAfter ?? 0) <= Date.now();
}

async function recoverReceipt(gateway: Gateway, storage: Storage, key: string, saved: PurchaseAttempt, notify: Notice, isCurrent: () => boolean, signal?: AbortSignal, onDiscovered?: (receipt: Purchase) => void) {
  const latest = () => currentAttempt(storage, key, saved, isCurrent);
  const update = (patch: PurchaseAttempt) => withPurchaseLock(key, () => updateAttempt(storage, key, saved, patch, isCurrent));
  let receipt: Purchase;
  try {
    receipt = saved.purchaseId ? await gateway.purchase(saved.purchaseId, signal) : await gateway.purchaseByClient(saved.clientMessageId!, signal);
  } catch (error) {
    const current = latest();
    if (!current) return;
    if (!saved.purchaseId && error && typeof error === 'object' && 'status' in error && error.status === 404) {
      if (!current.purchaseId) await update({lookupAfter: Date.now() + 60_000});
      return;
    }
    throw error;
  }
  let current = latest();
  if (!current || current.purchaseId && current.purchaseId !== receipt.purchase_id) return;
  if (!saved.purchaseId) {
    if (current.finished || receipt.sku !== current.submittedSku || receipt.provider !== (current.settlement==='credits'?'credits':current.provider)) return;
    current = await update({purchaseId: receipt.purchase_id});
    if (!current || !isCurrent()) return;
    saved = current;
    onDiscovered?.(receipt);
  }
  current = latest();
  if (!current || (current.receiptNotified && current.deliveryCompleted !== false)) return;
  let completed = true;
  let animationError = current.animationError;
  let deliveryId = receipt.video_delivery_id ?? current.animationDeliveryId;
  if (receipt.status === 'fulfilled' && !receipt.review_required && !deliveryId && current.animateMediaId && current.chatCode && !animationError) {
    try {
      deliveryId = await withPurchaseLock(key, async () => {
        const attempt = latest();
        if (!attempt || attempt.animationError) return;
        if (attempt.animationDeliveryId) return attempt.animationDeliveryId;
        if (!attempt.chatCode || !attempt.animateMediaId) return;
        const delivery = await gateway.requestVideo(attempt.chatCode, attempt.animateMediaId, 'full:' + receipt.purchase_id, attempt.videoId, signal);
        return updateAttempt(storage, key, attempt, {animationDeliveryId: delivery.delivery_id}, isCurrent)?.animationDeliveryId;
      });
      if (!deliveryId) return;
    } catch (error) {
      if (!latest()) return;
      const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
      if (terminalAnimationErrors.has(code)) animationError = code;
      else completed = false;
    }
  }
  if (!latest()) return;
  if (deliveryId) {
    try { completed = (await gateway.videoDelivery(deliveryId, signal)).status === 'delivered'; }
    catch { completed = false; }
  }
  if (!latest()) return;
  if (['fulfilled','failed','expired'].includes(receipt.status) || receipt.review_required) {
    await settleAttempt(storage, key, saved, isCurrent,
      () => notify({...receipt, ...(animationError ? {animation_error: animationError} : {})}), completed, animationError);
  }
}

/** Recover only receipts in this authenticated account's existing browser store. */
export async function recoverPurchases(gateway: Gateway, storage: Storage, prefix: string, onSettled: Notice, isCurrent = () => true, signal?: AbortSignal, onDiscovered?: (receipt: Purchase) => void) {
  const active = () => !signal?.aborted && isCurrent();
  if (!active()) return false;
  const keys = Array.from({length: storage.length}, (_, i) => storage.key(i)).filter((key): key is string => Boolean(key?.startsWith(prefix)));
  const offset = rotations.get(prefix) ?? 0;
  const ordered = [...keys.slice(offset), ...keys.slice(0, offset)];
  let processed = 0, visited = 0;
  let lastError: unknown;
  for (const key of ordered) {
    if (!active() || processed >= 10) break;
    visited++;
    const saved = readAttempt(storage, key);
    if (!saved || (saved.receiptNotified && saved.deliveryCompleted !== false)) continue;
    if (!saved.purchaseId && !canLookUp(saved)) continue;
    processed++;
    try { await recoverReceipt(gateway, storage, key, saved, onSettled, active, signal, onDiscovered); }
    catch (error) { if (active()) lastError = error; }
  }
  if (!active()) return false;
  rotations.set(prefix, keys.length ? (offset + visited) % keys.length : 0);
  if (rotations.size > 20) rotations.delete(rotations.keys().next().value!);
  if (lastError) throw lastError;
  return processed > 0;
}
