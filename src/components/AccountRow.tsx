import type {ReactNode} from 'react';
import type {AuthMethod} from '../lib/authIntent';
import {OpenArrow} from './ArrowButton';

type Props={
 title:string;
 subtitle?:ReactNode;
 onClick:()=>void;
 opensDialog?:boolean;
 disabled?:boolean;
 method?:AuthMethod;
 className?:string;
};
export function AccountRow({title,subtitle,onClick,opensDialog,disabled,method,className}:Props){
 return <button type="button" className={className?'account-row '+className:'account-row'} disabled={disabled}
   data-auth-method={method} aria-haspopup={opensDialog?'dialog':undefined} onClick={onClick}>
  <span className="account-row-copy"><strong>{title}</strong>{subtitle&&<small>{subtitle}</small>}</span>
  <OpenArrow className="profile-open-arrow"/>
 </button>;
}
