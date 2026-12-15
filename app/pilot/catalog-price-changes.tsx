'use client';
import {Fragment,useState} from 'react';
import ReceiptOriginalDialog from './receipt-original-dialog';
import CatalogPriceReview from './catalog-price-review';
import {reviewFor,catalogChanges,priceRange,type Period} from '@/lib/catalog-price-history';
import type {PurchaseBaselineRow} from './purchase-baseline-table';
import './catalog-price-changes.css';

const money=(n:number)=>'$'+Math.abs(n).toLocaleString('zh-TW',{maximumFractionDigits:4});
const signed=(n:number)=>(n>0?'+':n<0?'−':'')+money(n);
const percent=(n:number)=>(n>0?'+':'')+n.toFixed(2)+'%';
const tone=(n:number)=>n>0?'cp-up':n<0?'cp-down':'cp-flat';
export default function CatalogPriceChanges({items,storeId,onReview}:{items:PurchaseBaselineRow[];storeId:string;onReview:(start:string,end:string,review:import('@/lib/catalog-price-history').PriceReview)=>void}){
 const editable=items.some(item=>item.can_manage);
 const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'});
 const [period,setPeriod]=useState<Period>('3'),[from,setFrom]=useState(()=>priceRange(today,'3')),[to,setTo]=useState(today);
 const [store,setStore]=useState(''),[search,setSearch]=useState(''),[direction,setDirection]=useState('all'),[sort,setSort]=useState('desc'),[expanded,setExpanded]=useState('');
 const [status,setStatus]=useState('all'),[batch,setBatch]=useState('');
 const rows=catalogChanges(items,from,to,store,search,direction,sort).filter(r=>{
  const {review,quiet}=reviewFor(r.opening,r.latest);
  return !(direction==='alert'&&quiet)&&(status==='all'||!!review===(status==='done'));
 });
 const stores=[...new Set(items.flatMap(item=>item.purchase_history?.map(p=>p.store)||[]))].sort();
 return <section className="cp-changes">
  <div className="cp-filters">
   <input aria-label="搜尋價格漲跌" type="search" placeholder="搜尋品名、品號或供應商" value={search} onChange={e=>setSearch(e.target.value)}/>
   <select aria-label="門市" value={store} onChange={e=>setStore(e.target.value)}><option value="">{stores.length===2?'兩店合併':'全部可見門市'}</option>{stores.map(s=><option key={s}>{s}</option>)}</select>
   <select aria-label="比較期間" value={period} onChange={e=>{const v=e.target.value as Period;setPeriod(v);if(v!=='custom'){setFrom(priceRange(today,v));setTo(today);}}}>
    <option value="month">本月</option><option value="3">近三個月</option><option value="6">近半年</option><option value="custom">自訂日期</option>
   </select>
   {period==='custom'&&<><input type="date" aria-label="開始日期" max={to} value={from} onChange={e=>setFrom(e.target.value)}/><input type="date" aria-label="結束日期" min={from} value={to} onChange={e=>setTo(e.target.value)}/></>}
   <select aria-label="漲跌方向" value={direction} onChange={e=>setDirection(e.target.value)}><option value="all">全部異動</option><option value="up">漲價</option><option value="down">降價</option><option value="alert">漲幅超過 10%</option></select>
   <select aria-label="核對狀態" value={status} onChange={e=>setStatus(e.target.value)}><option value="all">全部狀態</option><option value="pending">待確認</option><option value="done">已確認</option></select>
   <select aria-label="排序" value={sort} onChange={e=>setSort(e.target.value)}><option value="desc">漲幅最高</option><option value="asc">降幅最高</option><option value="date">最近進貨</option></select>
  </div>
  {!from||!to||from>to?<p role="alert">請確認開始及結束日期。</p>:<>
  <p className="cp-summary">{from} 至 {to}　共 {rows.length} 項異動　·　期初採用區間前最後進價，無紀錄時採用區間內首筆。</p>
  <div className="cp-scroll"><table><thead><tr>{['食材／品號','供應商','期初進價','最新進價','累計價差','累計漲跌幅','異動原因','核對狀態'].map(t=><th key={t}>{t}</th>)}</tr></thead>
  <tbody>{rows.map(r=>{
   const open=r.id===expanded;
   const {review,quiet}=reviewFor(r.opening,r.latest);
   const warn=r.alert&&!quiet;
   return <Fragment key={r.id}><tr className={open?'cp-main open':'cp-main'} onClick={()=>setExpanded(open?'':r.id)}>
    <td><button type="button" aria-expanded={open} aria-label={r.name+(open?'，收合貨單差異':'，查看貨單差異')}><span aria-hidden>{open?'▾':'▸'}</span> {r.name}<small>{r.code}{r.spec&&!r.name.includes(r.spec)?' · '+r.spec:''}</small></button></td>
    <td>{r.supplier}</td>
    {[r.opening,r.latest].map((p,i)=><td key={i}>{money(p.price)} / {r.unit}<small>{p.date}</small></td>)}
    <td className={quiet?'cp-flat':tone(r.delta)}>{signed(r.delta)}</td>
    <td className={quiet?'cp-flat':tone(r.delta)}><span className={warn?'cp-alert':''}>{warn?'▲ ':''}{percent(r.percent)}</span></td>
    <td>{review?.reason??''}</td>
    <td><span className={review?'cp-done':'cp-pending'}>{review?'已確認':'待確認'}</span></td>
   </tr>
   {open&&<tr><td colSpan={8}><div className="cp-history">
    <CatalogPriceReview key={JSON.stringify([r.opening.token,r.latest.token,review?.revision])}
     editable={editable} storeId={storeId} code={r.code!}
     opening={r.opening} latest={r.latest} unit={r.unit} view={setBatch}
     onSave={value=>onReview(r.opening.token!,r.latest.token!,value)}/>
    <strong>進貨紀錄</strong>
    <table><thead><tr>{['進貨日期','門市','進價 / '+r.unit,'較上次價差','較上次漲跌幅','原單'].map(t=><th key={t}>{t}</th>)}</tr></thead>
    <tbody>{r.history.map((h,i)=><tr key={i}><td>{h.date}{h.opening?'（期初）':''}</td><td>{h.store}</td><td>{money(h.price)}</td>
    <td className={quiet&&i===0?'cp-flat':tone(h.change?.delta||0)}>{h.change?signed(h.change.delta):'—'}</td>
    <td className={quiet&&i===0?'cp-flat':tone(h.change?.delta||0)}>{h.change?percent(h.change.percent):'—'}</td><td>{h.batch?<button type="button" className="text-button" onClick={()=>setBatch(h.batch!)}>查看原單</button>:'—'}</td></tr>)}</tbody></table>
   </div></td></tr>}
   </Fragment>;
  })}</tbody></table></div>
  {!rows.length&&<p role="status">此期間沒有符合條件的進價異動。</p>}
  </>}
  {batch&&<ReceiptOriginalDialog batchId={batch} onClose={()=>setBatch('')}/>}
 </section>;
}
