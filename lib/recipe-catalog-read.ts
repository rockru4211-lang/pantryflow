// A snapshot belongs to one mounted editor and one store. Never persist prices or permissions.
export type CatalogSnapshot<T>={rows?:T[];error?:boolean};
export function recipeCatalogRead<T>(read:(signal:AbortSignal)=>Promise<T[]>,ttl=60000,backoff=850){
 let snapshot:CatalogSnapshot<T>={};
 let expires=0,active:AbortController|undefined;
 const listeners=new Set<()=>void>();
 function publish(next:CatalogSnapshot<T>){
  snapshot=next;
  for(const notify of listeners)notify();
 }
 function stop(){
  active?.abort();
  active=undefined;
 }
 function replace(rows:T[]){
  stop();
  expires=Date.now()+ttl;
  publish({rows});
 }
 async function load(force=false){
  if(!force&&(active||Date.now()<expires||snapshot.error))return;
  stop();
  const job=new AbortController();
  active=job;
  expires=0;
  publish({});
  for(let i=0;i<2;i++){
   try{
    const rows=await read(AbortSignal.any([job.signal,AbortSignal.timeout(15000)]));
    if(active===job)replace(rows);
    return;
   }catch(error){
    if(active!==job)return;
    const code=String((error as {code?:string})?.code||'');
    if(i||['42501','PGRST301','PGRST303'].includes(code)){
     active=undefined;
     publish({error:true});
     return;
    }
    await new Promise(resolve=>setTimeout(resolve,backoff));
    if(active!==job)return;
   }
  }
 }
 return {load,replace,stop,get:()=>snapshot,subscribe(notify:()=>void){
  listeners.add(notify);
  return ()=>{listeners.delete(notify);};
 }};
}
