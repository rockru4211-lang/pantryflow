'use client';
import {useEffect,useState,useRef} from 'react';
import {operationDeadline} from '@/lib/operation-deadline';
import {supabase} from '@/lib/supabase-browser';
import {mergeInventoryPrices,findInventoryItems,linkPrice,type InventoryLinks,type InventoryItem} from '@/lib/inventory-links';
import WorkspaceEditDialog from './workspace-edit-dialog';
import type {SheetRow} from '@/lib/operations-sheet';
import './inventory-links.css';

export const productId=(row:SheetRow)=>(row.meta as {row?:{product_id:string}}|undefined)?.row?.product_id||'';
async function readLinks(store:string,index:boolean,parent:AbortSignal){
 const {data,error}=await operationDeadline(signal=>supabase.rpc('inventory_catalog_links' as never,{
  p_store_id:store,...(index?{p_change:{index:true}}:{}),
 } as never).abortSignal(AbortSignal.any([parent,signal])),index?12000:35000);
 if(error||!data)throw Error('品號尚未載入');
 return data as InventoryLinks;
}

export function useInventoryLinks(store:string,revision:number,ready:boolean){
 const [state,set]=useState<{store:string;data?:InventoryLinks;error?:boolean;priced?:boolean}>();
 const [retry,refresh]=useState(0);
 const seq=useRef(0);
 const active=state?.store===store?state:undefined;
 useEffect(()=>{
  if(!store)return;
  const n=++seq.current;
  const controller=new AbortController();
  void readLinks(store,true,controller.signal).then(data=>{
   if(n===seq.current&&!controller.signal.aborted)set({store,data});
  }).catch(()=>{if(n===seq.current&&!controller.signal.aborted)set({store,error:true});});
  return ()=>controller.abort();
 },[store,revision,retry]);
 const pending=!!active?.data&&!active.priced&&!active.error;
 useEffect(()=>{
  if(!pending||!ready)return;
  const controller=new AbortController();
  const n=seq.current;
  void readLinks(store,false,controller.signal).then(data=>{
   if(n===seq.current&&!controller.signal.aborted)set({store,data,priced:true});
  }).catch(()=>{
   if(n===seq.current&&!controller.signal.aborted)set(prev=>prev?.store===store?{...prev,error:true}:prev);
  });
  return ()=>controller.abort();
 },[pending,store,ready,active?.data]);
 async function save(change:object){
  const {data,error}=await supabase.rpc('inventory_catalog_links' as never,{p_store_id:store,p_change:{...change,compact:true}} as never);
  if(error||!data){
   if(error?.message.includes('DUPLICATE_CATALOG_ITEM'))throw Error('價格表已有相同品項，請回搜尋選取或檢查歷史紀錄。');
   if(error?.message.includes('PRODUCT_NOT_IN_STORE'))throw Error('此品項已不在本店盤點清單，無法配對。');
   if(error?.message.includes('STALE_INVENTORY_LINK')||error?.message.includes('INVALID_CATALOG_LINK')){
    refresh(x=>x+1);throw Error('資料已異動，請關閉後重新選取。');
   }
   throw Error('尚未確認配對結果，請重試。');
  }
  seq.current++;
  const result=data as InventoryLinks;
  if('item' in change)set({store,data:result,priced:true});
  else set(prev=>{
   const old=prev?.store===store?prev:undefined;
   return {store,priced:old?.priced,error:old?.error,data:{...result,items:mergeInventoryPrices(result.items,old?.data?.items)}};
  });
  return result;
 }
 return {data:active?.data,error:active?.error,pending,retry:()=>refresh(x=>x+1),save};
}
export type LinkControl=ReturnType<typeof useInventoryLinks>;
const describe=(i:InventoryItem)=>[i.supplier_name,i.specification,i.pack_count&&i.listed_price!=null?'每'+i.pack_unit+' NT$ '+(i.listed_price/i.pack_count).toFixed(2):'',i.listed_price==null?'待補進價':'NT$ '+i.listed_price+'／'+(i.purchase_unit||'待補單位')].filter(Boolean).join(' · ');
export function InventoryLinkDialog({row,control,next,onClose}:{row:SheetRow;control:LinkControl;next?:()=>void;onClose:()=>void}){
 const {name,unit,zone,supplier,inventory_spec}=row.values;
 const product=productId(row),data=control.data!;
 const [prior]=useState(data.links[product]);
 const [query,setQuery]=useState('');
 const [choice,choose]=useState<InventoryItem>();
 const [draft,edit]=useState<{item_name:string;supplier_name:string;specification:string;purchase_unit:string;category:string}>();
 const [error,fail]=useState(''),[busy,wait]=useState(false);
 const flight=useRef(false),request=useRef('');
 const list=findInventoryItems(data,query,name,row.values.product_spec,supplier,row.values.legacy_code);
 const current=data.items.find(i=>i.source_row===prior?.source);
 const selected=choice&&data.items.find(i=>i.source_row===choice.source_row&&i.item_code===choice.item_code);
 const price=selected&&linkPrice(selected,unit);
 const creating=!!draft;
 async function save(){
  if(flight.current||(!choice&&!draft))return;
  flight.current=true;wait(true);fail('');
  try{
   const result=await control.save({product,revision:prior?.revision||0,...(draft?{item:draft,request:request.current}:{source:choice!.source_row,code:choice!.item_code})});
   if(!result.links[product])throw Error('未確認配對結果，請重新讀取。');
   if(next&&!prior)next();else onClose();
  }catch(e){fail(e instanceof Error?e.message:'配對失敗，請重試。');}
  finally{flight.current=false;wait(false);}
 }
 return <WorkspaceEditDialog title="對應食材價格表" side busy={busy} onClose={onClose}>
  <div className="stock-link">
   <strong>{name}</strong><small>{[zone,'盤點單位 '+unit,inventory_spec].filter(Boolean).join(' · ')}</small>
   {prior&&<p>原配對　{current?(current.pack_code||current.item_code)+' '+(current.pack_name||current.display_name||current.item_name):'品項已停用'}</p>}
   {control.pending&&<small role="status">進價讀取中，可先配對品號。</small>}
   {!creating&&!choice&&<>
    <input type="search" data-initial-focus aria-label="對應食材" placeholder="輸入品名、品號或供應商" value={query} onChange={e=>setQuery(e.target.value)}/>
    <div className="stock-results">{list.slice(0,60).map(({item,recommended})=>
     <button type="button" key={item.source_row} onClick={()=>{choose(item);fail('');}}>
      <b>{item.pack_name||item.display_name||item.item_name}</b>　{item.pack_code||item.item_code}{recommended&&' · 他店已配對'}<small>{describe(item)}</small>
     </button>)}
     {!list.length&&<p>找不到符合的食材</p>}{list.length>60&&<small>顯示前 60 筆，請輸入更多關鍵字。</small>}
    </div>
    <button className="sheet-button" onClick={()=>{request.current=crypto.randomUUID();edit({item_name:query.trim()||name,supplier_name:supplier,specification:row.values.product_spec||'',purchase_unit:unit,category:['酒水','耗材'].includes(row.values.category)?row.values.category:'食材'});fail('');}}>＋ 新增食材並編碼</button>
   </>}
   {draft&&<><p>儲存時會新增至兩店共用價格表並配對本店品項。</p>
    {(['item_name','supplier_name','specification','purchase_unit'] as const).map((k,i)=><label key={k}>{['貨單品名','供應商','規格','進貨單位'][i]}<input disabled={busy} value={draft[k]} onChange={e=>edit({...draft,[k]:e.target.value})}/></label>)}
    <label>分類<select disabled={busy} value={draft.category} onChange={e=>edit({...draft,category:e.target.value})}>{['食材','酒水','耗材'].map(c=><option key={c}>{c}</option>)}</select></label>
   </>}
   {choice&&<div><b>{choice.pack_code||choice.item_code}　{choice.pack_name||choice.display_name||choice.item_name}</b><small>{describe(selected||choice)}</small>
    <p>{price==null?selected?.listed_price==null?'待補進價':'盤點單位待換算':'換算單價 NT$ '+price.toLocaleString('zh-TW',{maximumFractionDigits:8})+'／'+unit}</p></div>}
   {(choice||draft)&&<><small>配對會跨月沿用，保留盤點名稱、數量與原盤點金額。</small>
    <div><button className="sheet-button" disabled={busy} onClick={()=>{choose(undefined);edit(undefined);fail('');}}>回搜尋</button>{' '}
    <button className="shell-primary" disabled={busy||!!draft&&(!draft.item_name.trim()||!draft.purchase_unit.trim())} onClick={()=>void save()}>{busy?'儲存中…':(creating?'新增並配對':'儲存配對')+(next&&!prior?'，下一筆':'')}</button></div></>}
   {error&&<p role="alert">{error}</p>}
  </div>
 </WorkspaceEditDialog>;
}
