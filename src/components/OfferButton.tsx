import type {Product} from '../lib/types';
import {useCopy} from '../lib/localization';
import {OfferPrice} from './OfferPrice';

export function subscriptionOffers(products:Product[],surface:'chat'|'profile'='chat'){
 return products.filter(p=>p.kind==='subscription' && (p.subscription_action==='new' || p.subscription_action==='upgrade' || (surface==='profile' && p.subscription_action==='renew')));
}

export function OfferButton({product,onSelect,disabled=false,actionLabel}:{product:Product;onSelect:()=>void;disabled?:boolean;actionLabel?:string}){
 const t=useCopy();
 return <button type="button" className="account-offer" disabled={disabled} onClick={onSelect}>
  <span><strong>{actionLabel&&<>{actionLabel} · </>}{product.title}</strong>{product.description&&<small>{product.description}</small>}</span>
  <span>{product.free_available?t('Бесплатно','Free'):product.price||product.upgrade?.price?<OfferPrice product={product}/>:null}<i aria-hidden="true"> ↗</i></span>
 </button>;
}
