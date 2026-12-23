'use client';
import {catalogOriginalPrice} from '@/lib/catalog-original-price';
import {useState} from 'react';
import RecipeRowMenu from './recipe-row-menu';
import RecipeModal from './recipe-modal';
import type {PurchaseBaselineRow as Row} from './purchase-baseline-table';
import {supabase} from '@/lib/supabase-browser';
import './catalog-actions.css';

const actions={edit:'編輯品項',merge:'合併品項',archive:'移至歷史',delete:'刪除品項'};
type Action=keyof typeof actions;
export type Selection={row:Row;action:Action};
export const titleOf=(r:Row)=>r.display_name||r.item_name;
export function aliases(r:Row){return (r.catalog_aliases||[]).flatMap(a=>[a.name,a.display,a.code,a.legacy]).filter(Boolean) as string[];}
export function CatalogMenu({row,open}:{row:Row;open:(item:Selection)=>void}){
 return <span className="catalog-menu"><RecipeRowMenu label={titleOf(row)+' 的操作'}>{(Object.keys(actions) as Action[]).map(action=>
  <button key={action} type="button" className={action==='delete'?'catalog-danger':''} onClick={()=>open({row,action})}>{actions[action]}</button>)}</RecipeRowMenu></span>;
}
function Summary({row,heading}:{row:Row;heading:string}){
 return <div className="catalog-summary"><small>{heading}</small><strong>{titleOf(row)}</strong>
 <span>{row.item_code} · {row.supplier_name}</span><span>{catalogOriginalPrice(row)==null?'待補原價':'原價 $'+catalogOriginalPrice(row)}／{row.purchase_unit} {row.specification}</span><small>{row.listed_purchase_date}</small></div>;
}
export function CatalogDialog({selection,rows,storeId,close,updated}:{selection:Selection;rows:Row[];storeId:string;close:()=>void;updated:(rows:Row[],keeper?:Row)=>void}){
 const {row,action}=selection;
 const [name,setName]=useState(titleOf(row));
 const [alias,setAlias]=useState(row.store_alias||'');
 const [term,setTerm]=useState(titleOf(row).split(/[（(]/)[0]);
 const [target,setTarget]=useState<Row>();
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const matches=rows.filter(r=>!r.archived&&r.can_manage&&r.source_row!==row.source_row&&r.item_code&&r.category===row.category&&r.purchase_unit===row.purchase_unit&&r.specification.trim()===row.specification.trim()
  &&[r.item_name,titleOf(r),r.item_code,r.supplier_name,...aliases(r)].join(' ').toLowerCase().includes(term.trim().toLowerCase())).slice(0,20);
 const used=row.listed_price!=null||!!row.listed_purchase_date||!!row.catalog_aliases?.length;
 async function submit(){
  if(busy||action==='merge'&&!target)return;
  setBusy(true);setError('');
  try{
   const values=action==='edit'?{shared_title:1,display_name:name.trim(),store_alias:alias.trim(),purchase_unit:row.purchase_unit,specification:row.specification,category:row.category}
    :{target_row:target?.source_row,target_revision:target?.revision??0};
   const result=await supabase.rpc('manage_purchase_catalog_item' as never,{p_store_id:storeId,p_row:row.source_row,p_revision:row.revision??0,p_action:action,p_values:values} as never).abortSignal(AbortSignal.timeout(45000));
   if(result.error)throw result.error;
   if(!Array.isArray(result.data))throw Error('READ_FAILED');
   const refreshed=result.data as Row[];
   updated(refreshed,refreshed.find(r=>r.source_row===(target?.source_row??row.source_row)&&!r.archived));close();
  }catch(e){
   const msg=(e as Error)?.message;
   setError(msg==='CATALOG_IN_USE'?'已有使用紀錄，請改用移至歷史。':msg==='CATALOG_INCOMPATIBLE'?'規格、換算或資料版本不同，請重新核對。':msg==='REVISION_CONFLICT'?'品項已變更，請重新讀取。':'未確認儲存結果，請核對價格表。');
  }finally{setBusy(false);}
 }
 return <RecipeModal title={actions[action]} busy={busy} onClose={close} className="catalog-dialog">
 <div className="catalog-body">
 <div className="catalog-pair"><Summary row={row} heading={action==='merge'?'併入後停用':'目前品項'}/>
 {target&&<><span>→</span><Summary row={target} heading="保留主品項"/></>}</div>
 {action==='merge'&&(!target?<><label>選擇保留的品項<input data-initial-focus placeholder="搜尋品名、品號或供應商" value={term} onChange={e=>setTerm(e.target.value)}/></label>
 <div className="catalog-choices">{matches.map(r=><button key={r.source_row} type="button" onClick={()=>setTarget(r)}>{titleOf(r)} · {r.item_code} · {r.supplier_name} · {r.specification} {r.purchase_unit}</button>)}
 {!matches.length&&<p>查無相同分類、單位及規格的品項。</p>}</div></>:<>
 <button type="button" className="text-button" disabled={busy} onClick={()=>setTarget(undefined)}>重選主品項</button>
 <p>兩店共用「{titleOf(target)}」。保留原品名與品號供搜尋，依最近進貨日期帶入價格。原始貨單與歷史紀錄不變。</p></>)}
 {action==='edit'&&<>
  <label>正式品名（兩店共用）<input data-initial-focus maxLength={300} disabled={busy} value={name} onChange={e=>setName(e.target.value)}/></label>
  {row.category==='酒水'&&<label>本店別名<input maxLength={120} disabled={busy} value={alias} placeholder="選填" onChange={e=>setAlias(e.target.value)}/></label>}
  <small>舊名仍可搜尋，歷史貨單保留原文。</small>
 </>}
 {action==='archive'&&<p>兩店快選將隱藏這個品項，可從價格表歷史紀錄恢復。</p>}
 {action==='delete'&&<p>{used?'已有進價或合併紀錄，請改用移至歷史。':'確認從兩店價格表刪除此品項？原編號不再配發。'}</p>}
 {error&&<p role="alert">{error}</p>}
 <footer><button type="button" className="shell-secondary" disabled={busy} onClick={close}>取消</button>
 <button type="button" className="catalog-confirm" disabled={busy||action==='merge'&&!target||action==='edit'&&!name.trim()||action==='delete'&&used} onClick={()=>void submit()}>{busy?'處理中…':({edit:'儲存',merge:'確認合併',archive:'確認移至歷史',delete:'確認刪除'})[action]}</button></footer>
 </div></RecipeModal>;
}
