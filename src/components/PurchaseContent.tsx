import type {ReactNode} from 'react';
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
  notify:(message:string)=>void;
  onComplete:()=>void;
  language?:string;
};

export function PurchaseContent({gateway,request,isCurrent,onClose,notify,onComplete,language='ru',wakeRecovery}:PurchaseServices&{gateway:Gateway;request:PurchaseRequest;onClose:()=>void}) {
  const t=useCopy('commerce');
  const {product,provider,setProvider,attempt,purchase,loading,busy,error,finished,renewableReceipt,sceneOffer,
    freeOperationPending,submit,startNewAttempt}=usePurchaseFlow({gateway,request,isCurrent,notify,onComplete,language,wakeRecovery});
  const shownPrice=purchase?.price??(request.subscriptionChange==='upgrade'?product?.upgrade?.price:product?.price);
  const methods=attempt?(attempt.provider?[attempt.provider]:[]):product?.providers??[];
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
  else if (finished) body = <div className="account-purchase-result"><span aria-hidden="true">✓</span><h3>{t('Всё готово', 'You’re all set')}</h3><p>{t('Возможности обновлены.', 'Your benefits have been updated.')}</p><button type="button" className="account-primary" onClick={onClose}>{t('Продолжить', 'Continue')}</button>{product?.kind !== 'photo' && product?.feature_key!=='video_unlock' && !request.animateMediaId && !request.mediaId && (!sceneOffer||renewableReceipt) && <button type="button" disabled={busy} className="account-secondary" onClick={() => void startNewAttempt()}>{t('Новая покупка', 'New purchase')}</button>}</div>;
  else body = <>
    {product&&<div className="purchase-details">
      {product.description&&<p className="purchase-description">{product.description}</p>}
      {product.kind==='subscription'&&(product.upgrade?.days??product.subscription_days)!=null&&<div className="purchase-fact"><span>{t('Срок в днях','Duration in days')}</span><strong>{product.upgrade?.days??product.subscription_days}</strong></div>}
      <div className="purchase-fact"><span>{t('Стоимость','Price')}</span>
        <strong>{freeOffer||attempt?.provider===''&&!purchase?t('Бесплатно','Free'):shownPrice?<OfferPrice product={purchase??product} price={shownPrice} variant="checkout"/>:t('Цена недоступна','Price unavailable')}</strong>
      </div>
    </div>}
    {purchase ? <>
      <p className="account-status" role="status"><span aria-hidden="true">◉</span>{purchase.review_required?t('Оплата требует проверки поддержки.','This payment needs support review.'):status[purchase.status]}</p>
      {actionableCheckout && <a className="account-primary account-pay-link" href={checkout} target="_blank" rel="noopener noreferrer">{t('Перейти к оплате', 'Open checkout')} ↗</a>}
      {!purchase.review_required&&['failed', 'expired'].includes(purchase.status) && <button type="button" disabled={busy} className="account-secondary" onClick={() => void startNewAttempt()}>{t('Попробовать новую покупку', 'Start a new purchase')}</button>}
      {!['failed', 'expired'].includes(purchase.status) && <p className="account-hint">{t('Можно закрыть это окно. Статус покупки сохранится.', 'You can close this window. Your purchase status will be saved.')}</p>}
    </> : freeOperationPending ? <p className="account-status" role="status">{t('Действие принято. Результат появится в диалоге.', 'Action accepted. The result will appear in your conversation.')}</p> : product && <>
      {freeOffer&&<button type="button" className="account-primary" disabled={busy} onClick={()=>void submit(true)}>{t('Использовать доступный бонус','Use an available benefit')}</button>}
      {!freeOffer&&methods.length>0&&<fieldset className="purchase-methods" disabled={!!attempt||busy}>
        <legend>{t('Способ оплаты','Payment method')}</legend>
        {methods.map(value=><label className="purchase-method-row" key={value}>
          <input type="radio" name="payment-method" value={value} checked={(attempt?.provider??provider)===value} onChange={event=>setProvider(event.target.value)}/>
          <span>{providerLabel(value)}</span>
          <span className="purchase-method-indicator" aria-hidden="true"/>
        </label>)}
      </fieldset>}
      {!freeOffer&&!attempt&&(!product.providers.length||!shownPrice)&&<p className="account-hint">{t('Для этого предложения пока нет доступного способа оплаты.', 'There is no available payment method for this offer yet.')}</p>}
      {attempt && <p className="account-hint">{t('Незавершённый запрос сохранён. Повторная проверка не создаёт вторую покупку.', 'Your unfinished request is saved. Checking again does not create a second purchase.')}</p>}
      {!freeOffer&&(attempt||(provider&&shownPrice))&&<button type="button" className="account-primary" disabled={busy} onClick={() => void submit()}>{busy ? t('Подождём…', 'One moment…') : attempt ? t('Повторить проверку', 'Check again') : t('Подтвердить покупку', 'Confirm purchase')}</button>}
    </>}
  </>;
  return <div className="account-purchase">
    {product&&<h2 className="purchase-title">{product.title}</h2>}
    {body}
    {error&&<p className="account-error" role="alert">{error}</p>}
  </div>;
}
