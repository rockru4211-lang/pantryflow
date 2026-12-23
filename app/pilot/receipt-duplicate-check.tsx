'use client';
import {useEffect,useRef,useState} from 'react';
import {accountMoney} from '@/lib/receipt-accounting';
import type {DuplicateInput,ReviewAccount,receiptDuplicateMatches} from '@/lib/receipt-review';
import {readScopedReceiptAccounts} from '@/lib/receipt-accounting-api';
import ReceiptSourceViewer from './receipt-source-viewer';
import './receipt-duplicate-check.css';

export type DuplicateCheck={
 store:string; current:ReviewAccount; input:DuplicateInput;
 matches:ReturnType<typeof receiptDuplicateMatches>;
 decide:(choice:'cancel'|'keep'|'exclude')=>void;
};
export default function ReceiptDuplicateCheck({check,canExclude}:{check:DuplicateCheck;canExclude:boolean}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [index,select]=useState(0);
 const [attempt,retry]=useState(0);
 const [loaded,setLoaded]=useState<ReviewAccount>();
 const [failed,setFailed]=useState('');
 const {other,sameNumber}=check.matches[index];
 const id=other.batch_id;
 useEffect(()=>{dialog.current?.showModal();},[]);
 useEffect(()=>{
  const controller=new AbortController();
  void readScopedReceiptAccounts(check.store,controller.signal,'','','ALL',id).then(rows=>{
   const original=rows.find(r=>r.batch_id===id&&r.record_state==='LIVE');
   if(!original)throw Error('unavailable');
   if(!controller.signal.aborted){setLoaded(original);setFailed('');}
  }).catch(()=>{if(!controller.signal.aborted)setFailed(id);});
  return ()=>controller.abort();
 },[check.store,id,attempt]);
 const header=check.input.header;
 const stamp=(value:string)=>value?new Date(value).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false}):'';
 const closed=!!(other.review_completed||other.received_at||other.entry_completed||other.receipt_status==='COMPLETED');
 function choose(action:Parameters<DuplicateCheck['decide']>[0]){dialog.current?.close();check.decide(action);}
 return <dialog className="receipt-pair" ref={dialog} aria-label="疑似重複貨單" onCancel={e=>{e.preventDefault();e.stopPropagation();choose('cancel');}}>
  <div className="pair-head"><strong>疑似重複貨單</strong><button type="button" className="text-button" onClick={()=>choose('cancel')}>返回核對</button></div>
  <p>{sameNumber?'同店、同供應商的貨單號碼相同。':'同店、同供應商的日期和總金額相同，請核對單號與明細。'}</p>
  {check.matches.length>1&&<label>相符貨單　<select value={index} onChange={e=>select(Number(e.target.value))}>{check.matches.map(({other:r},i)=><option key={r.batch_id} value={i}>{i+1} / {check.matches.length}　{r.receipt_date}　{r.document_number||r.batch_number}</option>)}</select></label>}
  <div className="pair-photos">
   <section><b>本次建檔　{check.current.batch_number}</b><small>{stamp(check.current.uploaded_at)}</small><ReceiptSourceViewer documents={check.current.documents||[]}/></section>
   <section><b>既有貨單　{other.batch_number} · {closed?'已建檔':'待核對'}</b><small>{stamp(other.uploaded_at)}</small>
    {loaded?.batch_id===id?<ReceiptSourceViewer key={id} documents={loaded.documents||[]}/>:failed===id?<button type="button" onClick={()=>retry(n=>n+1)}>重新讀取原單</button>:'讀取原單中…'}</section>
  </div>
  <table><thead><tr><th>比對項目</th><th>本次建檔</th><th>既有貨單</th></tr></thead><tbody>
   {[
    ['供應商',header.supplier_name,other.supplier_name],['貨單日期',header.receipt_date,other.receipt_date],
    ['貨單號碼',header.document_number,other.document_number],['總金額',accountMoney(check.input.total),accountMoney(other.total)]
   ].map(([label,a,b],i)=><tr key={label} className={i===(sameNumber?2:3)?'pair-highlight':''}><th>{label}</th><td>{a||'—'}</td><td>{b||'—'}</td></tr>)}
  </tbody></table>
  <div className="pair-actions">
   {canExclude&&<button type="button" className="shell-primary" disabled={loaded?.batch_id!==id} onClick={()=>choose('exclude')}>標記本次重複，不再建檔</button>}
   <button type="button" className="shell-secondary" onClick={()=>choose('keep')}>不同貨單，繼續儲存</button>
  </div>
 </dialog>;
}
