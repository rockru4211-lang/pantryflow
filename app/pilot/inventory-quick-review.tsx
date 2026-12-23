'use client';
import {useMemo,useRef,useState} from 'react';
import {compatible,pendingProducts,reviewOptions,suggest,type ReviewList} from '@/lib/inventory-quick-review';
import {currentItem,type InventoryLinks} from '@/lib/inventory-links';
import type {LinkControl} from './inventory-links';
import './inventory-quick-review.css';

type Props={store:string;list:ReviewList;control:LinkControl;data:InventoryLinks};
const tabs=['全部','建議配對','無對應品項','單位異常','多筆候選'];
const normalize=(text:string)=>text.normalize('NFKC').toLowerCase().replace(/\s+/g,'');

export default function QuickReview(props:Props){
 const pending=useMemo(()=>pendingProducts(props.list,props.data),[props.list,props.data]);
 const [open,show]=useState(false);
 if(!pending.length)return null;
 return <div className="iq-launch">
  <button type="button" className="sheet-button" onClick={()=>show(true)}>快速核對 · {pending.length} 項</button>
  {open&&<ReviewDialog {...props} pending={pending} close={()=>show(false)}/>}
 </div>;
}
function ReviewDialog({store,control,data,pending,close}:Props&{pending:ReviewList['catalog'];close:()=>void}){
 const [tab,filter]=useState(0),[search,query]=useState(''),[editing,edit]=useState(''),[term,type]=useState('');
 const [checked,check]=useState<Record<string,number>>({}),[choices,choose]=useState<Record<string,number>>({});
 const [busy,wait]=useState(false),[message,notify]=useState('');
 const flight=useRef(false);
 const options=useMemo(()=>reviewOptions(data),[data]);
 const suggestions=useMemo(()=>pending.map(row=>suggest(row,options,data)),[pending,options,data]);
 const items=new Map(options.map(o=>[o.item.source_row,o.item]));
 const rows=suggestions.map(s=>{
  const id=s.row.product_id;
  const item=choices[id]?items.get(choices[id]):s.item;
  const status=!item?(choices[id]?'尚未配對':s.status):!compatible(s.row,item)?'單位異常':choices[id]?'手動選取':s.status;
  const group=status==='多筆候選'?4:status==='單位異常'?3:!item?2:1;
  return {...s,id,item,status,group};
 });
 const visible=rows.filter(({row,item,group})=>(!tab||group===tab)&&normalize([row.name,row.supplier,row.zone,item?.item_code,item?.item_name,item?.supplier_name].join(' ')).includes(normalize(search)));
 const matches=editing?options.filter(o=>term.trim().split(/\s+/).every(w=>o.text.includes(normalize(w)))).slice(0,30):[];
 const selected=visible.filter(r=>r.item&&checked[r.id]===r.item.source_row&&r.group===1);
 function start(id:string){edit(id);type('');}
 function select(id:string,source:number){choose({...choices,[id]:source});check({...checked,[id]:0});edit('');}
 async function save(batch:typeof rows){
  if(flight.current||!batch.length)return;
  flight.current=true;wait(true);edit('');
  let done=0;
  try{
   let latest=data;
   for(const {id,item,row,group} of batch){
    if(!item)throw Error('請重新選擇品項');
    if(group===3&&!window.confirm(row.name+'：盤點單位「'+row.unit+'」與進貨單位「'+item.purchase_unit+'」無法直接換算。僅配對品號，另行核對進價？'))break;
    if(latest.links[id]?.revision!==data.links[id]?.revision||latest.excluded?.includes(id)||
     !latest.items.some(i=>currentItem(i)&&i.source_row===item.source_row&&i.item_code===item.item_code&&i.count_rule?.included!==false&&i.purchase_unit===item.purchase_unit&&i.specification===item.specification))throw Error('品項已異動，請重新核對。');
    notify('儲存中 '+(done+1)+' / '+batch.length);
    latest=await control.save({product:id,source:item.source_row,code:item.item_code,revision:data.links[id]?.revision||0});
    if(latest.links[id]?.source!==item.source_row)throw Error('配對結果未確認，請重新載入。');
    done++;
   }
   notify(done?'已儲存 '+done+' 項':'已取消');
  }catch(e){notify('已儲存 '+done+' 項，已停止。'+(e instanceof Error?e.message:'請重新載入核對。'));}
  finally{flight.current=false;wait(false);}
 }
 return <dialog className="iq" aria-label="盤點品項快速核對" ref={el=>{if(el&&!el.open)el.showModal();}} onCancel={e=>{e.preventDefault();if(editing)edit('');else if(!busy)close();}}>
 <header><strong>{store}　盤點品項快速核對</strong><button disabled={busy} onClick={close}>關閉</button></header>
 <nav>{tabs.map((t,i)=><button key={t} disabled={busy} aria-pressed={tab===i} onClick={()=>{filter(i);check({});edit('');}}>{t} {i?rows.filter(r=>r.group===i).length:rows.length}</button>)}</nav>
 <div className="iq-tools"><input type="search" placeholder="搜尋盤點名稱、貨單品名或品號" value={search} disabled={busy} onChange={e=>{query(e.target.value);check({});edit('');}}/>
 <button disabled={busy} onClick={()=>check(Object.fromEntries(visible.filter(r=>r.status==='完全符合').map(r=>[r.id,r.item!.source_row])))}>勾選完全符合</button></div>
 <div className="iq-scroll"><table><thead><tr>{['選取','現場盤點名稱','建議貨單品名','CP 編號','配對狀態','操作'].map(t=><th key={t}>{t}</th>)}</tr></thead>
 <tbody>{visible.map(r=>{
  const {id,row,item,status,group}=r;
  return <tr key={id}><td><input type="checkbox" aria-label={'選取'+row.name} disabled={busy||group!==1} checked={!!item&&group===1&&checked[id]===item.source_row} onChange={e=>check({...checked,[id]:e.target.checked?item!.source_row:0})}/></td>
  <td>{row.name}<small>{[row.zone,row.specification,row.unit,row.supplier].filter(Boolean).join(' · ')}</small></td>
  <td>{editing===id?<><input autoFocus placeholder="輸入品名、供應商或 CP 編號" value={term} onChange={e=>type(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&matches.length===1)select(id,matches[0].item.source_row);}}/>
   <div className="iq-options">{matches.map(({item:i})=><button key={i.source_row} onClick={()=>select(id,i.source_row)}>{i.item_name}<small>{[i.item_code,i.supplier_name,i.specification,i.listed_price==null?i.purchase_unit:'$'+i.listed_price+'/'+i.purchase_unit].filter(Boolean).join(' · ')}</small></button>)}{!matches.length&&'查無品項，請調整關鍵字'}</div><button onClick={()=>edit('')}>取消</button></>:<button className="iq-name" disabled={busy} onClick={()=>start(id)}>{item?.item_name||'搜尋貨單品名…'} ▾<small>{[item?.supplier_name,item?.specification,item?.purchase_unit].filter(Boolean).join(' · ')}</small></button>}</td>
  <td>{item?.item_code||'—'}</td><td><span data-group={group}>{status}</span></td>
  <td><button disabled={busy||editing===id} onClick={()=>item?void save([r]):start(id)}>{group===3?'核對單位':item?'確認':'搜尋'}</button></td></tr>;
 })}</tbody></table>{!visible.length&&<p>目前篩選無結果，全店尚有 {rows.length} 項待核對。</p>}</div>
 <footer><b>已選取 {selected.length} 項</b><button disabled={busy} onClick={()=>check({})}>取消選取</button>
 <span role="status">{message||'本店全部配對完成後自動關閉'}</span>
 <button disabled={busy||!selected.length||!!editing} onClick={()=>void save(selected)}>批次確認配對</button></footer>
 </dialog>;
}
