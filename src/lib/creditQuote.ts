import type {Catalog,Money} from './types';

export function creditQuote(config:NonNullable<Catalog['credit_topup']>,provider:string,amount:string) {
  if (!/^[1-9]\d{0,15}$/.test(amount)) return null;
  const base=Number(amount),rate=config.quotes[provider];
  if (!rate || !Number.isSafeInteger(base) || base<config.min_base || base>config.max_base) return null;
  const minor=BigInt(base)*BigInt(rate.unit_minor);
  const scale=10n**BigInt(rate.minor_digits);
  const fraction=rate.minor_digits ? '.'+(minor%scale).toString().padStart(rate.minor_digits,'0') : '';
  const bonus=Number(BigInt(base)*BigInt(rate.bonus_percent)/100n);
  if (!Number.isSafeInteger(base+bonus)) return null;
  const price:Money={amount:(minor/scale).toString()+fraction,currency:rate.currency};
  return {base,bonus,total:base+bonus,price};
}

