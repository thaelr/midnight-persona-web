import type {Notify} from '../lib/notifications';
import {useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {topupMethods} from '../lib/creditQuote';
import {Icon} from './Icons';
import {safeExternalHttpsUrl} from '../lib/config';
import type {Gateway} from '../lib/gateway';
import {useCopy} from '../lib/localization';
import type {PurchaseRequest} from '../lib/purchaseAttempt';
import type {Purchase} from '../lib/types';
import {usePurchaseFlow} from '../lib/usePurchaseFlow';
import {OfferPrice} from './OfferPrice';
import '../purchase.css';

export type PurchaseServices = {
  isCurrent:()=>boolean;
  wakeRecovery:()=>void;
  isPhotoPanelCurrent?:(request:PurchaseRequest)=>boolean;
  notify:Notify;
  onComplete:()=>void;
  language?:string;
  registered?:boolean;
  onRegister:(request:PurchaseRequest)=>void;
  onResume:(request:PurchaseRequest)=>void;
};

type PurchaseProps=PurchaseServices&{gateway:Gateway;request:PurchaseRequest;onClose:(after?:()=>void)=>void;onReturn?:()=>void};

function checkoutUrl(purchase:Purchase|null|undefined){
  return purchase && !purchase.review_required && ['created','pending'].includes(purchase.status)
    ?safeExternalHttpsUrl(purchase.checkout_url):null;
}

function closeBlankTab(tab:Window|null){
  try{if(tab&&!tab.closed&&tab.location.href==='about:blank')tab.close();}catch{/* The tab has already navigated. */}
}

export function PurchaseContent({gateway,request,isCurrent,isPhotoPanelCurrent,onClose,onReturn,notify,onComplete,
  language='ru',wakeRecovery,onRegister,onResume,registered}:PurchaseProps) {
  const t=useCopy();
  const {product,provider,setProvider,attempt,purchase,loading,busy,error,finished,renewableReceipt,sceneOffer,
    creditConfig,rights,mode,setSettlement,selection,setSelection,availableTopupMethods,quote,shownPrice,shortfall,blocked,
    freeOperationPending,submit,startNewAttempt}=usePurchaseFlow({gateway,request,isCurrent,notify,onComplete,
      language,wakeRecovery,registered});
  const [currency,setCurrency]=useState<string>();
  const root=useRef<HTMLDivElement>(null);
  const checkoutClick=useRef<{tab:Window|null}|null>(null);
  const [openingCheckout,setOpeningCheckout]=useState(false);
  useLayoutEffect(()=>()=>{closeBlankTab(checkoutClick.current?.tab??null);checkoutClick.current=null;},[]);
  const preparing=t('Готовим оплату…','Preparing checkout…');
  const waiting=busy||openingCheckout;
  const launchCheckout=async()=>{
    if(checkoutClick.current||busy||!isCurrent())return;
    const pending={tab:null as Window|null};
    const route=location.hash;
    checkoutClick.current=pending;
    setOpeningCheckout(true);
    // Reserve the tab in the click gesture. The provider URL is known only after the request.
    try{
      pending.tab=window.open('about:blank','_blank');
      if(pending.tab){
        pending.tab.opener=null;
        if(pending.tab.document.body)pending.tab.document.body.textContent=preparing;
      }
    }catch{closeBlankTab(pending.tab);pending.tab=null;}
    let opened=false;
    try{
      const url=checkoutUrl(await submit());
      if(url&&checkoutClick.current===pending&&isCurrent()&&location.hash===route&&
         root.current?.isConnected&&!root.current.closest('[inert]')&&pending.tab&&!pending.tab.closed&&pending.tab.location.href==='about:blank'){
        pending.tab.location.replace(url);
        opened=true;
        onClose();
      }
    }catch{/* The safe receipt link remains available if the browser refuses navigation. */}
    finally{
      if(!opened)closeBlankTab(pending.tab);
      if(checkoutClick.current===pending){
        checkoutClick.current=null;
        if(!opened)setOpeningCheckout(false);
      }
    }
  };
  const returnedReceipt=useRef<string|null>(null);
  useEffect(()=>{
    if(!request.photoPanelScene||!request.mediaId||!isCurrent()||!isPhotoPanelCurrent?.(request))return;
    if(!purchase||purchase.kind!=='photo'||purchase.status!=='fulfilled'||purchase.review_required||
       purchase.provider!=='credits'||purchase.sku!==request.sku||purchase.media_id!==request.mediaId)return;
    if(returnedReceipt.current===purchase.purchase_id)return;
    returnedReceipt.current=purchase.purchase_id;
    onClose();
  },[request,purchase,isCurrent,isPhotoPanelCurrent,onClose]);
  const methods=attempt?(attempt.provider?[attempt.provider]:[]):product?.kind==='credit_topup'
    ?availableTopupMethods.map(([id])=>id):(product?.providers??[]).filter(id=>!product?.external_prices||!!product.external_prices[id]);
  const isTopup=product?.kind==='credit_topup'||purchase?.kind==='credit_topup';
  const creditMode=attempt?attempt.settlement==='credits':!!creditConfig&&mode==='credits';
  const verified=registered||rights.data?.credit_eligible===true;
  const held=rights.data?.credit_hold===true;
  const numeral=(value:number)=>new Intl.NumberFormat(language).format(value);
  const storedOrigin=request.returnTo;
  const continueAfterPurchase=()=>isTopup&&storedOrigin?onResume(storedOrigin):isTopup&&onReturn?onReturn():onClose();
  const freeOffer=Boolean(product?.free_available&&!attempt&&!purchase);
  const providerLabel=(value:string)=>value==='nowpayments'?t('Криптовалюта','Crypto'):value==='paymentwings'
    ?t('Банковская карта','Bank card'):['sbp','platega'].includes(value)?t('СБП','SBP'):value;
  const priceLabel=(value:NonNullable<typeof shownPrice>)=>value.currency==='USD'
    ?new Intl.NumberFormat(language,{style:'currency',currency:'USD',minimumFractionDigits:2}).format(Number(value.amount))
    :value.currency==='RUB'?numeral(Number(value.amount))+' ₽':numeral(Number(value.amount))+' '+value.currency;
  const packs=creditConfig?topupMethods(creditConfig,'package'):[];
  const currencies=[...new Set(packs.map(([,rate])=>rate.currency))];
  const shownCurrency=currency??(currencies.includes('USD')?'USD':currencies[0]);
  const packTariff=packs.find(([,rate])=>rate.currency===shownCurrency)?.[1];
  const currentBalance=rights.data?.credit_balance;
  const register=()=>onRegister({...request,topupSelection:selection,topupProvider:provider,
    expectedScene:product?.scene_session_id??undefined,expectedVariant:product?.purchase_variant});
  const confirm=()=>verified?void(creditMode?submit():launchCheckout()):register();
  const radioMethods=<fieldset className="purchase-methods command-list" disabled={!!attempt||waiting}>
    <legend className="modal-supporting">{t('Способ оплаты','Payment method')}</legend>
    {methods.map(value=>{
      const rate=creditConfig?.quotes[value];
      const amount=isTopup && selection?.mode==='package'
        ?rate?.packages.find(pack=>pack.base_credits===selection.base)?.price
        :isTopup && selection?.mode==='custom'?rate?.min_payment:product?.external_prices?.[value]??shownPrice;
      return <label className="command-row purchase-method-row" key={value}>
        <input type="radio" name="payment-method" value={value} checked={(attempt?.provider??provider)===value} onChange={event=>setProvider(event.target.value)}/>
        <span>{providerLabel(value)}</span>
        {amount&&<span className="purchase-method-price">{isTopup&&selection?.mode==='custom'?t('От','From')+' ':''}<bdi className="modal-amount">{priceLabel(amount)}</bdi></span>}
        <span className="purchase-method-check" aria-hidden="true"><Icon name="check" size={18}/></span>
      </label>;
    })}
  </fieldset>;
  const status: Record<Purchase['status'], string> = {
    created: t('Покупка создана', 'Purchase created'), creating: t('Готовим оплату…', 'Preparing checkout…'),
    creation_uncertain: t('Уточняем статус оплаты…', 'Confirming the checkout status…'), pending: t('Ожидаем оплату', 'Awaiting payment'),
    paid: t('Оплата получена', 'Payment received'), fulfillment_pending: t('Выполняем покупку…', 'Completing your purchase…'),
    fulfilled: t('Готово', 'Completed'), failed: t('Покупка не завершена', 'Purchase did not complete'), expired: t('Срок оплаты истёк', 'Checkout expired'),
  };
  const checkout = checkoutUrl(purchase);
  let body: ReactNode;
  if (loading) body = <p role="status" className="account-hint">{t('Загружаем условия…', 'Loading the offer…')}</p>;
  else if (finished) body = <div className="account-purchase-result modal-stack">
    <div className="modal-group">
    <h3 className="modal-heading">{isTopup?t('Баланс пополнен','Balance topped up'):t('Всё готово','You’re all set')}</h3>
    {isTopup?<><p className="modal-label credit-bonus">+{numeral((purchase?.base_credits??0)+(purchase?.bonus_credits??0))} CRD</p>
      {currentBalance!=null&&<p className="modal-copy">{t('Твой баланс: {amount} CRD','Your balance: {amount} CRD').replace('{amount}',numeral(currentBalance))}</p>}</>
      :<p className="modal-copy">{t('Возможности обновлены.', 'Your benefits have been updated.')}</p>}</div>
    <button type="button" className="account-primary" onClick={continueAfterPurchase}>{t('Продолжить', 'Continue')}</button>
    {product?.kind !== 'photo' && product?.feature_key!=='video_unlock' && !request.animateMediaId && !request.mediaId && (!sceneOffer||renewableReceipt) &&
      <button type="button" disabled={busy} className="account-secondary" onClick={() => void startNewAttempt()}>{t('Новая покупка', 'New purchase')}</button>}
  </div>;
  else if(isTopup&&creditConfig&&!attempt&&!purchase) body=<>
    {currentBalance!=null&&<p className="modal-info"><span>{t('Баланс кредитов','Credit balance')}</span><strong className="modal-amount">{numeral(currentBalance)} CRD</strong></p>}
    {!selection?<div className="modal-group">
      {currencies.includes('RUB')&&currencies.includes('USD')&&<div className="modal-group">
        <h3 className="modal-supporting">{t('Валюта','Currency')}</h3>
        <div className="command-list">{(['USD','RUB'] as const).map(value=>
          <button key={value} type="button" className="command-row" aria-pressed={value===shownCurrency} onClick={()=>setCurrency(value)}>
            {value}{value===shownCurrency&&<Icon name="check" size={18}/>}
          </button>)}</div>
      </div>}
      <div className="command-list">{packTariff?.packages.map(pack=><button key={pack.base_credits} className="command-row popup-offer" type="button" onClick={()=>setSelection({mode:'package',base:pack.base_credits})}>
        <strong className="popup-offer-title modal-amount">{numeral(pack.total_credits)} CRD</strong>
        <span className="popup-offer-price modal-amount">{priceLabel(pack.price)}</span>
        <span className="popup-offer-arrow command-row-arrow"><Icon name="upRight" size={18}/></span>
        {pack.bonus_credits>0&&<small className="popup-offer-description credit-bonus">{t('Включая {amount} бонусных','Includes {amount} bonus credits').replace('{amount}',numeral(pack.bonus_credits))}</small>}
      </button>)}</div>
      {topupMethods(creditConfig,'custom').length>0&&<button type="button" className="account-secondary" onClick={()=>setSelection({mode:'custom',amount:''})}>{t('Своя сумма','Custom amount')}</button>}
      {!packs.length&&!topupMethods(creditConfig,'custom').length&&<p className="account-hint">{t('Для этого предложения пока нет доступного способа оплаты.', 'There is no available payment method for this offer yet.')}</p>}
    </div>:<>
      <button type="button" className="account-secondary" disabled={waiting} onClick={()=>setSelection(undefined)}>{t('К пакетам','Back to packages')}</button>
      {selection.mode==='package'&&quote&&<div className="modal-group"><h3 className="modal-heading">{numeral(quote.total)} CRD</h3>
        {quote.bonus>0&&<p className="modal-metadata credit-bonus">{t('Включая {amount} бонусных','Includes {amount} bonus credits').replace('{amount}',numeral(quote.bonus))}</p>}</div>}
      {radioMethods}
      {selection.mode==='custom'&&<div className="modal-fields">
        <label>{t('Сумма платежа','Payment amount')} {creditConfig.quotes[provider]?.currency}
          <input inputMode={creditConfig.quotes[provider]?.currency==='RUB'?'numeric':'decimal'} type="text" value={selection.amount}
            aria-invalid={Boolean(selection.amount&&!quote)} disabled={waiting} onChange={event=>setSelection({mode:'custom',amount:event.target.value})}/>
        </label>
        {quote&&<p className="modal-info"><span>{t('Будет начислено','Credits to receive')}</span><strong className="modal-amount">{numeral(quote.total)} CRD</strong></p>}
      </div>}
      {quote&&<p className="modal-info"><span>{t('Итого','Total')}</span><strong className="modal-display modal-amount">{priceLabel(quote.price)}</strong></p>}
      <button type="button" className="account-primary" disabled={!quote||waiting} onClick={confirm}>{waiting?preparing:t('Перейти к оплате','Continue to payment')}</button>
    </>}
  </>;
  else body = <>
    {(product||purchase||attempt?.expectedPrice)&&<div className="modal-group">
      {!isTopup&&product?.description&&<p className="modal-copy">{product.description}</p>}
      <div className="modal-info"><span>{t('Стоимость','Price')}</span>
        <strong className="modal-display">{freeOffer||attempt?.provider===''&&!attempt.settlement&&!purchase?t('Бесплатно','Free'):shownPrice?<OfferPrice product={purchase??product??{price:shownPrice}} price={shownPrice} variant="checkout"/>:t('Цена недоступна','Price unavailable')}</strong>
      </div>
    </div>}
    {creditConfig&&verified&&!rights.isError&&rights.data?.credit_balance!==undefined&&<p className="modal-info"><span>{t('Баланс кредитов','Credit balance')}</span><strong className="modal-amount">{numeral(rights.data.credit_balance)}</strong></p>}
    {purchase ? openingCheckout?<button type="button" className="account-primary" disabled>{preparing}</button>:<>
      <p className="account-status" role="status">{purchase.review_required?t('Оплата требует проверки поддержки.','This payment needs support review.'):status[purchase.status]}</p>
      {checkout && <a className="account-primary account-pay-link" href={checkout} target="_blank" rel="noopener noreferrer">{t('Перейти к оплате', 'Open checkout')}</a>}
      {!checkout&&!purchase.review_required&&['created','creating','creation_uncertain'].includes(purchase.status)&&purchase.provider!=='credits'&&
        <button type="button" className="account-primary" disabled={waiting} onClick={()=>void launchCheckout()}>{t('Повторить проверку','Check again')}</button>}
      {!purchase.review_required&&['failed', 'expired'].includes(purchase.status) && <button type="button" disabled={busy} className="account-secondary" onClick={() => void startNewAttempt()}>{t('Попробовать новую покупку', 'Start a new purchase')}</button>}
      {!['failed', 'expired'].includes(purchase.status) && <p className="account-hint">{t('Можно закрыть это окно. Статус покупки сохранится.', 'You can close this window. Your purchase status will be saved.')}</p>}
    </> : freeOperationPending ? <p className="account-status" role="status">{t('Действие принято. Результат появится в диалоге.', 'Action accepted. The result will appear in your conversation.')}</p> : product && <>
      {freeOffer&&<button type="button" className="account-primary" disabled={busy} onClick={()=>void submit(true)}>{t('Использовать доступный бонус','Use an available benefit')}</button>}
      {!freeOffer&&!attempt&&creditConfig&&product.settlement_methods?.includes('credits')&&product.settlement_methods.includes('external')&&<fieldset className="purchase-methods command-list" disabled={waiting}>
        <legend className="modal-supporting">{t('Способ оплаты','Payment method')}</legend>
        <label className="command-row purchase-method-row"><input type="radio" name="settlement" checked={creditMode} onChange={()=>setSettlement('credits')}/>{t('Кредитами','Pay with credits')}<span className="purchase-method-check" aria-hidden="true"><Icon name="check" size={18}/></span></label>
        <label className="command-row purchase-method-row"><input type="radio" name="settlement" checked={!creditMode} onChange={()=>setSettlement('external')}/>{t('Прямая оплата','Pay directly')}<span className="purchase-method-check" aria-hidden="true"><Icon name="check" size={18}/></span></label>
      </fieldset>}
      {!freeOffer&&creditMode&&held&&!attempt?<p className="account-error" role="alert">{t('Операции с кредитами приостановлены. Обратись в поддержку.','Credit transactions are on hold. Contact support.')}</p>:!freeOffer&&!blocked&&<>
      {!creditMode&&methods.length>0&&radioMethods}
      {!attempt&&!creditMode&&(!methods.length||(!isTopup&&!shownPrice))&&<p className="account-hint">{t('Для этого предложения пока нет доступного способа оплаты.', 'There is no available payment method for this offer yet.')}</p>}
      {attempt && <p className="account-hint">{t('Незавершённый запрос сохранён. Повторная проверка не создаёт вторую покупку.', 'Your unfinished request is saved. Checking again does not create a second purchase.')}</p>}
      {creditMode&&verified&&shortfall>0&&!attempt&&creditConfig?<div className="modal-stack"><p className="account-hint">{t('Не хватает кредитов: {amount}.','Additional credits needed: {amount}.').replace('{amount}',numeral(shortfall))}</p>
        {topupMethods(creditConfig,'package').length>0||topupMethods(creditConfig,'custom').length>0?<button type="button" className="account-primary" onClick={()=>onResume({sku:creditConfig.sku,returnTo:{...request,expectedScene:product.scene_session_id??undefined,expectedVariant:product.purchase_variant}})}>{t('Пополнить кредиты','Top up credits')}</button>:<p className="account-hint">{t('Для этого предложения пока нет доступного способа оплаты.', 'There is no available payment method for this offer yet.')}</p>}</div>:
      (attempt||((creditMode||provider)&&shownPrice&&(!creditConfig||product.settlement_methods?.includes(mode))))&&<button type="button" className="account-primary" disabled={waiting} onClick={attempt?()=>void(attempt.provider?launchCheckout():submit()):confirm}>{waiting ? creditMode?t('Подождём…','One moment…'):preparing : attempt ? t('Повторить проверку','Check again') : creditMode&&shownPrice?t('Оплатить {amount} CRD','Pay {amount} CRD').replace('{amount}',numeral(Number(shownPrice.amount))):t('Перейти к оплате','Continue to payment')}</button>}
      </>}
    </>}
  </>;
  return <div ref={root} className="modal-group account-purchase">
    {product&&!isTopup&&<h2 className="modal-heading">{product.title}</h2>}
    <div className="modal-stack">
      {body}
      {error&&<p className="account-error" role="alert">{error}</p>}
    </div>
  </div>;
}
