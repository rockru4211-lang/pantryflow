'use client';
import {useState} from 'react';
import {supabase} from '@/lib/supabase-browser';
import {operationDeadline} from '@/lib/operation-deadline';
import {discountHint,reviewFor,type PriceReview,type PurchasePoint} from '@/lib/catalog-price-history';

const reasons=['廠商調漲','廠商調降','前次優惠','本次折扣','季節性波動','規格變更','貨單輸入錯誤','其他'];
const cash=(n:number)=>'$'+n.toLocaleString('zh-TW',{maximumFractionDigits:4});
type Props={storeId:string;code:string;unit:string;opening:PurchasePoint;latest:PurchasePoint;editable:boolean;
 view:(id:string)=>void;onSave:(value:PriceReview)=>void};
export default function CatalogPriceReview({storeId,code,unit,opening,latest,editable,view,onSave}:Props){
 const {review}=reviewFor(opening,latest);
 const [reason,setReason]=useState(review?.reason||''),[note,setNote]=useState(review?.note||'');
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const hint=discountHint(opening,latest);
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
  <div className="cp-pair">{[opening,latest].map((p,i)=><section key={i}>
   <header><strong>{i?'最新貨單':'期初貨單'}　{p.date}　{p.store}</strong>
    {p.batch?<button type="button" className="text-button" onClick={()=>view(p.batch!)}>查看原單 ↗</button>:<small>無連結原單</small>}</header>
   <div>商品原價<span>{p.base==null?'未記錄':cash(p.base)}</span></div>
   <div>每{unit}折扣<span>{p.base==null?'未記錄':p.base===p.price?'無折扣紀錄':'−'+cash(p.base-p.price)}</span></div>
   <div><strong>實際進價</strong><strong>{cash(p.price)} / {unit}</strong></div>
  </section>)}</div>
  {hint&&<p className="cp-hint">{hint}</p>}
  <div className="cp-notes">
   <label>異動原因<select disabled={busy||!editable} value={reason} onChange={e=>setReason(e.target.value)}>
    <option value="">請選擇原因</option>{reasons.map(s=><option key={s}>{s}</option>)}</select></label>
   <label>備註<input maxLength={500} disabled={busy||!editable} value={note} placeholder="補充說明（選填）" onChange={e=>setNote(e.target.value)}/></label>
   {editable&&<button type="button" disabled={!reason||busy||unchanged||!opening.token||!latest.token} onClick={save}>
    {busy?'儲存中…':unchanged?'已確認':'儲存並確認'}</button>}
  </div>
  {error&&<p role="alert">{error}</p>}
 </div>;
}
