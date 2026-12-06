import type {Catalog,Money} from './types';

export type TopupSelection = {mode:'package';base:number}|{mode:'custom';amount:string};
export type CreditConfig=NonNullable<Catalog['credit_topup']>;

export function topupMethods(config:CreditConfig,mode:TopupSelection['mode']) {
  return Object.entries(config.quotes).filter(([,rate])=>rate.checkout_modes.includes(mode));
}

function minorUnits(amount:string) {
  if(!/^(0|[1-9]\d{0,12})(\.\d{1,2})?$/.test(amount))return null;
  const [whole,fraction='']=amount.split('.');
  return BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));
}

export function creditQuote(config:CreditConfig,provider:string,selection:TopupSelection) {
  const rate=Object.hasOwn(config.quotes,provider)?config.quotes[provider]:undefined;
  if(!rate?.checkout_modes.includes(selection.mode))return null;
  if(selection.mode==='package'){
    const pack=rate.packages.find(item=>item.base_credits===selection.base);
    return pack?{base:pack.base_credits,bonus:pack.bonus_credits,total:pack.total_credits,price:pack.price}:null;
  }
  const amount=selection.amount.trim().replace(/[٠-٩۰-۹]/g,digit=>String(digit.charCodeAt(0)%16)).replace(/[,٫]/g,'.');
  const minor=minorUnits(amount),min=minorUnits(rate.min_payment.amount),max=minorUnits(rate.max_payment.amount);
  if(minor==null||min==null||max==null||minor<min||minor>max||minor<=0n||(rate.currency==='RUB'&&minor%100n!==0n))return null;
  const unit=BigInt(rate.unit_minor);
  const base=Number((minor+unit-1n)/unit);
  if(!Number.isSafeInteger(base)||base>config.max_base)return null;
  const price:Money={amount,currency:rate.currency};
  return {base,bonus:0,total:base,price};
}
