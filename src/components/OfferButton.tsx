import type {Entitlements,Product} from '../lib/types';
import {useCopy} from '../lib/localization';
import {OfferPrice} from './OfferPrice';

export function subscriptionOffers(products:Product[],rights:Entitlements|undefined,allowRenewal=false){
 return products.filter(p=>{
  if(p.kind!=='subscription')return false;
  if(!rights?.subscription_active)return true;
  if(allowRenewal&&p.sku===rights.subscription_sku)return true;
  return !rights.full_active&&rights.subscription_tier!=='full'&&p.subscription_tier==='full';
 });
}

export function OfferButton({product,onSelect,disabled=false,actionLabel}:{product:Product;onSelect:()=>void;disabled?:boolean;actionLabel?:string}){
 const t=useCopy();
 return <button type="button" className="account-offer" disabled={disabled} onClick={onSelect}>
  <span><strong>{actionLabel&&<>{actionLabel} · </>}{product.title}</strong>{product.description&&<small>{product.description}</small>}</span>
  <span>{product.free_available?t('Бесплатно','Free'):product.price||product.upgrade?.price?<OfferPrice product={product}/>:null}<i aria-hidden="true"> ↗</i></span>
 </button>;
}
