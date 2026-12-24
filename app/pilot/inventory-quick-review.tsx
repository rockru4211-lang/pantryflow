'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {compatible,pendingProducts,reviewOptions,type ReviewList,type Entry} from '@/lib/inventory-quick-review';
import type {InventoryItem,InventoryLinks} from '@/lib/inventory-links';
import {supabase} from '@/lib/supabase-browser';
import {supplierNameIndex,supplierNameKey} from '@/lib/supplier-prices';
import {readInventorySuppliers} from '@/lib/inventory-export-data';
import {useInventoryLinks,type LinkControl} from './inventory-links';
import './inventory-quick-review.css';

type Props={store:string;name:string;close:()=>void};
type List=ReviewList & {index:ReturnType<typeof supplierNameIndex>};
const norm=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,'');
const title=(i:InventoryItem)=>i.pack_name||i.display_name||i.item_name;
const detail=(i:InventoryItem)=>[i.pack_code||i.item_code,i.specification,i.purchase_unit,i.supplier_name].filter(Boolean).join(' · ');

export default function MobilePairing(props:Props){
 const [version,reload]=useState(0);
 return <Session {...props} key={version} retry={()=>reload(v=>v+1)}/>;
}
function Session({store,name,close,retry}:Props&{retry:()=>void}){
 const [list,set]=useState<List|null>();
 const control=useInventoryLinks(store,0,true);
 const [vendor,choose]=useState(''),[busy,wait]=useState(false);
 useEffect(()=>{
  const controller=new AbortController();
  const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(30000)]);
  void Promise.all([
   supabase.rpc('get_pilot_inventory_catalog',{p_store_id:store}).abortSignal(signal),
   supabase.rpc('get_count_ingredient_names' as never,{p_store_id:store} as never).abortSignal(signal),
   readInventorySuppliers(store,signal).catch(()=>[]),
  ]).then(([a,b,s])=>{
   if(controller.signal.aborted)return;
   if(a.error||b.error||!Array.isArray(a.data)||!Array.isArray(b.data))throw Error();
   set({catalog:a.data as unknown as Entry[],names:b.data,index:supplierNameIndex(s)});
  }).catch(()=>{if(!controller.signal.aborted)set(null);});
  return ()=>controller.abort();
 },[store]);
 return <section className="mpair">
  <header><button disabled={busy} onClick={()=>vendor?choose(''):close()}>‹ {vendor?'廠商':'返回'}</button><strong>品項配對</strong><small>{name} · 行政專用</small></header>
  {list===null||(!control.data&&control.error)?<p role="alert">清單讀取失敗<button onClick={retry}>重新讀取</button></p>:
   !control.data||!list?<p role="status">正在讀取盤點品項…</p>:!control.data.editable?<p>目前沒有此門市的配對權限。</p>:
   <Picker list={list} data={control.data} control={control} vendor={vendor} choose={choose} busy={busy} wait={wait} retry={retry}/>}
 </section>;
}
function Picker({list,data,control,vendor,choose,busy,wait,retry}:{list:List;data:InventoryLinks;control:LinkControl;vendor:string;choose:(v:string)=>void;busy:boolean;wait:(v:boolean)=>void;retry:()=>void}){
 const [search,filter]=useState(''),[term,type]=useState(''),[open,edit]=useState(''),[cross,all]=useState(false);
 const [choice,pick]=useState<{id:string;source:number;code:string}>();
 const [notice,tell]=useState(''),[error,fail]=useState('');
 const [limit,more]=useState(20),[size,expand]=useState(20);
 const lock=useRef(false);
 const supplier=useMemo(()=> (raw:string|null)=>{
  const label=raw?.trim()||'未分類';
  const found=list.index.get(supplierNameKey(label));
  return found?.size===1?[...found.values()][0].name:label;
 },[list]);
 const groups=useMemo(()=>{
  const map=new Map<string,Entry[]>();
  for(const row of pendingProducts(list,data)){
   const key=supplier(row.supplier);
   const rows=map.get(key)||[];
   rows.push(row);map.set(key,rows);
  }
  return map;
 },[list,data,supplier]);
 const options=useMemo(()=>reviewOptions({...data,items:cross||vendor==='未分類'?data.items:data.items.filter(i=>supplier(i.supplier_name)===vendor)}),[data,cross,vendor,supplier]);
 const matches=options.filter(o=>norm(o.text).includes(norm(term)));
 const rows=groups.get(vendor)||[];
 const selected=options.find(o=>o.item.source_row===choice?.source&&o.item.item_code===choice?.code)?.item;
 function reset(){edit('');pick(undefined);tell('');fail('');type('');all(false);expand(20);}
 async function save(row:Entry,item:InventoryItem){
  if(lock.current||!data.editable)return;
  if(!compatible(row,item)&&!window.confirm('盤點與進貨單位無法直接換算，僅配對品號並保留進價待核對？'))return;
  lock.current=true;wait(true);fail('');
  try{
   const id=row.product_id;
   const result=await control.save({product:id,source:item.source_row,code:item.item_code,revision:data.links[id]?.revision||0});
   if(result.links[id]?.source!==item.source_row)throw Error('請重新讀取確認配對結果。');
   reset();tell(row.name+' 已配對至 '+title(item));
  }catch(e){fail(e instanceof Error?e.message:'儲存失敗，請重新讀取。');}
  finally{lock.current=false;wait(false);}
 }
 if(!vendor)return <>
  <input aria-label="搜尋廠商" placeholder="搜尋廠商" value={search} onChange={e=>filter(e.target.value)}/>
  <header>供應商 <span>待配對</span></header>
  {!groups.size&&<p>目前沒有待配對品項</p>}
  {[...groups].filter(([v])=>norm(v).includes(norm(search))).map(([v,items])=><button className="mp-vendor" key={v} onClick={()=>{reset();more(20);choose(v);}}>{v}<span>{items.length} 筆 〉</span></button>)}
 </>;
 return <>
  <header><button disabled={busy} onClick={()=>choose('')}>{vendor} ﹀</button>待配對 {rows.length} 筆</header>
  {notice&&<p role="status">{notice}</p>}
  {error&&<p role="alert">{error}<button disabled={busy} onClick={retry}>重新讀取</button></p>}
  {!rows.length&&<button onClick={()=>choose('')}>此廠商已完成，返回廠商清單</button>}
  {rows.slice(0,limit).map(row=>{
   const id=row.product_id,item=choice?.id===id?selected:undefined;
   return <article key={id}>
    <small>既有盤點名稱</small><strong>{row.name}</strong><small>{[row.zone,row.specification,row.unit].filter(Boolean).join(' · ')}</small>
    <button className="mp-select" disabled={busy} aria-expanded={open===id} onClick={()=>{reset();edit(open===id?'':id);}}>
     {item?<>{title(item)}<small>{detail(item)}</small></>:'選擇貨單品名 ﹀'}
    </button>
    {open===id&&<>
     <input aria-label="搜尋貨單品名" placeholder={cross||vendor==='未分類'?'搜尋全部廠商':'搜尋'+vendor+'品項'} value={term} onChange={e=>{type(e.target.value);expand(20);}}/>
     {!matches.length&&<p>查無符合品項</p>}
     {matches.slice(0,size).map(({item:i})=><button key={i.source_row} onClick={()=>{pick({id,source:i.source_row,code:i.item_code});edit('');}}>{title(i)}<small>{detail(i)}</small></button>)}
     {matches.length>size&&<button onClick={()=>expand(size+20)}>顯示更多</button>}
     {vendor!=='未分類'&&<button onClick={()=>{all(!cross);expand(20);}}>{cross?'只看本廠商':'跨廠商搜尋'}</button>}
    </>}
    {item&&<button className="mp-save" disabled={busy} onClick={()=>void save(row,item)}>{busy?'儲存中…':'確認配對'}</button>}
   </article>;
  })}
  {rows.length>limit&&<button onClick={()=>more(limit+20)}>顯示更多盤點品項</button>}
 </>;
}
