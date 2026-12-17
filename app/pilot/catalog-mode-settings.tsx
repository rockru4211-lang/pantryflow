'use client';
import {useEffect,useState} from 'react';
import {supabase} from '@/lib/supabase-browser';
import {operationDeadline} from '@/lib/operation-deadline';
import {modeFor,modes,normal,type Preferences,type MarketItem} from '@/lib/catalog-market';

async function request(storeId:string,params:Record<string,unknown>={}){
 const r=await operationDeadline<{data:Preferences|null;error:{code:string}|null}>(signal=>supabase.rpc('catalog_price_modes' as never,{p_store_id:storeId,...params} as never).abortSignal(signal));
 if(r.error||!r.data)throw Error(r.error?.code==='40001'?'分類已變更，請重新讀取。':'無法確認分類，請重新讀取。');
 return r.data;
}
export function usePriceModes(storeId:string){
 const [state,setState]=useState<{store:string;data:Preferences}>(),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 useEffect(()=>{
  let live=true;
  request(storeId).then(data=>{if(live){setState({store:storeId,data});setError('');}}).catch(()=>{if(live)setError('讀取價格分類失敗。');});
  return ()=>{live=false;};
 },[storeId,retry]);
 return {settings:state?.store===storeId?state.data:undefined,error,reload:()=>setRetry(n=>n+1),update:(data:Preferences)=>setState({store:storeId,data})};
}
export default function ModeSettings({items,storeId,settings,update,onClose}:{items:MarketItem[];storeId:string;settings:Preferences;update:(data:Preferences)=>void;onClose:()=>void}){
 const [scope,setScope]=useState<'items'|'suppliers'>('items'),[query,setQuery]=useState(''),[busy,setBusy]=useState(''),[error,setError]=useState('');
 const individual=scope!=='suppliers';
 const rows=items.filter(i=>!i.archived&&i.item_code);
 const choices=individual?rows.map(i=>({key:i.item_code!,title:(i.display_name||i.item_name)+' · '+i.item_code+' · '+i.supplier_name,mode:modeFor(i,settings)})):
 [...new Set(rows.map(i=>i.supplier_name))].sort((a,b)=>a.localeCompare(b,'zh-TW')).map(key=>({key,title:key,mode:settings.suppliers[key]?.mode||(settings.produce?.includes(key)?'蔬果時價':settings.wine?.includes(key)?'酒水':'依品項分類')}));
 async function save(key:string,mode:string){
  setBusy(key);setError('');
  try{update(await request(storeId,{p_scope:scope,p_label:key,p_mode:mode||null,p_revision:settings[scope]?.[key]?.revision??0}));}
  catch(e){setError(e instanceof Error?e.message:'儲存失敗');}
  finally{setBusy('');}
 }
 return <section className="market-settings">
  <div className="cp-filters"><select aria-label="設定範圍" disabled={!!busy} value={scope} onChange={e=>{setScope(e.target.value as typeof scope);setQuery('');}}><option value="items">個別品項</option><option value="suppliers">供應商預設</option></select>
  <input type="search" aria-label="搜尋分類" placeholder={individual?'搜尋品名、品號或供應商':'搜尋供應商'} value={query} onChange={e=>setQuery(e.target.value)}/>
  <button className="shell-secondary" type="button" disabled={!!busy} onClick={onClose}>收起</button></div>
  <small>兩店共用。盤點設定請至食材價格表調整。</small>
  {error&&<p role="alert">{error} <button type="button" onClick={()=>request(storeId).then(r=>{update(r);setError('');}).catch(()=>setError('讀取失敗'))}>重新讀取</button></p>}
  <div className="market-options">{choices.filter(c=>normal(c.title).includes(normal(query))).map(c=><label key={c.key}><span>{c.title}</span>
   <small>{busy===c.key?'儲存中…':c.mode}</small>
   <select disabled={!!busy} aria-label={c.title+' 價格分類'} value={settings[scope]?.[c.key]?.mode||''} onChange={e=>save(c.key,e.target.value)}>
    <option value="">{individual?'自動帶入':'依品項分類'}</option>{modes.map(t=><option key={t}>{t}</option>)}
   </select></label>)}</div>
 </section>;
}
