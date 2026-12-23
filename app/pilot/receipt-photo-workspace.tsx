"use client";
import {Camera,ImagePlus,Upload} from 'lucide-react';
import {useCallback,useEffect,useRef,useState} from 'react';
import {supabase} from '@/lib/supabase-browser';
import {normalizeReceiptPhoto,receiptPhotoAccept} from '@/lib/receipt-photo';
import {photoIssueLabels,photoRetakeInstructions,type ReceiptPhotoTask} from '@/lib/receipt-photo-quality';
import {receiptGroups,receiptError,sha256} from '@/lib/receipt-workflow';
import {uploadReceiptPhotoGroup} from '@/lib/receipt-photo-upload';
import ReceiptImage from './receipt-image';
import ReceiptOriginalDialog from './receipt-original-dialog';
import ReceiptGallery from './receipt-gallery';
import type {Json} from '@/lib/database.types';
import {readReceiptPhotoTasks} from './use-receipt-retake-feed';

const rpcPhoto=async(action:string,store:string,data:Json={})=>{
 const result=await supabase.rpc('baihuayuan_receipt_photo',{p_action:action,p_store:store,p_data:data});
 if(result.error)throw result.error;
 return result.data;
};
export function ReceiptPhotoTasks({storeId,batchId,readOnly=false,onChanged}:{storeId:string;batchId?:string;readOnly?:boolean;onChanged?:()=>void}){
 const [tasks,setTasks]=useState<ReceiptPhotoTask[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState('');
 const [notice,setNotice]=useState(''),[loaded,setLoaded]=useState(false);
 const [urls,setUrls]=useState<Record<string,string>>({});
 const lock=useRef(false),flight=useRef<AbortController|null>(null);
 const refresh=useCallback(async()=>{
  flight.current?.abort();
  const controller=new AbortController();
  flight.current=controller;
  try{
   const rows=await readReceiptPhotoTasks(storeId,controller.signal,batchId);
   if(!controller.signal.aborted){setTasks(rows);setLoaded(true);setError('');}
  }catch(error){
   if(!controller.signal.aborted)throw error;
  }
 },[storeId,batchId]);
 useEffect(()=>{
  const run=()=>{if(!lock.current)void refresh().catch(()=>setError('重拍清單暫時無法讀取，請稍後重試。'));};
  run();
  let last=Date.now();
  const wake=()=>{if(document.visibilityState==='visible'&&document.hasFocus?.()!==false&&Date.now()-last>=12000){last=Date.now();run();}};
  const timer=setInterval(wake,30000);
  window.addEventListener('focus',wake);
  return()=>{flight.current?.abort();clearInterval(timer);window.removeEventListener('focus',wake);};
 },[refresh]);
 const paths=tasks.map(task=>task.path).join('|');
 useEffect(()=>{let active=true;if(!paths)return;void supabase.storage.from('receipt-documents').createSignedUrls(paths.split('|'),3600).then(({data})=>{if(active)setUrls(Object.fromEntries((data||[]).map(item=>[item.path||'',item.signedUrl||''])));});return()=>{active=false;};},[paths]);
 async function replace(task:ReceiptPhotoTask,selected:File|undefined){
  if(!selected||lock.current)return;lock.current=true;setBusy(task.id);setError('');setNotice('');
  try{
   const file=await normalizeReceiptPhoto(selected),hash=await sha256(await file.arrayBuffer());
   const prepared=await rpcPhoto('prepare',storeId,{request_id:task.id,sha256:hash,name:file.name,mime:file.type,size:file.size}) as {path?:string;stored?:boolean;completed?:boolean};
   if(!prepared.completed){
    if(!prepared.path)throw Error('ORIGINAL_UPLOAD_INCOMPLETE');
    if(!prepared.stored){const upload=await supabase.storage.from('receipt-documents').upload(prepared.path,file,{contentType:file.type,upsert:false});if(upload.error){const retry=await rpcPhoto('prepare',storeId,{request_id:task.id,sha256:hash,name:file.name,mime:file.type,size:file.size}) as {stored?:boolean};if(!retry.stored)throw upload.error;}}
    const completed=await rpcPhoto('complete',storeId,{request_id:task.id}) as {completed?:boolean;queued?:boolean;batch_id?:string};
    if(completed.completed!==true)throw Error('PHOTO_RETAKE_UNCONFIRMED');
    // The durable SQL queue owns progress, even if this wake-up fails or the user leaves.
    if(completed.queued)void supabase.functions.invoke('enqueue-receipt-ocr',{body:{batchId:task.batch_id}});
   }
   setTasks(current=>current.filter(row=>row.id!==task.id));
   setNotice('補拍已上傳，已接回原貨單。');
   window.dispatchEvent(new Event('receipt-retake-change'));
   await refresh().catch(()=>setError('重拍清單暫時無法讀取，請稍後重試。'));
   onChanged?.();
  }catch(e){setError(receiptError(e));}finally{lock.current=false;setBusy('');}
 }
 if(readOnly&&!tasks.length&&!error&&!notice)return null;
 return <section className="shell-section"><div className="shell-section-head"><h2>需要重拍{tasks.length?`（${tasks.length}）`:''}</h2></div>
  {error&&<p className="shell-note" role="alert">{error}<button type="button" className="text-button" onClick={()=>void refresh().catch(()=>setError('重拍清單暫時無法讀取，請稍後重試。'))}>重新讀取</button></p>}
  {notice&&<p className="shell-note" role="status">{notice}</p>}
  {tasks.map(task=><article key={task.id} className="shell-card" style={{marginBottom:12}}>
   {urls[task.path]&&<ReceiptImage src={urls[task.path]} mime={task.mime} alt={`需要重拍：${task.name} 第 ${task.page} 張`} style={{maxWidth:'100%',height:150,objectFit:'contain'}}/>}
   <strong style={{color:'#a42121',background:'#ffe3df',padding:'4px 8px',borderRadius:6,marginRight:6}}>待重拍</strong><strong>{task.name}・第 {task.page} 張</strong>
   <div><small>{task.batch_number}</small></div>
   <p><b>退回原因　</b>{photoRetakeInstructions[task.reason]}</p>
   {task.note&&<p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{task.note}</p>}
   {readOnly?<small>待門市補拍，照片會接回這張貨單。</small>:<label className="shell-secondary" style={{display:'inline-block'}}>{busy===task.id?'上傳中…':'重拍並上傳'}<input type="file" accept={receiptPhotoAccept} disabled={!!busy} aria-label={`重拍第 ${task.page} 張`} style={{display:'block',maxWidth:'100%',marginTop:8}} onChange={event=>{void replace(task,event.target.files?.[0]);event.target.value='';}}/></label>}
   {!readOnly&&<small style={{display:'block'}}>補拍後會更新這張貨單，無需另行上傳。</small>}
  </article>)}
  {!tasks.length&&!error&&!readOnly&&<p className="shell-note" role="status">{loaded?'目前沒有需要重拍的貨單。':'正在讀取重拍待辦…'}</p>}
 </section>;
}

export function RequestReceiptPhoto({storeId,documents,onChanged}:{storeId:string;documents:{id:string;name:string;page_order:number}[];onChanged:()=>void}){
 const [documentId,setDocumentId]=useState(documents[0]?.id||''),[reason,setReason]=useState<keyof typeof photoIssueLabels>('BLUR');
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
 return <details className="shell-card"><summary>照片看不清楚？請現場補拍</summary><p>僅照片模糊、反光或未拍完整時需要重拍；辨識文字與數字有疑義，請直接依原圖修正。</p>
  <label>照片<select value={documentId} onChange={e=>setDocumentId(e.target.value)}>{documents.map(d=><option key={d.id} value={d.id}>第 {d.page_order} 張・{d.name}</option>)}</select></label>
  <label>原因<select value={reason} onChange={e=>setReason(e.target.value as keyof typeof photoIssueLabels)}>{Object.entries(photoIssueLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
  <button type="button" className="shell-secondary" disabled={busy||!documentId} onClick={async()=>{setBusy(true);setMessage('');try{await rpcPhoto('request',storeId,{document_id:documentId,reason});setMessage('已加入現場重拍清單。');onChanged();}catch(e){setMessage(receiptError(e));}finally{setBusy(false);}}}>{busy?'送出中…':'請現場重拍'}</button>
  {message&&<p role="status">{message}</p>}
 </details>;
}

type Photo={file:File;hash:string;preview:string};

export function ReceiptUploadDuplicates({duplicates,onOpen,onDismiss}:{duplicates:(string|null)[];onOpen:(batchId:string)=>void;onDismiss:()=>void}){
 const originals=[...new Set(duplicates.filter((id):id is string=>!!id))];
 if(!duplicates.length)return null;
 return <p className="shell-note" role="status">
  {duplicates.length===1?'此貨單已上傳，已自動略過。':`${duplicates.length} 張貨單已上傳，已自動略過。`}
  {originals.map((id,index)=><button key={id} type="button" className="text-button" onClick={()=>onOpen(id)}>{originals.length===1?'開啟原單':`開啟原單 ${index+1}`}</button>)}
  <button type="button" className="text-button" aria-label="關閉重複貨單提示" onClick={onDismiss}>關閉</button>
 </p>;
}

export default function ReceiptPhotoWorkspace({storeId,batchId,returnLabel='返回首頁',onBack}:{storeId:string;batchId?:string;returnLabel?:string;onBack:()=>void}){
 const [gallery,setGallery]=useState(false);
 const [photos,setPhotos]=useState<Photo[]>([]),[same,setSame]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const [duplicates,setDuplicates]=useState<(string|null)[]>([]),[originalId,setOriginalId]=useState<string|null>(null);
 const photoRef=useRef<Photo[]>([]),lock=useRef(false),input=useRef<HTMLInputElement>(null),camera=useRef<HTMLInputElement>(null);
 useEffect(()=>{photoRef.current=photos;},[photos]);
 useEffect(()=>()=>photoRef.current.forEach(p=>URL.revokeObjectURL(p.preview)),[]);
 async function select(files:FileList|null){if(!files||lock.current)return;lock.current=true;setBusy(true);setMessage('');setDuplicates([]);const next=[...photoRef.current];let skipped=0;try{for(const selected of Array.from(files)){if(next.length>=10)break;const file=await normalizeReceiptPhoto(selected),hash=await sha256(await file.arrayBuffer());if(next.some(p=>p.hash===hash)){skipped++;continue;}next.push({file,hash,preview:URL.createObjectURL(file)});}setPhotos(next);if(skipped)setMessage(`已略過 ${skipped} 張重複照片。`);}catch(e){setPhotos(next);setMessage(receiptError(e));}finally{lock.current=false;setBusy(false);if(input.current)input.current.value='';if(camera.current)camera.current.value='';}}
 async function upload(){
  if(lock.current||!photos.length)return;lock.current=true;setBusy(true);setMessage('');setDuplicates([]);
  const remaining:Photo[]=[],errors:string[]=[],repeated:(string|null)[]=[];let added=0;
  try{
   for(const group of receiptGroups(photos,same)){
    try{
     const result=await uploadReceiptPhotoGroup(supabase,storeId,group,same,true);
     if(result.duplicate)repeated.push(result.batchId);else added++;
    }catch(e){remaining.push(...group);errors.push(receiptError(e));}
   }
   photos.filter(p=>!remaining.includes(p)).forEach(p=>URL.revokeObjectURL(p.preview));setPhotos(remaining);
   setDuplicates(repeated);
   setMessage(errors.length?`已收到 ${added} 張貨單，${errors.length} 張尚未完成，請重試上傳。${errors[0]}`:added?`已收到 ${added} 張貨單。可離開此頁，資料由行政核對。`:'');
  }finally{lock.current=false;setBusy(false);}
 }
 if(batchId)return <div className="receipt-photo-page"><button type="button" className="shell-back" onClick={onBack}>{returnLabel}</button><h1>貨單補拍</h1><ReceiptPhotoTasks storeId={storeId} batchId={batchId}/></div>;
 return <div className="receipt-photo-page"><button type="button" className="shell-back" disabled={busy} onClick={onBack}>{returnLabel}</button><h1>進貨</h1>
  <div className="rg-tabs">{["貨單上傳","貨單紀錄"].map((title,i)=><button key={title} type="button" disabled={busy} aria-pressed={gallery===!!i} onClick={()=>setGallery(!!i)}>{title}</button>)}</div>
  {gallery?<ReceiptGallery key={storeId} storeId={storeId}/>:<><p>拍清楚整張貨單即可，資料由行政核對。</p>
  <input ref={input} type="file" accept={receiptPhotoAccept} multiple hidden aria-label="選取貨單照片" onChange={e=>void select(e.target.files)}/>
  <input ref={camera} type="file" accept="image/*" capture="environment" hidden aria-label="拍攝貨單" onChange={e=>void select(e.target.files)}/>
  <section className="shell-card receipt-photo-picker"><div className="receipt-photo-actions"><button type="button" className="shell-primary" disabled={busy||photos.length>=10} onClick={()=>camera.current?.click()}><Camera size={26}/>拍攝貨單</button><button type="button" className="shell-secondary" disabled={busy||photos.length>=10} onClick={()=>input.current?.click()}><ImagePlus size={26}/>選擇照片</button></div>
   <div className="receipt-photo-caption"><strong>待上傳照片</strong><span>{photos.length} / 10 張</span></div>{!photos.length&&<div className="receipt-photo-empty"><Upload size={28}/><p>拍下完整貨單，或從相簿選取</p><small>請確認文字清楚、沒有反光</small></div>}
   {!!photos.length&&<><div className="photo-grid">{photos.map((p,index)=><div key={p.hash}><ReceiptImage src={p.preview} mime={p.file.type} alt={`第 ${index+1} 張貨單`} style={{width:'100%',height:120,objectFit:'contain'}}/><button type="button" disabled={busy} aria-label={`移除第 ${index+1} 張`} onClick={()=>{URL.revokeObjectURL(p.preview);setPhotos(photos.filter(x=>x.hash!==p.hash));}}>移除</button></div>)}</div>
    {photos.length>1&&<label><input type="checkbox" checked={same} disabled={busy} onChange={e=>setSame(e.target.checked)}/>這些照片屬於同一張貨單（多頁／不同角度）</label>}
    <button type="button" className="shell-primary full" disabled={busy} onClick={()=>void upload()}>{busy?'上傳中…':'確認上傳'}</button></>}
   <small>一次最多 10 張</small>
  </section>{message&&<p className="shell-note" role="status">{message}</p>}
  <ReceiptUploadDuplicates duplicates={duplicates} onOpen={setOriginalId} onDismiss={()=>setDuplicates([])}/>
  {originalId&&<ReceiptOriginalDialog key={originalId} batchId={originalId} onClose={()=>setOriginalId(null)}/>}
  <ReceiptPhotoTasks storeId={storeId}/></>}
 </div>;
}
