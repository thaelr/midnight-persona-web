import type {Money,Product} from '../lib/types';
import {useCopy} from '../lib/localization';
import {OfferPrice} from './OfferPrice';
import {Icon} from './Icons';
import {InlineMediaAction} from './InlineMediaAction';
import './popup-offer.css';

export function subscriptionOffers(products:Product[],surface:'chat'|'profile'='chat'){
 return products.filter(p=>p.kind==='subscription' && (p.subscription_action==='new' || p.subscription_action==='upgrade' || (surface==='profile' && p.subscription_action==='renew')));
}

type OfferProps={product:Product;onSelect:()=>void;disabled?:boolean;actionLabel?:string}&(
 {variant:'inline';inline:{identity:string;price?:Money}}|{variant?:'popup';inline?:never}
);

export function OfferButton({product,onSelect,disabled=false,actionLabel,variant,inline}:OfferProps){
 const t=useCopy();
 // Upgrade labels already name the plan. Keep the duration from the product title
 // without repeating the plan name; renewal reads as action + product title.
 const brand=actionLabel?.trim().split(/\s+/).at(-1);
 const brandPrefix=brand?`${brand} · `:null;
 const remainingTitle=brandPrefix&&product.title.startsWith(brandPrefix)?product.title.slice(brandPrefix.length):null;
 const title=<>{actionLabel?(remainingTitle?`${actionLabel} · ${remainingTitle}`:`${actionLabel} ${product.title}`):product.title}</>;
 const price=product.free_available?t('Бесплатно','Free'):(product.settlement_methods&&product.kind!=='subscription'?product.credit_price:product.credit_price||product.price||product.upgrade?.price)?<OfferPrice product={product} variant="popup"/>:null;
 const content=<>
  <strong className="popup-offer-title">{title}</strong>
  <span className="popup-offer-price">{price}</span>
  {(!inline||!inline.price&&!product.free_available)&&<span className="command-row-arrow popup-offer-arrow" aria-hidden="true"><Icon name="upRight" size={18}/></span>}
  {product.description&&<small className="popup-offer-description">{product.description}</small>}
 </>;
 if(variant==='inline')return <InlineMediaAction {...inline} offer sku={product.sku} disabled={disabled} onSelect={onSelect}>{content}</InlineMediaAction>;
 return <button type="button" className="command-row popup-offer" data-offer-sku={product.sku} disabled={disabled} onClick={onSelect}>{content}</button>;
}
