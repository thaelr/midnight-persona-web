import {useContext,useEffect,useRef,useState} from 'react';
import {config} from './config';
import {ApiError,type Gateway} from './gateway';
import {useCopy} from './localization';
import {currentAttempt,purchaseAttemptKeys,readAttempt,sameAttempt,updateAttempt,withPurchaseLock,type PurchaseAttempt,type PurchaseRequest} from './purchaseAttempt';
import {publishPurchaseReceipt,queryClient,readPurchaseReceipt,ServerContext,serverKey,usePurchaseReceipt} from './queries';
import type {Product} from './types';
import {watchFreePurchase} from './watchFreePurchase';

type Options={
  gateway:Gateway; request:PurchaseRequest; isCurrent:()=>boolean; notify:(message:string)=>void;
  onComplete:()=>void; language:string; wakeRecovery:()=>void;
};

export function usePurchaseFlow({gateway,request,isCurrent,notify,onComplete,language,wakeRecovery}:Options){
  const scope=useContext(ServerContext);
  const t=useCopy('commerce');
  const [product, setProduct] = useState<Product | null>(null);
  const [provider, setProvider] = useState('');
  const [storageKey, setStorageKey] = useState('');
  const [attempt, setAttempt] = useState<PurchaseAttempt | null>(null);
  const receipt=usePurchaseReceipt(scope.owner,storageKey,attempt,isCurrent);
  const purchase=receipt.data??null;
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [freeFinished, setFinished] = useState(false);
  const finished=freeFinished || (purchase?.status==='fulfilled' && !purchase.review_required);
  const [renewableReceipt,setRenewableReceipt]=useState(false);
  const sceneProduct=(item:Product|null)=>item?.feature_key==='scene_unlock'||item?.feature_key==='video_pass';
  const offeredAgain=async(item:Product)=>{
    if(!request.chatCode||!sceneProduct(item))return false;
    const latest=await gateway.catalog(request.chatCode);
    return latest.products.some(next=>next.sku===item.sku && next.scene_session_id===item.scene_session_id &&
      next.purchase_variant===item.purchase_variant && (next.free_available||next.providers.length>0));
  };
  const [freeOperationPending, setFreeOperationPending] = useState(false);
  const submitting = useRef(false);
  const callbacks = useRef({ notify, onComplete });
  const readPurchase=(id:string)=>readPurchaseReceipt(gateway,scope.owner,id);
  callbacks.current = { notify, onComplete };

  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const catalog=await queryClient.fetchQuery({queryKey:serverKey(scope.owner,language,'catalog',request.chatCode??'account'),queryFn:({signal})=>gateway.catalog(request.chatCode,signal),staleTime:0});
        if (!live || !isCurrent()) return;
        const item = catalog.products.find(item => item.sku === request.sku);
        if (!item || (item.requires_chat&&!request.chatCode)) throw new Error(t('Это предложение сейчас недоступно.', 'This offer is currently unavailable.'));
        setProduct(item);
        const {key:offerKey,legacy:key}=purchaseAttemptKeys(config.apiBaseUrl,scope.owner,request,item);
        let attemptKey=offerKey;
        // Finish an outstanding pre-v2.6 attempt before starting a new payment.
        const prior=attemptKey!==key&&!readAttempt(localStorage, attemptKey)?readAttempt(localStorage, key):null;
        if(prior&&!prior.finished){
          const previous=prior.purchaseId?await readPurchase(prior.purchaseId):null;
          if(!live||!isCurrent())return;
          if(!previous||!['fulfilled','failed','expired'].includes(previous.status))attemptKey=key;
        }
        setStorageKey(attemptKey);
        const saved = readAttempt(localStorage, attemptKey);
        if(saved && !saved.finished && !saved.pendingFeature)wakeRecovery();
        setAttempt(saved);
        setProvider(saved?.provider ?? item.providers[0] ?? '');
        if (saved?.purchaseId) {
          const existing = await readPurchase(saved.purchaseId);
          if(!live||!currentAttempt(localStorage,attemptKey,saved,isCurrent))return;
          const canRenew=existing.status==='fulfilled' && await offeredAgain(item);
          if (live && currentAttempt(localStorage,attemptKey,saved,isCurrent)) { setRenewableReceipt(canRenew); }
        } else if (saved?.finished && live) {
          const canRenew=await offeredAgain(item);
          if(live&&currentAttempt(localStorage,attemptKey,saved,isCurrent)){setRenewableReceipt(canRenew);setFinished(true);}
        }
        else if (saved?.pendingFeature && live) setFreeOperationPending(true);
      } catch { if (live && isCurrent()) setError(t('Не удалось загрузить предложение.', 'Could not load this offer.')); }
      finally { if (live && isCurrent()) setLoading(false); }
    };
    void load();
    return () => { live = false; };
  }, [gateway, scope.owner, language, request.chatCode, request.sku, request.mediaId,request.videoId,request.subscriptionChange]);

  useEffect(()=>{if(purchase)setError('');},[purchase?.purchase_id,purchase?.status]);
  useEffect(()=>{
    if(!freeOperationPending || !attempt?.operationId || !request.chatCode)return;
    const active=()=>Boolean(currentAttempt(localStorage,storageKey,attempt,isCurrent));
    return watchFreePurchase(gateway,request.chatCode,attempt.operationId,active,completed=>{
      setFreeOperationPending(false);
      if(completed){
        const saved=updateAttempt(localStorage,storageKey,attempt,{pendingFeature:false,finished:true},active);
        if(!saved)return;
        setAttempt(saved);setFinished(true);callbacks.current.onComplete();
      }else{
        updateAttempt(localStorage,storageKey,attempt,null,active);
        setAttempt(null);setError(t('Не удалось использовать бонус.','Could not use this benefit.'));
      }
    });
  },[freeOperationPending,attempt?.operationId,request.chatCode,storageKey,gateway]);
  const submit = async (free=false) => {
    if (submitting.current || !product || !storageKey || purchase || finished) return;
    submitting.current = true;
    setBusy(true); setError('');
    const submission:{attempt:PurchaseAttempt|null}={attempt:null};
    try {
      await withPurchaseLock(storageKey, async () => {
        if(!isCurrent())return;
        // A second tab can have submitted since this sheet was opened. Re-read while
        // holding the shared lock; never generate another ID for a live attempt.
        let current = readAttempt(localStorage, storageKey);
        if (current) { setAttempt(current); setProvider(current.provider??''); }
        if (current?.purchaseId) {
          await readPurchase(current.purchaseId);
          return;
        }
        if (current?.finished) { setFinished(true); return; }
        if (current?.pendingFeature) { setFreeOperationPending(true); return; }
        if (!current) {
          current = { clientMessageId: crypto.randomUUID(), provider:free?'':provider,...(request.videoId?{videoId:request.videoId}:{}), ...(request.animateMediaId?{animateMediaId:request.animateMediaId,chatCode:request.chatCode}:{}) };
          if(!updateAttempt(localStorage,storageKey,null,current,isCurrent))return;
          setAttempt(current);
        }
        const clientMessageId=current.clientMessageId;
        if(!clientMessageId || current.provider===undefined)return;
        if(current.provider&&!current.submittedSku){
          current=updateAttempt(localStorage,storageKey,current,{submittedSku:request.sku},isCurrent);
          if(!current)return;
          setAttempt(current);
        }
        submission.attempt=current;
        const result = await gateway.createPurchase({
          client_message_id: clientMessageId,
          ...(request.chatCode?{chat_code:request.chatCode}:{}),
          sku: request.sku,
          ...(current.provider?{provider:current.provider}:{}),
          ...(request.subscriptionChange?{subscription_change:request.subscriptionChange}:{}),
          ...(request.mediaId ? { media_id: request.mediaId,...(current.videoId?{video_id:current.videoId}:{}) } : {}),
        });
        if(!currentAttempt(localStorage,storageKey,current,isCurrent))return;
        if ('purchase_id' in result) {
          const saved = updateAttempt(localStorage,storageKey,current,{purchaseId:result.purchase_id},isCurrent);
          if(!saved)return;
          setAttempt(saved); publishPurchaseReceipt(scope.owner,result);wakeRecovery();
        } else if ('unlocked' in result && result.unlocked) {
          const saved = updateAttempt(localStorage,storageKey,current,{finished:true},isCurrent);
          if(!saved)return;
          setAttempt(saved);
          setFinished(true); callbacks.current.onComplete(); callbacks.current.notify(t('Фотография открыта', 'Photo unlocked'));
        } else if ('available' in result) {
          if (result.fulfilled) {
            const saved = updateAttempt(localStorage,storageKey,current,{finished:true},isCurrent);
            if(!saved)return;
            setAttempt(saved);
            setFinished(true); callbacks.current.onComplete(); callbacks.current.notify(t('Действие выполнено', 'Action completed'));
            if (!current.provider&&sceneProduct(product))void offeredAgain(product).then(canRenew=>{if(currentAttempt(localStorage,storageKey,saved,isCurrent))setRenewableReceipt(canRenew);}).catch(()=>{});
          } else {
            const saved = updateAttempt(localStorage,storageKey,current,{pendingFeature:true,operationId:result.operation_id},isCurrent);
            if(!saved)return;
            setAttempt(saved); setFreeOperationPending(true);
            callbacks.current.onComplete();
          }
        }
      });
    } catch (error) {
      if(!isCurrent())return;
      const stored=submission.attempt && currentAttempt(localStorage,storageKey,submission.attempt,isCurrent);
      if(submission.attempt && !stored)return;
      if(error instanceof ApiError && error.status===402 && stored && !stored.provider && !stored.purchaseId && !stored.finished && !stored.pendingFeature){
        updateAttempt(localStorage,storageKey,stored,null,isCurrent);
        setAttempt(null);setProduct(current=>current?{...current,free_available:false}:current);
        setError(t('Бесплатного бонуса нет. Выбери способ оплаты.','No free benefit is available. Choose a payment method.'));
        return;
      }
      setError(t('Не удалось завершить запрос. Повторная попытка использует ту же операцию.', 'The request could not be completed. A retry uses the same operation.'));
    } finally { submitting.current = false; setBusy(false); }
  };

  const startNewAttempt = async () => {
    if (submitting.current) return;
    submitting.current = true; setBusy(true);
    try {
      await withPurchaseLock(storageKey, async () => {
        if(!isCurrent())return;
        const latest = readAttempt(localStorage, storageKey);
        if (latest && !sameAttempt(latest,attempt)) {
          setAttempt(latest);
          if (latest.purchaseId) {
            await readPurchase(latest.purchaseId);
            if(!currentAttempt(localStorage,storageKey,latest,isCurrent))return;
          }
          throw new Error(t('В другой вкладке уже есть новый запрос. Закрой и открой это окно, чтобы обновить статус.', 'Another tab already has a new request. Close and reopen this window to refresh its status.'));
        }
        if (latest?.pendingFeature) throw new Error(t('Действие ещё выполняется.', 'The action is still in progress.'));
        if (latest?.purchaseId) {
          const existing = await readPurchase(latest.purchaseId);
          if(!currentAttempt(localStorage,storageKey,latest,isCurrent))return;
          if (existing.review_required || !['fulfilled', 'failed', 'expired'].includes(existing.status)) {
            throw new Error(t('Текущая покупка ещё выполняется.', 'The current purchase is still in progress.'));
          }
        } else if (latest && !latest.finished) throw new Error(t('Сначала нужно проверить предыдущий запрос.', 'Check the previous request first.'));
        if(sceneProduct(product) && finished && (!product || !await offeredAgain(product))) {
          setRenewableReceipt(false);throw new Error(t('Это предложение сейчас недоступно.', 'This offer is currently unavailable.'));
        }
        if(!isCurrent()||!sameAttempt(readAttempt(localStorage,storageKey),latest))return;
        updateAttempt(localStorage,storageKey,latest,null,isCurrent);
        setRenewableReceipt(false);setProvider(product?.providers[0]??'');setAttempt(null); setFinished(false); setFreeOperationPending(false); setError('');
      });
    } catch { if(isCurrent())setError(t('Не удалось подготовить новую покупку.', 'Could not prepare a new purchase.')); }
    finally { submitting.current = false; setBusy(false); }
  };
  return {product,provider,setProvider,attempt,purchase,loading,busy,finished,renewableReceipt,
    sceneOffer:sceneProduct(product),freeOperationPending,submit,startNewAttempt,
    error:error||(receipt.isError?t('Не удалось обновить статус. Проверяем ещё раз…','Could not update the status. Checking again…'):'')};
}
