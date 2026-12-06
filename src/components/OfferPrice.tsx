import {useCopy,useLocalization} from '../lib/localization';
import type {Product} from '../lib/types';

/** The Gateway supplies both amounts and the discount for the selected variant. */
type PriceDetails=Pick<Product,'price'>&Partial<Pick<Product,'original_price'|'purchase_variant'|'discount_percent'|'upgrade'|'credit_price'>>;
export function OfferPrice({product,price=product.credit_price?{amount:String(product.credit_price),currency:'CRD'}:product.upgrade?.price??product.price,variant}:{product:PriceDetails;price?:Product['price'];variant?:'popup'|'checkout'}){
  const t=useCopy('commerce');
  const {language}=useLocalization();
  const format=(value:NonNullable<Product['price']>)=>value.currency==='CRD'
    ?t('Кредиты: {amount}','Credits: {amount}').replace('{amount}',new Intl.NumberFormat(language).format(Number(value.amount)))
    :value.amount+' '+value.currency;
  const original=product.original_price;
  const discounted=original&&price&&original.currency===price.currency&&!product.upgrade&&
    Number.isFinite(Number(original.amount))&&Number(original.amount)>Number(price.amount);
  const current=price?<span className="offer-price-amount">{format(price)}</span>:'—';
  if(!discounted)return <>{current}</>;

  const previous=<del aria-label={t('Исходная цена','Original price')}><span className="offer-price-amount">{format(original)}</span></del>;
  const discount=(product.discount_percent??0)>0&&<> · {t('Скидка','Discount')} {product.discount_percent}%</>;
  if(variant)return <>{current}<span className="offer-price-savings">{previous}{discount}</span></>;
  return <>{previous}{' '}{current}{discount}</>;
}
