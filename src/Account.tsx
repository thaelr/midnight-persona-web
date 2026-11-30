import {OfferButton,subscriptionOffers} from './components/OfferButton';
import './purchase.css';
import {OfferPrice} from './components/OfferPrice';
import {Icon} from './components/Icons';
import {OpenArrow} from './components/ArrowButton';
import {AccountRow as Row} from './components/AccountRow';
import {useServerQuery} from './lib/queries';
import type {PurchaseRequest} from './lib/purchaseAttempt';
import {usePurchaseFlow} from './lib/usePurchaseFlow';
import {setActivity} from './lib/activity';
import {auth} from './lib/auth';
import type {AuthMethod} from './lib/authIntent';
import {useCopy,useLocalization} from './lib/localization';
import {TelegramLink} from './Community';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Gateway } from './lib/gateway';
import type { Profile, Purchase } from './lib/types';
import { config } from './lib/config';
import { Sheet } from './components/Sheet';
import './account.css';

type Language = string;
export type {PurchaseRequest} from './lib/purchaseAttempt';
type Notify = (message: string) => void;


type ProfileSection = 'name'|'subscription'|'benefits'|'telegram'|'language'|'support';


function safeUrl(value: string | undefined, protocols: string[] = ['https:']) {
  if (!value) return null;
  try { const url = new URL(value); return protocols.includes(url.protocol) && !url.username && !url.password ? url.href : null; } catch { return null; }
}
function message(_error: unknown, fallback: string) { return fallback; }

export function ProfileView({ gateway, profile, identity, methods, onProfile, onPurchase, notify, onAuthMethods, language, onLinked,onLogout }: {
  gateway: Gateway;
  profile: Profile;
  identity: string | null;
  methods: Record<AuthMethod,boolean>;
  onProfile: (profile: Profile) => void;
  onPurchase: (sku: string, chatCode?: string, mediaId?: string, subscriptionChange?:'upgrade'|'renew',animateMediaId?:string) => void;
  notify: Notify;
  onAuthMethods: (method:AuthMethod) => void;
  language: Language;
  onLinked:()=>void;
  onLogout:()=>void;
}) {
  const t=useCopy();const {languages}=useLocalization();
  const [section, setSection] = useState<ProfileSection|null>(null);
  const [feedback,setFeedback]=useState<{text:string;error?:boolean}|null>(null);
  const popupGeneration=useRef(0);
  const [name, setName] = useState(profile.display_name ?? '');
  const [note,setNote]=useState(profile.profile_text??'');
  const [busy, setBusy] = useState(false);
  const catalogQuery=useServerQuery('catalog',signal=>gateway.catalog(undefined,signal),{context:'account'});
  const rightsQuery=useServerQuery('entitlements',signal=>gateway.entitlements(signal),{staleTime:15_000});
  const productLink=useServerQuery('telegram-link',()=>gateway.telegramLinkStatus(),{context:identity??''});
  const confirmed=(method:AuthMethod)=>profile.registered===true && profile.auth_methods?.includes(method)===true;
  const confirmedEmail=confirmed('email');
  const emailQuery=useServerQuery('confirmed-email',async()=>{
    const {data,error}=await auth().auth.getUser();
    const user=data.user;
    const address=user?.email?.trim();
    if(error||!user||user.id!==identity||user.is_anonymous||!address||!user.email_confirmed_at||!Number.isFinite(Date.parse(user.email_confirmed_at)))return null;
    const owned=user.identities?.some(item=>item.user_id===identity && item.provider==='email' &&
      typeof item.identity_data?.email==='string' && item.identity_data.email.trim().toLowerCase()===address.toLowerCase());
    return owned?address:null;
  },{context:identity??'',enabled:Boolean(identity)&&confirmedEmail,staleTime:0});
  const catalog=catalogQuery.data;const rights=rightsQuery.isError?undefined:rightsQuery.data;
  const error=catalogQuery.isError?t('Не удалось загрузить возможности','Could not load your benefits'):'';

  useEffect(() => { setName(profile.display_name ?? '');setNote(profile.profile_text??''); }, [profile.display_name,profile.profile_text]);
  useEffect(()=>{setActivity('profile-draft',name!==(profile.display_name??'')||note!==(profile.profile_text??''));return()=>setActivity('profile-draft',false);},[name,note,profile.display_name,profile.profile_text]);

  const patch = async (data: { display_name?: string; language?: Language; profile_text?:string }, requestClose:()=>void) => {
    if (busy) return;
    const generation=popupGeneration.current;
    setFeedback(null);
    setBusy(true);
    try { onProfile(await gateway.updateProfile(data)); notify(t('Сохранено', 'Saved')); requestClose(); }
    catch (error) {
      if(generation===popupGeneration.current)setFeedback({text:message(error,t('Не удалось сохранить','Could not save')),error:true});
    }
    finally { setBusy(false); }
  };
  const closePopup=()=>{popupGeneration.current++;setFeedback(null);setSection(null);};
  const balanceNames: Record<string, string> = {
    fast_scene_skip: t('Пропуски сцен', 'Scene skips'),
    scene_skip: t('Пропуски сцен', 'Scene skips'),
    scene_unlock: t('Разблокировки сцен', 'Scene unlocks'),
    photo: t('Фотографии', 'Photos'),
    photo_unlock: t('Разблокировки фото', 'Photo unlocks'),
    free_scene_unlocks: t('Бесплатные разблокировки сцен', 'Free scene unlocks'),
    free_photo_unlocks: t('Бесплатные фотографии', 'Free photos'),
    free_fast_scene_skips: t('Бесплатные пропуски сцен', 'Free scene skips'),
    free_video_unlocks: t('Бесплатные видео', 'Free videos'),
    free_video_passes: t('Подарочные VideoPass', 'Gift VideoPasses'),
  };
  const balances = Object.entries(rights?.balances ?? {}).filter(([, value]) => value > 0);
  const plans=subscriptionOffers(catalog?.products??[],'profile');
  const currentPlan = catalog?.products.find(item => item.sku === profile.subscription_sku);
  const until = profile.subscription_until && !Number.isNaN(Date.parse(profile.subscription_until))
    ? new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(new Date(profile.subscription_until)) : null;
  const telegram = safeUrl(config.supportTelegram);
  const faq = safeUrl(config.faqUrl);
  const email = config.supportEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(config.supportEmail) ? config.supportEmail : null;

  const titles: Record<ProfileSection,string> = {
    name:t('О тебе','About you'),
    subscription:t('Подписка','Subscription'),
    benefits:t('Мои возможности','My benefits'),
    telegram:t('Связать с Telegram','Link Telegram'),
    language:t('Язык','Language'),
    support:t('Мы рядом','We’re here'),
  };
  const subscriptionStatus = [currentPlan?.title ?? (profile.subscription_sku ? titles.subscription : t('Без подписки','No subscription')),
    rights?.subscription_active ? t('Активна','Active') : rights&&profile.subscription_sku ? t('Истекла','Expired') : null,until].filter(Boolean).join(' · ');
  const balanceLabel=(key:string)=>balanceNames[key]??t('Дополнительная возможность','Additional benefit');
  const copyAddress=async(value:string)=>{
    const generation=popupGeneration.current;
    try{
      await navigator.clipboard.writeText(value);
      if(generation===popupGeneration.current)setFeedback({text:t('Адрес скопирован','Address copied')});
    }catch{
      if(generation===popupGeneration.current)setFeedback({text:t('Не удалось скопировать адрес','Could not copy the address'),error:true});
    }
  };

  const popupContent=(requestClose:(afterClose?:()=>void)=>void)=>{
    switch(section){
      case 'name':
        return <form className="account-profile-form" onSubmit={event=>{
          event.preventDefault();
          if(name.trim())void patch({display_name:name.trim(),profile_text:note},requestClose);
        }}>
          <label>{t('Твоё имя','Your name')}<input value={name} onChange={event=>setName(event.target.value)} maxLength={120} autoComplete="nickname" required/></label>
          <label>{t('Чего ты хочешь?','What are you looking for?')}<textarea value={note} onChange={event=>setNote(event.target.value)} maxLength={2000}/></label>
          <button className="account-popup-action" disabled={busy||!name.trim()}>
            <span>{busy?t('Сохраняем…','Saving…'):t('Сохранить','Save')}</span>
            <span className="account-popup-square"><Icon name="check" size={18}/></span>
          </button>
        </form>;
      case 'subscription':
        return <>
          {until&&<p className="account-hint">{t('Срок действия: ','Valid until: ')}{until}</p>}
          {currentPlan?.description&&<p>{currentPlan.description}</p>}
          {error&&<p className="account-error" role="alert">{error}</p>}
          {!catalog&&!error&&<p className="account-hint" role="status">{t('Загружаем предложения…','Loading offers…')}</p>}
          {plans.map(item=><OfferButton key={item.sku} product={item} disabled={Boolean(item.requires_chat)}
            actionLabel={item.subscription_action==='upgrade'?t('Улучшить подписку','Upgrade subscription'):item.subscription_action==='renew'?t('Продлить подписку','Renew subscription'):undefined}
            onSelect={()=>requestClose(()=>onPurchase(item.sku,undefined,undefined,item.subscription_action==='new'?undefined:item.subscription_action))}/>)}
          {catalog&&!plans.length&&<p className="account-hint">{t('Сейчас нет доступных предложений подписки.','There are no subscription offers available right now.')}</p>}
        </>;
      case 'benefits':
        return <div className="account-balances">{balances.map(([key,count])=><div key={key}><span>{balanceLabel(key)}</span><strong>{count}</strong></div>)}</div>;
      case 'telegram':
        return <TelegramLink gateway={gateway} onLinked={()=>{void productLink.refetch();onLinked();}}/>;
      case 'language':
        return <div className="account-language profile-language" role="group" aria-label={t('Язык интерфейса','Interface language')}>
          {languages.map(({locale:value,display_name})=><button type="button" key={value} aria-pressed={language===value} disabled={busy} onClick={()=>void patch({language:value},requestClose)}>
            <span>{display_name}</span>{language===value&&<Icon name="check" size={18}/>}
          </button>)}
        </div>;
      case 'support':
        return <>
          <p className="account-hint">{t('Если что-то пошло не так, напиши нам.','If something went wrong, get in touch.')}</p>
          <div className="profile-support">
            {telegram&&<div><a href={telegram} target="_blank" rel="noopener noreferrer"><span>Telegram</span><OpenArrow className="profile-open-arrow"/></a><button type="button" className="account-popup-square" aria-label={t('Скопировать ссылку','Copy link')} onClick={()=>void copyAddress(telegram)}>⧉</button></div>}
            {email&&<div><a href={`mailto:${email}`}>{email}</a><button type="button" className="account-popup-square" aria-label={t('Скопировать email','Copy email')} onClick={()=>void copyAddress(email)}>⧉</button></div>}
            {faq&&<div><a href={faq} target="_blank" rel="noopener noreferrer"><span>{t('FAQ','FAQ')}</span><OpenArrow className="profile-open-arrow"/></a></div>}
            {!telegram&&!email&&!faq&&<p className="account-hint">{t('Контакты поддержки ещё не добавлены.','Support contact details have not been added yet.')}</p>}
          </div>
        </>;
    }
  };

  return <div className="account-page">
    <header className="section-heading"><h1>{t('Профиль','Profile')}</h1></header>
    <div className="account-groups">
      <div className="account-card">
        <Row title={profile.display_name||t('Как тебя зовут?','What should we call you?')} subtitle={t('Имя и заметка','Name and note')} opensDialog onClick={()=>setSection('name')}/>
        <Row title={titles.subscription} subtitle={subscriptionStatus} opensDialog onClick={()=>setSection('subscription')}/>
        {balances.length>0&&<Row title={titles.benefits} subtitle={balances.map(([key,count])=>`${balanceLabel(key)}: ${count}`).join(' · ')} opensDialog onClick={()=>setSection('benefits')}/>}
      </div>
      <div className="account-card">
        {(['telegram','google','email'] as const).map(method=>{
          const title=method==='telegram'?t('Telegram','Telegram'):method==='google'?t('Google','Google'):t('Email','Email');
          const verified=confirmed(method);
          const productLinked=method==='telegram' && productLink.data?.linked===true;
          const status=verified?t('Способ входа подтверждён','Sign-in method confirmed'):
            !methods[method]?t('Этот способ входа сейчас недоступен.','This sign-in method is currently unavailable.'):
            !productLinked && profile.auth_methods && (method!=='telegram'||productLink.data?.linked===false)?t('Не привязан','Not linked'):null;
          const address=method==='email' && verified && !emailQuery.isFetching && !emailQuery.isError?emailQuery.data:null;
          const productStatus=productLinked?t('Связан с профилем','Product account linked'):null;
          return <Row key={method} method={method} className="settings-row" title={title}
            subtitle={<>{address?<bdi dir="ltr">{address}</bdi>:status}{status&&productStatus?' · ':null}{productStatus}</>}
            disabled={verified||!methods[method]} opensDialog={method==='email'} onClick={()=>onAuthMethods(method)}/>;
        })}
        <button type="button" className="profile-product-link" aria-haspopup="dialog" onClick={()=>setSection('telegram')}>
          {productLink.data?.linked?t('Telegram','Telegram'):titles.telegram} · {t('История, подписка и воспоминания','History, subscription and memories')}
        </button>
      </div>
      <div className="account-card">
        <Row title={titles.language} subtitle={languages.find(item=>item.locale===language)?.display_name??language} opensDialog onClick={()=>setSection('language')}/>
        <Row title={t('Поддержка','Support')} opensDialog onClick={()=>setSection('support')}/>
      </div>
      <div className="account-footer-actions">
        <a href="/terms">{t('Условия сервиса','Terms of service')}</a>
        <a href="/privacy">{t('Конфиденциальность','Privacy policy')}</a>
        <button type="button" onClick={onLogout}>{t('Выйти','Sign out')}</button>
      </div>
      <p className="account-signature">
        <bdi dir="ltr" lang="en"><span>CREATED BY</span>{' '}<a href="https://thaelr.com/" target="_blank" rel="noopener noreferrer"><span>thaelr</span></a></bdi>
      </p>
    </div>
    {section&&<Sheet variant="profile" title={titles[section]} onClose={closePopup}>{requestClose=><>
      {popupContent(requestClose)}
      {feedback&&<p className={feedback.error?'account-error':'account-hint'} role={feedback.error?'alert':'status'}>{feedback.text}</p>}
    </>}</Sheet>}
  </div>;
}

export function PurchaseSheet(props: {
  gateway: Gateway;
  request: PurchaseRequest | null;
  wakeRecovery:()=>void;
  isCurrent: () => boolean;
  onClose: () => void;
  notify: Notify;
  onComplete: () => void;
  language?: Language;
}) {
  if (!props.request) return null;
  return <PurchaseContent key={`${props.request.chatCode}:${props.request.sku}:${props.request.mediaId ?? ''}:${props.request.subscriptionChange??'renew'}:${props.request.videoId??''}`} {...props} request={props.request}/>;
}

function PurchaseContent({gateway,request,isCurrent,onClose,notify,onComplete,language='ru',wakeRecovery}:{
  gateway:Gateway;request:PurchaseRequest;isCurrent:()=>boolean;onClose:()=>void;notify:Notify;onComplete:()=>void;language?:Language;wakeRecovery:()=>void;
}) {
  const t=useCopy('commerce');
  const {product,provider,setProvider,attempt,purchase,loading,busy,error,finished,renewableReceipt,sceneOffer,
    freeOperationPending,submit,startNewAttempt}=usePurchaseFlow({gateway,request,isCurrent,notify,onComplete,language,wakeRecovery});
  const shownPrice=purchase?.price??(request.subscriptionChange==='upgrade'?product?.upgrade?.price:product?.price);
  const methods=attempt?.provider?[attempt.provider]:product?.providers??[];
  const freeOffer=Boolean(product?.free_available&&!attempt&&!purchase);
  const providerLabel=(value:string)=>value==='nowpayments'?'NOWPayments':value;
  const status: Record<Purchase['status'], string> = {
    created: t('Покупка создана', 'Purchase created'), creating: t('Готовим оплату…', 'Preparing checkout…'),
    creation_uncertain: t('Уточняем статус оплаты…', 'Confirming the checkout status…'), pending: t('Ожидаем оплату', 'Awaiting payment'),
    paid: t('Оплата получена', 'Payment received'), fulfillment_pending: t('Выполняем покупку…', 'Completing your purchase…'),
    fulfilled: t('Готово', 'Completed'), failed: t('Покупка не завершена', 'Purchase did not complete'), expired: t('Срок оплаты истёк', 'Checkout expired'),
  };
  const checkout = safeUrl(purchase?.checkout_url ?? undefined);
  const actionableCheckout = purchase && !purchase.review_required && ['created', 'pending'].includes(purchase.status) && checkout;
  let body: ReactNode;
  if (loading) body = <p role="status" className="account-hint">{t('Загружаем условия…', 'Loading the offer…')}</p>;
  else if (finished) body = <div className="account-purchase-result"><span aria-hidden="true">✓</span><h3>{t('Всё готово', 'You’re all set')}</h3><p>{t('Возможности обновлены.', 'Your benefits have been updated.')}</p><button type="button" className="account-primary" onClick={onClose}>{t('Продолжить', 'Continue')}</button>{product?.kind !== 'photo' && product?.feature_key!=='video_unlock' && !request.animateMediaId && !request.mediaId && (!sceneOffer||renewableReceipt) && <button type="button" disabled={busy} className="account-secondary" onClick={() => void startNewAttempt()}>{t('Новая покупка', 'New purchase')}</button>}</div>;
  else body = <>
    {product&&<div className="purchase-summary">
      {product.description&&<p className="account-purchase-description">{product.description}</p>}
      {product.kind==='subscription'&&(product.upgrade?.days??product.subscription_days)!=null&&<div className="account-purchase-price"><span>{t('Срок в днях','Duration in days')}</span><strong>{product.upgrade?.days??product.subscription_days}</strong></div>}
      <div className="account-purchase-price"><span>{t('Стоимость','Price')}</span>
        <strong>{freeOffer||attempt?.provider===''&&!purchase?t('Бесплатно','Free'):shownPrice?<OfferPrice product={purchase??product} price={shownPrice}/>:t('Цена недоступна','Price unavailable')}</strong>
      </div>
    </div>}
    {purchase ? <>
      <p className="account-status" role="status"><span aria-hidden="true">◉</span>{purchase.review_required?t('Оплата требует проверки поддержки.','This payment needs support review.'):status[purchase.status]}</p>
      {actionableCheckout && <a className="account-primary account-pay-link" href={checkout} target="_blank" rel="noopener noreferrer">{t('Перейти к оплате', 'Open checkout')} ↗</a>}
      {!purchase.review_required&&['failed', 'expired'].includes(purchase.status) && <button type="button" disabled={busy} className="account-secondary" onClick={() => void startNewAttempt()}>{t('Попробовать новую покупку', 'Start a new purchase')}</button>}
      {!['failed', 'expired'].includes(purchase.status) && <p className="account-hint">{t('Можно закрыть это окно. Статус покупки сохранится.', 'You can close this window. Your purchase status will be saved.')}</p>}
    </> : freeOperationPending ? <p className="account-status" role="status">{t('Действие принято. Результат появится в диалоге.', 'Action accepted. The result will appear in your conversation.')}</p> : product && <>
      {freeOffer&&<button type="button" className="account-primary" disabled={busy} onClick={()=>void submit(true)}>{t('Использовать доступный бонус','Use an available benefit')}</button>}
      {!freeOffer&&methods.length===1&&<div className="purchase-method"><span>{t('Способ оплаты','Payment method')}</span><strong>{providerLabel(methods[0])}</strong></div>}
      {!freeOffer&&methods.length>1&&<label className="account-provider">{t('Способ оплаты','Payment method')}
        <select value={provider} disabled={!!attempt||busy} onChange={event=>setProvider(event.target.value)}>
          {methods.map(value=><option key={value} value={value}>{providerLabel(value)}</option>)}
        </select></label>}
      {!freeOffer&&!attempt&&(!product.providers.length||!shownPrice)&&<p className="account-hint">{t('Для этого предложения пока нет доступного способа оплаты.', 'There is no available payment method for this offer yet.')}</p>}
      {attempt && <p className="account-hint">{t('Незавершённый запрос сохранён. Повторная проверка не создаёт вторую покупку.', 'Your unfinished request is saved. Checking again does not create a second purchase.')}</p>}
      {!freeOffer&&(attempt||(provider&&shownPrice))&&<button type="button" className="account-primary" disabled={busy} onClick={() => void submit()}>{busy ? t('Подождём…', 'One moment…') : attempt ? t('Повторить проверку', 'Check again') : t('Подтвердить покупку', 'Confirm purchase')}</button>}
    </>}
  </>;
  return <Sheet title={product?.title ?? t('Покупка', 'Purchase')} onClose={onClose}><div className="account-purchase">{body}{error && <p className="account-error" role="alert">{error}</p>}</div></Sheet>;
}



