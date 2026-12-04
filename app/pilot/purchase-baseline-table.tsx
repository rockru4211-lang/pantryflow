'use client';

import {Fragment,useState} from 'react';
import './purchase-baseline-table.css';

export type PurchaseBaselineRow={
 source_row:number;
 item_code?:string|null;
 supplier_name:string;
 item_name:string;
 category:'食材'|'耗材'|'酒水';
 specification:string;
 purchase_unit:string;
 listed_price:number|null;
 listed_purchase_date:string|null;
};

const money=new Intl.NumberFormat('zh-TW',{style:'currency',currency:'TWD',maximumFractionDigits:4});

export default function PurchaseBaselineTable({rows}:{rows:PurchaseBaselineRow[]}){
 const [supplier,setSupplier]=useState('');
 const [category,setCategory]=useState('');
 const [search,setSearch]=useState('');
 const normalize=(text:string)=>text.normalize('NFKC').replace(/\s+/gu,'').toLowerCase();
 const query=normalize(search);
 const suppliers=[...new Set(rows.map(row=>row.supplier_name))];
 const groups=new Map<string,PurchaseBaselineRow[]>();
 for(const row of rows){
  if((supplier&&row.supplier_name!==supplier)||(category&&row.category!==category)||
   (query&&!normalize([row.item_name,row.specification,row.item_code].join(' ')).includes(query)))continue;
  const group=groups.get(row.supplier_name)||[];
  group.push(row);
  groups.set(row.supplier_name,group);
 }
 return <section className="ingredient-price-sheet purchase-baseline" aria-label="使用中共用品項">
  <div className="purchase-baseline-filters">
   <input type="search" aria-label="搜尋共用品名、品號或規格" placeholder="搜尋品名、品號或規格" value={search} onChange={event=>setSearch(event.target.value)}/>
   <label>供應商 <select value={supplier} onChange={event=>setSupplier(event.target.value)}>
    <option value="">全部供應商</option>{suppliers.map(name=><option key={name}>{name}</option>)}
   </select></label>
   <label>品項分類 <select value={category} onChange={event=>setCategory(event.target.value)}>
    <option value="">全部分類</option>{['食材','耗材','酒水'].map(name=><option key={name}>{name}</option>)}
   </select></label>
  </div>
  <div className="price-sheet-scroll"><table className="purchase-baseline-grid">
   <colgroup>{["code","name","category","spec","unit","price","date"].map(column=><col key={column} className={column}/>)}</colgroup>
   <thead><tr>{['品號','貨單品名','分類','規格','進貨單位','清單進價','進貨日期'].map(label=><th key={label}>{label}</th>)}</tr></thead>
   <tbody>{[...groups].map(([name,items])=><Fragment key={name}>
    <tr><th scope="rowgroup" colSpan={7}>{name}</th></tr>
    {items.map(row=><tr key={row.source_row} className="ingredient-baseline-row">
     <td className="purchase-baseline-code">{row.item_code||<small>待對應</small>}</td><td>{row.item_name}</td><td>{row.category}</td><td>{row.specification||'—'}</td><td>{row.purchase_unit||'待補'}</td>
     <td className="purchase-baseline-price">{row.listed_price===null?'待補':money.format(row.listed_price)}</td><td>{row.listed_purchase_date||'—'}</td>
    </tr>)}
   </Fragment>)}{!groups.size&&<tr><td colSpan={7}>沒有符合的品項。</td></tr>}</tbody>
  </table></div>
 </section>;
}
