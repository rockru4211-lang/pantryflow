'use client';
import {useEffect,useRef,useState} from 'react';
import {X,RefreshCw} from 'lucide-react';
import {createPortal} from 'react-dom';
import {supabase} from '@/lib/supabase-browser';
import {receiptRead,receiptReadRows,receiptReadError} from '@/lib/receipt-read';
import {byUploadDay,galleryRange,taipeiDay,type GalleryPhoto} from '@/lib/receipt-gallery';
import ReceiptImage from './receipt-image';
import './receipt-gallery.css';

const clock=new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const dateLabel=(day:string)=>day.slice(5).replace('-','/')+'（'+'日一二三四五六'[new Date(day).getUTCDay()]+'）';

function Photo({photo}:{photo:GalleryPhoto}){
 const host=useRef<HTMLSpanElement>(null);
 const [src,setSrc]=useState('');
 const [retry,setRetry]=useState(0);
 const [failed,setFailed]=useState(false);
 useEffect(()=>{
  const controller=new AbortController();
  const observer=new IntersectionObserver(entries=>{
   if(!entries.some(e=>e.isIntersecting))return;
   observer.disconnect();
   void receiptRead(()=>supabase.storage.from('receipt-documents').createSignedUrl(photo.path,900),controller.signal)
    .then(({data,error})=>{
     if(error||!data?.signedUrl)throw Error();
     if(!controller.signal.aborted)setSrc(data.signedUrl);
    }).catch(()=>{if(!controller.signal.aborted)setFailed(true);});
  },{rootMargin:'150px'});
  observer.observe(host.current!);
  return ()=>{observer.disconnect();controller.abort();};
 },[photo.path,retry]);
 return <span className="rg-image" ref={host}>
  {failed?<span onClick={e=>{e.stopPropagation();setSrc('');setFailed(false);setRetry(n=>n+1);}}>點此重試</span>:
   src?<ReceiptImage src={src} mime={photo.mime} alt="貨單照片" onFailure={()=>setFailed(true)}/>:'載入中…'}
 </span>;
}

function ReserveTag({photo}:{photo:GalleryPhoto}){
 return photo.reserve_month?<strong className="rp-tag">{Number(photo.reserve_month.slice(5))} 月預備貨</strong>:null;
}
function Viewer({rows,start,close}:{rows:GalleryPhoto[];start:number;close:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [index,select]=useState(start);
 const [zoom,scale]=useState(1);
 const gesture=useRef<{x:number;y:number;distance:number;zoom:number}|null>(null);
 const photo=rows[index];
 const move=(i:number)=>{if(i>=0&&i<rows.length){scale(1);select(i);}};
 useEffect(()=>{
  const el=dialog.current!;
  el.showModal();
  const before=document.body.style.overflow;
  document.body.style.overflow='hidden';
  return ()=>{el.close();document.body.style.overflow=before;};
 },[]);
 useEffect(()=>{dialog.current?.querySelector('[aria-current=true]')?.scrollIntoView({inline:'center',block:'nearest'});},[index]);
 return createPortal(<dialog ref={dialog} className="rg-view" aria-label="查看貨單" onCancel={close}
  onKeyDown={e=>{if(e.key==='ArrowLeft')move(index-1);if(e.key==='ArrowRight')move(index+1);}}>
  <button type="button" className="rg-close" onClick={close} aria-label="關閉"><X/></button>
  <strong>{index+1} / {rows.length}</strong>
  <div>{dateLabel(taipeiDay(Date.parse(photo.uploaded)))} {clock.format(new Date(photo.uploaded))}<br/><ReserveTag photo={photo}/> {photo.uploader} 上傳 {photo.retake?'・待重拍':photo.path.includes('/retake-')?'・已重拍':''}</div>
  <div className="rg-stage" key={photo.id}
   onTouchStart={e=>{
    const [a,b]=Array.from(e.touches);
    gesture.current={x:a.clientX,y:a.clientY,distance:b?Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY):0,zoom};
   }}
   onTouchMove={e=>{
    const g=gesture.current,[a,b]=Array.from(e.touches);
    if(!g?.distance||!b)return;
    const el=e.currentTarget;
    const rect=el.getBoundingClientRect();
    const x=(a.clientX+b.clientX)/2-rect.left,y=(a.clientY+b.clientY)/2-rect.top;
    const next=Math.min(5,Math.max(1,g.zoom*Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)/g.distance));
    const left=(el.scrollLeft+x)*next/zoom-x,top=(el.scrollTop+y)*next/zoom-y;
    scale(next);
    requestAnimationFrame(()=>el.scrollTo(left,top));
   }}
   onTouchCancel={()=>gesture.current=null}
   onTouchEnd={e=>{
    const g=gesture.current;gesture.current=null;
    if(!g||g.distance||g.zoom!==1)return;
    const t=e.changedTouches[0],dx=t.clientX-g.x;
    if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(t.clientY-g.y)*1.4)move(index+(dx<0?1:-1));
   }}>
   <div style={{width:zoom*100+'%',height:zoom*100+'%'}}><Photo photo={photo}/></div>
  </div>
  <div className="rg-strip">{rows.map((p,i)=><button key={p.id} type="button" aria-label={'第 '+(i+1)+' 張'} aria-current={i===index} onClick={()=>move(i)}><Photo photo={p}/></button>)}</div>
  <button type="button" onClick={()=>scale(zoom===1?2:1)}>{zoom===1?'雙指或點此放大・左右滑動切換':'還原大小'}</button>
 </dialog>,document.body);
}

function Album({storeId,filter,custom}:{storeId:string;filter:string;custom:string}){
 const [photos,setPhotos]=useState<GalleryPhoto[]>();
 const [error,setError]=useState('');
 const [selected,setSelected]=useState<{rows:GalleryPhoto[];start:number}>();
 const [revision,refresh]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  void receiptRead(signal=>supabase.rpc('baihuayuan_receipt_gallery',{p_store:storeId,...galleryRange(filter,custom)}).abortSignal(signal),controller.signal)
   .then(result=>{if(!controller.signal.aborted)setPhotos(receiptReadRows<GalleryPhoto>(result));})
   .catch(e=>{if(!controller.signal.aborted)setError(receiptReadError(e));});
  return ()=>controller.abort();
 },[storeId,filter,custom,revision]);
 return <>
  <button type="button" className="rg-refresh" onClick={()=>{setError('');setPhotos(undefined);refresh(n=>n+1);}}><RefreshCw size={14}/> 重新整理</button>
  {error?<p role="alert">{error}</p>:!photos?<p role="status">正在讀取貨單…</p>:!photos.length?<p role="status">這段期間沒有上傳照片。</p>:
   byUploadDay(photos).map(([day,rows])=><section key={day} className="rg-day">
    <header><strong>{dateLabel(day)}</strong><span>共 {rows.length} 張</span></header>
    <div className="rp-history">{rows.map((photo,start)=><button key={photo.id} type="button" onClick={()=>setSelected({rows,start})}>
     <Photo photo={photo}/><span><strong>{photo.supplier||'貨單'}</strong> <ReserveTag photo={photo}/><small style={{display:'block'}}>{clock.format(new Date(photo.uploaded))} · {photo.uploader}</small></span>{photo.retake?<b>待重拍</b>:<span style={{color:photo.entered?'#256836':'#665f58'}}>{photo.path.includes('/retake-')&&<>已重拍<br/></>}{photo.entered?'已建檔':'待建檔'} ›</span>}
    </button>)}</div>
   </section>)}
  {selected&&<Viewer {...selected} close={()=>setSelected(undefined)}/>}
 </>;
}

export default function ReceiptGallery({storeId}:{storeId:string}){
 const [filter,choose]=useState('本月');
 const [custom,date]=useState(()=>taipeiDay());
 return <div className="rg-album">
  <div className="rg-filters">{['今天','昨天','本月','自訂日期'].map(label=><button type="button" key={label} aria-pressed={filter===label} onClick={()=>choose(label)}>{label}</button>)}</div>
  {filter==='自訂日期'&&<input type="date" aria-label="上傳日期" max={taipeiDay()} value={custom} onChange={e=>{if(e.target.value&&e.target.validity.valid)date(e.target.value);}}/>}
  <Album key={filter+custom} storeId={storeId} filter={filter} custom={custom}/>
 </div>;
}
