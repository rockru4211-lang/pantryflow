'use client';
import {useState} from 'react';
import {supabase} from '@/lib/supabase-browser';
import {operationDeadline} from '@/lib/operation-deadline';
import {priceCause,reviewFor,type PriceReview,type PurchasePoint} from '@/lib/catalog-price-history';

const reasons=['廠商調漲','廠商調降','前次優惠','本次折扣','季節性波動','規格變更','貨單輸入錯誤','其他'];
const cash=(n:number)=>'$'+n.toLocaleString('zh-TW',{maximumFractionDigits:4});
type Props={previous:boolean;storeId:string;code:string;unit:string;opening:PurchasePoint;latest:PurchasePoint;editable:boolean;
 view:(id:string)=>void;onSave:(value:PriceReview)=>void};
export default function CatalogPriceReview({previous,storeId,code,unit,opening,latest,editable,view,onSave}:Props){
 const {review}=reviewFor(opening,latest);
 const cause=priceCause(opening,latest);
 const {before,after,delta,rate,base,saving}=cause;
 const [reason,setReason]=useState(review?.reason||cause.reason),[note,setNote]=useState(review?.note??(cause.tone==='mixed'?cause.label:''));
 const prior=previous?'前次':'期初';
 const pct=(value:number)=>Number(value.toFixed(2))+'%';
 const signed=(value:number|null)=>value===null?'—':value===0?'不變':(value>0?'+':'−')+cash(Math.abs(value));
 const effect=delta===0?'實際進價不變':('每'+unit+(delta>0?'多付 ':'少付 ')+cash(Math.abs(delta)));
 const hint=!before||!after?'原價資料不足或與進價不符，請核對原單。':
  cause.tone==='discount'?'原價不變，折扣從 '+pct(before.rate)+(delta>0?' 降至 ':' 升至 ')+pct(after.rate)+'，'+effect+'。':
  cause.group==='期間波動'?'期間曾有異動，目前已回到期初價格。':cause.label+'，'+effect+'。';
 const [busy,setBusy]=useState(false),[error,setError]=useState('');

 const unchanged=reason===review?.reason&&note.trim()===review.note;
 async function save(){
  if(!editable||busy||!reason||unchanged)return;
  setBusy(true);setError('');
  try{
   const result=await operationDeadline<{error:{code:string}|null;data:PriceReview|null}>(signal=>supabase.rpc('review_cp_price' as never,{
    p_store_id:storeId,p_code:code,p_opening:opening.token,p_latest:latest.token,
    p_reason:reason,p_note:note.trim(),p_revision:review?.revision||0,
   } as never).abortSignal(signal));
   if(result.error?.code==='40001'){setError('進價或核對紀錄已更新，請重新整理後核對。');return;}
   if(result.error||!result.data)throw Error();
   onSave(result.data);
  }catch{setError('未能確認儲存結果，請重試。');}
  finally{setBusy(false);}
 }
 return <div className="cp-review">
  <header className="cp-difference-title">
   <strong>貨單差異</strong>
   {editable&&<button type="button" disabled={!reason||busy||unchanged||!opening.token||!latest.token} onClick={save}>
    {busy?'儲存中…':unchanged?'已確認':'確認差異'}</button>}
  </header>
  <p className="cp-hint">{hint}</p>
  <table className="cp-compare">
   <thead><tr><th>比較項目</th><th>{prior}進貨　{opening.date} · {opening.store}</th><th>本次進貨　{latest.date} · {latest.store}</th><th>差異</th></tr></thead>
   <tbody>
    <tr><td>原單價</td>{[before,after].map((v,i)=><td key={i}>{v?cash(v.base):'未記錄'}</td>)}<td>{signed(base)}</td></tr>
    <tr><td>折扣比例</td>{[before,after].map((v,i)=><td key={i}>{v?pct(v.rate):'—'}</td>)}<td>{rate===null?'—':Math.abs(rate)<0.01?'不變':(rate>0?'增加 ':'減少 ')+Number(Math.abs(rate).toFixed(2))+' 個百分點'}</td></tr>
    <tr><td>每{unit}折抵</td>{[before,after].map((v,i)=><td key={i}>{v?cash(v.saving):'—'}</td>)}<td>{signed(saving)}</td></tr>
    <tr className="cp-effective"><td>實際進價</td><td>{cash(opening.price)}</td><td>{cash(latest.price)}</td><td className={delta>0?'cp-up':delta<0?'cp-down':'cp-flat'}>{signed(delta)}</td></tr>
    <tr><td>原單</td>{[opening,latest].map((p,i)=><td key={i}>{p.batch?<button type="button" className="text-button" onClick={()=>view(p.batch!)}>查看{i?'本次':prior}原單 ↗</button>:'無連結原單'}</td>)}<td/></tr>
   </tbody>
  </table>
  {editable&&(!opening.token||!latest.token)&&<small>缺少貨單識別資料，無法儲存核對結果。</small>}
  <details className="cp-adjust" open={!cause.reason&&!review||undefined}>
   <summary>{review?'已核對 · '+review.reason:!cause.reason?'請選擇核對原因':'調整核對原因或備註'}</summary>
   <div className="cp-notes">
    <label>核對原因<select disabled={busy||!editable} value={reason} onChange={e=>setReason(e.target.value)}>
     <option value="">請選擇原因</option>{reasons.map(s=><option key={s}>{s}</option>)}</select></label>
    <label>備註<input maxLength={500} disabled={busy||!editable} value={note} placeholder="補充說明（選填）" onChange={e=>setNote(e.target.value)}/></label>
   </div>
  </details>
  {error&&<p role="alert">{error}</p>}
 </div>;
}
