// One instance per mounted workspace and access scope. Never persist prices or supplier data.
type Key='prices'|'codes'|'suppliers'|'matching'|'products'|'history';
type Entry={value?:unknown;time:number;until:number;flight?:Promise<unknown>;retry?:number};
export class ReceiptEntryCache {
 readonly scope:string;
 constructor(scope=''){this.scope=scope;}
 private entries=new Map<Key,Entry>();
 peek<T>(key:Key){
  const e=this.entries.get(key);
  if(!e||e.value===undefined||Date.now()-e.time>=600000)return;
  return {value:e.value as T,time:e.time,fresh:e.until>Date.now()};
 }
 async existing<T>(key:Key):Promise<T|undefined>{
  const flight=this.entries.get(key)?.flight;
  if(flight)try{return await flight as T;}catch{/* fall back to the last successful read */}
  return this.peek<T>(key)?.value;
 }
 invalidate(...keys:Key[]){for(const k of keys)this.entries.delete(k);}
 stale(key:Key){
  const e=this.entries.get(key);
  if(e)this.entries.set(key,{value:e.value,time:e.time,until:0});
 }
 put<T>(key:Key,value:T,ttl=60000){
  const time=Date.now();
  this.entries.set(key,{value,time,until:time+ttl});
  return time;
 }
 replace<T>(key:Key,value:T){
  const old=this.entries.get(key);
  if(old)this.entries.set(key,{value,time:old.time,until:old.until});
 }
 async read<T>(key:Key,load:(signal:AbortSignal)=>Promise<T>,ttl=60000,force=false):Promise<T>{
  const old=this.entries.get(key);
  if(old?.flight)return old.flight as Promise<T>;
  if(!force&&old&&old.until>Date.now())return old.value as T;
  if(!force&&old?.retry&&old.retry>Date.now())throw Error('RECEIPT_READ_TIMEOUT');
  const entry:Entry={time:old?.time||0,value:old?.value,until:0};
  this.entries.set(key,entry);
  // A page change detaches the consumer, but lets the next receipt join this bounded read.
  const flight=Promise.resolve().then(()=>load(new AbortController().signal)).then(value=>{
   if(this.entries.get(key)===entry)this.put(key,value,ttl);
   return value;
  }).catch(error=>{
   if(this.entries.get(key)===entry){
    if(accessLost(error))this.entries.delete(key);
    else this.entries.set(key,{time:entry.time,value:entry.value,until:0,retry:Date.now()+5000});
   }
   throw error;
  });
  entry.flight=flight;
  return flight;
 }
}
export function accessLost(error:unknown){
 const e=error as {code?:string;message?:string;status?:number}|null;
 return /42501|FORBIDDEN|DENIED|REQUIRED|JWT|401|403|PGRST30/i.test([e?.code,e?.message,e?.status].join(' '));
}
