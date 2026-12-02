import {useCopy} from '../lib/localization';
import type {Product} from '../lib/types';

/** The Gateway supplies both amounts and the discount for the selected variant. */
type PriceDetails=Pick<Product,'price'>&Partial<Pick<Product,'original_price'|'purchase_variant'|'discount_percent'|'upgrade'>>;
export function OfferPrice({product,price=product.upgrade?.price??product.price,variant}:{product:PriceDetails;price?:Product['price'];variant?:'popup'|'checkout'}){
  const t=useCopy('commerce');
  const original=product.original_price;
  const discounted=original&&price&&original.currency===price.currency&&!product.upgrade&&
    Number.isFinite(Number(original.amount))&&Number(original.amount)>Number(price.amount);
  const current=price?<span className="offer-price-amount">{price.amount} {price.currency}</span>:'—';
  if(!discounted)return <>{current}</>;

  const previous=<del aria-label={t('Исходная цена','Original price')}><span className="offer-price-amount">{original.amount} {original.currency}</span></del>;
  const discount=(product.discount_percent??0)>0&&<> · {t('Скидка','Discount')} {product.discount_percent}%</>;
  if(variant)return <>{current}<span className="offer-price-savings">{previous}{discount}</span></>;
  return <>{previous}{' '}{current}{discount}</>;
}
