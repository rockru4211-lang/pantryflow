'use client';
import {Fragment,useState} from 'react';
import {catalogChanges,priceRange,type Period} from '@/lib/catalog-price-history';
import type {PurchaseBaselineRow} from './purchase-baseline-table';
import './catalog-price-changes.css';

const money=(n:number)=>'$'+Math.abs(n).toLocaleString('zh-TW',{maximumFractionDigits:4});
const signed=(n:number)=>(n>0?'+':n<0?'−':'')+money(n);
const percent=(n:number)=>(n>0?'+':'')+n.toFixed(2)+'%';
const tone=(n:number)=>n>0?'cp-up':n<0?'cp-down':'cp-flat';
export default function CatalogPriceChanges({items}:{items:PurchaseBaselineRow[]}){
 const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'});
 const [period,setPeriod]=useState<Period>('3'),[from,setFrom]=useState(()=>priceRange(today,'3')),[to,setTo]=useState(today);
 const [store,setStore]=useState(''),[search,setSearch]=useState(''),[direction,setDirection]=useState('all'),[sort,setSort]=useState('desc'),[expanded,setExpanded]=useState('');
 const rows=catalogChanges(items,from,to,store,search,direction,sort);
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
   <select aria-label="排序" value={sort} onChange={e=>setSort(e.target.value)}><option value="desc">漲幅最高</option><option value="asc">降幅最高</option><option value="date">最近進貨</option></select>
  </div>
  {!from||!to||from>to?<p role="alert">請確認開始及結束日期。</p>:<>
  <p className="cp-summary">{from} 至 {to}　共 {rows.length} 項異動　·　期初採用區間前最後進價，無紀錄時採用區間內首筆。</p>
  <div className="cp-scroll"><table><thead><tr>{['食材／品號','供應商','期初進價','最新進價','累計價差','累計漲跌幅'].map(t=><th key={t}>{t}</th>)}</tr></thead>
  <tbody>{rows.map(r=>{
   const open=r.id===expanded;
   return <Fragment key={r.id}><tr className={open?'cp-main open':'cp-main'} onClick={()=>setExpanded(open?'':r.id)}>
    <td><button type="button" aria-expanded={open}><span aria-hidden>{open?'▾':'▸'}</span> {r.name}<small>{r.code}{r.spec&&!r.name.includes(r.spec)?' · '+r.spec:''}</small></button></td>
    <td>{r.supplier}</td>
    {[r.opening,r.latest].map((p,i)=><td key={i}>{money(p.price)} / {r.unit}<small>{p.date}</small></td>)}
    <td className={tone(r.delta)}>{signed(r.delta)}</td>
    <td className={tone(r.delta)}><span className={r.alert?'cp-alert':''}>{r.alert?'▲ ':''}{percent(r.percent)}</span></td>
   </tr>
   {open&&<tr><td colSpan={6}><div className="cp-history">
    <strong>進貨紀錄</strong>
    <table><thead><tr>{['進貨日期','門市','進價 / '+r.unit,'較上次價差','較上次漲跌幅'].map(t=><th key={t}>{t}</th>)}</tr></thead>
    <tbody>{r.history.map((h,i)=><tr key={i}><td>{h.date}{h.opening?'（期初）':''}</td><td>{h.store}</td><td>{money(h.price)}</td>
    <td className={tone(h.change?.delta||0)}>{h.change?signed(h.change.delta):'—'}</td>
    <td className={tone(h.change?.delta||0)}>{h.change?percent(h.change.percent):'—'}</td></tr>)}</tbody></table>
   </div></td></tr>}
   </Fragment>;
  })}</tbody></table></div>
  {!rows.length&&<p role="status">此期間沒有符合條件的進價異動。</p>}
  </>}
 </section>;
}
