import {OfferButton,subscriptionOffers} from './components/OfferButton';
import './purchase.css';
import {OfferPrice} from './components/OfferPrice';
import {CopyIcon} from './components/Icons';
import {useServerQuery,queryClient,serverKey,ServerContext} from './lib/queries';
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
import type { Catalog, Chat, Entitlements, Product, Profile, Purchase } from './lib/types';
import { config } from './lib/config';
import { Sheet } from './components/Sheet';
import './account.css';

type Language = string;
export type PurchaseRequest = { sku: string; chatCode?: string; mediaId?: string; subscriptionChange?: 'upgrade'|'renew';animateMediaId?:string;videoId?:string };
type Notify = (message: string) => void;


function Row({ title, subtitle, icon, onClick, trailing, expanded }: { title: string; subtitle?: string; icon: Parameters<typeof CopyIcon>[0]['kind']; onClick: () => void; trailing?: string; expanded?:boolean }) {
  return <button type="button" className="account-row" aria-expanded={expanded} onClick={onClick}>
    <CopyIcon kind={icon}/><span className="account-row-copy"><strong>{title}</strong>{subtitle && <small>{subtitle}</small>}</span>
    {trailing && <span className="account-trailing">{trailing}</span>}<span aria-hidden="true">↗</span>
  </button>;
}

function safeUrl(value: string | undefined, protocols: string[] = ['https:']) {
  if (!value) return null;
  try { const url = new URL(value); return protocols.includes(url.protocol) ? url.href : null; } catch { return null; }
}
function message(_error: unknown, fallback: string) { return fallback; }

export function ProfileView({ gateway, profile, onProfile, onPurchase, notify, onLinkGoogle, language, chats, onLinked,onLogout }: {
  gateway: Gateway;
  profile: Profile;
  onProfile: (profile: Profile) => void;
  onPurchase: (sku: string, chatCode?: string, mediaId?: string, subscriptionChange?:'upgrade'|'renew',animateMediaId?:string) => void;
  notify: Notify;
  onLinkGoogle: () => void;
  language: Language;
  chats: Chat[];
  onLinked:()=>void;
  onLogout:()=>void;
}) {
  const en = language === 'en';
  const t=useCopy();const {languages}=useLocalization();
  const [section, setSection] = useState<string | null>(null);
  const [name, setName] = useState(profile.display_name ?? '');
  const [note,setNote]=useState(profile.profile_text??'');
  const [busy, setBusy] = useState(false);
  const catalogQuery=useServerQuery('catalog',signal=>gateway.catalog(undefined,signal),{context:'account'});
  const rightsQuery=useServerQuery('entitlements',signal=>gateway.entitlements(signal),{staleTime:15_000});
  const catalog=catalogQuery.data;const rights=rightsQuery.isError?undefined:rightsQuery.data;
  const error=catalogQuery.isError?t('Не удалось загрузить возможности','Could not load your benefits'):'';
  const [selectedChat, setSelectedChat] = useState(chats[0]?.chat_code ?? '');

  useEffect(() => { setName(profile.display_name ?? '');setNote(profile.profile_text??''); }, [profile.display_name,profile.profile_text]);
  useEffect(() => { if (!selectedChat && chats[0]) setSelectedChat(chats[0].chat_code); }, [chats, selectedChat]);
  useEffect(()=>{setActivity('profile-draft',name!==(profile.display_name??'')||note!==(profile.profile_text??''));return()=>setActivity('profile-draft',false);},[name,note,profile.display_name,profile.profile_text]);

  const toggle = (next: string) => setSection(old => old === next ? null : next);
  const patch = async (data: { display_name?: string; language?: Language; profile_text?:string }) => {
    if (busy) return;
    setBusy(true);
    try { onProfile(await gateway.updateProfile(data)); notify(t('Сохранено', 'Saved')); setSection(null); }
    catch (error) { notify(message(error, t('Не удалось сохранить', 'Could not save'))); }
    finally { setBusy(false); }
  };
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
  const plans=subscriptionOffers(catalog?.products??[],rights,true);
  const currentPlan = catalog?.products.find(item => item.sku === profile.subscription_sku);
  const until = profile.subscription_until && !Number.isNaN(Date.parse(profile.subscription_until))
    ? new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(new Date(profile.subscription_until)) : null;
  const telegram = safeUrl(config.supportTelegram);
  const faq = safeUrl(config.faqUrl);
  const email = config.supportEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(config.supportEmail) ? config.supportEmail : null;

  return <div className="account-page">
    <header className="section-heading"><h1>{t('Профиль','Profile')}</h1></header>
    <div className="account-groups">
    <div className="account-card">
      <Row title={profile.display_name || t('Как тебя зовут?', 'What should we call you?')} subtitle={t('Имя и заметка', 'Name and note')} icon="person" expanded={section==='name'} onClick={() => toggle('name')}/>
      {section === 'name' && <form className="account-expand" onSubmit={event => { event.preventDefault(); if (name.trim()) void patch({ display_name: name.trim(),profile_text:note }); }}>
        <label>{t('Твоё имя', 'Your name')}<input autoFocus value={name} onChange={event => setName(event.target.value)} maxLength={120} autoComplete="nickname" required/></label>
        <label>{t('Чего ты хочешь?', 'What are you looking for?')}<textarea value={note} onChange={event=>setNote(event.target.value)} maxLength={2000}/></label>
        <button className="account-primary" disabled={busy || !name.trim()}>{busy ? t('Сохраняем…', 'Saving…') : t('Сохранить', 'Save')}</button>
      </form>}
      <Row title={t('Подписка', 'Subscription')} subtitle={[currentPlan?.title ?? (profile.subscription_sku ? t('Подписка','Subscription') : t('Без подписки', 'No subscription')),rights?.subscription_active?t('Активна','Active'):rights&&profile.subscription_sku?t('Истекла','Expired'):null,until].filter(Boolean).join(' · ')} icon="spark" expanded={section==='subscription'} onClick={() => toggle('subscription')}/>
      {section === 'subscription' && <section className="account-expand" aria-label={t('Подписка', 'Subscription')}>
        {until && <p className="account-hint">{t('Срок действия: ', 'Valid until: ')}{until}</p>}
        {currentPlan?.description && <p>{currentPlan.description}</p>}
        {error && <p className="account-error" role="alert">{error}</p>}
        {!catalog && !error && <p className="account-hint" role="status">{t('Загружаем предложения…', 'Loading offers…')}</p>}
        {plans.map(item=><OfferButton key={item.sku} product={item} disabled={Boolean(item.requires_chat)}
          actionLabel={item.upgrade?t('Улучшить подписку','Upgrade subscription'):rights?.subscription_active&&item.sku===rights.subscription_sku?t('Продлить подписку','Renew subscription'):undefined}
          onSelect={()=>onPurchase(item.sku,undefined,undefined,item.upgrade?'upgrade':undefined)}/>)}
        {catalog && !plans.length && <p className="account-hint">{t('Сейчас нет доступных предложений подписки.', 'There are no subscription offers available right now.')}</p>}
      </section>}
      {balances.length > 0 && <>
        <Row title={t('Мои возможности', 'My benefits')} subtitle={balances.map(([key, count]) => `${balanceNames[key] ?? t('Дополнительная возможность','Additional benefit')}: ${count}`).join(' · ')} icon="gift" expanded={section==='benefits'} onClick={() => toggle('benefits')}/>
        {section === 'benefits' && <div className="account-expand account-balances">{balances.map(([key, count]) => <div key={key}><span>{balanceNames[key] ?? t('Дополнительная возможность','Additional benefit')}</span><strong>{count}</strong></div>)}</div>}
      </>}
    </div>
    <div className="account-card account-connections">
      <Row title={t('Связать с Telegram', 'Link Telegram')} subtitle={t('История, подписка и воспоминания', 'History, subscription and memories')} icon="link" expanded={section==='telegram'} onClick={() => toggle('telegram')}/>
      {section === 'telegram' && <div className="account-expand"><TelegramLink gateway={gateway} onLinked={onLinked}/></div>}
      <Row title={t('Вход через Google', 'Google sign-in')} subtitle={t('Сохрани доступ к своему профилю', 'Keep access to your profile')} icon="person" onClick={onLinkGoogle}/>
    </div>
    <div className="account-section-label">{t('Настройки', 'Settings')}</div>
    <div className="account-card">
      <Row title={t('Язык', 'Language')} trailing={languages.find(l=>l.locale===language)?.display_name??language} icon="globe" onClick={() => toggle('language')}/>
      <Row title={t('Поддержка', 'Support')} icon="help" onClick={() => toggle('support')}/>
    </div>
    <div className="account-support"><a href="/terms">{t("Условия сервиса","Terms of service")}</a><a href="/privacy">{t("Конфиденциальность","Privacy policy")}</a><button onClick={onLogout}>{t("Выйти","Sign out")}</button></div>
    </div>
    {section === 'language' && <Sheet title={t('Язык', 'Language')} onClose={() => setSection(null)}>
      <div className="account-language" role="group" aria-label={t('Язык интерфейса', 'Interface language')}>
        {languages.map(({locale:value,display_name}) => <button type="button" key={value} className={language === value ? 'selected' : ''} disabled={busy} onClick={() => void patch({ language: value })}><span>{display_name}</span><span aria-hidden="true">{language === value ? '✓' : '○'}</span></button>)}
      </div>
    </Sheet>}
    {section === 'support' && <Sheet title={t('Мы рядом', 'We’re here')} onClose={() => setSection(null)}>
      <p className="account-hint">{t('Если что-то пошло не так, напиши нам.', 'If something went wrong, get in touch.')}</p>
      <div className="account-support">
        {telegram && <div><a href={telegram} target="_blank" rel="noopener noreferrer"><span>Telegram</span><span>↗</span></a><button type="button" aria-label={t('Скопировать ссылку','Copy link')} onClick={()=>void navigator.clipboard.writeText(telegram).then(()=>notify(t('Адрес скопирован','Address copied'))).catch(()=>notify(t('Не удалось скопировать адрес','Could not copy the address')))}>⧉</button></div>}
        {email && <div><a href={`mailto:${email}`}>{email}</a><button type="button" aria-label={t('Скопировать email', 'Copy email')} onClick={() => void navigator.clipboard.writeText(email).then(() => notify(t('Адрес скопирован', 'Address copied'))).catch(() => notify(t('Не удалось скопировать адрес', 'Could not copy the address')))}>⧉</button></div>}
        {faq && <a href={faq} target="_blank" rel="noopener noreferrer"><span>{t('FAQ','FAQ')}</span><span>↗</span></a>}
        {!telegram && !email && !faq && <p className="account-hint">{t('Контакты поддержки ещё не добавлены.', 'Support contact details have not been added yet.')}</p>}
      </div>
    </Sheet>}
  </div>;
}

type SavedAttempt = { clientMessageId: string; provider: string; purchaseId?: string; finished?: boolean; operationId?: string; pendingFeature?: boolean;submittedSku?:string;animateMediaId?:string;videoId?:string;chatCode?:string };
function readAttempt(key: string): SavedAttempt | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<SavedAttempt>;
    return typeof value.clientMessageId === 'string' && typeof value.provider === 'string' ? value as SavedAttempt : null;
  } catch { return null; }
}
function writeAttempt(key: string, value: SavedAttempt) { localStorage.setItem(key, JSON.stringify(value)); }

export function PurchaseSheet(props: {
  gateway: Gateway;
  request: PurchaseRequest | null;
  onClose: () => void;
  notify: Notify;
  onComplete: () => void;
  language?: Language;
}) {
  if (!props.request) return null;
  return <PurchaseContent key={`${props.request.chatCode}:${props.request.sku}:${props.request.mediaId ?? ''}:${props.request.subscriptionChange??'renew'}:${props.request.videoId??''}`} {...props} request={props.request}/>;
}

function PurchaseContent({ gateway, request, onClose, notify, onComplete, language = 'ru' }: {
  gateway: Gateway; request: PurchaseRequest; onClose: () => void; notify: Notify; onComplete: () => void; language?: Language;
}) {
  const scope=useContext(ServerContext);
  const en = language === 'en';
  const t=useCopy('commerce');
  const [product, setProduct] = useState<Product | null>(null);
  const [provider, setProvider] = useState('');
  const [storageKey, setStorageKey] = useState('');
  const [attempt, setAttempt] = useState<SavedAttempt | null>(null);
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
  const announced = useRef(false);
  const submitting = useRef(false);
  const callbacks = useRef({ notify, onComplete });
  const withPurchaseLock=async(task:()=>Promise<void>)=>{if(navigator.locks)return navigator.locks.request('mp-commerce:'+storageKey,task);reportError('commerce','capability',{code:'web_locks_unavailable'});await new Promise(r=>setTimeout(r,0));return task();};
  const readPurchase=(id:string)=>queryClient.fetchQuery({queryKey:serverKey(scope.owner,'','receipt',id),queryFn:()=>gateway.purchase(id),staleTime:3000});
  callbacks.current = { notify, onComplete };

  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const catalog=await queryClient.fetchQuery({queryKey:serverKey(scope.owner,language,'catalog',request.chatCode??'account'),queryFn:({signal})=>gateway.catalog(request.chatCode,signal),staleTime:0});const me={user_id:scope.owner};
        if (!live) return;
        const item = catalog.products.find(item => item.sku === request.sku);
        if (!item || (item.requires_chat&&!request.chatCode)) throw new Error(t('Это предложение сейчас недоступно.', 'This offer is currently unavailable.'));
        setProduct(item);
        const key = `mp:purchase:${encodeURIComponent(config.apiBaseUrl)}:${me.user_id}:${request.chatCode??'account'}:${request.sku}:${request.mediaId ?? ''}:${request.subscriptionChange??'renew'}`;
        let attemptKey=item.feature_key==='video_pass'&&item.scene_session_id
          ? `${key}:${item.scene_session_id}:${item.purchase_variant??'standard'}` : key;
        if(request.videoId&&request.mediaId)attemptKey+=':'+request.videoId;
        if(item.feature_key==='fast_scene_skip'&&item.scene_session_id)attemptKey+=':'+item.scene_session_id;
        // Finish an outstanding pre-v2.6 attempt before starting a new payment.
        const prior=attemptKey!==key&&!readAttempt(attemptKey)?readAttempt(key):null;
        if(prior&&!prior.finished){
          const previous=prior.purchaseId?await readPurchase(prior.purchaseId):null;
          if(!previous||!['fulfilled','failed','expired'].includes(previous.status))attemptKey=key;
        }
        setStorageKey(attemptKey);
        const saved = readAttempt(attemptKey);
        setAttempt(saved);
        setProvider(saved?.provider ?? item.providers[0] ?? '');
        if (saved?.purchaseId) {
          const existing = await readPurchase(saved.purchaseId);
          const canRenew=existing.status==='fulfilled' && await offeredAgain(item);
          if (live) { setRenewableReceipt(canRenew); setPurchase(existing); }
        } else if (saved?.finished && live) {
          const canRenew=await offeredAgain(item);
          if(live){setRenewableReceipt(canRenew);setFinished(true);}
        }
        else if (saved?.pendingFeature && live) setFreeOperationPending(true);
      } catch (error) { if (live) setError(message(error, t('Не удалось загрузить предложение.', 'Could not load this offer.'))); }
      finally { if (live) setLoading(false); }
    };
    void load();
    return () => { live = false; };
  }, [gateway, request.chatCode, request.sku, request.mediaId,request.subscriptionChange]);

  useEffect(() => {
    if (!purchase) return;
    if(purchase.review_required)return;
    if (purchase.status === 'fulfilled') {
      setFinished(true);
      // Do not write from the polling effect: another tab may already have started a new,
      // explicit purchase. The persisted receipt is enough to restore terminal status.
      if (!announced.current) { announced.current = true; callbacks.current.notify(t('Покупка выполнена', 'Purchase completed')); callbacks.current.onComplete(); }
      return;
    }
    if (purchase.status === 'failed' || purchase.status === 'expired') return;
    let live=true;const stop=startPolling(async()=>{const updated=await readPurchase(purchase.purchase_id);if(live){setPurchase(updated);setError('');}return true;},error=>{if(live)setError(message(error,t('Не удалось обновить статус. Проверяем ещё раз…','Could not update the status. Checking again…')));});return()=>{live=false;stop();};
  }, [gateway, purchase?.purchase_id, purchase?.status, purchase?.review_required, storageKey, attempt?.clientMessageId]);

  useEffect(()=>{
    if(!freeOperationPending||!attempt?.operationId||!request.chatCode)return;
    let live=true,cursor:string|undefined;const chat=request.chatCode,id=attempt.operationId;
    const stop=startPolling(async()=>{
      if(cursor===undefined)cursor=(await gateway.messages(chat,{limit:1})).event_cursor??'0';
      let page;
      try{page=await gateway.events(chat,{after:cursor,operation_ids:id});}
      catch(e){if(e instanceof ApiError&&e.code==='event_cursor_gap'){cursor=undefined;return true;}throw e;}
      if(!live)return false;cursor=page.cursor;
      const operation=page.operations?.find(op=>op.operation_id===id);
      if(!operation||!['completed','failed','stale'].includes(operation.status))return true;
      setFreeOperationPending(false);
      if(operation.status==='completed'){
        const saved={...attempt,pendingFeature:false,finished:true};
        if(readAttempt(storageKey)?.clientMessageId===attempt.clientMessageId)writeAttempt(storageKey,saved);
        setAttempt(saved);setFinished(true);callbacks.current.onComplete();
      }else{
        if(readAttempt(storageKey)?.clientMessageId===attempt.clientMessageId)localStorage.removeItem(storageKey);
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
    try {
      await withPurchaseLock(async () => {
        // A second tab can have submitted since this sheet was opened. Re-read while
        // holding the shared lock; never generate another ID for a live attempt.
        let current = readAttempt(storageKey);
        if (current) { setAttempt(current); setProvider(current.provider); }
        if (current?.purchaseId) { setPurchase(await readPurchase(current.purchaseId)); return; }
        if (current?.finished) { setFinished(true); return; }
        if (current?.pendingFeature) { setFreeOperationPending(true); return; }
        if (!current) {
          current = { clientMessageId: crypto.randomUUID(), provider:free?'':provider,...(request.videoId?{videoId:request.videoId}:{}), ...(request.animateMediaId?{animateMediaId:request.animateMediaId,chatCode:request.chatCode}:{}) };
          writeAttempt(storageKey, current);
          setAttempt(current);
        }
        if(current.provider&&!current.submittedSku){current={...current,submittedSku:request.sku};writeAttempt(storageKey,current);setAttempt(current);}
        const result = await gateway.createPurchase({
          client_message_id: current.clientMessageId,
          ...(request.chatCode?{chat_code:request.chatCode}:{}),
          sku: request.sku,
          ...(current.provider?{provider:current.provider}:{}),
          ...(request.subscriptionChange?{subscription_change:request.subscriptionChange}:{}),
          ...(request.mediaId ? { media_id: request.mediaId,...(current.videoId?{video_id:current.videoId}:{}) } : {}),
        });
        if ('purchase_id' in result) {
          const saved = { ...current, purchaseId: result.purchase_id };
          setAttempt(saved); setPurchase(result);
          writeAttempt(storageKey, saved);
        } else if ('unlocked' in result && result.unlocked) {
          const saved = { ...current, finished: true };
          writeAttempt(storageKey, saved); setAttempt(saved);
          setFinished(true); callbacks.current.onComplete(); callbacks.current.notify(t('Фотография открыта', 'Photo unlocked'));
        } else if ('available' in result) {
          if (result.fulfilled) {
            const saved = { ...current, finished: true };
            writeAttempt(storageKey, saved); setAttempt(saved);
            setFinished(true); callbacks.current.onComplete(); callbacks.current.notify(t('Действие выполнено', 'Action completed'));
            if (!current.provider&&sceneProduct(product))void offeredAgain(product).then(setRenewableReceipt).catch(()=>{});
          } else {
            const saved = { ...current, pendingFeature: true, operationId: result.operation_id };
            writeAttempt(storageKey, saved); setAttempt(saved); setFreeOperationPending(true);
            callbacks.current.onComplete();
          }
        }
      });
    } catch (error) {
      if(error instanceof ApiError&&error.status===402){const stored=readAttempt(storageKey);if(stored&&!stored.provider&&!stored.purchaseId&&!stored.finished&&!stored.pendingFeature){localStorage.removeItem(storageKey);setAttempt(null);setProduct(current=>current?{...current,free_available:false}:current);setError(t('Бесплатного бонуса нет. Выбери способ оплаты.','No free benefit is available. Choose a payment method.'));return;}}
      setError(message(error, t('Не удалось завершить запрос. Повторная попытка использует ту же операцию.', 'The request could not be completed. A retry uses the same operation.')));
    } finally { submitting.current = false; setBusy(false); }
  };

  const shownPrice=purchase?.price??(request.subscriptionChange==='upgrade'?product?.upgrade?.price:product?.price);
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
      await withPurchaseLock(async () => {
        const latest = readAttempt(storageKey);
        if (latest && latest.clientMessageId !== attempt?.clientMessageId) {
          setAttempt(latest);
          if (latest.purchaseId) setPurchase(await readPurchase(latest.purchaseId));
          throw new Error(t('В другой вкладке уже есть новый запрос. Закрой и открой это окно, чтобы обновить статус.', 'Another tab already has a new request. Close and reopen this window to refresh its status.'));
        }
        if (latest?.pendingFeature) throw new Error(t('Действие ещё выполняется.', 'The action is still in progress.'));
        if (latest?.purchaseId) {
          const existing = await readPurchase(latest.purchaseId);
          if (existing.review_required || !['fulfilled', 'failed', 'expired'].includes(existing.status)) {
            setPurchase(existing);
            throw new Error(t('Текущая покупка ещё выполняется.', 'The current purchase is still in progress.'));
          }
        } else if (latest && !latest.finished) throw new Error(t('Сначала нужно проверить предыдущий запрос.', 'Check the previous request first.'));
        if(sceneProduct(product) && finished && (!product || !await offeredAgain(product))) {
          setRenewableReceipt(false);throw new Error(t('Это предложение сейчас недоступно.', 'This offer is currently unavailable.'));
        }
        localStorage.removeItem(storageKey);
        setRenewableReceipt(false);setProvider(product?.providers[0]??'');setAttempt(null); setPurchase(null); setFinished(false); setFreeOperationPending(false); setError('');
        announced.current = false;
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
      {!freeOffer&&product.providers.length===1&&<div className="purchase-method"><span>{t('Способ оплаты','Payment method')}</span><strong>{providerLabel(product.providers[0])}</strong></div>}
      {!freeOffer&&product.providers.length>1&&<label className="account-provider">{t('Способ оплаты','Payment method')}
        <select value={provider} disabled={!!attempt||busy} onChange={event=>setProvider(event.target.value)}>
          {product.providers.map(value=><option key={value} value={value}>{providerLabel(value)}</option>)}
        </select></label>}
      {!freeOffer&&!attempt&&(!product.providers.length||!shownPrice)&&<p className="account-hint">{t('Для этого предложения пока нет доступного способа оплаты.', 'There is no available payment method for this offer yet.')}</p>}
      {attempt && <p className="account-hint">{t('Незавершённый запрос сохранён. Повторная проверка не создаёт вторую покупку.', 'Your unfinished request is saved. Checking again does not create a second purchase.')}</p>}
      {!freeOffer&&(attempt||(provider&&shownPrice))&&<button type="button" className="account-primary" disabled={busy} onClick={() => void submit()}>{busy ? t('Подождём…', 'One moment…') : attempt ? t('Повторить проверку', 'Check again') : t('Подтвердить покупку', 'Confirm purchase')}</button>}
    </>}
  </>;
  return <Sheet title={product?.title ?? t('Покупка', 'Purchase')} onClose={onClose}><div className="account-purchase">{body}{error && <p className="account-error" role="alert">{error}</p>}</div></Sheet>;
}



