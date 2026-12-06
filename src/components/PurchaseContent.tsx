import {useEffect,useRef,useState,type ReactNode} from 'react';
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
  notify:(message:string)=>void;
  onComplete:()=>void;
  language?:string;
  onRegister:(request:PurchaseRequest)=>void;
  onResume:(request:PurchaseRequest)=>void;
};

type PurchaseProps=PurchaseServices&{gateway:Gateway;request:PurchaseRequest;onClose:(after?:()=>void)=>void};

export function PurchaseContent(props:PurchaseProps) {
  const [topup,setTopup]=useState<{request:PurchaseRequest;origin:PurchaseRequest;minimum:number}|null>(null);
  return <PurchaseStep key={topup?'topup':'offer'} {...props} request={topup?.request??props.request}
    minimum={topup?.minimum} origin={topup?.origin}
    onTopup={(sku,minimum,origin)=>setTopup({request:{sku},minimum,origin})}/>;
}

function PurchaseStep({gateway,request,isCurrent,isPhotoPanelCurrent,onClose,notify,onComplete,language='ru',wakeRecovery,onRegister,onResume,minimum,origin,onTopup}:PurchaseProps&{
  minimum?:number;origin?:PurchaseRequest;onTopup:(sku:string,minimum:number,origin:PurchaseRequest)=>void
}) {
  const t=useCopy('commerce');
  const {product,provider,setProvider,attempt,purchase,loading,busy,error,finished,renewableReceipt,sceneOffer,
    creditConfig,rights,mode,setSettlement,amount,setAmount,quote,shownPrice,shortfall,blocked,
    freeOperationPending,submit,startNewAttempt}=usePurchaseFlow({gateway,request,isCurrent,notify,onComplete,language,wakeRecovery,origin,minimum});
  const returnedReceipt=useRef<string|null>(null);
  useEffect(()=>{
    if(!request.photoPanelScene||!request.mediaId||!isCurrent()||!isPhotoPanelCurrent?.(request))return;
    if(!purchase||purchase.kind!=='photo'||purchase.status!=='fulfilled'||purchase.review_required||
       purchase.provider!=='credits'||purchase.sku!==request.sku||purchase.media_id!==request.mediaId)return;
    if(returnedReceipt.current===purchase.purchase_id)return;
    returnedReceipt.current=purchase.purchase_id;
    onClose();
  },[request,purchase,isCurrent,isPhotoPanelCurrent,onClose]);
  const methods=attempt?(attempt.provider?[attempt.provider]:[]):(product?.providers??[]).filter(id=>product?.kind==='credit_topup' ? !!creditConfig?.quotes[id] : !product?.external_prices || !!product.external_prices[id]);
  const isTopup=product?.kind==='credit_topup'||purchase?.kind==='credit_topup';
  const creditMode=attempt?attempt.settlement==='credits':!!creditConfig&&mode==='credits';
  const verified=rights.data?.credit_eligible===true;
  const held=rights.data?.credit_hold===true;
  const numeral=(value:number)=>new Intl.NumberFormat(language).format(value);
  const storedOrigin=attempt?.origin??origin;
  const continueAfterPurchase=()=>onClose(isTopup&&storedOrigin?()=>onResume(storedOrigin):undefined);
  const freeOffer=Boolean(product?.free_available&&!attempt&&!purchase);
  const providerLabel=(value:string)=>value==='nowpayments'?'NOWPayments':value;
  const status: Record<Purchase['status'], string> = {
    created: t('Покупка создана', 'Purchase created'), creating: t('Готовим оплату…', 'Preparing checkout…'),
    creation_uncertain: t('Уточняем статус оплаты…', 'Confirming the checkout status…'), pending: t('Ожидаем оплату', 'Awaiting payment'),
    paid: t('Оплата получена', 'Payment received'), fulfillment_pending: t('Выполняем покупку…', 'Completing your purchase…'),
    fulfilled: t('Готово', 'Completed'), failed: t('Покупка не завершена', 'Purchase did not complete'), expired: t('Срок оплаты истёк', 'Checkout expired'),
  };
  const checkout = safeExternalHttpsUrl(purchase?.checkout_url);
  const actionableCheckout = purchase && !purchase.review_required && ['created', 'pending'].includes(purchase.status) && checkout;
  let body: ReactNode;
  if (loading) body = <p role="status" className="account-hint">{t('Загружаем условия…', 'Loading the offer…')}</p>;
  else if (finished) body = <div className="account-purchase-result"><span aria-hidden="true">✓</span><h3>{t('Всё готово', 'You’re all set')}</h3><p>{isTopup?t('Кредиты зачислены.','Credits received.'):t('Возможности обновлены.', 'Your benefits have been updated.')}</p><button type="button" className="account-primary" onClick={continueAfterPurchase}>{t('Продолжить', 'Continue')}</button>{product?.kind !== 'photo' && product?.feature_key!=='video_unlock' && !request.animateMediaId && !request.mediaId && (!sceneOffer||renewableReceipt) && <button type="button" disabled={busy} className="account-secondary" onClick={() => void startNewAttempt()}>{t('Новая покупка', 'New purchase')}</button>}</div>;
  else body = <>
    {product&&<div className="purchase-details">
      {!isTopup&&product.description&&<p className="purchase-description">{product.description}</p>}
      {product.kind==='subscription'&&(product.upgrade?.days??product.subscription_days)!=null&&<div className="purchase-fact"><span>{t('Срок в днях','Duration in days')}</span><strong>{product.upgrade?.days??product.subscription_days}</strong></div>}
      <div className="purchase-fact"><span>{t('Стоимость','Price')}</span>
        <strong>{freeOffer||attempt?.provider===''&&!attempt.settlement&&!purchase?t('Бесплатно','Free'):shownPrice?<OfferPrice product={purchase??product} price={shownPrice} variant="checkout"/>:t('Цена недоступна','Price unavailable')}</strong>
      </div>
    </div>}
    {creditConfig&&verified&&!rights.isError&&rights.data?.credit_balance!==undefined&&<p className="purchase-fact"><span>{t('Баланс кредитов','Credit balance')}</span><strong>{numeral(rights.data.credit_balance)}</strong></p>}
    {purchase ? <>
      <p className="account-status" role="status"><span aria-hidden="true">◉</span>{purchase.review_required?t('Оплата требует проверки поддержки.','This payment needs support review.'):status[purchase.status]}</p>
      {actionableCheckout && <a className="account-primary account-pay-link" href={checkout} target="_blank" rel="noopener noreferrer">{t('Перейти к оплате', 'Open checkout')} ↗</a>}
      {!purchase.review_required&&['failed', 'expired'].includes(purchase.status) && <button type="button" disabled={busy} className="account-secondary" onClick={() => void startNewAttempt()}>{t('Попробовать новую покупку', 'Start a new purchase')}</button>}
      {!['failed', 'expired'].includes(purchase.status) && <p className="account-hint">{t('Можно закрыть это окно. Статус покупки сохранится.', 'You can close this window. Your purchase status will be saved.')}</p>}
    </> : freeOperationPending ? <p className="account-status" role="status">{t('Действие принято. Результат появится в диалоге.', 'Action accepted. The result will appear in your conversation.')}</p> : product && <>
      {freeOffer&&<button type="button" className="account-primary" disabled={busy} onClick={()=>void submit(true)}>{t('Использовать доступный бонус','Use an available benefit')}</button>}
      {!freeOffer&&!attempt&&creditConfig&&product.settlement_methods?.includes('credits')&&product.settlement_methods.includes('external')&&<fieldset className="purchase-methods" disabled={busy}>
        <legend>{t('Способ оплаты','Payment method')}</legend>
        <label className="purchase-method-row"><input type="radio" name="settlement" checked={creditMode} onChange={()=>setSettlement('credits')}/>{t('Кредитами','Pay with credits')}</label>
        <label className="purchase-method-row"><input type="radio" name="settlement" checked={!creditMode} onChange={()=>setSettlement('external')}/>{t('Внешняя оплата','External checkout')}</label>
      </fieldset>}
      {!freeOffer&&creditConfig&&(creditMode||isTopup)&&!attempt&&(!rights.data||rights.isError)?<p className="account-hint" role="status">{rights.isError?<button className="account-secondary" onClick={()=>void rights.refetch()}>{t('Повторить','Retry')}</button>:t('Загружаем условия…','Loading the offer…')}</p>
      :!freeOffer&&creditConfig&&(creditMode||isTopup)&&!attempt&&!verified?<div>
        <p className="account-hint">{creditConfig.registration_reward>0?t('После первого подтверждения аккаунта ты получишь {amount} кредитов.','Verify your account for the first time to receive {amount} credits.').replace('{amount}',numeral(creditConfig.registration_reward)):t('Подтверди аккаунт для покупки.','Verify your account to purchase.')}</p>
        <button className="account-primary" onClick={()=>onClose(()=>onRegister({...request,expectedScene:product.scene_session_id??undefined,expectedVariant:product.purchase_variant}))}>{t('Зарегистрироваться','Register')}</button>
      </div>:!freeOffer&&creditConfig&&creditMode&&held&&!attempt?<p className="account-error" role="alert">{t('Операции с кредитами приостановлены. Обратись в поддержку.','Credit transactions are on hold. Contact support.')}</p>:!freeOffer&&!blocked&&<>
      {isTopup&&creditConfig&&<div className="account-profile-form">
        <label>{t('Количество базовых кредитов','Base credits')}<input inputMode="numeric" type="text" pattern="[1-9][0-9]*" value={attempt?.topupCredits??amount} disabled={!!attempt||busy} onChange={e=>setAmount(e.target.value)}/></label>
        <span className="account-hint">{t('Минимум {min}, максимум {max}.','Minimum {min}, maximum {max}.').replace('{min}',numeral(creditConfig.min_base)).replace('{max}',numeral(creditConfig.max_base))}</span>
        {quote&&quote.bonus>0&&<span>{t('Базовые {base}, бонус {bonus}, всего {total}.','Base {base}, bonus {bonus}, total {total}.').replace('{base}',numeral(quote.base)).replace('{bonus}',numeral(quote.bonus)).replace('{total}',numeral(quote.total))}</span>}
      </div>}
      {!creditMode&&methods.length>0&&<fieldset className="purchase-methods" disabled={!!attempt||busy}>
        <legend>{t('Способ оплаты','Payment method')}</legend>
        {methods.map(value=><label className="purchase-method-row" key={value}>
          <input type="radio" name="payment-method" value={value} checked={(attempt?.provider??provider)===value} onChange={event=>setProvider(event.target.value)}/>
          <span>{providerLabel(value)}</span>
          <span className="purchase-method-indicator" aria-hidden="true"/>
        </label>)}
      </fieldset>}
      {!attempt&&!creditMode&&(!methods.length||(!isTopup&&!shownPrice))&&<p className="account-hint">{t('Для этого предложения пока нет доступного способа оплаты.', 'There is no available payment method for this offer yet.')}</p>}
      {attempt && <p className="account-hint">{t('Незавершённый запрос сохранён. Повторная проверка не создаёт вторую покупку.', 'Your unfinished request is saved. Checking again does not create a second purchase.')}</p>}
      {creditMode&&shortfall>0&&!attempt&&creditConfig?<div><p className="account-hint">{t('Не хватает кредитов: {amount}.','Additional credits needed: {amount}.').replace('{amount}',numeral(shortfall))}</p>
        {Object.keys(creditConfig.quotes).length>0?<button type="button" className="account-primary" onClick={()=>onTopup(creditConfig.sku,shortfall,{...request,expectedScene:product.scene_session_id??undefined,expectedVariant:product.purchase_variant})}>{t('Пополнить баланс','Top up balance')}</button>:<p className="account-hint">{t('Для этого предложения пока нет доступного способа оплаты.', 'There is no available payment method for this offer yet.')}</p>}</div>:
      (attempt||((creditMode||provider)&&shownPrice&&(!creditConfig||product.settlement_methods?.includes(mode))))&&<button type="button" className="account-primary" disabled={busy} onClick={() => void submit()}>{busy ? t('Подождём…', 'One moment…') : attempt ? t('Повторить проверку', 'Check again') : t('Подтвердить покупку', 'Confirm purchase')}</button>}
      </>}
    </>}
  </>;
  return <div className="account-purchase">
    {product&&<h2 className="purchase-title">{isTopup?t('Пополнить баланс','Top up balance'):product.title}</h2>}
    {body}
    {error&&<p className="account-error" role="alert">{error}</p>}
  </div>;
}
