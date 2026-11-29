import {OfferButton,subscriptionOffers} from './components/OfferButton';
import './purchase.css';
import {OfferPrice} from './components/OfferPrice';
import {Icon} from './components/Icons';
import {OpenArrow} from './components/ArrowButton';
import {useServerQuery,queryClient,serverKey,ServerContext,readPurchaseReceipt} from './lib/queries';
import {currentAttempt, readAttempt, sameAttempt, settleAttempt, updateAttempt, withPurchaseLock, type PurchaseAttempt} from './lib/purchaseAttempt';
import {setActivity} from './lib/activity';
import {reportError} from './lib/diagnostics';
import {startPolling} from './lib/polling';
import {useContext} from 'react';
import {useCopy,useLocalization} from './lib/localization';
import {TelegramLink} from './Community';
import {ApiError} from './lib/gateway';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Gateway } from './lib/gateway';
import type { Catalog, Entitlements, Product, Profile, Purchase } from './lib/types';
import { config } from './lib/config';
import { Sheet } from './components/Sheet';
import './account.css';

type Language = string;
export type PurchaseRequest = { sku: string; chatCode?: string; mediaId?: string; subscriptionChange?: 'upgrade'|'renew';animateMediaId?:string;videoId?:string };
type Notify = (message: string) => void;


type ProfileSection = 'name'|'subscription'|'benefits'|'telegram'|'language'|'support';

function Row({title,subtitle,onClick,opensDialog}:{title:string;subtitle?:string;onClick:()=>void;opensDialog?:boolean}){
  return <button type="button" className="account-row" aria-haspopup={opensDialog?'dialog':undefined} onClick={onClick}>
    <span className="account-row-copy"><strong>{title}</strong>{subtitle&&<small>{subtitle}</small>}</span>
    <OpenArrow className="profile-open-arrow"/>
  </button>;
}

function safeUrl(value: string | undefined, protocols: string[] = ['https:']) {
  if (!value) return null;
  try { const url = new URL(value); return protocols.includes(url.protocol) && !url.username && !url.password ? url.href : null; } catch { return null; }
}
function message(_error: unknown, fallback: string) { return fallback; }

export function ProfileView({ gateway, profile, onProfile, onPurchase, notify, onLinkGoogle, language, onLinked,onLogout }: {
  gateway: Gateway;
  profile: Profile;
  onProfile: (profile: Profile) => void;
  onPurchase: (sku: string, chatCode?: string, mediaId?: string, subscriptionChange?:'upgrade'|'renew',animateMediaId?:string) => void;
  notify: Notify;
  onLinkGoogle: () => void;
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
        return <TelegramLink gateway={gateway} onLinked={onLinked}/>;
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
        <Row title={titles.telegram} subtitle={t('История, подписка и воспоминания','History, subscription and memories')} opensDialog onClick={()=>setSection('telegram')}/>
        <Row title={t('Вход через Google','Google sign-in')} subtitle={t('Сохрани доступ к своему профилю','Keep access to your profile')} onClick={onLinkGoogle}/>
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
  isCurrent: () => boolean;
  onClose: () => void;
  notify: Notify;
  onComplete: () => void;
  language?: Language;
}) {
  if (!props.request) return null;
  return <PurchaseContent key={`${props.request.chatCode}:${props.request.sku}:${props.request.mediaId ?? ''}:${props.request.subscriptionChange??'renew'}:${props.request.videoId??''}`} {...props} request={props.request}/>;
}

function PurchaseContent({ gateway, request, isCurrent, onClose, notify, onComplete, language = 'ru' }: {
  gateway: Gateway; request: PurchaseRequest; isCurrent: () => boolean; onClose: () => void; notify: Notify; onComplete: () => void; language?: Language;
}) {
  const scope=useContext(ServerContext);
  const t=useCopy('commerce');
  const [product, setProduct] = useState<Product | null>(null);
  const [provider, setProvider] = useState('');
  const [storageKey, setStorageKey] = useState('');
  const [attempt, setAttempt] = useState<PurchaseAttempt | null>(null);
  const [purchase, setPurchase] = useState<Purchase | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [finished, setFinished] = useState(false);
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
        const key = `mp:purchase:${encodeURIComponent(config.apiBaseUrl)}:${scope.owner}:${request.chatCode??'account'}:${request.sku}:${request.mediaId ?? ''}:${request.subscriptionChange??'renew'}`;
        let attemptKey=item.feature_key==='video_pass'&&item.scene_session_id
          ? `${key}:${item.scene_session_id}:${item.purchase_variant??'standard'}` : key;
        if(request.videoId&&request.mediaId)attemptKey+=':'+request.videoId;
        if(item.feature_key==='fast_scene_skip'&&item.scene_session_id)attemptKey+=':'+item.scene_session_id;
        // Finish an outstanding pre-v2.6 attempt before starting a new payment.
        const prior=attemptKey!==key&&!readAttempt(localStorage, attemptKey)?readAttempt(localStorage, key):null;
        if(prior&&!prior.finished){
          const previous=prior.purchaseId?await readPurchase(prior.purchaseId):null;
          if(!live||!isCurrent())return;
          if(!previous||!['fulfilled','failed','expired'].includes(previous.status))attemptKey=key;
        }
        setStorageKey(attemptKey);
        const saved = readAttempt(localStorage, attemptKey);
        setAttempt(saved);
        setProvider(saved?.provider ?? item.providers[0] ?? '');
        if (saved?.purchaseId) {
          const existing = await readPurchase(saved.purchaseId);
          if(!live||!currentAttempt(localStorage,attemptKey,saved,isCurrent))return;
          const canRenew=existing.status==='fulfilled' && await offeredAgain(item);
          if (live && currentAttempt(localStorage,attemptKey,saved,isCurrent)) { setRenewableReceipt(canRenew); setPurchase(existing); }
        } else if (saved?.finished && live) {
          const canRenew=await offeredAgain(item);
          if(live&&currentAttempt(localStorage,attemptKey,saved,isCurrent)){setRenewableReceipt(canRenew);setFinished(true);}
        }
        else if (saved?.pendingFeature && live) setFreeOperationPending(true);
      } catch (error) { if (live && isCurrent()) setError(message(error, t('Не удалось загрузить предложение.', 'Could not load this offer.'))); }
      finally { if (live && isCurrent()) setLoading(false); }
    };
    void load();
    return () => { live = false; };
  }, [gateway, request.chatCode, request.sku, request.mediaId,request.subscriptionChange]);

  useEffect(() => {
    if (!purchase || !attempt || !currentAttempt(localStorage,storageKey,attempt,isCurrent)) return;
    if(purchase.review_required)return;
    if (purchase.status === 'fulfilled') {
      setFinished(true);
      let live=true;
      const active=()=>live && isCurrent();
      void settleAttempt(localStorage,storageKey,attempt,active,()=>{
        callbacks.current.notify(t('Покупка выполнена','Purchase completed'));callbacks.current.onComplete();
      }).catch(e=>reportError('commerce','receipt',e));
      return ()=>{live=false;};
    }
    if (purchase.status === 'failed' || purchase.status === 'expired') return;
    let live=true;const active=()=>live&&!!currentAttempt(localStorage,storageKey,attempt,isCurrent);
    const stop=startPolling(async()=>{if(!active())return false;const updated=await readPurchase(purchase.purchase_id);if(active()){setPurchase(updated);setError('');}return true;},error=>{if(live)setError(message(error,t('Не удалось обновить статус. Проверяем ещё раз…','Could not update the status. Checking again…')));});return()=>{live=false;stop();};
  }, [gateway, purchase?.purchase_id, purchase?.status, purchase?.review_required, storageKey, attempt?.clientMessageId]);

  useEffect(()=>{
    if(!freeOperationPending||!attempt?.operationId||!request.chatCode)return;
    let live=true,cursor:string|undefined;const active=()=>live&&!!currentAttempt(localStorage,storageKey,attempt,isCurrent);const chat=request.chatCode,id=attempt.operationId;
    const stop=startPolling(async()=>{
      if(!active())return false;
      if(cursor===undefined)cursor=(await gateway.messages(chat,{limit:1})).event_cursor??'0';
      if(!active())return false;
      let page;
      try{page=await gateway.events(chat,{after:cursor,operation_ids:id});}
      catch(e){if(e instanceof ApiError&&e.code==='event_cursor_gap'){cursor=undefined;return true;}throw e;}
      if(!active())return false;cursor=page.cursor;
      const operation=page.operations?.find(op=>op.operation_id===id);
      if(!operation||!['completed','failed','stale'].includes(operation.status))return true;
      setFreeOperationPending(false);
      if(operation.status==='completed'){
        const saved=updateAttempt(localStorage,storageKey,attempt,{pendingFeature:false,finished:true},active);
        if(!saved)return false;
        setAttempt(saved);setFinished(true);callbacks.current.onComplete();
      }else{
        updateAttempt(localStorage,storageKey,attempt,null,active);
        setAttempt(null);setError(t('Не удалось использовать бонус.','Could not use this benefit.'));
      }
      return false;
    },e=>{if(live)reportError('commerce','free_operation',e);});
    return()=>{live=false;stop();};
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
          const existing=await readPurchase(current.purchaseId);
          if(currentAttempt(localStorage,storageKey,current,isCurrent))setPurchase(existing);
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
          setAttempt(saved); setPurchase(result);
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
      setError(message(error, t('Не удалось завершить запрос. Повторная попытка использует ту же операцию.', 'The request could not be completed. A retry uses the same operation.')));
    } finally { submitting.current = false; setBusy(false); }
  };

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
            const existing=await readPurchase(latest.purchaseId);
            if(!currentAttempt(localStorage,storageKey,latest,isCurrent))return;
            setPurchase(existing);
          }
          throw new Error(t('В другой вкладке уже есть новый запрос. Закрой и открой это окно, чтобы обновить статус.', 'Another tab already has a new request. Close and reopen this window to refresh its status.'));
        }
        if (latest?.pendingFeature) throw new Error(t('Действие ещё выполняется.', 'The action is still in progress.'));
        if (latest?.purchaseId) {
          const existing = await readPurchase(latest.purchaseId);
          if(!currentAttempt(localStorage,storageKey,latest,isCurrent))return;
          if (existing.review_required || !['fulfilled', 'failed', 'expired'].includes(existing.status)) {
            setPurchase(existing);
            throw new Error(t('Текущая покупка ещё выполняется.', 'The current purchase is still in progress.'));
          }
        } else if (latest && !latest.finished) throw new Error(t('Сначала нужно проверить предыдущий запрос.', 'Check the previous request first.'));
        if(sceneProduct(product) && finished && (!product || !await offeredAgain(product))) {
          setRenewableReceipt(false);throw new Error(t('Это предложение сейчас недоступно.', 'This offer is currently unavailable.'));
        }
        if(!isCurrent()||!sameAttempt(readAttempt(localStorage,storageKey),latest))return;
        updateAttempt(localStorage,storageKey,latest,null,isCurrent);
        setRenewableReceipt(false);setProvider(product?.providers[0]??'');setAttempt(null); setPurchase(null); setFinished(false); setFreeOperationPending(false); setError('');
      });
    } catch (error) { setError(message(error, t('Не удалось подготовить новую покупку.', 'Could not prepare a new purchase.'))); }
    finally { submitting.current = false; setBusy(false); }
  };
  let body: ReactNode;
  if (loading) body = <p role="status" className="account-hint">{t('Загружаем условия…', 'Loading the offer…')}</p>;
  else if (finished) body = <div className="account-purchase-result"><span aria-hidden="true">✓</span><h3>{t('Всё готово', 'You’re all set')}</h3><p>{t('Возможности обновлены.', 'Your benefits have been updated.')}</p><button type="button" className="account-primary" onClick={onClose}>{t('Продолжить', 'Continue')}</button>{product?.kind !== 'photo' && product?.feature_key!=='video_unlock' && !request.animateMediaId && !request.mediaId && (!sceneProduct(product)||renewableReceipt) && <button type="button" disabled={busy} className="account-secondary" onClick={() => void startNewAttempt()}>{t('Новая покупка', 'New purchase')}</button>}</div>;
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



