'use client';
import {useState} from 'react';
import RecipeModal from './recipe-modal';
import {supabase} from '@/lib/supabase-browser';
import type {PurchaseBaselineRow as Row} from './purchase-baseline-table';
import './catalog-count-settings.css';

export type CountRule={src:number;code:string;shared:boolean|null;local_value:boolean|null;shared_rev:number;local_rev:number;by_category:boolean;included:boolean};
const status=(value:boolean)=>value?'列入盤點':'不列入盤點';
export default function CatalogCountSettings({rows,storeId,storeName,close,update}:{
 rows:Row[];storeId:string;storeName:string;close:()=>void;update:(rules:CountRule[])=>void;
}){
 const [local,setLocal]=useState(false),[selected,set]=useState(new Set<string>()),[busy,wait]=useState(false);
 const [action,change]=useState(''),[error,fail]=useState('');
 const unique=new Map<string,Row>();
 for(const r of rows)if(r.count_rule&&r.can_manage&&!r.archived&&!unique.has(r.count_rule.code))unique.set(r.count_rule.code,r);
 const included=action==='reset'?null:action==='yes';
 const scope=local?'僅 '+storeName:'兩店共用';
 async function save(){
  if(!selected.size||!action||busy)return;
  wait(true);fail('');
  try{
   const items=[...selected].map(code=>{
    const r=unique.get(code)!.count_rule!;
    return {code,src:r.src,revision:local?r.local_rev:r.shared_rev};
   });
   const {data,error}=await supabase.rpc('save_catalog_count_rules' as never,{
    p_store_id:storeId,p_local:local,p_included:included,p_items:items
   } as never).abortSignal(AbortSignal.timeout(30000));
   if(error?.code==='40001'){fail('盤點設定已變更，請重新載入價格表後再試。');return;}
   if(error||!Array.isArray(data))throw Error();
   update(data as CountRule[]);
  }catch{fail('未確認儲存結果，請重新讀取價格表核對。');}finally{wait(false);}
 }
 return <RecipeModal title="盤點設定" busy={busy} onClose={close} className="catalog-dialog">
  <div className="count-policy">
   <p>依價格表篩選結果顯示。門市設定優先，從下次新盤點生效。</p>
   <div className="count-choices">
    <select aria-label="設定範圍" disabled={busy} value={local?'local':'shared'} onChange={e=>{setLocal(e.target.value==='local');change('');}}>
     <option value="shared">兩店共用</option><option value="local">僅 {storeName}</option>
    </select>
    <select aria-label="變更盤點設定" disabled={busy} value={action} onChange={e=>change(e.target.value)}>
     <option value="">選擇設定</option><option value="yes">列入盤點</option><option value="no">不列入盤點</option>
     <option value="reset">{local?'恢復兩店共用':'恢復分類預設'}</option>
    </select>
   </div>
   <label><input type="checkbox" disabled={busy} checked={!!unique.size&&selected.size===unique.size}
    onChange={e=>set(new Set(e.target.checked?unique.keys():[]))}/>全選目前結果（{unique.size}）</label>
   <div className="count-rule-list">{[...unique].map(([code,row])=>{
    const r=row.count_rule!;
    const now=local?r.included:r.shared??r.by_category;
    const next=included??(local?r.shared??r.by_category:r.by_category);
    return <label key={code}>
     <input type="checkbox" checked={selected.has(code)} disabled={busy} onChange={e=>{const n=new Set(selected);if(e.target.checked)n.add(code);else n.delete(code);set(n);}}/>
     <span>{row.pack_name||row.display_name||row.item_name}<small>{code} · {row.supplier_name} · {row.specification}
      {r.local_value!=null?' · '+storeName+' 已指定'+status(r.local_value):r.shared!=null?' · 兩店指定':' · 分類預設'}</small></span>
     <span>{status(now)}{action&&selected.has(code)&&next!==now&&<small>→ {status(next)}</small>}</span>
    </label>;
   })}</div>
   {error&&<p role="alert">{error}</p>}
   <footer><button className="shell-secondary" disabled={busy} onClick={close}>取消</button>
    <button className="shell-primary" disabled={busy||!selected.size||!action} onClick={()=>void save()}>{busy?'儲存中…':'儲存 · '+scope+'（'+selected.size+'）'}</button></footer>
  </div>
 </RecipeModal>;
}
