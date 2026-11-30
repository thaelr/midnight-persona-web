import {ApiError,type Gateway} from './gateway';
import {startPolling} from './polling';
import {reportError} from './diagnostics';

export function watchFreePurchase(gateway:Gateway, chat:string, id:string, isCurrent:()=>boolean,
  onResult:(completed:boolean)=>void) {
    const controller=new AbortController();
    let cursor:string|undefined;
    const active=()=>!controller.signal.aborted&&isCurrent();
    const stop=startPolling(async()=>{
      if(!active())return false;
      if(cursor===undefined)cursor=(await gateway.messages(chat,{limit:1},controller.signal)).event_cursor??'0';
      if(!active())return false;
      let page;
      try{page=await gateway.events(chat,{after:cursor,operation_ids:id},controller.signal);}
      catch(e){if(e instanceof ApiError&&e.code==='event_cursor_gap'){cursor=undefined;return true;}throw e;}
      if(!active())return false;cursor=page.cursor;
      const operation=page.operations?.find(op=>op.operation_id===id);
      if(!operation||!['completed','failed','stale'].includes(operation.status))return true;
      onResult(operation.status==='completed');
      return false;
    },e=>{if(active())reportError('commerce','free_operation',e);});
    return()=>{controller.abort();stop();};
}
