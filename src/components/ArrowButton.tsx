import {useId,type Ref} from 'react';
import {Icon} from './Icons';
import './arrow-button.css';

/**
 * Arrow control shared by the catalogue, the character detail and the chat.
 * The outline, the inset fill with an arrow-shaped cut-out and the hover
 * translation live here; each placement only supplies its own class name for
 * sizing and colour.
 */
export function OpenArrow({className,direction='upRight',ref}:{className:string;direction?:'upRight'|'back'|'up'|'down'|'forward';ref?:Ref<HTMLSpanElement>}){
 const maskId=useId();
 const backHover=className==='detail-return-arrow';
 const chat=className==='chat-arrow';
 const filled=backHover||className==='detail-mode-open'||chat;
 const icon=<Icon name={direction==='forward'?'arrow':direction} size={backHover?26:18} style={{strokeWidth:2.8}}/>;
 return <span ref={ref} className={`catalog-open-arrow ${className}`} aria-hidden="true">
  {!backHover&&icon}
  {filled&&<svg className={backHover?'detail-return-fill':'detail-arrow-fill'} viewBox={backHover?'0 0 48 48':undefined} aria-hidden="true">
   <defs>
    <mask id={maskId} x="0" y="0" width="100%" height="100%" maskContentUnits="userSpaceOnUse">
     <rect width="100%" height="100%" fill="white"/>
     <g className={backHover?'detail-return-cutout':'detail-arrow-cutout'} transform={backHover?'translate(11 11)':undefined}>{icon}</g>
    </mask>
   </defs>
   <rect width="100%" height="100%" rx={backHover?6:undefined} fill="currentColor" mask={`url(#${maskId})`}/>
  </svg>}
  {direction==='back'&&!chat&&<svg className="detail-return-outline" viewBox="0 0 48 48" aria-hidden="true">
   <rect x=".75" y=".75" width="46.5" height="46.5" rx="5.25" fill="none" stroke="currentColor" strokeWidth="1.5"/>
  </svg>}
  {className==='detail-mode-open'&&<svg className="detail-mode-outline" viewBox="0 0 32 32" aria-hidden="true">
   <rect x=".75" y=".75" width="30.5" height="30.5" rx="5.25" fill="none" stroke="currentColor" strokeWidth="1.5"/>
  </svg>}
 </span>;
}
