'use client';
import {Fragment,useState} from 'react';
import ReceiptOriginalDialog from './receipt-original-dialog';
import CatalogPriceReview from './catalog-price-review';
import {causeGroups,reviewFor,catalogChanges,priceRange,type Period} from '@/lib/catalog-price-history';
import type {PurchaseBaselineRow} from './purchase-baseline-table';
import CatalogMarketTable from './catalog-market-table';
import ModeSettings,{usePriceModes} from './catalog-mode-settings';
import {modes,modeFor,type PriceMode} from '@/lib/catalog-market';
import './catalog-price-changes.css';

const money=(n:number)=>'$'+Math.abs(n).toLocaleString('zh-TW',{maximumFractionDigits:4});
const signed=(n:number)=>(n>0?'+':n<0?'−':'')+money(n);
const percent=(n:number)=>(n>0?'+':'')+n.toFixed(1)+'%';
const tone=(n:number)=>n>0?'cp-up':n<0?'cp-down':'cp-flat';
export default function CatalogPriceChanges({items,storeId,onReview}:{items:PurchaseBaselineRow[];storeId:string;onReview:(start:string,end:string,review:import('@/lib/catalog-price-history').PriceReview)=>void}){
 const editable=items.some(item=>item.can_manage);
 const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'});
 const [period,setPeriod]=useState<Period>('3'),[from,setFrom]=useState(()=>priceRange(today,'3')),[to,setTo]=useState(today);
 const [store,setStore]=useState(''),[search,setSearch]=useState(''),[direction,setDirection]=useState('all'),[sort,setSort]=useState('desc'),[expanded,setExpanded]=useState('');
 const [status,setStatus]=useState('all'),[batch,setBatch]=useState('');
 const [cause,setCause]=useState('all');
 const [comparison,setComparison]=useState<'previous'|'period'>('previous');
 const previous=comparison==='previous';
 const {settings,error,reload,update}=usePriceModes(storeId);
 const [mode,setMode]=useState<PriceMode>('一般食材'),[supplier,setSupplier]=useState(''),[weeks,setWeeks]=useState(4),[config,setConfig]=useState(false);
 const market=mode==='蔬果時價',wine=mode==='酒水';
 if(!settings)return error?<p role="alert">{error}<button type="button" onClick={reload}>重新讀取</button></p>:<p role="status">讀取價格分類中…</p>;
 const visible=items.filter(i=>!i.archived&&modeFor(i,settings)===mode);
 const suppliers=[...new Set(visible.map(i=>i.supplier_name))].sort((a,b)=>a.localeCompare(b,'zh-TW'));
 const selected=visible.filter(i=>!supplier||i.supplier_name===supplier);
 const rows=catalogChanges(market?[]:selected,from,to,store,search,direction,sort,wine,comparison).filter(r=>{
  const {review,quiet}=reviewFor(r.opening,r.latest);
  return (cause==='all'||cause===r.cause.group)&&!(direction==='alert'&&!wine&&quiet)&&(status==='all'||!!review===(status==='done'));
 });
 const stores=[...new Set(items.flatMap(item=>item.purchase_history?.map(p=>p.store)||[]))].sort();
 return <section className="cp-changes">
  <div className="market-toolbar">
   <div role="group" aria-label="價格分析分類">{modes.map(t=><button type="button" key={t} aria-pressed={t===mode} onClick={()=>{
    if(mode===t)return;
    const period=t==='酒水'?'6':'3';setPeriod(period);setFrom(priceRange(today,period));setTo(today);setMode(t);
    setCause('all');setSupplier('');setSearch('');setDirection('all');setStatus('all');setExpanded('');setSort('desc');setWeeks(4);
   }}>{t}</button>)}</div>
   <span>{market?'週漲幅超過 30% 提醒':wine?'商品原價異動提醒':'漲幅超過 10% 提醒'}</span>
   {editable&&<button type="button" className="shell-secondary" aria-expanded={config} onClick={()=>setConfig(!config)}>分類設定</button>}
  </div>
  {config&&editable&&<ModeSettings items={items} storeId={storeId} settings={settings} update={v=>{update(v);setSupplier('');}} onClose={()=>setConfig(false)}/>}
  <div className="cp-filters">
   <input aria-label="搜尋價格漲跌" type="search" placeholder="搜尋品名、品號或供應商" value={search} onChange={e=>setSearch(e.target.value)}/>
   <select aria-label="門市" value={store} onChange={e=>setStore(e.target.value)}><option value="">{stores.length===2?'兩店合併':'全部可見門市'}</option>{stores.map(s=><option key={s}>{s}</option>)}</select>
   <select aria-label="供應商" value={supplier} onChange={e=>setSupplier(e.target.value)}><option value="">全部供應商</option>{suppliers.map(s=><option key={s}>{s}</option>)}</select>
   {market?<select aria-label="走勢期間" value={weeks} onChange={e=>setWeeks(Number(e.target.value))}><option value={4}>近四週</option><option value={8}>近八週</option><option value={12}>近十二週</option></select>:<>
   <select aria-label="比較方式" value={comparison} onChange={e=>{setCause('all');setComparison(e.target.value==='period'?'period':'previous');setExpanded('');}}>
    <option value="previous">最近兩筆</option><option value="period">期間累計</option>
   </select>
   <select aria-label="比較期間"  value={period} onChange={e=>{const v=e.target.value as Period;setPeriod(v);if(v!=='custom'){setFrom(priceRange(today,v));setTo(today);}}}>
    <option value="month">本月</option><option value="3">近三個月</option><option value="6">近半年</option><option value="custom">自訂日期</option>
   </select>
   {period==='custom'&&<><input type="date" aria-label="開始日期" max={to} value={from} onChange={e=>setFrom(e.target.value)}/><input type="date" aria-label="結束日期" min={from} value={to} onChange={e=>setTo(e.target.value)}/></>}
   <select aria-label="漲跌方向" value={direction} onChange={e=>setDirection(e.target.value)}><option value="all">全部異動</option><option value="up">漲價</option><option value="down">降價</option><option value="alert">{wine?'原價異動':'漲幅超過 10%'}</option></select>
   <select aria-label="異動原因" value={cause} onChange={e=>setCause(e.target.value)}><option value="all">全部原因</option>{causeGroups.filter(c=>!previous||c!=='期間波動').map(c=><option key={c}>{c}</option>)}</select>
   <select aria-label="核對狀態"  value={status} onChange={e=>setStatus(e.target.value)}><option value="all">全部狀態</option><option value="pending">待確認</option><option value="done">已確認</option></select>
   </>}
   <select aria-label="排序" value={sort} onChange={e=>setSort(e.target.value)}><option value="desc">漲幅最高</option><option value="asc">降幅最高</option><option value="date">最近進貨</option></select>
  </div>
  {market?<CatalogMarketTable items={selected} today={today} weeks={weeks} store={store} search={search} sort={sort} view={setBatch}/>:!from||!to||from>to?<p role="alert">請確認開始及結束日期。</p>:<>
  <p className="cp-summary">{from} 至 {to}　共 {rows.length} 項異動　·　{previous?'比較最新一筆與前次進價，前次可早於所選期間。':'期初採用區間前最後進價，無紀錄時採用區間內首筆。'}</p>
  <div className="cp-scroll"><table><thead><tr>{['貨單品名','供應商',previous?'前次進價':'期初進價','本次進價','價差','漲跌幅','異動原因','核對狀態'].map(t=><th key={t}>{t}</th>)}</tr></thead>
  <tbody>{rows.map(r=>{
   const open=r.id===expanded;
   const {review,quiet}=reviewFor(r.opening,r.latest);
   const warn=r.alert&&(wine||!quiet);
   const muted=wine?r.missing:quiet;
   return <Fragment key={r.id}><tr className={open?'cp-main open':'cp-main'} onClick={()=>setExpanded(open?'':r.id)}>
    <td><button type="button" aria-expanded={open} aria-label={r.name+(open?'，收合貨單差異':'，查看貨單差異')}><span aria-hidden>{open?'▾':'▸'}</span> {r.name}<small>{r.code}{r.spec&&!r.name.includes(r.spec)?' · '+r.spec:''}</small></button></td>
    <td>{r.supplier}</td>
    {[r.opening,r.latest].map((p,i)=><td key={i}>{money(p.price)} / {r.unit}<small>{p.date}</small></td>)}
    <td className={muted?'cp-flat':tone(r.delta)}>{r.missing?'—':signed(r.delta)}</td>
    <td className={muted?'cp-flat':tone(r.delta)}><span className={warn?'cp-alert':''}>{warn?(wine?'● ':'▲ '):''}{r.missing?'待核對':percent(r.percent)}</span></td>
    <td><span className={'cp-cause cp-cause-'+r.cause.tone}>{r.cause.label}</span>{review&&review.reason!==r.cause.reason&&<small>核對 · {review.reason}</small>}</td>
    <td><span className={review?'cp-done':'cp-pending'}>{review?'已確認':'待確認'}</span></td>
   </tr>
   {open&&<tr><td colSpan={8}><div className="cp-history">
    <CatalogPriceReview key={JSON.stringify([r.opening.token,r.latest.token,review?.revision])}
     previous={previous} editable={editable} storeId={storeId} code={r.code!}
     opening={r.opening} latest={r.latest} unit={r.unit} view={setBatch}
     onSave={value=>onReview(r.opening.token!,r.latest.token!,value)}/>
    <details className="cp-records"><summary>進貨紀錄（{r.history.length}）</summary>
    <table><thead><tr>{['進貨日期','門市',...(wine?['商品原價']:[]),'實際進價 / '+r.unit,'較上次價差','較上次漲跌幅','原單'].map(t=><th key={t}>{t}</th>)}</tr></thead>
    <tbody>{r.history.map((h,i)=><tr key={i}><td>{h.date}{h.opening?'（期初）':''}</td><td>{h.store}</td>{wine&&<td>{h.base==null?'未記錄':money(h.base)}</td>}<td>{money(h.price)}</td>
    <td className={quiet&&i===0?'cp-flat':tone(h.change?.delta||0)}>{h.change?signed(h.change.delta):'—'}</td>
    <td className={quiet&&i===0?'cp-flat':tone(h.change?.delta||0)}>{h.change?percent(h.change.percent):'—'}</td><td>{h.batch?<button type="button" className="text-button" onClick={()=>setBatch(h.batch!)}>查看原單</button>:'—'}</td></tr>)}</tbody></table></details>
   </div></td></tr>}
   </Fragment>;
  })}</tbody></table></div>
  {!rows.length&&<p role="status">此期間沒有符合條件的進價異動。</p>}
  </>}
  {batch&&<ReceiptOriginalDialog batchId={batch} onClose={()=>setBatch('')}/>}
 </section>;
}
