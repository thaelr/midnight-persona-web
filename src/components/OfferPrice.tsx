import {useCopy,useLocalization} from '../lib/localization';
import type {Product} from '../lib/types';

/** The Gateway supplies both amounts and the discount for the selected variant. */
type PriceDetails=Pick<Product,'price'>&Partial<Pick<Product,'original_price'|'purchase_variant'|'discount_percent'|'upgrade'|'credit_price'|'credit_original_price'|'credit_promo_key'>>;
export function OfferPrice({product,price=product.credit_price?{amount:String(product.credit_price),currency:'CRD'}:product.upgrade?.price??product.price,variant}:{product:PriceDetails;price?:Product['price'];variant?:'popup'|'checkout'}){
  const t=useCopy('commerce');
  const {language}=useLocalization();
  const format=(value:NonNullable<Product['price']>)=>value.currency==='CRD'
    ?new Intl.NumberFormat(language).format(Number(value.amount))+' CRD'
    :value.amount+' '+value.currency;
  const original=price?.currency==='CRD'&&product.credit_promo_key&&product.credit_original_price!=null
    ?{amount:String(product.credit_original_price),currency:'CRD'}:product.original_price;
  const discounted=original&&price&&original.currency===price.currency&&(price.currency==='CRD'||!product.upgrade)&&
    Number.isFinite(Number(original.amount))&&Number(original.amount)>Number(price.amount);
  const current=price?<span className="offer-price-amount">{format(price)}</span>:'—';
  if(!discounted)return <>{current}</>;

  const previous=<del aria-label={t('Исходная цена','Original price')}><span className="offer-price-amount">{format(original)}</span></del>;
  const percent=price.currency==='CRD'?Math.floor((Number(original.amount)-Number(price.amount))*100/Number(original.amount)):product.discount_percent??0;
  const discount=percent>0&&<> · {t('Скидка','Discount')} {percent}%</>;
  if(variant)return <>{current}<span className="offer-price-savings">{previous}{discount}</span></>;
  return <>{previous}{' '}{current}{discount}</>;
}

export function creditSavings(product:Product):number {
 if(product.free_available||!product.settlement_methods?.includes('credits')||!product.credit_promo_key||
    !product.credit_price||!product.credit_original_price||product.credit_original_price<=product.credit_price)return 0;
 return Math.floor((product.credit_original_price-product.credit_price)*100/product.credit_original_price);
}
