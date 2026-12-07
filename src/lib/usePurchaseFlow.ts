import type {Notify} from './notifications';
import {useContext,useEffect,useRef,useState} from 'react';
import {config} from './config';
import {ApiError,type Gateway} from './gateway';
import {useCopy} from './localization';
import {currentAttempt,purchaseAttemptKeys,readAttempt,sameAttempt,updateAttempt,withPurchaseLock,type PurchaseAttempt,type PurchaseRequest} from './purchaseAttempt';
import {publishPurchaseReceipt,queryClient,readPurchaseReceipt,ServerContext,serverKey,usePurchaseReceipt,useServerQuery} from './queries';
import type {Catalog,Money,Product,Purchase} from './types';
import {creditQuote,topupMethods,type TopupSelection} from './creditQuote';
import {watchFreePurchase} from './watchFreePurchase';

type Options={
  gateway:Gateway; request:PurchaseRequest; isCurrent:()=>boolean; notify:Notify;
  onComplete:()=>void; language:string; registered?:boolean; wakeRecovery:()=>void;
};

export function usePurchaseFlow({gateway,request,isCurrent,notify,onComplete,language,wakeRecovery,registered}:Options){
  const scope=useContext(ServerContext);
  const t=useCopy();
  const [product, setProduct] = useState<Product | null>(null);
  const [provider, setProvider] = useState('');
  const [creditConfig,setCreditConfig]=useState<Catalog['credit_topup']>();
  const rights=useServerQuery('entitlements',signal=>gateway.entitlements(signal),{enabled:!!creditConfig,staleTime:0});
  const [settlement,setSettlement]=useState<'credits'|'external'>('credits');
  const [selection,setSelection]=useState<TopupSelection|undefined>(request.topupSelection);
  const [reload,setReload]=useState(0);
  const [blocked,setBlocked]=useState(false);
  const [missing,setMissing]=useState<number|null>(null);
  const [storageKey, setStorageKey] = useState('');
  // This open offer owns its retry ID. Recovery can still find old records by account.
  const [topupIntent,setTopupIntent]=useState(()=>request.sku==='credit_topup'?crypto.randomUUID():undefined);
  const [attempt, setAttempt] = useState<PurchaseAttempt | null>(null);
  const receipt=usePurchaseReceipt(scope.owner,storageKey,attempt,isCurrent);
  const purchase=receipt.data??null;
  const mode=attempt?.settlement??settlement;
  const topup=product?.kind==='credit_topup';
  const topupSelection=attempt?.topupSelection??selection;
  const quote=creditConfig&&topup&&topupSelection?creditQuote(creditConfig,attempt?.provider??provider,topupSelection):null;
  const availableTopupMethods=creditConfig&&selection?topupMethods(creditConfig,selection.mode):[];
  useEffect(()=>{
    if(!topup||attempt||!creditConfig||!selection)return;
    if(!topupMethods(creditConfig,selection.mode).some(([id])=>id===provider))
      setProvider(topupMethods(creditConfig,selection.mode)[0]?.[0]??'');
  },[topup,attempt,creditConfig,selection?.mode,provider]);
  const externalPrice=product?.external_prices?product.external_prices[provider]:request.subscriptionChange==='upgrade'?product?.upgrade?.price:product?.price;
  const creditAmount=request.subscriptionChange==='upgrade'?product?.credit_upgrade?.price.amount:product?.credit_price;
  const shownPrice:Money|null|undefined=purchase?.price??attempt?.expectedPrice??(topup?quote?.price:
    creditConfig&&mode==='credits'?(creditAmount?{amount:String(creditAmount),currency:'CRD'}:null):externalPrice);
  const shortfall=missing??(creditAmount!==undefined && rights.data?.credit_balance!==undefined?Math.max(0,Number(creditAmount)-rights.data.credit_balance):0);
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
      next.purchase_variant===item.purchase_variant && (next.free_available||next.providers.length>0||next.settlement_methods?.includes('credits')));
  };
  const [freeOperationPending, setFreeOperationPending] = useState(false);
  const submitting = useRef(false);
  const callbacks = useRef({ notify, onComplete });
  const readPurchase=(id:string)=>readPurchaseReceipt(gateway,scope.owner,id);
  callbacks.current = { notify, onComplete };

  useEffect(() => {
    let live = true;
    setLoading(true);setProduct(null);setBlocked(false);setMissing(null);
    const load = async () => {
      try {
        const catalog=await queryClient.fetchQuery({queryKey:serverKey(scope.owner,language,'catalog',request.chatCode??'account'),queryFn:({signal})=>gateway.catalog(request.chatCode,signal),staleTime:0});
        if (!live || !isCurrent()) return;
        const item = catalog.products.find(item => item.sku === request.sku);
        if (!item || (item.requires_chat&&!request.chatCode)) {
          // A flag change can remove the SKU while its previously confirmed receipt still exists.
          const {key}=purchaseAttemptKeys(config.apiBaseUrl,scope.owner,request,{},topupIntent);
          const saved=readAttempt(localStorage,key);
          if(saved?.purchaseId || saved?.submittedSku){
            setStorageKey(key);setAttempt(saved);wakeRecovery();
            if(saved.purchaseId)await readPurchase(saved.purchaseId);
          }else setError(t('Не удалось загрузить предложение.', 'Could not load this offer.'));
          return;
        }
        setCreditConfig(catalog.credit_topup);
        if ((request.expectedScene && item.scene_session_id!==request.expectedScene) ||
            (request.expectedVariant && item.purchase_variant!==request.expectedVariant)) {
          setError(t('Предложение изменилось. Открой его снова в диалоге.','This offer has changed. Reopen it in the chat.'));return;
        }
        setProduct(item);
        const {key:offerKey,legacy:key}=purchaseAttemptKeys(config.apiBaseUrl,scope.owner,request,item,topupIntent);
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
        const available=item.kind==='credit_topup'?item.providers.filter(id=>catalog.credit_topup?.quotes[id]):item.providers;
        setProvider(previous=>saved?.provider??(available.includes(previous)?previous:request.topupProvider&&available.includes(request.topupProvider)?request.topupProvider:available[0]??''));
        setSettlement(saved?.settlement??(item.settlement_methods?.includes('credits')?'credits':'external'));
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
  }, [gateway, scope.owner, language, request.chatCode, request.sku, request.mediaId,request.videoId,request.subscriptionChange,request.expectedScene,request.expectedVariant,reload,topupIntent]);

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
  const submit = async (free=false):Promise<Purchase|undefined> => {
    if (submitting.current || !storageKey || finished || blocked) return;
    if (purchase && !purchase.review_required && ['created','creating','creation_uncertain'].includes(purchase.status)) {
      submitting.current=true;setBusy(true);
      try{return await readPurchase(purchase.purchase_id);}
      catch{return;}
      finally{submitting.current=false;setBusy(false);}
    }
    if (!product || purchase) return;
    if(!attempt && !free && !(registered || rights.data?.credit_eligible===true))return;
    if (!attempt && !free && creditConfig && (!shownPrice || !product.settlement_methods?.includes(mode) ||
        (mode==='credits' && (rights.isError||rights.data?.credit_eligible!==true||rights.data.credit_hold)))) return;
    submitting.current = true;
    setBusy(true); setError('');
    const submission:{attempt:PurchaseAttempt|null}={attempt:null};
    try {
      return await withPurchaseLock(storageKey, async () => {
        if(!isCurrent())return;
        // A second tab can have submitted since this sheet was opened. Re-read while
        // holding the shared lock; never generate another ID for a live attempt.
        let current = readAttempt(localStorage, storageKey);
        if (current) { setAttempt(current); setProvider(current.provider??''); }
        if (current?.purchaseId) {
          return readPurchase(current.purchaseId);
        }
        if (current?.finished) { setFinished(true); return; }
        if (current?.pendingFeature) { setFreeOperationPending(true); return; }
        if (!current) {
          current = { clientMessageId: crypto.randomUUID(), provider:free||creditConfig&&mode==='credits'?'':provider,
            ...(!free&&creditConfig&&shownPrice?{settlement:mode,expectedPrice:shownPrice,
              ...(topup&&quote&&selection?{topupSelection:selection,expectedBonus:quote.bonus}:{}),
              ...(product.scene_session_id?{expectedScene:product.scene_session_id}:{}),
              ...(product.purchase_variant?{expectedVariant:product.purchase_variant}:{})}:{}),...(request.videoId?{videoId:request.videoId}:{}), ...(request.animateMediaId?{animateMediaId:request.animateMediaId,chatCode:request.chatCode}:{}) };
          if(!updateAttempt(localStorage,storageKey,null,current,isCurrent))return;
        }
        const clientMessageId=current.clientMessageId;
        if(!clientMessageId || current.provider===undefined)return;
        if((current.provider||current.settlement==='credits')&&!current.submittedSku){
          current=updateAttempt(localStorage,storageKey,current,{submittedSku:request.sku},isCurrent);
          if(!current)return;
        }
        submission.attempt=current;
        const frozen=current.expectedPrice;
        const currency=frozen?.currency;
        const payment:Parameters<Gateway['createPurchase']>[0]['topup_payment']=currency==='USD'||currency==='RUB'||currency==='USDT'?{amount:frozen!.amount,currency}:undefined;
        const expected:Parameters<Gateway['createPurchase']>[0]['expected_price']=currency==='CRD'?{amount:frozen!.amount,currency}:payment;
        const result = await gateway.createPurchase({
          client_message_id: clientMessageId,
          ...(request.chatCode?{chat_code:request.chatCode}:{}),
          sku: request.sku,
          ...(current.provider?{provider:current.provider}:{}),
          ...(current.settlement?{settlement:current.settlement,expected_price:expected,
            ...(current.topupSelection?.mode==='package'?{topup_mode:'package',topup_credits:current.topupSelection.base,expected_bonus_credits:current.expectedBonus}:
              current.topupSelection?.mode==='custom'?{topup_mode:'custom',topup_payment:payment,expected_bonus_credits:current.expectedBonus}:
              current.topupCredits?{topup_credits:current.topupCredits,expected_bonus_credits:current.expectedBonus}:{}),
            ...(current.expectedScene?{expected_scene_session_id:current.expectedScene}:{}),
            ...(current.expectedVariant?{expected_variant:current.expectedVariant}:{})}:{}),
          ...(request.subscriptionChange?{subscription_change:request.subscriptionChange}:{}),
          ...(request.mediaId ? { media_id: request.mediaId,...(current.videoId?{video_id:current.videoId}:{}) } : {}),
        });
        if(!currentAttempt(localStorage,storageKey,current,isCurrent))return;
        if ('purchase_id' in result) {
          const saved = updateAttempt(localStorage,storageKey,current,{purchaseId:result.purchase_id},isCurrent);
          if(!saved)return;
          setAttempt(saved); publishPurchaseReceipt(scope.owner,result);wakeRecovery();
          return result;
        } else if ('unlocked' in result && result.unlocked) {
          const saved = updateAttempt(localStorage,storageKey,current,{finished:true},isCurrent);
          if(!saved)return;
          setAttempt(saved);
          setFinished(true); callbacks.current.onComplete(); callbacks.current.notify(t('Фотография открыта', 'Photo unlocked'),'confirmation');
        } else if ('available' in result) {
          if (result.fulfilled) {
            const saved = updateAttempt(localStorage,storageKey,current,{finished:true},isCurrent);
            if(!saved)return;
            setAttempt(saved);
            setFinished(true); callbacks.current.onComplete(); callbacks.current.notify(t('Действие выполнено', 'Action completed'),'confirmation');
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
      if (error instanceof ApiError && stored && !stored.purchaseId && ['insufficient_credits','price_changed','registration_required','credit_account_conflict','credit_hold','stale_scene','stale_offer','stale_video_offer','stale_variant','credit_feature_disabled','web_price_unavailable','video_already_available','video_context_changed','media_offer_not_found'].includes(error.code)) {
        updateAttempt(localStorage,storageKey,stored,null,isCurrent);setAttempt(null);
        if(error.code==='insufficient_credits'){
          const gap=error.details.shortfall;
          if(typeof gap==='number')setMissing(gap);
          await rights.refetch();
          if(isCurrent())setError(t('Не хватает кредитов.','Insufficient credits.'));
        }else if(error.code==='price_changed'){
          setError(t('Цена изменилась. Проверь новую стоимость.','The price changed. Review the new price.'));setReload(n=>n+1);
        }else if(error.code==='registration_required'){
          await rights.refetch();setError(t('Подтверди аккаунт для покупки.','Verify your account to purchase.'));
        }else{
          setBlocked(true);
          setError(error.code==='credit_hold'||error.code==='credit_account_conflict'?t('Операции с кредитами приостановлены. Обратись в поддержку.','Credit transactions are on hold. Contact support.'):t('Предложение изменилось. Открой его снова в диалоге.','This offer has changed. Reopen it in the chat.'));
        }
        return;
      }
      if(error instanceof ApiError && error.status===402 && stored && !stored.provider && !stored.settlement && !stored.purchaseId && !stored.finished && !stored.pendingFeature){
        updateAttempt(localStorage,storageKey,stored,null,isCurrent);
        setAttempt(null);setProduct(current=>current?{...current,free_available:false}:current);
        setError(t('Бесплатного бонуса нет. Выбери способ оплаты.','No free benefit is available. Choose a payment method.'));
        return;
      }
      if(stored){setAttempt(stored);if(stored.submittedSku)wakeRecovery();}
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
        if(topupIntent){setTopupIntent(crypto.randomUUID());setSelection(undefined);}
        else updateAttempt(localStorage,storageKey,latest,null,isCurrent);
        setRenewableReceipt(false);setProvider(product?.providers[0]??'');setAttempt(null); setFinished(false); setFreeOperationPending(false); setError('');
      });
    } catch { if(isCurrent())setError(t('Не удалось подготовить новую покупку.', 'Could not prepare a new purchase.')); }
    finally { submitting.current = false; setBusy(false); }
  };
  return {product,provider,setProvider,creditConfig,rights,mode,setSettlement,selection,setSelection,availableTopupMethods,quote,shownPrice,shortfall,blocked,attempt,purchase,loading,busy,finished,renewableReceipt,
    sceneOffer:sceneProduct(product),freeOperationPending,submit,startNewAttempt,
    error:error||(receipt.isError?t('Не удалось обновить статус. Проверяем ещё раз…','Could not update the status. Checking again…'):'')};
}
