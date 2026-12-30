'use client';
import {supabase} from '@/lib/supabase-browser';
import {receiptRead,receiptReadRows} from '@/lib/receipt-read';
import {shiftDate,taipeiDay,type GalleryPhoto} from '@/lib/receipt-gallery';
import {readReceiptPhotoTasks} from './use-receipt-retake-feed';

import {WorkMonthPicker} from './work-date-picker';
import {useEffect,useRef,useState} from 'react';
import {Search,Download} from 'lucide-react';
import {indexReceiptRetakes,groupSupplierInbox,inboxHasDetails,type ReceiptInboxRow,type ReceiptEntryProgress} from '@/lib/receipt-supplier-inbox';
import {receiptCategoryOptions,matchesReceiptCategory} from '@/lib/receipt-categories';
import {receiptDocumentTypes} from '@/lib/receipt-review';
import {editableReceiptDate} from '@/lib/receipt-ledger-edit';
import {taipeiMonth} from '@/lib/inventory-monthly';
import './receipt-supplier-inbox.css';
import './report-table.css';
type Props={progress?:Record<string,ReceiptEntryProgress>;progressError?:string;rows:ReceiptInboxRow[];loading:boolean;error:string;busy:boolean;onRefresh:()=>Promise<unknown>;onOpen:(row:Pick<ReceiptInboxRow,'batch_id'>)=>void;onDetails:(row:ReceiptInboxRow,queue?:ReceiptInboxRow[])=>void;onDownload:(row:ReceiptInboxRow)=>void;onUpload:()=>void};
export default function ReceiptSupplierInbox({progress={},progressError,rows,loading,error,busy,onOpen,onDownload,onRefresh,onDetails,onUpload}:Props){
 const [month,setMonth]=useState(taipeiMonth),[search,setSearch]=useState('');
 const [supplier,setSupplier]=useState(''),[status,setStatus]=useState<''|'ENTRY'>('');
 const [category,setCategory]=useState(''),[documentType,setDocumentType]=useState('');
 const categoryOptions=receiptCategoryOptions(Object.values(progress).map(p=>({receipt_categories:p.categories})));
 const types:Record<string,string>={...receiptDocumentTypes,'n:雜購':'雜購','n:贊助':'贊助'};
 for(const entry of Object.values(progress)){const id=entry?.documentType;if(id?.startsWith('n:'))types[id]=id.slice(2);}
 const matches=groupSupplierInbox(rows,month).flatMap(g=>g.rows).filter(r=>(!documentType||documentType===(progress[r.batch_id]?.documentType||'PURCHASE'))&&matchesReceiptCategory(progress[r.batch_id]?.categories,category)&&(!supplier||r.supplier_name===supplier)&&(!search.trim()||[r.supplier_name,r.raw_supplier_name,r.receipt_date,r.work_date,r.batch_number].some(v=>String(v||'').toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))));
 const hasDetails=(r:ReceiptInboxRow)=>inboxHasDetails(r,progress[r.batch_id]);
 const completed=(r:ReceiptInboxRow)=>progress[r.batch_id]?.reviewCompleted??r.review_complete;
 const needsEntry=(r:ReceiptInboxRow)=>!r.retake_pending&&!completed(r)&&!hasDetails(r);
 const filtered=matches.filter(r=>status!=='ENTRY'||needsEntry(r));
 const grouped=groupSupplierInbox(filtered,month);
 const pending=(name:string)=>!name.trim()||['未提供','尚未識別供應商','待辨識'].includes(name);
 const unknown=grouped.filter(g=>pending(g.name)).flatMap(g=>g.rows);
 const dateOrder=(a:ReceiptInboxRow,b:ReceiptInboxRow)=>Number(hasDetails(a))-Number(hasDetails(b))||(editableReceiptDate(b.receipt_date)||b.work_date).localeCompare(editableReceiptDate(a.receipt_date)||a.work_date)||b.uploaded_at.localeCompare(a.uploaded_at);
 const groups=[...grouped.filter(g=>!pending(g.name)),...(unknown.length?[{key:'pending',name:'供應商待補',rows:unknown}]:[])].map(g=>({...g,rows:[...g.rows].sort(dateOrder)})).sort((a,b)=>Number(!a.rows.some(r=>!hasDetails(r)))-Number(!b.rows.some(r=>!hasDetails(r))));
 return <section className="supplier-inbox" aria-label="貨單管理">
 <header className="supplier-inbox-heading"><h1>貨單管理</h1></header>
 <div className="supplier-inbox-toolbar"><WorkMonthPicker label="貨單月份" clearable value={month} onChange={setMonth}/><select aria-label="篩選供應商" value={supplier} onChange={e=>setSupplier(e.target.value)}><option value="">全部供應商</option>{[...new Set(rows.map(r=>r.supplier_name).filter(Boolean))].sort().map(name=><option key={name}>{name}</option>)}</select><select aria-label="篩選貨單分類" value={category} onChange={e=>setCategory(e.target.value)}><option value="">全部分類</option>{categoryOptions.map(c=><option key={c}>{c}</option>)}<option value="__uncategorized">未分類</option></select><select aria-label="篩選單據性質" value={documentType} onChange={e=>setDocumentType(e.target.value)}><option value="">全部單據性質</option>{Object.entries(types).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select><label className="supplier-inbox-search"><Search size={18}/><input aria-label="搜尋供應商或貨單日期" placeholder="搜尋供應商、日期" value={search} onChange={e=>setSearch(e.target.value)}/></label><button className="shell-primary" disabled={busy} onClick={onUpload}>上傳貨單</button></div>
 <div className="supplier-inbox-filters" aria-label="貨單建檔篩選"><button type="button" aria-pressed={!status} onClick={()=>setStatus('')}>全部貨單 <small>{matches.length}</small></button><button type="button" aria-pressed={status==='ENTRY'} onClick={()=>setStatus('ENTRY')}>待建檔 <small>{matches.filter(needsEntry).length}</small></button></div>
 {progressError&&<p role="status" className="supplier-inbox-footnote">{progressError}</p>}
 {error?<p role="alert" className="shell-note">{error}<button type="button" className="text-button" disabled={busy||loading} onClick={()=>void onRefresh().catch(()=>{})}>{loading?'重新讀取中…':'重新讀取貨單'}</button></p>:<><div className="supplier-inbox-table-wrap"><table className="supplier-inbox-table"><thead><tr><th>日期</th><th>貨單</th><th>建檔狀態</th><th>操作</th></tr></thead>{groups.map(group=><tbody key={group.key} aria-label={group.name}><tr className="archive-supplier-heading"><th colSpan={4} scope="rowgroup"><span>{group.name}</span><small>{group.rows.length} 張貨單</small></th></tr>{group.rows.map(row=><tr key={row.batch_id}><td>{editableReceiptDate(row.receipt_date)||row.work_date}<small>{!editableReceiptDate(row.receipt_date)&&'日期未辨識'}</small></td><td>{row.page_count} 張{progress[row.batch_id]?.documentType&&<small>{types[progress[row.batch_id].documentType!]}</small>}{progress[row.batch_id]?.categories?.length?<small>{progress[row.batch_id].categories?.join('、')}</small>:null}</td><td>
  {row.reserve_month&&<strong className="receipt-progress-chip" style={{background:'#fff0dc',color:'#a74200',marginRight:4}}>{Number(row.reserve_month.slice(5))} 月預備貨</strong>}
 {row.retake_pending?<strong className="receipt-progress-chip" style={{color:'#a42121',background:'#ffe3df'}}>待重拍</strong>:<>
 {row.retaken_at&&<strong className="receipt-progress-chip" style={{background:'#a94708',color:'white',marginRight:4}}>已重拍</strong>}
 {completed(row)?<span className="receipt-progress-chip" style={{background:'#dff1df',color:'#225831'}}>已建檔</span>:(!row.retaken_at||hasDetails(row))&&<span className={`receipt-progress-chip ${hasDetails(row)?'details':'entry'}`}>{hasDetails(row)?'已有明細':'待建檔'}</span>}</>}{row.retaken_at&&!row.retake_pending&&<small>{new Date(row.retaken_at).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})} 補拍</small>}</td><td><button type="button" className="receipt-entry-action" disabled={busy||row.retake_pending} onClick={()=>onDetails(row,groups.flatMap(g=>g.rows).filter(r=>!r.retake_pending))}>{row.retake_pending?'等待補拍':!needsEntry(row)?'查看／修改':'開始建檔'}</button><button type="button" className="text-button" disabled={busy||row.state==='FILE_MISSING'} onClick={()=>onOpen(row)}>查看原單</button><button type="button" className="text-button" aria-label={`下載 ${row.supplier_name} ${row.receipt_date} 貨單`} disabled={busy||row.state==='FILE_MISSING'} onClick={()=>onDownload(row)}><Download size={18}/></button></td></tr>)}</tbody>)}</table></div>
 {!filtered.length&&<p className="shell-note">{loading?'正在讀取貨單…':'目前沒有符合條件的貨單。'}</p>}
 <p className="supplier-inbox-footnote">共 {filtered.length} 張貨單</p></>}
 </section>;
}

// Gallery dates are replacement dates. Follow them through today even for an older invoice.
export function RetakeInbox({storeId,...props}:Props&{storeId:string}){
 const [snapshot,setSnapshot]=useState<{index:ReturnType<typeof indexReceiptRetakes>;error?:string}>();
 const history=useRef(new Map<string,GalleryPhoto[]>());
 const oldest=props.rows.reduce((day,row)=>row.uploaded_at&&row.uploaded_at<day?row.uploaded_at:day,taipeiDay()+'T23:59:59Z');
 useEffect(()=>{
  if(props.loading||!props.rows.length)return;
  const controller=new AbortController();
  const {signal}=controller;
  async function read(){
   const today=taipeiDay(),first=Number.isFinite(Date.parse(oldest))?taipeiDay(Date.parse(oldest)):today;
   const pending=await readReceiptPhotoTasks(storeId,signal);
   const replacements:GalleryPhoto[]=[];
   const publish=()=>{if(!signal.aborted)setSnapshot({index:indexReceiptRetakes(replacements,pending)});};
   for(let until=shiftDate(today,1);until>first;){
    const from=[first,shiftDate(until,-31)].sort()[1];
    const key=storeId+':'+from+':'+until;
    const cached=history.current.get(key);
    if(cached){replacements.push(...cached);until=from;continue;}
    const response=await receiptRead(s=>supabase.rpc('baihuayuan_receipt_gallery',{p_store:storeId,p_from:from,p_until:until}).abortSignal(s),signal);
    const photos=receiptReadRows<GalleryPhoto>(response).filter(photo=>photo.path.includes('/retake-'));
    if(until<=today)history.current.set(key,photos);
    replacements.push(...photos);

    until=from;
   }
   publish();
  }
  void read().catch(()=>{if(!signal.aborted)setSnapshot(old=>({index:old?.index??new Map(),error:'重拍狀態讀取失敗，請重新讀取。'}));});
  return ()=>controller.abort();
 },[storeId,props.loading,props.rows.length,oldest]);
 return <ReceiptSupplierInbox {...props} busy={props.busy||(!snapshot&&!!props.rows.length)} rows={props.rows.map(row=>({...row,...snapshot?.index.get(row.batch_id)}))}
   progressError={[props.progressError,snapshot?.error||(!snapshot&&props.rows.length?'正在核對重拍狀態…':'')].filter(Boolean).join(' ')} />;
}
