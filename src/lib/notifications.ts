export type NotificationKind='confirmation'|'info'|'error'|'action';
export type Notify=(message:string,kind?:NotificationKind)=>void;
