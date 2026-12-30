"use client";
import './receipt-duplicate-check.css';
import {Camera,ImagePlus} from 'lucide-react';
import {useCallback,useEffect,useRef,useState} from 'react';
import {supabase} from '@/lib/supabase-browser';
import {normalizeReceiptPhoto,receiptPhotoAccept} from '@/lib/receipt-photo';
import {photoIssueLabels,photoRetakeInstructions,type ReceiptPhotoTask} from '@/lib/receipt-photo-quality';
import {receiptGroups,receiptError,sha256} from '@/lib/receipt-workflow';
import {uploadReceiptPhotoGroup} from '@/lib/receipt-photo-upload';
import ReceiptImage from './receipt-image';
import ReceiptOriginalDialog from './receipt-original-dialog';
import {nextReceiptMonth,reserveLabel} from '@/lib/receipt-reserve';
import ReceiptGallery from './receipt-gallery';
import type {Json} from '@/lib/database.types';
import {receiptRead,receiptReadRows} from '@/lib/receipt-read';
import {taipeiDay,shiftDate,type GalleryPhoto} from '@/lib/receipt-gallery';
import {readReceiptPhotoTasks} from './use-receipt-retake-feed';

const rpcPhoto=async(action:string,store:string,data:Json={})=>{
 const result=await supabase.rpc('baihuayuan_receipt_photo',{p_action:action,p_store:store,p_data:data});
 if(result.error)throw result.error;
 return result.data;
};
async function submitReplacement(storeId:string,task:ReceiptPhotoTask,file:File,hash:string){
   const prepared=await rpcPhoto('prepare',storeId,{request_id:task.id,sha256:hash,name:file.name,mime:file.type,size:file.size}) as {path?:string;stored?:boolean;completed?:boolean};
   if(!prepared.completed){
    if(!prepared.path)throw Error('ORIGINAL_UPLOAD_INCOMPLETE');
    if(!prepared.stored){const upload=await supabase.storage.from('receipt-documents').upload(prepared.path,file,{contentType:file.type,upsert:false});if(upload.error){const retry=await rpcPhoto('prepare',storeId,{request_id:task.id,sha256:hash,name:file.name,mime:file.type,size:file.size}) as {stored?:boolean};if(!retry.stored)throw upload.error;}}
    const completed=await rpcPhoto('complete',storeId,{request_id:task.id}) as {completed?:boolean;queued?:boolean;batch_id?:string};
    if(completed.completed!==true)throw Error('PHOTO_RETAKE_UNCONFIRMED');
    // The durable SQL queue owns progress, even if this wake-up fails or the user leaves.
    if(completed.queued)void supabase.functions.invoke('enqueue-receipt-ocr',{body:{batchId:task.batch_id}});
   }
}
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
  window.addEventListener('focus',wake);window.addEventListener('receipt-retake-change',run);
  return()=>{flight.current?.abort();clearInterval(timer);window.removeEventListener('focus',wake);window.removeEventListener('receipt-retake-change',run);};
 },[refresh]);
 const paths=tasks.map(task=>task.path).join('|');
 useEffect(()=>{let active=true;if(!paths)return;void supabase.storage.from('receipt-documents').createSignedUrls(paths.split('|'),3600).then(({data})=>{if(active)setUrls(Object.fromEntries((data||[]).map(item=>[item.path||'',item.signedUrl||''])));});return()=>{active=false;};},[paths]);
 async function replace(task:ReceiptPhotoTask,selected:File|undefined){
  if(!selected||lock.current)return;lock.current=true;setBusy(task.id);setError('');setNotice('');
  try{
   const file=await normalizeReceiptPhoto(selected),hash=await sha256(await file.arrayBuffer());
   await submitReplacement(storeId,task,file,hash);
   setTasks(current=>current.filter(row=>row.id!==task.id));
   setNotice('補拍已上傳，已接回原貨單。');
   window.dispatchEvent(new Event('receipt-retake-change'));
   await refresh().catch(()=>setError('重拍清單暫時無法讀取，請稍後重試。'));
   onChanged?.();
  }catch(e){setError(receiptError(e));}finally{lock.current=false;setBusy('');}
 }
 if((readOnly||!batchId)&&!tasks.length&&!error&&!notice)return null;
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

function RetakeChoice({photos,tasks,busy,error,choose,cancel}:{photos:Photo[];tasks:ReceiptPhotoTask[];busy:boolean;error:string;
 choose:(task?:ReceiptPhotoTask,photo?:Photo)=>void;cancel:()=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 const [index,setIndex]=useState(0);
 const [urls,setUrls]=useState<Record<string,string>>({});
 useEffect(()=>{
  ref.current?.showModal();
  let active=true;
  void supabase.storage.from('receipt-documents').createSignedUrls(tasks.map(t=>t.path),600).then(({data})=>{
   if(active)setUrls(Object.fromEntries((data||[]).map(r=>[r.path||'',r.signedUrl||''])));
  });
  return ()=>{active=false;};
 },[tasks]);
 const photo=photos[index];
 return <dialog className="retake-choice" ref={ref} aria-label="確認是否補拍" onCancel={e=>{e.preventDefault();if(!busy)cancel();}}>
  <button type="button" className="text-button" disabled={busy} onClick={cancel}>返回</button>
  <h2>有 {tasks.length} 張待重拍</h2>
  <p>這是要補拍的貨單嗎？</p>
  {photos.length>1&&<label>選擇要補回的照片　<select disabled={busy} value={index} onChange={e=>setIndex(Number(e.target.value))}>{photos.map((p,i)=><option key={p.hash} value={i}>第 {i+1} 張</option>)}</select></label>}
  <ReceiptImage src={photo.preview} mime={photo.file.type} alt="本次上傳" style={{width:'100%',height:170,objectFit:'contain'}}/>
  {error&&<p role="alert">{error}</p>}
  {tasks.map(task=><div key={task.id} className="choice-card">
   <b>{task.batch_number} · 第 {task.page} 張</b>
   {urls[task.path]&&<ReceiptImage src={urls[task.path]} mime={task.mime} alt="退回的原單" style={{display:'block',width:'100%',height:115,objectFit:'contain'}}/>}
   <p>退回原因　{photoRetakeInstructions[task.reason]} {task.note}</p>
   <button type="button" className="shell-primary" disabled={busy} onClick={()=>choose(task,photo)}>是，補回原貨單</button>
  </div>)}
  <button type="button" className="shell-secondary" disabled={busy} onClick={()=>choose()}>{photos.length>1?'都不是，全部上傳為新貨單':'不是，上傳新貨單'}</button>
 </dialog>;
}

export default function ReceiptPhotoWorkspace({storeId,batchId,returnLabel='返回首頁',onBack}:{storeId:string;batchId?:string;returnLabel?:string;onBack:()=>void}){
 const [gallery,setGallery]=useState(false);
 const [photos,setPhotos]=useState<Photo[]>([]),[same,setSame]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const [duplicates,setDuplicates]=useState<(string|null)[]>([]),[originalId,setOriginalId]=useState<string|null>(null);
 const [reserve,setReserve]=useState('');
 const photoRef=useRef<Photo[]>([]),lock=useRef(false),input=useRef<HTMLInputElement>(null),camera=useRef<HTMLInputElement>(null);
 useEffect(()=>{photoRef.current=photos;},[photos]);
 useEffect(()=>()=>photoRef.current.forEach(p=>URL.revokeObjectURL(p.preview)),[]);
 async function select(files:FileList|null){if(!files||lock.current)return;lock.current=true;setBusy(true);setMessage('');setDuplicates([]);const next=[...photoRef.current];let skipped=0;try{for(const selected of Array.from(files)){if(next.length>=10)break;const file=await normalizeReceiptPhoto(selected),hash=await sha256(await file.arrayBuffer());if(next.some(p=>p.hash===hash)){skipped++;continue;}next.push({file,hash,preview:URL.createObjectURL(file)});}setPhotos(next);if(skipped)setMessage(`已略過 ${skipped} 張重複照片。`);}catch(e){setPhotos(next);setMessage(receiptError(e));}finally{lock.current=false;setBusy(false);if(input.current)input.current.value='';if(camera.current)camera.current.value='';}}
 const [pending,setPending]=useState<ReceiptPhotoTask[]>([]);
 async function upload(decided=false,task?:ReceiptPhotoTask,photo?:Photo){
  if(lock.current||!photos.length)return;lock.current=true;setBusy(true);setMessage('');setDuplicates([]);
  const remaining:Photo[]=[],errors:string[]=[],repeated:(string|null)[]=[];let added=0;
  try{
   // The upload manifest covers original files. Completed replacements live separately.
   const controller=new AbortController(),today=taipeiDay();
   const [open,gallery]=await Promise.all([
    !decided||task?readReceiptPhotoTasks(storeId,controller.signal):Promise.resolve([]),
    receiptRead(signal=>supabase.rpc('baihuayuan_receipt_gallery',{
     p_store:storeId,p_from:shiftDate(today,-30),p_until:shiftDate(today,1),
    }).abortSignal(signal),controller.signal)
   ]);
   const known=new Map<string,string>();
   for(const image of receiptReadRows<GalleryPhoto>(gallery)){
    const match=image.path.match(/^[^/]+\/([^/]+)\/retake-[^/]+-([a-f0-9]{64})$/i);
    if(match)known.set(match[2].toLowerCase(),match[1]);
   }
   const selected=photo?[photo]:photos;
   const already=selected.filter(item=>known.has(item.hash));
   if(already.length){
    setPending([]);
    setDuplicates(already.map(item=>known.get(item.hash)!));
    already.forEach(item=>URL.revokeObjectURL(item.preview));
    const rest=photos.filter(item=>!already.includes(item));
    setPhotos(rest);if(!rest.length)setReserve("");
    if(rest.length<=1)setSame(false);
    if(rest.length)setMessage('已略過重複的補拍照，請確認其餘照片後再上傳。');
    window.dispatchEvent(new Event('receipt-retake-change'));
    return;
   }
   if(!decided||task){
    if(task&&photo){
     if(!open.some(t=>t.id===task.id&&t.batch_id===task.batch_id)){
      setPending(open);setMessage('此筆重拍已處理，照片仍保留，請核對後再上傳。');return;
     }
     await submitReplacement(storeId,task,photo.file,photo.hash);
     URL.revokeObjectURL(photo.preview);
     setPhotos(photos.filter(p=>p.hash!==photo.hash));setPending([]);
     if(photos.length<=2)setSame(false);if(photos.length===1)setReserve("");
     setMessage('已補回原貨單，未新增貨單。'+(photos.length>1?'其餘照片仍待上傳。':''));
     window.dispatchEvent(new Event('receipt-retake-change'));
     return;
    }
    if(open.length){setPending(open);return;}
   }
   setPending([]);
   for(const group of receiptGroups(photos,same)){
    try{
     const result=await uploadReceiptPhotoGroup(supabase,storeId,group,same,true,reserve);
     if(result.duplicate)repeated.push(result.batchId);else added++;
    }catch(e){remaining.push(...group);errors.push(receiptError(e));}
   }
   photos.filter(p=>!remaining.includes(p)).forEach(p=>URL.revokeObjectURL(p.preview));setPhotos(remaining);
   setDuplicates(repeated);if(!remaining.length){setReserve("");setSame(false);}
   setMessage(errors.length?`已收到 ${added} 張貨單，${errors.length} 張尚未完成，請重試上傳。${errors[0]}`:added?`已收到 ${added} 張貨單。可離開此頁，資料由行政核對。`:'');
  }catch(e){setMessage(task?receiptError(e):'未能確認重拍狀態，照片已保留。請重新核對後再試。');}finally{lock.current=false;setBusy(false);}
 }
 if(batchId)return <div className="receipt-photo-page"><button type="button" className="shell-back" onClick={onBack}>{returnLabel}</button><h1>貨單補拍</h1><ReceiptPhotoTasks storeId={storeId} batchId={batchId}/></div>;
 return <div className="receipt-photo-page"><div className="rp-head"><button type="button" className="shell-back" disabled={busy} onClick={onBack}>{returnLabel}</button><h1>進貨</h1></div>
  <div className="rg-tabs">{["貨單上傳","貨單紀錄"].map((title,i)=><button key={title} type="button" disabled={busy} aria-pressed={gallery===!!i} onClick={()=>setGallery(!!i)}>{title}</button>)}</div>
  {gallery?<ReceiptGallery key={storeId} storeId={storeId}/>:<>
  <input ref={input} type="file" accept={receiptPhotoAccept} multiple hidden aria-label="選取貨單照片" onChange={e=>void select(e.target.files)}/>
  <input ref={camera} type="file" accept="image/*" capture="environment" hidden aria-label="拍攝貨單" onChange={e=>void select(e.target.files)}/>
  <section className="shell-card receipt-photo-picker">
   <div className="rp-modes" role="group" aria-label="本批進貨類型">
    <button type="button" disabled={busy} aria-pressed={!reserve} onClick={()=>setReserve('')}>{!reserve&&'✓ '}一般進貨</button>
    <button type="button" disabled={busy} aria-pressed={!!reserve} onClick={()=>setReserve(nextReceiptMonth(taipeiDay()))}>{reserve&&'✓ '}預備貨</button>
   </div>
   <div className={reserve?'rp-note rp-active':'rp-note'} role="status">{reserve?reserve.slice(0,4)+' 年 '+reserveLabel(reserve):'請拍清楚整張貨單，避免反光'}</div>
   <div className="receipt-photo-actions"><button type="button" className="shell-primary" disabled={busy||photos.length>=10} onClick={()=>camera.current?.click()}><Camera size={26}/>拍攝貨單</button><button type="button" className="shell-secondary" disabled={busy||photos.length>=10} onClick={()=>input.current?.click()}><ImagePlus size={26}/>選擇照片</button></div>
   <div className="receipt-photo-caption"><strong>待上傳照片</strong><span>{photos.length} / 10 張</span></div>
   {!!photos.length&&<><div className="photo-grid">{photos.map((p,index)=><div key={p.hash}><ReceiptImage src={p.preview} mime={p.file.type} alt={`第 ${index+1} 張貨單`} style={{width:'100%',height:120,objectFit:'contain'}}/><button type="button" disabled={busy} aria-label={`移除第 ${index+1} 張`} onClick={()=>{URL.revokeObjectURL(p.preview);setPhotos(photos.filter(x=>x.hash!==p.hash));}}>移除</button></div>)}</div>
    {photos.length>1&&<label><input type="checkbox" checked={same} disabled={busy} onChange={e=>setSame(e.target.checked)}/>這些照片屬於同一張貨單（多頁／不同角度）</label>}
    <button type="button" className={'shell-primary full'+(reserve?' rp-submit':'')} disabled={busy} onClick={()=>void upload()}>{busy?'上傳中…':(reserve?'上傳預備貨':'上傳一般進貨')+'（'+photos.length+' 張）'}</button></>}

  </section>{message&&<p className="shell-note" role="status">{message}</p>}
  {!!pending.length&&!!photos.length&&<RetakeChoice tasks={pending} photos={photos} busy={busy} error={message} cancel={()=>setPending([])} choose={(task,photo)=>void upload(true,task,photo)}/>}
  <ReceiptUploadDuplicates duplicates={duplicates} onOpen={setOriginalId} onDismiss={()=>setDuplicates([])}/>
  {originalId&&<ReceiptOriginalDialog key={originalId} batchId={originalId} onClose={()=>setOriginalId(null)}/>}
  <ReceiptPhotoTasks storeId={storeId}/></>}
 </div>;
}
