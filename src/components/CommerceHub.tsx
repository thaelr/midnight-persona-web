import type {Gateway} from '../lib/gateway';
import {topupMethods} from '../lib/creditQuote';
import {useCopy,useLocalization} from '../lib/localization';
import type {PurchaseRequest} from '../lib/purchaseAttempt';
import {useServerQuery} from '../lib/queries';
import type {PanelSubscription} from '../PanelAccess';
import {Icon} from './Icons';
import {OfferButton,subscriptionOffers} from './OfferButton';

export function CommerceHub({gateway,chatCode,view,panel,onSubscriptions,onSelect}:{
  gateway:Gateway;chatCode?:string;view:'access'|'subscriptions';panel?:PanelSubscription[];
  onSubscriptions:()=>void;onSelect:(request:PurchaseRequest)=>void;
}){
  const t=useCopy(),{language}=useLocalization();
  const catalog=useServerQuery('catalog',signal=>gateway.catalog(chatCode,signal),{context:chatCode??'account'});
  const rights=useServerQuery('entitlements',signal=>gateway.entitlements(signal));
  const products=catalog.data?.products??[];
  const current=products.find(product=>product.sku===rights.data?.subscription_sku);
  const date=rights.data?.subscription_until;
  const until=date&&Number.isFinite(Date.parse(date))?new Intl.DateTimeFormat(language,{dateStyle:'medium'}).format(new Date(date)):null;
  const plan=current?.title??(rights.data?.subscription_active?t('Подписка активна','Subscription active'):t('Нет подписки','No subscription'));
  const topup=catalog.data?.credit_topup;
  const select=(product:typeof products[number])=>onSelect({sku:product.sku,chatCode,
    subscriptionChange:product.subscription_action==='upgrade'?'upgrade':product.subscription_action==='renew'?'renew':undefined,
    expectedScene:product.scene_session_id??undefined,expectedVariant:product.purchase_variant,
    ...(product.kind==='feature'?{redeem:product.free_available,
      shownCreditPrice:product.credit_price?{amount:String(product.credit_price),currency:'CRD'}:undefined}:{})});
  if(catalog.isError&&!panel)return <p className="account-error" role="alert"><button className="account-secondary" onClick={()=>void catalog.refetch()}>{t('Повторить','Retry')}</button></p>;
  if(!catalog.data&&!panel)return <p className="account-hint" role="status">{t('Загружаем предложения…','Loading offers…')}</p>;
  if(view==='subscriptions'){
    const offers=panel??subscriptionOffers(products,'profile').map(product=>({product,request:null}));
    return <div className="modal-stack">
      {until&&<p className="modal-metadata">{plan} · {until}</p>}
      {offers.length?<div className="popup-offer-list">{offers.map(({product,request})=><OfferButton key={product.sku} product={product} variant="popup"
        actionLabel={product.subscription_action==='upgrade'?t('Улучшить подписку','Upgrade subscription'):product.subscription_action==='renew'?t('Продлить подписку','Renew subscription'):undefined}
        onSelect={()=>request?onSelect(request):select(product)}/>)}</div>:<p className="modal-copy">{t('Сейчас нет доступных предложений подписки.','There are no available subscription offers right now.')}</p>}
    </div>;
  }
  const balance=rights.data?.credit_balance;
  const features=chatCode?products.filter(product=>['scene_unlock','video_pass','fast_scene_skip'].includes(product.feature_key??'')&&
    (product.free_available||product.credit_price||product.providers.length)):[];
  return <div className="modal-stack">
    {topup&&<p className="modal-info"><span>{t('Баланс кредитов','Credit balance')}</span>
      <strong className="modal-amount">{balance==null?'—':new Intl.NumberFormat(language).format(balance)+' CRD'}</strong></p>}
    <div className="command-list">
      {topup&&(topupMethods(topup,'package').length>0||topupMethods(topup,'custom').length>0)&&
        <button type="button" className="command-row" onClick={()=>onSelect({sku:topup.sku})}>
          {t('Пополнить кредиты','Top up credits')}<span className="command-row-arrow"><Icon name="upRight" size={18}/></span>
        </button>}
      <button type="button" className="command-row" onClick={onSubscriptions}>
        <span className="command-row-copy"><strong>{t('Подписка','Subscription')}</strong><small>{[plan,until].filter(Boolean).join(' · ')}</small></span>
        <span className="command-row-arrow"><Icon name="upRight" size={18}/></span>
      </button>
    </div>
    {features.length>0&&<section className="modal-group">
      <h3 className="modal-supporting">{t('Текущая сцена','Current scene')}</h3>
      <div className="popup-offer-list">
        {features.map(product=><OfferButton key={product.sku} product={product} variant="popup" onSelect={()=>select(product)}/>)}
      </div>
    </section>}
  </div>;
}
