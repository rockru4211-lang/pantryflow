'use client';
import {useState} from 'react';
import {supabase} from '@/lib/supabase-browser';
import RecipeModal from './recipe-modal';
import type {PurchaseBaselineRow as Row} from './purchase-baseline-table';
import './catalog-actions.css';

const pieces=(r:Row)=>r.pack_count||Number(r.purchase_unit.normalize('NFKC').match(/\((\d+)\)/)?.[1]||'')||1;
const key=(v:string)=>v.normalize('NFKC').toLowerCase().replace(/\s/g,'');
const label=(r:Row)=>[r.item_code,r.item_name,r.specification,r.purchase_unit,r.supplier_name].join(' · ');
export default function PackDialog({row,rows,storeId,close,updated}:{row:Row;rows:Row[];storeId:string;close:()=>void;updated:(r:Row[])=>void}){
 const detach=!!row.pack_parent&&row.source_row!==row.pack_parent;
 const [main,setMain]=useState<Row|undefined>(rows.find(r=>detach&&r.source_row===row.pack_parent));
 const [term,search]=useState('');
 const [count,setCount]=useState(String(pieces(row))),[base,setBase]=useState('');
 const [unit,setUnit]=useState(row.pack_unit||row.item_name.match(/\d+\s*(瓶|罐|包|袋|盒|塊)/)?.[1]||'瓶');
 const [busy,wait]=useState(false),[error,fail]=useState('');
 const matches=rows.filter(r=>r.can_manage&&!r.archived&&r.source_row!==row.source_row&&(!r.pack_parent||r.source_row===r.pack_parent)&&
  r.category===row.category&&key(r.specification)===key(row.specification)&&key(label(r)).includes(key(term)));
 const valid=[count,base].every(v=>Number.isInteger(+v)&&+v>0&&+v<=100000);
 async function submit(){
  if(!main||busy||(!detach&&!valid))return;
  wait(true);fail('');
  try{
   const result=await supabase.rpc('link_catalog_pack' as never,{p_store_id:storeId,p_pack:{
    action:detach?'unlink':'link',source:row.source_row,main:main.source_row,revision:row.revision??0,mainRevision:main.revision??0,
    pieces:+count,mainPieces:detach?pieces(main):+base,unit,
   }} as never);
   if(result.error||!Array.isArray(result.data))throw Error();
   updated(result.data as Row[]);close();
  }catch{fail('未確認儲存結果，請重新讀取後核對品號、規格與包裝數。');}finally{wait(false);}
 }
 return <RecipeModal title={detach?'解除包裝合併':'合併包裝'} busy={busy} onClose={close} className="catalog-dialog">
  <div className="catalog-body"><div className="catalog-summary"><small>目前包裝</small><strong>{label(row)}</strong></div>
   {!main?<><label>選擇保留的主品號<input data-initial-focus placeholder="搜尋品名、品號或供應商" value={term} onChange={e=>search(e.target.value)}/></label>
    <div className="catalog-choices">{matches.slice(0,40).map(r=><button key={r.source_row} onClick={()=>{setMain(r);setBase(String(pieces(r)));if(r.pack_unit)setUnit(r.pack_unit);}}>{label(r)}</button>)}
    {!matches.length&&<p>查無相同分類及規格的主品項。</p>}</div></>:<>
    <div className="catalog-summary"><small>主品號</small><strong>{label(main)}</strong></div>
    {detach?<p>恢復此包裝原品號，歷史貨單不變。</p>:<>
     <label>共同計價單位　<select value={unit} disabled={busy||!!main.pack_unit} onChange={e=>setUnit(e.target.value)}>{['瓶','罐','包','塊','盒','袋','支','顆','個','桶'].map(u=><option key={u}>{u}</option>)}</select></label>
     {[main,row].map((r,i)=><label key={r.source_row}>{r.item_code}　每{r.purchase_unit}含幾{unit}？
      <input disabled={busy||!!r.pack_count} type="number" min="1" max="100000" value={i?count:base} onChange={e=>(i?setCount:setBase)(e.target.value)}/>
      {valid&&r.listed_price!=null&&<small>每{unit} NT$ {(r.listed_price/Number(i?count:base)).toFixed(2)}</small>}</label>)}
     <p>請確認品牌、容量及年份相同。兩店共用品號，各包裝的進價與原始貨單都會保留。</p>
     <button className="text-button" disabled={busy} onClick={()=>setMain(undefined)}>重選主品號</button>
    </>}
   </>}
   {error&&<p role="alert">{error}</p>}
   <footer><button className="shell-secondary" disabled={busy} onClick={close}>取消</button>
    <button className="catalog-confirm" disabled={!main||busy||!detach&&!valid} onClick={()=>void submit()}>{busy?'儲存中…':detach?'確認解除':'確認合併包裝'}</button></footer>
  </div>
 </RecipeModal>;
}
