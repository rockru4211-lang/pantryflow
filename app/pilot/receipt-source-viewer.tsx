"use client";

import {supabase} from '@/lib/supabase-browser';
import {readReceiptPhoto} from '@/lib/receipt-source-load';
import {useEffect,useRef,useState,type ReactNode} from "react";
import ReceiptImage from "./receipt-image";

export type ReceiptSourceDocument = {id:string;name:string;path:string;mime_type:string;page_order:number;original_path?:string;original_mime?:string;original_name?:string;retaken_at?:string};

export default function ReceiptSourceViewer({documents,imageUrls,onUrls,documentAction}:{
  documents:ReceiptSourceDocument[];
  imageUrls?:Record<string,string>;
  onUrls?:(urls:Record<string,string>)=>void;
  documentAction?:(document:ReceiptSourceDocument)=>ReactNode;
}) {
  const [selected,setSelected]=useState(0);
  const [zoom,setZoom]=useState(1);
  const [rotation,setRotation]=useState(0);
  const [size,setSize]=useState({width:1,height:1});
  const drag=useRef<{x:number;y:number;left:number;top:number}|null>(null);
  const pages=[...documents].sort((a,b)=>a.page_order-b.page_order);
  const index=Math.min(selected,Math.max(0,pages.length-1));
  const selectedPage=pages[index];
  const replacement=selectedPage?.path?.includes('/retake-');
  const [source,setSource]=useState<{id:string;path:string;mime_type:string;name:string}>();
  const [originalError,setOriginalError]=useState('');
  const [originalAttempt,retryOriginal]=useState(0);
  const documentId=replacement?selectedPage.id:'';
  useEffect(()=>{
    if(!documentId)return;
    const controller=new AbortController();
    void supabase.from('receipt_documents').select('id,storage_path,mime_type,original_filename')
      .eq('id',documentId).abortSignal(controller.signal).single().then(({data,error})=>{
        if(controller.signal.aborted)return;
        if(error||!data||data.storage_path===selectedPage.path){setOriginalError(documentId);return;}
        setOriginalError('');
        setSource({id:data.id,path:data.storage_path,mime_type:data.mime_type||'',name:data.original_filename||'原始照片'});
      });
    return ()=>controller.abort();
  },[documentId,originalAttempt,selectedPage?.path]);
  const latest=replacement&&source?.id===documentId&&source.path!==selectedPage.path?
    {...selectedPage,original_path:source.path,original_mime:source.mime_type,original_name:source.name}:selectedPage;
  const [originalFor,setOriginalFor]=useState('');
  const original=!!latest?.original_path&&originalFor===latest.path;
  const page=original?{...latest,path:latest.original_path!,mime_type:latest.original_mime||latest.mime_type,name:latest.original_name||latest.name}:latest;
  function switchPhoto(showOriginal:boolean){
    setOriginalFor(showOriginal?latest.path:'');setDecodeRetry(false);setAttempt(0);setZoom(1);setRotation(0);
  }
  const path=page?.path||'';
  const [attempt,setAttempt]=useState(0);
  const [state,setState]=useState<{path:string;url?:string;retry?:boolean;failed?:boolean}>();
  const [decodeRetry,setDecodeRetry]=useState(false);
  const url=state?.path===path?state?.url:undefined;
  const initial=path&&imageUrls?.[path];
  useEffect(()=>{
    if(!path)return;
    const controller=new AbortController();
    let owned='';
    queueMicrotask(()=>{if(!controller.signal.aborted){setState({path});onUrls?.({});}});
    const show=(src:string)=>{
      if(src.startsWith('blob:')&&src!==initial)owned=src;
      if(controller.signal.aborted){if(owned)URL.revokeObjectURL(owned);return;}
      setState({path,url:src});onUrls?.({[path]:src});
    };
    if(initial&&!attempt&&!decodeRetry)queueMicrotask(()=>show(initial));
    else{
      const bucket=supabase.storage.from('receipt-documents');
      void readReceiptPhoto(controller.signal,signal=>bucket.download(path,{}, {signal}),
       ()=>bucket.createSignedUrl(path,3600),()=>setState({path,retry:true})).then(show).catch(()=>{
         if(!controller.signal.aborted)setState({path,failed:true});
       });
    }
    return ()=>{controller.abort();if(owned)URL.revokeObjectURL(owned);};
  },[path,initial,attempt,onUrls,decodeRetry]);
  function failed(){
    if(!decodeRetry)setDecodeRetry(true);
    else {setState({path,failed:true});onUrls?.({});}
  }
  const [loaded,setLoaded]=useState('');
  useEffect(()=>{
    if(!url||loaded===url)return;
    const timeout=setTimeout(()=>{
      if(!decodeRetry)setDecodeRetry(true);
      else {setState({path,failed:true});onUrls?.({});}
    },30000);
    return ()=>clearTimeout(timeout);
  },[url,loaded,decodeRetry,path,onUrls]);
  const pdf=page?.mime_type==="application/pdf";
  if(!page)return <p className="receipt-source-empty">這張貨單沒有可顯示的原始檔案。</p>;
  return <div className="receipt-source-viewer">
    <div className="receipt-source-tools">
      <label>原始檔案<select aria-label="選擇原始貨單" value={index} onChange={event=>{setOriginalFor('');setSelected(Number(event.target.value));setDecodeRetry(false);setAttempt(0);setZoom(1);setRotation(0);}}>
        {pages.map((document,i)=><option key={document.id} value={i}>第 {i+1} / {pages.length} 張・{document.name}</option>)}
      </select></label>
      {url&&<a href={url} target="_blank" rel="noreferrer">另開原檔</a>}
      <button type="button" className="shell-secondary" onClick={()=>{setDecodeRetry(false);setAttempt(n=>n+1);}}>重新載入照片</button>
      {!original&&documentAction?.(page)}
      {replacement&&<div style={{display:'flex',alignItems:'center',flexWrap:'wrap',gap:6,width:'100%'}}>
       <strong style={{background:'#a94708',color:'white',borderRadius:6,padding:'5px 9px'}}>已重拍</strong>
       {latest.retaken_at&&<small>{new Date(latest.retaken_at).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})} 補拍</small>}
       {originalError===documentId&&<button type="button" onClick={()=>retryOriginal(n=>n+1)}>重試讀取原圖</button>}
       {[false,true].map(old=><button type="button" key={String(old)} disabled={old&&!latest.original_path} aria-pressed={original===old} className={original===old?'shell-primary':'shell-secondary'} onClick={()=>switchPhoto(old)}>{old?'原始照片':'最新照片'}</button>)}
      </div>}
    </div>
    {!pdf&&<div className="receipt-source-zoom" aria-label="原單縮放">
      <button type="button" disabled={zoom<=1} onClick={()=>setZoom(value=>Math.max(1,value-.25))} aria-label="縮小原單">−</button>
      <span>{Math.round(zoom*100)}%</span><button type="button" onClick={()=>setRotation(value=>(value+90)%360)}>旋轉</button>
      <button type="button" disabled={zoom>=3} onClick={()=>setZoom(value=>Math.min(3,value+.25))} aria-label="放大原單">＋</button>
      <button type="button" disabled={zoom===1} onClick={()=>setZoom(1)}>符合寬度</button>
    </div>}
    <div className={`receipt-source-canvas${!pdf&&zoom>1?" can-pan":""}`}
      onPointerDown={event=>{if(pdf||zoom<=1||event.button!==0)return;const canvas=event.currentTarget;drag.current={x:event.clientX,y:event.clientY,left:canvas.scrollLeft,top:canvas.scrollTop};canvas.setPointerCapture(event.pointerId);event.preventDefault();}}
      onPointerMove={event=>{if(!drag.current||!event.currentTarget.hasPointerCapture(event.pointerId))return;event.currentTarget.scrollLeft=drag.current.left-(event.clientX-drag.current.x);event.currentTarget.scrollTop=drag.current.top-(event.clientY-drag.current.y);}}
      onPointerUp={event=>{drag.current=null;if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);}}
      onPointerCancel={()=>{drag.current=null;}} onDragStart={event=>event.preventDefault()}>
      {!url?state?.path===path&&state.failed?<p role="alert">照片暫時無法顯示，明細已保留。請點「重新載入照片」。</p>:<p role="status">{state?.retry||decodeRetry?'正在重試讀取照片…':'正在讀取原單…'}</p>:pdf?
        <iframe onLoad={()=>setLoaded(url)} title={`原始貨單 ${page.name}`} src={url} className="receipt-source-pdf"/>:
        <div className="receipt-source-image" style={{width:`${zoom*100}%`,position:"relative",...(rotation%180?{aspectRatio:`${size.height}/${size.width}`}:{})}}><ReceiptImage key={url} src={url} onFailure={failed} mime={page.mime_type} alt={`原始貨單第 ${index+1} 張，${page.name}`} onSize={(width,height)=>{setLoaded(url);setSize({width,height});}} style={{width:rotation%180?`${100*size.width/size.height}%`:"100%",height:"auto",maxHeight:"none",display:"block",...(rotation%180?{position:"absolute",left:"50%",top:"50%",transform:`translate(-50%,-50%) rotate(${rotation}deg)`}:{transform:`rotate(${rotation}deg)`})}}/></div>}
    </div>
  </div>;
}
