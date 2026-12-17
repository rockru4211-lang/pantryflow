// Scoped to one Supabase client. Never retain a response after its request or share a write.
const safe=new Set(['get_purchase_catalog_baseline','catalog_supply_index','get_baihuayuan_receipt_accounts',
 'get_pilot_receipts','get_baihuayuan_receipt_inbox','get_baihuayuan_record_flags','get_count_ingredient_names',
 'get_pilot_inventory_catalog','inventory_month_read','get_app_context','app_workspace','get_app_dashboard']);
type Flight={controller:AbortController;subscribers:number;response:Promise<Response>};
export function shareActiveReads(base:typeof fetch,endpoint:string):typeof fetch{
 const pending=new Map<string,Flight>();
 return async(input,init)=>{
  const url=typeof input==='string'?input:input instanceof URL?input.href:input.url;
  if(!url.startsWith(endpoint+'/'))return base(input,init);
  const path=new URL(url).pathname;
  const op=path.match(/^\/rest\/v1\/rpc\/([a-z_]+)$/)?.[1];
  if(!op||!safe.has(op)){
   if(op!=='record_app_attempt'&&init?.method!=='GET'){
    pending.clear();
    try{return await base(input,init);}finally{pending.clear();}
   }
   return base(input,init);
  }
  if(input instanceof Request||init?.method!=='POST'||typeof init.body!=='string')return base(input,init);
  const headers=new Headers(init.headers);
  if(!headers.get('authorization'))return base(input,init);
  const key=JSON.stringify([url,[...headers.entries()],init.body]);
  const signal=init.signal;
  signal?.throwIfAborted();
  let job=pending.get(key);
  if(!job){
   const controller=new AbortController();
   const response=base(input,{...init,signal:controller.signal});
   job={controller,response,subscribers:0};
   pending.set(key,job);
   const forget=()=>{if(pending.get(key)===job)pending.delete(key);};
   response.then(forget,forget);
  }
  const flight=job;
  flight.subscribers++;
  let stop:()=>void=()=>{};
  try{
   const aborted=new Promise<never>((_,reject)=>{
    stop=()=>reject(signal?.reason);
    signal?.addEventListener('abort',stop,{once:true});
   });
   const response=await Promise.race([flight.response,aborted]);
   signal?.throwIfAborted();
   return flight.subscribers>1?response.clone():response;
  }finally{
   signal?.removeEventListener('abort',stop);
   if(!--flight.subscribers&&pending.get(key)===flight){
    pending.delete(key);
    flight.controller.abort();
   }
  }
 };
}
