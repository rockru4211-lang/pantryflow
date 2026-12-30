import {openingStore} from './store-access.ts';
import type {DevicePolicy} from './login-device';

// Keep the current tab independent of other tabs. Local storage only seeds a new tab.
export function preferredStoreId(pins:Map<string,string>,user:string){
 const pinned=pins.get(user);
 if(pinned)return pinned;
 try{const id=sessionStorage.getItem('beape:tab-store:'+user);if(id)return id;}catch{}
 try{return localStorage.getItem('count-store:'+user)||'';}catch{return '';}
}
export function pinStore(pins:Map<string,string>,user:string,id:string,explicit=false){
 pins.set(user,id);
 try{sessionStorage.setItem('beape:tab-store:'+user,id);}catch{}
 try{if(explicit||!localStorage.getItem('count-store:'+user))localStorage.setItem('count-store:'+user,id);}catch{}
}
export function resolveStore<T extends {id:string;is_active?:boolean;default_store_id?:string|null}>(stores:T[],preferred:string){
 // A stale or expired preference is a blocked selection, never a fallback.
 return preferred?stores.find(s=>s.id===preferred&&s.is_active!==false):openingStore(stores);
}
export function personalForAll(policies:DevicePolicy[],requested:boolean|undefined){
 return requested!==false&&policies.length>0&&policies.every(p=>
  p.remember_device&&p.reauth_days!==0&&(p.choice_required
   ?p.personal_allowed===true||(requested===true&&p.can_authorize_personal===true)
   :p.authorized&&p.device_type==='PERSONAL'));
}
