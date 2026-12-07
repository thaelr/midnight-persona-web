import {useEffect,useId,useRef,useState} from 'react';
import {motion,useReducedMotion} from 'motion/react';
import {useCopy,useLocalization} from '../lib/localization';
import {reducedTransition,shortTransition} from '../lib/motion';
import type {AuthMethod} from '../lib/authIntent';
import type {useAuthContinuity} from '../lib/useAuthContinuity';
import type {TurnLimitDetails} from '../lib/runtimeContract';
import type {WebProfile} from '../lib/types';
import {Icon} from './Icons';
import {Sheet} from './Sheet';
import googleLogo from '../assets/google-g.png';
import './auth-flow.css';

type Flow=ReturnType<typeof useAuthContinuity>;
type Props={
 flow:Flow;
 profile:WebProfile|null;
 methods:Record<AuthMethod,boolean>;
 quota?:TurnLimitDetails;
 bootstrapFailed:boolean;
 retryBootstrap:()=>void;
 purchase?:{reward?:number};
};

export function useAuthErrorText(error:Flow['error']){
 const t=useCopy();
 switch(error){
  case 'emailTaken':return t('Этот Email уже используется.','This email address is already in use.');
  case 'sameEmail':return t('Введи адрес, отличный от текущего.','Enter an address different from your current email.');
  case 'rate':return t('Слишком много попыток. Попробуй позже.','Too many attempts. Try again later.');
  case 'code':return t('Код неверен или истёк. Проверь код или запроси новый.','This code is invalid or expired. Check it or request another.');
  case 'conflict':return t('Не удалось подтвердить этот способ входа для текущего аккаунта.','This sign-in method could not be confirmed for the current account.');
  case 'expired':return t('Срок попытки входа истёк. Начни снова.','This sign-in attempt expired. Start again.');
  case 'unavailable':return t('Этот способ входа сейчас недоступен.','This sign-in method is currently unavailable.');
  case 'retry':return t('Не удалось завершить вход. Попробуй ещё раз.','Could not complete sign-in. Please try again.');
  default:return '';
 }
}

function ConfirmAction({label,busy,disabled,onClick}:{label:string;busy:boolean;disabled?:boolean;onClick?:()=>void}){
 const t=useCopy();
 return <button type={onClick?'button':'submit'} className="account-primary" onClick={onClick}
   disabled={busy||disabled} aria-busy={busy}>
  <span>{busy?t('Загружаем…','Loading…'):label}</span>
 </button>;
}

function EmailForm({flow,step,back,google}:{flow:Flow;step:'email'|'code';back?:()=>void;google:boolean}){
 const t=useCopy(),reduceMotion=useReducedMotion(),fieldId=useId();
 const [address,setAddress]=useState(flow.email),[code,setCode]=useState(''),[badAddress,setBadAddress]=useState(false);
 const input=useRef<HTMLInputElement>(null);
 const recipient=flow.emailRecipient,at=recipient.lastIndexOf('@');
 const changing=Boolean(flow.intent?.manageEmail&&flow.currentEmail);
 const otp=step==='code',busy=flow.busy||flow.intent?.phase==='verify';
 const error=useAuthErrorText(flow.error);
 const fieldError=otp&&flow.error==='code'?error:!otp&&badAddress?t('Введи корректный адрес Email.','Enter a valid email address.'):'';
 const operationError=flow.error==='code'?(otp?'':t('Не удалось завершить вход. Попробуй ещё раз.','Could not complete sign-in. Please try again.')):error;
 useEffect(()=>{setCode('');input.current?.focus({preventScroll:true});},[step,flow.codeVersion]);
 return <motion.form key={step} noValidate className="auth-form modal-stack"
   initial={{opacity:0}} animate={{opacity:1}} transition={reduceMotion?reducedTransition:shortTransition}
   onSubmit={e=>{
    e.preventDefault();if(busy)return;
    if(otp){if(code.trim())flow.verifyEmail(code);return;}
    if(!input.current?.validity.valid){setBadAddress(true);input.current?.focus();return;}
    flow.requestEmail(address);
   }}>
  <p className="modal-copy">{otp?t('Введи код, который мы отправили на','Enter the code sent to'):changing?t('Для изменения адреса подтверди текущую и новую почту','Confirm your current and new email addresses to change your email'):t('Мы отправим одноразовый код на твою почту.','We will send a one-time code to your email address.')}
   {otp&&<bdi className="auth-recipient" dir="ltr">{at<0?recipient:<>{recipient.slice(0,at)}<wbr/><span className="auth-email-domain">{recipient.slice(at)}</span></>}</bdi>}
  </p>
  <div className="modal-fields">
   <div className="modal-field"><label htmlFor={fieldId}>{otp?t('Одноразовый код','One-time code'):changing?t('Новый Email','New email'):t('Email','Email')}</label>
   {otp?<input ref={input} id={fieldId} className="auth-otp" type="text" inputMode="numeric" autoComplete="one-time-code"
     dir="ltr" required value={code} readOnly={busy} aria-invalid={Boolean(fieldError)} aria-describedby={fieldError?fieldId+'-error':undefined}
     onChange={e=>setCode(e.target.value)}/>:
    <input ref={input} id={fieldId} type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false}
      dir="ltr" required value={address} readOnly={busy} aria-invalid={Boolean(fieldError)} aria-describedby={fieldError?fieldId+'-error':undefined}
      onChange={e=>{setAddress(e.target.value);setBadAddress(false);}}/>}
   </div>
   {fieldError&&<p id={fieldId+'-error'} className="account-error" role="alert">{fieldError}</p>}
  </div>
  <ConfirmAction label={otp?(flow.intent?.manageEmail?t('Подтвердить','Confirm'):t('Подтвердить','Confirm code')):t('Получить код','Send code')} busy={busy}
    disabled={otp?!code.trim():!address.trim()||flow.error==='rate'&&flow.resendAt>Date.now()}/>
  {!otp&&google&&<button className="account-primary auth-google" type="button" disabled={busy} onClick={()=>flow.choose('google')}>
    <img src={googleLogo} width="18" alt=""/><span>{t('Продолжить с Google','Continue with Google')}</span>
  </button>}
  {operationError&&<p className="account-error" role="alert">{operationError}</p>}
  {otp?<div className="auth-secondary-actions">
    <button className="account-secondary" disabled={busy||flow.resendAt>Date.now()} type="button" onClick={()=>flow.requestEmail(flow.email,true)}>{changing?t('Запросить новые коды','Request new codes'):t('Отправить код повторно','Resend code')}</button>
    <button className="account-secondary" disabled={busy} type="button" onClick={()=>{setBadAddress(false);flow.changeEmail();}}>{t('Изменить Email','Change email address')}</button>
   </div>:back&&<div className="auth-secondary-actions"><button className="account-secondary" type="button" disabled={busy} onClick={back}>{t('Назад','Back')}</button></div>}
 </motion.form>;
}

function AuthStatus(){
 const t=useCopy();
 return <div className="auth-status modal-supporting" role="status"><span className="loading-mark" aria-hidden="true"/>{t('Проверяем доступ…','Checking access…')}</div>;
}

export function AuthFlow({flow,profile,methods,quota,bootstrapFailed,retryBootstrap,purchase}:Props){
 const t=useCopy(),{language}=useLocalization(),error=useAuthErrorText(flow.error),i=flow.intent;
 if(!i||i.phase==='consent'&&!flow.blocked)return null;
 const phase=i.phase,chat=i.operation==='link'&&i.target==='chat';
 const labels={google:t('Google','Google'),telegram:t('Telegram','Telegram'),email:t('Email','Email')};
 const emailStep=phase==='email'||phase==='code'?phase:phase==='verify'&&i.method==='email'?'code':null;
 let title=chat?t('Продолжить диалог','Continue the conversation'):i.operation==='signin'?t('Войти в аккаунт','Sign in to your account'):t('Способы входа','Sign-in methods');
 let body;
 if(emailStep){
  if(i.manageEmail){
   title=emailStep==='code'?(flow.confirmCurrent?t('Подтверди текущий Email','Confirm your current email'):t('Подтверди новый Email','Confirm your new email')):
    flow.currentEmail?t('Изменить Email','Change email'):t('Добавить Email','Add email');
  }else title=emailStep==='code'?t('Подтверждение','Confirmation'):i.operation==='link'?t('Подтвердить Email','Confirm your email'):t('Вход по Email','Email sign-in');
  body=i.manageEmail&&flow.currentEmail===undefined?<AuthStatus/>:
   <EmailForm flow={flow} step={emailStep} back={chat||purchase?flow.backToMethods:undefined} google={flow.canRegister&&methods.google}/>;
 }else if(phase==='choose'){
  const remaining=quota&&new Intl.NumberFormat(language).format(Math.max(0,quota.registered_limit-quota.used));
  body=<>{purchase?<><p className="modal-copy">{t('Аккаунт нужен, чтобы сохранить кредиты, подписку и приобретённый контент.','An account keeps your credits, subscription and unlocked content saved.')}</p>
   {!!purchase.reward&&<p className="modal-label credit-bonus">+{new Intl.NumberFormat(language).format(purchase.reward)} CRD · {t('Приветственный подарок','Welcome gift')}</p>}
   {!!quota?.registered_limit&&<p className="modal-supporting">{t('{count} бесплатных сообщений в день.','{count} free messages every day.').replace('{count}',new Intl.NumberFormat(language).format(quota.registered_limit))}</p>}</>
   :i.operation==='link'&&<p className="modal-copy">{chat&&remaining?t('Подтверди аккаунт, чтобы продолжить сегодня. Остаток бесплатных сообщений — {count}.','Confirm your account to use your remaining free messages today: {count}.').replace('{count}',remaining):
    t('Добавь способ входа к текущему аккаунту.','Add a sign-in method to this account.')}</p>}
   <div className="command-list auth-methods">{(['google','telegram','email'] as const).map(m=>{
    const verified=profile?.auth_methods?.includes(m);
    if(!methods[m]&&!verified||chat&&verified)return null;
    return <button key={m} type="button" data-auth-method={m} className="command-row" disabled={flow.busy||verified} onClick={()=>flow.choose(m)}>
      <span className="command-row-copy"><strong>{labels[m]}</strong>{verified&&<small>{t('Подтверждено','Verified')}</small>}</span>
      {verified?<Icon name="check" size={18}/>:<span className="command-row-arrow"><Icon name="upRight" size={18}/></span>}
    </button>;
   })}</div>
   {chat&&<p className="modal-supporting">{t('Твоя история и доступы сохранятся.','Your story and access will be saved.')}</p>}</>;
 }else if(phase==='switch'&&i.operation==='link'){
  if(flow.canRegister)title=t('Аккаунт уже существует','An account already exists');
  body=!flow.canRegister?<AuthStatus/>:(leaveBeforeNavigation:(next:()=>void)=>void)=><>
   <p className="modal-copy">{t('Этот способ входа уже связан с другим аккаунтом. При входе в него текущая история и доступы не будут перенесены.',
    'This sign-in method is already linked to another account. Your current history and access will not transfer if you sign in to it.')}</p>
   <ConfirmAction busy={flow.busy} label={t('Войти в аккаунт','Sign in to your account')} onClick={()=>leaveBeforeNavigation(flow.switchAccount)}/>
   {error&&<p role="alert" className="account-error">{error}</p>}
   <div className="auth-secondary-actions"><button type="button" className="account-secondary" disabled={flow.busy} onClick={flow.cancel}>{t('Отмена','Cancel')}</button></div>
  </>;
 }else if(phase==='switch'){
  title=t('Сменить аккаунт?','Switch account?');
  body=(leaveBeforeNavigation:(next:()=>void)=>void)=><><p className="modal-copy">{t('Для этого диалога нужен другой аккаунт. Выйти из текущего и войти через Telegram?','This conversation needs another account. Sign out and continue with Telegram?')}</p>
   <div className="command-list auth-methods"><button type="button" className="command-row" onClick={()=>leaveBeforeNavigation(flow.switchAccount)} disabled={flow.busy}>
     {t('Войти через Telegram','Sign in with Telegram')}<span className="command-row-arrow"><Icon name="upRight" size={18}/></span>
   </button></div>
   <div className="auth-secondary-actions"><button type="button" className="account-secondary" disabled={flow.busy} onClick={flow.cancel}>{t('Отмена','Cancel')}</button></div></>;
 }else if(phase==='unavailable'){
  title=t('Продолжить историю','Continue your story');
  body=<><p className="modal-copy" role="status">{t('Этот диалог недоступен. Можно вернуться к списку чатов.','This conversation is unavailable. You can return to your chats.')}</p>
    <div className="command-list auth-methods"><button type="button" className="command-row" onClick={flow.cancel}>
     {t('К списку чатов','Go to chats')}<span className="command-row-arrow"><Icon name="upRight" size={18}/></span>
   </button></div></>;
 }else if(phase==='failed'||bootstrapFailed){
  body=<><ConfirmAction busy={flow.busy} label={t('Повторить','Retry')} onClick={phase==='failed'?flow.retry:retryBootstrap}/>
   {error&&<p className="account-error" role="alert">{error}</p>}</>;
 }else{
  body=<AuthStatus/>;
 }
 if(purchase)return <div className="auth-content modal-stack">{typeof body==='function'?body(next=>next()):body}
   {phase==='choose'&&<div className="auth-secondary-actions"><button type="button" className="account-secondary" disabled={flow.busy} onClick={flow.cancel}>{t('Отмена','Cancel')}</button></div>}
 </div>;
 return <Sheet blur={!chat} title={title} onClose={flow.cancel}>
   {(_close,leaveBeforeNavigation)=><div className="auth-content modal-stack">{typeof body==='function'?body(leaveBeforeNavigation):body}</div>}
 </Sheet>;
}
