import {OfferButton,subscriptionOffers} from './components/OfferButton';
import {Icon} from './components/Icons';
import {OpenArrow} from './components/ArrowButton';
import {AccountRow as Row} from './components/AccountRow';
import {useServerQuery} from './lib/queries';
import type {PurchaseRequest} from './lib/purchaseAttempt';
import {PurchaseFlowSheet} from './components/PurchaseFlowSheet';
import type {PurchaseServices} from './components/PurchaseContent';
import {setActivity} from './lib/activity';
import {auth} from './lib/auth';
import type {AuthMethod} from './lib/authIntent';
import {useCopy,useLocalization} from './lib/localization';
import {TelegramLink} from './Community';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Gateway } from './lib/gateway';
import type { Profile } from './lib/types';
import {config,safeExternalHttpsUrl} from './lib/config';
import { Sheet } from './components/Sheet';
import './account.css';

type Language = string;
type Notify = (message: string) => void;


type ProfileSection = 'name'|'subscription'|'credits'|'benefits'|'telegram'|'language'|'support';


function message(_error: unknown, fallback: string) { return fallback; }

export function ProfileView({ gateway, profile, identity, methods, onProfile, notify, onAuthMethods, language, onLinked,onLogout,purchaseServices }: {
  gateway: Gateway;
  profile: Profile;
  identity: string | null;
  methods: Record<AuthMethod,boolean>;
  onProfile: (profile: Profile) => void;
  purchaseServices: PurchaseServices;
  notify: Notify;
  onAuthMethods: (method:AuthMethod) => void;
  language: Language;
  onLinked:()=>void;
  onLogout:()=>void;
}) {
  const t=useCopy();const {languages}=useLocalization();
  const [section, setSection] = useState<ProfileSection|null>(null);
  const [purchaseRequest,setPurchaseRequest]=useState<PurchaseRequest|null>(null);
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
  const closePopup=()=>{popupGeneration.current++;setFeedback(null);setPurchaseRequest(null);setSection(null);};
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
  const telegram = safeExternalHttpsUrl(config.supportTelegram);
  const faq = safeExternalHttpsUrl(config.faqUrl);
  const email = config.supportEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(config.supportEmail) ? config.supportEmail : null;

  const titles: Record<ProfileSection,string> = {
    name:t('О тебе','About you'),
    subscription:t('Подписка','Subscription'),
    credits:t('Пополнить баланс','Top up balance'),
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
        {catalog?.credit_topup&&rights?.credit_eligible&&rights.credit_balance!==undefined&&<Row title={t('Баланс кредитов','Credit balance')} subtitle={new Intl.NumberFormat(language).format(rights.credit_balance)} disabled={!Object.keys(catalog.credit_topup.quotes).length} opensDialog onClick={()=>{setPurchaseRequest({sku:catalog.credit_topup!.sku});setSection('credits');}}/>}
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
    {section==='credits'&&purchaseRequest?<PurchaseFlowSheet {...purchaseServices} gateway={gateway} request={purchaseRequest} onClose={closePopup}/>:section==='subscription'?<PurchaseFlowSheet variant="profile" title={titles.subscription} gateway={gateway}
      {...purchaseServices} request={purchaseRequest} onBack={()=>setPurchaseRequest(null)} onClose={closePopup}
      offers={<>
          {until&&<p className="account-hint">{t('Срок действия: ','Valid until: ')}{until}</p>}
          {currentPlan?.description&&<p>{currentPlan.description}</p>}
          {error&&<p className="account-error" role="alert">{error}</p>}
          {!catalog&&!error&&<p className="account-hint" role="status">{t('Загружаем предложения…','Loading offers…')}</p>}
          {!!plans.length&&<div className="popup-offer-list">{plans.map(item=><OfferButton key={item.sku} product={item} variant="popup" disabled={Boolean(item.requires_chat)}
            actionLabel={item.subscription_action==='upgrade'?t('Улучшить подписку','Upgrade subscription'):item.subscription_action==='renew'?t('Продлить подписку','Renew subscription'):undefined}
            onSelect={()=>setPurchaseRequest({sku:item.sku,subscriptionChange:item.subscription_action==='new'?undefined:item.subscription_action})}/>)}</div>}
          {catalog&&!plans.length&&<p className="account-hint">{t('Сейчас нет доступных предложений подписки.','There are no subscription offers available right now.')}</p>}
      </>}/>:section&&<Sheet variant="profile" title={titles[section]} onClose={closePopup}>{requestClose=><>
      {popupContent(requestClose)}
      {feedback&&<p className={feedback.error?'account-error':'account-hint'} role={feedback.error?'alert':'status'}>{feedback.text}</p>}
    </>}</Sheet>}
  </div>;
}
