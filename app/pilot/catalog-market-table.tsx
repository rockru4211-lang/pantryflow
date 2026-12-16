'use client';
import {Fragment,useState} from 'react';
import {marketRows,type MarketItem} from '@/lib/catalog-market';
type Row=ReturnType<typeof marketRows>[number];
const price=(n:number|null)=>n==null?'—':'$'+n.toLocaleString('zh-TW',{maximumFractionDigits:2});
const date=(s:string)=>s.slice(5).replace('-','/');
function Trend({row,large=false}:{row:Row;large?:boolean}){
 const data=row.series,values=data.flatMap(p=>p.value==null?[]:[p.value]);
 const min=Math.min(...values),max=Math.max(...values);
 const w=large?Math.max(490,data.length*80):106,pad=large?39:6;
 const x=(i:number)=>pad+(w-2*pad)*i/(data.length-1);
 const y=(v:number)=>(large?38:5)+(max===min ? 0.5 :(max-v)/(max-min))*(large?65:23);
 return <svg className={large?'market-full':'market-mini'} role="img" aria-label={data.map(p=>date(p.date)+' '+price(p.value)).join('，')} viewBox={'0 0 '+w+' '+(large?148:34)}>
  {large&&<line x1="0" x2={w} y1="117" y2="117" stroke="#dfd6cf"/>}
  {data.map(({date:d,value:v},i)=>{
   const prev=data[i-1]?.value;
   return <g key={d}>
    {v!=null&&prev!=null&&<line x1={x(i-1)} x2={x(i)} y1={y(prev)} y2={y(v)} stroke="currentColor" strokeWidth="2"/>}
    {v!=null&&<circle cx={x(i)} cy={y(v)} r={large?4:2.5} stroke="currentColor" strokeWidth="1.7" fill="white"/>}
    {large&&<><text x={x(i)} y={v==null?67:y(v)-13} textAnchor="middle">{price(v)}</text>
     <text x={x(i)} y="140" textAnchor="middle">{date(d)}</text></>}
   </g>;
  })}
 </svg>;
}
function Range({row:r,today,weeks,view}:{row:Row;today:string;weeks:number;view:(id:string)=>void}){
 return <div className="market-detail">
  <div className="market-pair">
   <div><strong>近{weeks}週加權均價（元／{r.unit}）</strong><div className="market-plot"><Trend row={r} large/></div></div>
   <div><strong>{Number(today.slice(5,7))} 月進價範圍</strong>
    <div className="market-range">{[r.low,r.high].map((p,i)=><div key={i}>{i?'本月最高價':'本月最低價'}<b>{price(p?.price??null)}</b>{p?date(p.date):'無進貨'}</div>)}</div>
    {r.delta==null?'本週或上週缺少可比較的進貨量':Math.abs(r.delta)<.005?'本週與上週持平':'本週每'+r.unit+'比上週'+(r.delta>0?'多 ':'少 ')+price(Math.abs(r.delta))}
   </div>
  </div>
  <details><summary>查看進貨明細</summary>
   <table><thead><tr>{['日期','門市','數量','單價','金額','原單'].map(t=><th key={t}>{t}</th>)}</tr></thead>
    <tbody>{r.history.map((p,i)=><tr key={p.token||i}><td>{p.date}</td><td>{p.store}</td><td>{p.quantity?p.quantity+' '+r.unit:'未記錄'}</td>
     <td>{price(p.price)}</td><td>{price(p.amount??null)}</td><td>{p.batch?<button className="text-button" type="button" onClick={()=>view(p.batch!)}>查看原單</button>:'—'}</td></tr>)}</tbody></table>
  </details>
 </div>;
}
export default function CatalogMarketTable({items,today,weeks,store,search,sort,view}:{items:MarketItem[];today:string;weeks:number;store:string;search:string;sort:string;view:(id:string)=>void}){
 const [open,setOpen]=useState('');
 const rows=marketRows(items,today,weeks,store,search,sort);
 return <>
 <p className="cp-summary">每週一開始，依進貨量加權計算至 {today}。{rows.some(r=>r.missing)&&'缺少數量的紀錄不計入均價。'}</p>
 <div className="cp-scroll"><table className="market-table"><thead><tr>{['品名／供應商','單位','上週均價','本週均價','週漲跌幅','近'+weeks+'週均價',weeks+'週走勢'].map(t=><th key={t}>{t}</th>)}</tr></thead>
 <tbody>{rows.map(r=>{
  const expanded=r.id===open,tone=r.alert?'cp-up':(r.percent??0)<0?'cp-down':'';
  return <Fragment key={r.id}><tr className={expanded?'cp-main open':'cp-main'} onClick={()=>setOpen(expanded?'':r.id)}>
   <td><button type="button" aria-expanded={expanded}>{expanded?'▾ ':'▸ '}{r.name}<small>{r.supplier} · {r.code}{r.spec&&!r.name.includes(r.spec)?' · '+r.spec:''}</small></button></td>
   <td>{r.unit}</td><td>{price(r.previous)}</td><td>{price(r.current)}</td>
   <td className={tone}><span className={r.alert?'cp-alert':''}>{r.percent==null?'—':(r.alert?'▲ ':'')+(r.percent>0?'+':'')+r.percent.toFixed(1)+'%'}</span></td>
   <td>{price(r.mean)}</td><td className={tone}><Trend row={r}/></td>
  </tr>
  {expanded&&<tr><td colSpan={7} className="market-cell"><Range row={r} today={today} weeks={weeks} view={view}/></td></tr>}
  </Fragment>;
 })}</tbody></table></div>
 {!rows.length&&<p role="status">此期間沒有符合條件的蔬果進貨紀錄。</p>}
 </>;
}
