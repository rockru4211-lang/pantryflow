'use client';
import {WorkMonthPicker} from './work-date-picker';
import WorkspaceEditDialog from './workspace-edit-dialog';
import {useCallback,useEffect,useRef,useState} from 'react';
import {Download,RefreshCw,ClipboardCheck} from 'lucide-react';
import {supabase} from '@/lib/supabase-browser';
import {localMonth,type AppStore} from '@/lib/app-workspace';
import type {Json} from '@/lib/database.types';
import {downloadSpotWorkbook,spotActionLabel,spotDifference,spotError,spotItemStatus,spotStatus,validSpotQuantity,type SpotCatalog,type SpotCheck,type SpotList} from '@/lib/spot-checks';
import {displayTime} from './inventory-catalog';
import {workspaceStorage} from '@/lib/workspace-storage';
import {operationDeadline} from '@/lib/operation-deadline';
import {recoveryJournal,recoveryKey,recoveryError,definitiveOperationFailure} from '@/lib/operation-recovery';
import {validSpotRecovery,type SpotRecovery,type SpotPending} from '@/lib/spot-recovery';
import './spot-check.css';
import './mobile-special-work.css';

type Props={mobileMode?:boolean;store:AppStore;userId:string;initialId?:string;registerLeave?:(guard:(()=>Promise<boolean>)|null)=>void;onBack?:()=>void};
type Review={entryId:string;quantity:string;reason:string;note:string};
type Pending=SpotPending;
const number=(value:number|null|undefined)=>value==null?'—':Number(value).toLocaleString('zh-TW',{maximumFractionDigits:3});

export default function SpotCheckWorkspace({mobileMode=false,store,userId,initialId,registerLeave,onBack}:Props){
 const [month,setMonth]=useState(localMonth),[tab,setTab]=useState<'new'|'pending'|'history'>('pending');
 const [list,setList]=useState<SpotList|null>(null),[catalog,setCatalog]=useState<SpotCatalog|null>(null),[detail,setDetail]=useState<SpotCheck|null>(null);
 const [sourceId,setSourceId]=useState(''),[assignee,setAssignee]=useState(''),[selected,setSelected]=useState<string[]>([]),[draftId,setDraftId]=useState('');
 const [search,setSearch]=useState(''),[zone,setZone]=useState(''),[values,setValues]=useState<Record<string,string>>({});
 const [review,setReview]=useState<Review|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[uncertain,setUncertain]=useState(false);
 const [dirty,setDirty]=useState(false);
 const [notes,setNotes]=useState<Record<string,string>>({});const notesRef=useRef(notes);
 const alive=useRef(true),working=useRef(false),pending=useRef<Pending|null>(null),detailRef=useRef(detail),valuesRef=useRef(values),dirtyRef=useRef(false),planDirty=useRef(false),reviewRef=useRef(review),sequence=useRef(0),detailSequence=useRef(0),opening=useRef(false);
 const registerRef=useRef(registerLeave);useEffect(()=>{registerRef.current=registerLeave;reviewRef.current=review;},[registerLeave,review]);
 const journal=useRef<ReturnType<typeof recoveryJournal<SpotRecovery>>|null>(null),recoveryConflict=useRef(false);
 const caps=list?.caps||catalog?.caps;
 function preserve(operation:Pending|null=pending.current){
  if(!journal.current)throw Error('RECOVERY_UNAVAILABLE');
  const current=detailRef.current;
  const draft=dirtyRef.current&&current?{id:current.id,revision:current.revision,values:valuesRef.current,notes:notesRef.current}:null;
  journal.current.write(draft||operation?{draft,pending:operation}:null);
 }
 const rpc=useCallback(async<T,>(action:string,data:Record<string,Json|undefined>={})=>{
  return operationDeadline(async signal=>{const result=await supabase.rpc('baihuayuan_spot_check',{p_store_id:store.id,p_action:action,p_data:data}).abortSignal(signal);if(result.error)throw result.error;if(result.data==null)throw Error('EMPTY_SPOT_RESPONSE');return result.data as unknown as T;});
 },[store.id]);
 const accept=useCallback((next:SpotCheck)=>{
  if(next.store_id!==store.id||!Array.isArray(next.items))throw Error('INVALID_SPOT_RESPONSE');
  detailRef.current=next;setDetail(next);const quantities=Object.fromEntries(next.items.map(i=>[i.entry_id,i.quantity==null?'':String(i.quantity)]));
  valuesRef.current=quantities;setValues(quantities);const nextNotes=Object.fromEntries(next.items.map(i=>[i.entry_id,i.note||'']));notesRef.current=nextNotes;setNotes(nextNotes);dirtyRef.current=false;setDirty(false);
 },[store.id]);
 const read=useCallback(async(quiet=false)=>{
  if(working.current||pending.current||opening.current||quiet&&(dirtyRef.current||planDirty.current||reviewRef.current||document.visibilityState!=='visible'))return;
  const request=++sequence.current;
  try{const [nextList,nextCatalog]=await Promise.all([rpc<SpotList>('list',{month,pending:true}),rpc<SpotCatalog>('catalog',{month,...(sourceId?{source_id:sourceId}:{})})]);
   if(!alive.current||request!==sequence.current)return;setList(nextList);setCatalog(nextCatalog);setError('');
   if(quiet&&detailRef.current&&!dirtyRef.current&&!reviewRef.current){const detailRequest=detailSequence.current,id=detailRef.current.id;const next=await rpc<SpotCheck>('detail',{id});if(alive.current&&request===sequence.current&&detailRequest===detailSequence.current&&detailRef.current?.id===id&&!dirtyRef.current&&!reviewRef.current)accept(next);}
  }catch(e){if(alive.current&&request===sequence.current)setError(spotError(e));}finally{if(alive.current&&request===sequence.current)setLoading(false);}
 },[rpc,month,sourceId,accept]);
 useEffect(()=>{const requests=sequence;alive.current=true;const timer=setTimeout(()=>void read(),0),poll=setInterval(()=>{if(document.visibilityState==='visible'&&document.hasFocus?.()!==false)void read(true);},20000);const focus=()=>void read(true);window.addEventListener('focus',focus);return()=>{alive.current=false;requests.current++;clearTimeout(timer);clearInterval(poll);window.removeEventListener('focus',focus);};},[read]);
 useEffect(()=>{
  let live=true;const request=++detailSequence.current;
  queueMicrotask(()=>{if(!live)return;
  try{
   const saved=recoveryJournal(workspaceStorage(userId),recoveryKey(userId,store.id,'spot'),validSpotRecovery);journal.current=saved;
   const recovery=saved.value;
   if(recovery?.pending){pending.current=recovery.pending;setUncertain(true);setNotice('已恢復上次待確認的操作，請核對儲存結果。');}
   const id=recovery?.draft?.id||String(recovery?.pending?.data.id||initialId||'');
   if(id)void rpc<SpotCheck>('detail',{id}).then(next=>{
    if(!live||request!==detailSequence.current)return;
    accept(next);
    if(recovery?.draft&&recovery.draft.id===next.id){
     const d=recovery.draft;valuesRef.current=d.values;setValues(d.values);notesRef.current=d.notes;setNotes(d.notes);dirtyRef.current=true;setDirty(true);
     recoveryConflict.current=d.revision!==next.revision&&!recovery.pending;
     if(recoveryConflict.current)setError('共同紀錄已更新，裝置草稿仍保留。請核對輸入，再按重新讀取取得最新紀錄。');
     else setNotice('已恢復尚未儲存的抽盤數量與原因。');
    }
   }).catch(e=>{if(live&&request===detailSequence.current)setError(spotError(e));}).finally(()=>{if(live&&request===detailSequence.current)setLoading(false);});
  }catch(e){setError(recoveryError(e));}
  });return()=>{live=false;};
 },[userId,store.id,initialId,rpc,accept]);
 async function mutate(action:string,data:Record<string,Json|undefined>,retry=false):Promise<SpotCheck|null>{
  if(working.current||pending.current&&!retry)return null;
  const operation=retry?pending.current!:{action,data:{...data,request_id:crypto.randomUUID()}};
  working.current=true;sequence.current++;setBusy(true);setError('');pending.current=operation;
  try{preserve(operation);const next=await rpc<SpotCheck>(operation.action,operation.data);
   if(!alive.current)return null;if(next.id!==operation.data.id||next.store_id!==store.id||!Array.isArray(next.items))throw Error('INVALID_SPOT_RESPONSE');journal.current!.write(null);recoveryConflict.current=false;accept(next);
   pending.current=null;setUncertain(false);setReview(null);reviewRef.current=null;planDirty.current=false;
   if(operation.action==='create'||operation.action==='plan'||operation.action==='add_items'){setTab('pending');setDraftId('');setSourceId('');setSelected([]);setAssignee('');}
   setNotice(operation.action==='add_items'?'已新增抽盤品項，原有數量已保留。':['save_entries','save_reasons'].includes(operation.action)?'已自動暫存':operation.action==='finish'?'抽盤已完成，差異與現場原因已儲存。':operation.action==='submit'?'抽盤已送出。':operation.action==='close'?'已確認結案，原盤點紀錄保留。':'已儲存。');return next;
  }catch(e){if(!alive.current)return null;
   if(definitiveOperationFailure(e)){pending.current=null;setUncertain(false);try{preserve(null);}catch{setError(recoveryError(e));return null;}}else setUncertain(true);
   setError(e instanceof Error&&e.message.startsWith('RECOVERY_')?recoveryError(e):spotError(e));return null;
  }finally{working.current=false;if(alive.current)setBusy(false);}
 }
 async function saveQuantities(){
  const current=detailRef.current;if(!current||!dirtyRef.current)return true;
  if(recoveryConflict.current){setError('共同紀錄已更新，草稿仍保留，請先核對並重新讀取。');return false;}
  if(Object.values(valuesRef.current).some(v=>v.trim()!==''&&!validSpotQuantity(v))){setError('數量最多三位小數；沒有庫存請填 0。');return false;}
  const next=await mutate(current.status==='REVIEWING'?'save_reasons':'save_entries',{id:current.id,revision:current.revision,entries:current.items.filter(i=>current.status==='OPEN'||['PENDING','REVIEWED'].includes(i.review_status)).map(i=>({entry_id:i.entry_id,...(current.status==='OPEN'?{quantity:valuesRef.current[i.entry_id]?.trim()?Number(valuesRef.current[i.entry_id]):null}:{}),note:notesRef.current[i.entry_id]??i.note??''}))});return !!next;
 }
 const saveRef=useRef(saveQuantities);useEffect(()=>{saveRef.current=saveQuantities;});
 useEffect(()=>{if(!dirty||busy||uncertain||error)return;const timer=setTimeout(()=>void saveRef.current(),700);return()=>clearTimeout(timer);},[values,notes,dirty,busy,uncertain,error]);
 const canLeave=useCallback(async()=>{
  if(working.current||pending.current)return false;
  if(dirtyRef.current&&!await saveRef.current())return false;
  if((planDirty.current||reviewRef.current)&&!window.confirm('清單或複核內容尚未儲存，確定離開？'))return false;
  planDirty.current=false;setReview(null);reviewRef.current=null;return true;
 },[]);
 useEffect(()=>{registerRef.current?.(canLeave);const unload=(event:BeforeUnloadEvent)=>{if(dirtyRef.current||planDirty.current||reviewRef.current||working.current||pending.current){event.preventDefault();event.returnValue='';}};window.addEventListener('beforeunload',unload);return()=>{registerRef.current?.(null);window.removeEventListener('beforeunload',unload);};},[canLeave]);
 async function open(id:string){if(!await canLeave())return;const request=++detailSequence.current;sequence.current++;opening.current=true;setLoading(true);setError('');try{const next=await rpc<SpotCheck>('detail',{id});if(alive.current&&request===detailSequence.current){if(next.id!==id)throw Error('INVALID_SPOT_RESPONSE');accept(next);setNotice('');}}catch(e){if(alive.current&&request===detailSequence.current)setError(spotError(e));}finally{if(alive.current&&request===detailSequence.current){opening.current=false;setLoading(false);}}}
 async function changeTab(next:typeof tab){if(!await canLeave())return;detailSequence.current++;opening.current=false;detailRef.current=null;setDetail(null);setTab(next);setError('');setNotice('');setSearch('');setZone('');setDraftId('');setSourceId('');setSelected([]);setAssignee('');void read();}
 async function savePlan(publish:boolean){
  const currentSource=sourceId||catalog?.source_id;
  if(!currentSource||!selected.length){setError('請勾選抽盤品項。');return;}
  if(selected.some(id=>!catalog?.items.some(item=>item.entry_id===id))){setError('盤點表品項已更新，請重新讀取後勾選。');return;}
  const adding=draftId&&detailRef.current?.status==='OPEN';
  const next=await mutate(adding?'add_items':draftId?'plan':'create',{id:draftId||crypto.randomUUID(),...(draftId?{revision:detailRef.current?.revision}:{}),source_id:currentSource,entries:selected,assignee_id:assignee||userId,publish});
  if(next){setTab('pending');setDraftId('');setSourceId('');setSelected([]);setAssignee('');void read();}
 }
 async function editPlan(){if(!detail||!await canLeave())return;setDraftId(detail.id);setSourceId(detail.source_id);setMonth(detail.source_month.slice(0,7));setSelected(detail.items.map(i=>i.entry_id));setAssignee(detail.assignee_id);setTab('new');}
 async function addPlanItems(){
  if(!detail||detail.status!=='OPEN'||!detail.caps.plan||!await canLeave())return;
  const current=detailRef.current;if(!current||current.status!=='OPEN')return;
  const request=++detailSequence.current;sequence.current++;opening.current=true;setLoading(true);setError('');
  try{const next=await rpc<SpotCatalog>('catalog',{month:current.source_month.slice(0,7),source_id:current.source_id});
   if(!alive.current||request!==detailSequence.current)return;
   setCatalog(next);setDraftId(current.id);setSourceId(current.source_id);setMonth(current.source_month.slice(0,7));setSelected([]);setAssignee(current.assignee_id);setSearch('');setZone('');setNotice('');setTab('new');
  }catch(e){if(alive.current&&request===detailSequence.current)setError(spotError(e));}
  finally{if(alive.current&&request===detailSequence.current){opening.current=false;setLoading(false);}}
 }
 async function submit(){if(!await saveQuantities())return;const current=detailRef.current;if(!current)return;await mutate('finish',{id:current.id,revision:current.revision});void read();}
 async function refreshDetail(){
  if(working.current||pending.current||opening.current)return;
  if(draftId&&detailRef.current?.status==='OPEN'){void read();return;}
  if(dirtyRef.current||reviewRef.current){if(!window.confirm('重新讀取會捨棄此畫面尚未儲存的輸入，確定重新讀取？'))return;}
  if(detailRef.current){const request=++detailSequence.current,id=detailRef.current.id;opening.current=true;setLoading(true);try{const next=await rpc<SpotCheck>('detail',{id});if(alive.current&&request===detailSequence.current){journal.current?.write(null);recoveryConflict.current=false;accept(next);setReview(null);reviewRef.current=null;setError('');}}catch(e){if(alive.current&&request===detailSequence.current)setError(spotError(e));}finally{if(alive.current&&request===detailSequence.current){opening.current=false;setLoading(false);}}}else void read();
 }
 async function exportExcel(){if(working.current||pending.current||!await canLeave())return;working.current=true;setBusy(true);setError('');try{const result=await rpc<{checks:SpotCheck[]}>('export',{month});if(!result.checks.length){setNotice('這個盤點月份尚無已送出的抽盤紀錄。');return;}await downloadSpotWorkbook(result.checks,store.name,month);setNotice('Excel 已匯出，含抽盤明細與差異處理紀錄。');}catch(e){setError(spotError(e));}finally{working.current=false;setBusy(false);}}
 const showPlan=tab==='new'&&!!caps?.plan;
 const addingItems=!!draftId&&detail?.status==='OPEN';
 const planItems=(catalog?.items||[]).filter(i=>(!addingItems||!detail?.items.some(existing=>existing.entry_id===i.entry_id))&&(!zone||i.zone===zone)&&`${i.name} ${i.supplier||''} ${i.specification} ${i.zone}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
 const checks=(list?.checks||[]).filter(c=>tab==='history'?c.source_month.startsWith(month):c.status!=='CLOSED');
 const owns=detail?.assignee_id===userId&&detail.caps.operate;
 const blocked=busy||uncertain||loading;
 const updateQuantity=(id:string,value:string)=>{const next={...valuesRef.current,[id]:value};valuesRef.current=next;setValues(next);dirtyRef.current=true;setDirty(true);setError('');setNotice('尚未儲存');try{preserve();}catch(e){setError(recoveryError(e));}};
 const updateNote=(id:string,value:string)=>{const next={...notesRef.current,[id]:value};notesRef.current=next;setNotes(next);dirtyRef.current=true;setDirty(true);setError('');setNotice('尚未儲存');try{preserve();}catch(e){setError(recoveryError(e));}};
 const canRecord=detail?.status==='OPEN'?owns:detail?.status==='REVIEWING'&&detail.caps.close;
 const content=<section className={`spot-workspace ${mobileMode?"mobile-spot-workspace":""}`} aria-label="每月抽盤">
  {onBack&&<button className="shell-back" onClick={async()=>{if(await canLeave())onBack();}}>‹ 返回上一頁</button>}
  <nav className="spot-tabs" aria-label="抽盤分頁">{!mobileMode&&caps?.plan&&<button disabled={blocked} aria-current={tab==='new'?'page':undefined} onClick={()=>void changeTab('new')}>建立抽盤清單</button>}<button disabled={blocked} aria-current={tab==='pending'?'page':undefined} onClick={()=>void changeTab('pending')}>待抽盤</button><button disabled={blocked} aria-current={tab==='history'?'page':undefined} onClick={()=>void changeTab('history')}>抽盤紀錄</button></nav>
  <header className="spot-heading"><div><h1><ClipboardCheck size={24}/>{mobileMode?'抽盤':'每月抽盤'}</h1><p>{store.name}・從現有盤點表勾選抽盤品項</p></div><div className="spot-actions">{mobileMode&&caps?.plan&&<button className="shell-secondary spot-create-action" disabled={blocked} onClick={()=>void changeTab('new')}>＋ 建立</button>}<button className="shell-secondary spot-refresh-action" aria-label="重新讀取" title="重新讀取" disabled={blocked} onClick={()=>void refreshDetail()}><RefreshCw size={16}/><span>重新讀取</span></button>{!mobileMode&&caps?.export&&<button className="shell-secondary" disabled={blocked} onClick={()=>void exportExcel()}><Download size={16}/>匯出 Excel</button>}</div></header>
  <div className={`spot-toolbar ${mobileMode&&tab!=='history'&&tab!=='new'?'spot-mobile-hidden':''}`}><label>盤點月份<WorkMonthPicker label="盤點月份" min="2000-01" max="2099-12" value={month} disabled={blocked} onChange={async next=>{if(!await canLeave())return;detailSequence.current++;opening.current=false;detailRef.current=null;setDetail(null);setSourceId('');setSelected([]);setDraftId('');setSearch('');setZone('');setCatalog(null);setMonth(next);setLoading(true);}}/></label><small>匯出依原盤點月份，包含已送出且尚待確認的紀錄。</small></div>
  {error&&<p role="alert" className="spot-alert">{error}</p>}{notice&&<p role="status" className="spot-notice">{notice}</p>}
  {uncertain&&<div className="spot-alert"><p>尚未確認是否儲存成功，請先核對結果。重試會核對同一次操作，不會重複建立紀錄。</p><button className="shell-primary" disabled={busy} onClick={async()=>{await mutate('',{},true);void read();}}>確認儲存結果／重試</button></div>}
  {loading&&!list&&<p role="status">正在讀取抽盤資料…</p>}
  {showPlan?<>
   {addingItems&&<div className="spot-heading"><h2>新增抽盤品項</h2><button className="shell-secondary" disabled={blocked} onClick={()=>{planDirty.current=false;setDraftId('');setSelected([]);setSourceId('');setTab('pending');setError('');}}>取消新增</button></div>}
   <div className="spot-plan-fields"><label>盤點表<select value={sourceId||catalog?.source_id||''} disabled={blocked||!!draftId||!catalog?.sources.length} onChange={e=>{setSourceId(e.target.value);setSelected([]);setSearch('');setZone('');setLoading(true);planDirty.current=true;}}>{!catalog?.sources.length&&<option value="">尚無盤點表</option>}{catalog?.sources.map(s=><option key={s.id} value={s.id}>{s.status==='DRAFT'||s.status==='IN_PROGRESS'?'目前盤點表':s.status==='REVIEWING'?'待確認盤點表':'已完成盤點表'}・{displayTime(s.completed_at||s.started_at)}</option>)}</select></label></div>
   {!loading&&!catalog?.sources.length&&<p>這個月份尚無盤點表，請先建立門市盤點表。</p>}
   <div className="spot-plan-fields"><label>儲物區<select value={zone} onChange={e=>setZone(e.target.value)}><option value="">全部儲物區</option>{[...new Set(catalog?.items.map(i=>i.zone)||[])].map(z=><option key={z}>{z}</option>)}</select></label><label>搜尋品項<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="品名、規格、儲物區"/></label></div>
   <div className="spot-table-wrap"><table className="spot-table spot-plan-table"><thead><tr><th>選取</th><th>品項／供應商</th><th>規格</th><th>儲物區</th><th>單位</th></tr></thead><tbody>
   {!loading&&catalog?.source_id&&!planItems.length&&<tr><td colSpan={5} className="spot-empty-cell">{search||zone?'找不到符合的品項，請調整搜尋或儲物區。':addingItems?'盤點表所有可抽盤品項都已加入。':'盤點表目前沒有可抽盤的品項。'}</td></tr>}
   {planItems.map(item=><tr key={item.entry_id} className={selected.includes(item.entry_id)?'selected':''}><td><input type="checkbox" aria-label={`選取 ${item.name}`} checked={selected.includes(item.entry_id)} disabled={blocked} onChange={e=>{setSelected(current=>e.target.checked?[...current,item.entry_id]:current.filter(id=>id!==item.entry_id));planDirty.current=true;}}/></td><td><strong>{item.name}</strong><small>{item.supplier||'未設定供應商'}</small></td><td>{item.specification||'—'}</td><td>{item.zone}</td><td>{item.unit}</td></tr>)}
   </tbody></table></div>
   <footer className="spot-footer"><strong>已選 {selected.length} 項</strong><button className="shell-primary" disabled={blocked||!selected.length} onClick={()=>void savePlan(true)}>{addingItems?'加入抽盤清單':'建立抽盤清單'}</button></footer>
  </>:detail?<>
   <button className="shell-back" disabled={blocked} onClick={async()=>{if(await canLeave()){detailSequence.current++;opening.current=false;detailRef.current=null;setDetail(null);void read();}}}>‹ 返回抽查清單</button>
   <div className="spot-heading"><div><h2>{detail.source_month.slice(0,7)} 抽盤</h2><p>原盤點：{detail.source_completed_at?displayTime(detail.source_completed_at):'建立抽盤時尚未完成'}<br/>抽盤人員：{detail.assignee_name}</p></div><span className={`spot-badge ${detail.status==='CLOSED'?'done':''}`}>{spotStatus[detail.status]}</span></div>
   {detail.status==='DRAFT'&&detail.caps.plan&&<button className="shell-primary" disabled={blocked} onClick={()=>void editPlan()}>編輯及發布清單</button>}
   {detail.status==='OPEN'&&detail.caps.plan&&<button className="shell-secondary" disabled={blocked} onClick={()=>void addPlanItems()}>新增抽盤品項</button>}
   {detail.status==='OPEN'&&<p className="spot-notice">共 {detail.items.length} 項・已填 {detail.items.filter(i=>values[i.entry_id]?.trim()&&validSpotQuantity(values[i.entry_id])).length} 項。{owns?(mobileMode?'輸入後自動儲存，有差異請填原因。':'輸入現場數量，立即比對差異；詢問現場人員後填寫原因。停止輸入後自動暫存。'):'等待指定人員填寫及送出。'}</p>}
   {mobileMode&&detail.status==='OPEN'&&<progress className="spot-mobile-progress" aria-label="抽盤填寫進度" max={Math.max(1,detail.items.length)} value={detail.items.filter(i=>validSpotQuantity(values[i.entry_id]||'')).length}/>}
   {detail.submitted_at&&<p>抽查送出：{displayTime(detail.submitted_at)}・{detail.submitted_name}<br/><small>數量不同先確認期間使用、進貨或調撥；抽盤不直接調整庫存。</small></p>}
   {mobileMode&&<div className="spot-mobile-search"><input type="search" aria-label="搜尋抽盤品項" placeholder="搜尋品項、廠商" value={search} onChange={e=>setSearch(e.target.value)}/><select aria-label="抽盤儲物區" value={zone} onChange={e=>setZone(e.target.value)}><option value="">全部儲物區</option>{[...new Set(detail.items.map(i=>i.zone))].map(z=><option key={z}>{z}</option>)}</select></div>}
   <div className="spot-table-wrap"><table className="spot-table spot-detail-table"><thead><tr><th>品項／供應商</th><th>儲物區</th><th>單位</th><th>原盤點</th><th>抽盤數量</th><th>差異</th><th>差異原因／備註</th><th>狀態</th></tr></thead><tbody>{detail.items.filter(item=>!mobileMode||(!zone||item.zone===zone)&&`${item.name} ${item.supplier||''} ${item.specification} ${item.zone}`.toLocaleLowerCase().includes(search.toLocaleLowerCase())).map(item=>{
    const quantity=detail.status==='OPEN'?(validSpotQuantity(values[item.entry_id]||'')?Number(values[item.entry_id]):null):item.quantity;
    const difference=spotDifference({original_quantity:item.original_quantity,quantity});
    const editable=canRecord&&(detail.status==='OPEN'||['PENDING','REVIEWED'].includes(item.review_status));
    return <tr key={item.entry_id} className={difference!=null&&difference!==0?'spot-row-difference':''}>
      <td><strong>{item.name}</strong><small>{item.supplier||'未設定供應商'}{item.specification?`・${item.specification}`:''}</small></td>
      <td>{item.zone}</td><td>{item.unit}</td>
      <td>{item.original_quantity==null?<span className="spot-muted">未填</span>:`${number(item.original_quantity)}`}</td>
      <td>{detail.status==='OPEN'&&owns?<input className="spot-inline-qty" aria-label={`${item.zone} ${item.name} 實際數量`} type="text" inputMode="decimal" value={values[item.entry_id]??''} disabled={blocked} onChange={e=>updateQuantity(item.entry_id,e.target.value)} placeholder="輸入數量"/>:<strong>{number(quantity)}</strong>}</td>
      <td className={difference!=null&&difference!==0?'spot-difference':''}><strong>{difference==null?'—':mobileMode&&difference===0?'數量一致':`${difference>0?'+':''}${number(difference)}${mobileMode?' '+item.unit:''}`}</strong></td>
      <td>{editable&&(difference!==0||!!notes[item.entry_id])?<input className="spot-inline-note" aria-label={`${item.name} 差異原因`} value={notes[item.entry_id]??item.note??''} maxLength={1000} disabled={blocked} placeholder={difference!=null&&difference!==0?'差異原因（必填）':'備註'} onChange={e=>updateNote(item.entry_id,e.target.value)}/>:item.note?<span>{item.note}</span>:<span className="spot-muted">—</span>}{item.reviewed_at&&<small>先前複核 {number(item.recheck_quantity)} {item.unit}・{item.reviewed_name}</small>}{item.confirmed_at&&<small>最後確認 {number(item.final_quantity)} {item.unit}・{item.confirmed_name}</small>}</td>
      <td><span className={`spot-badge ${['SAME','CLOSED'].includes(item.review_status)?'done':''}`}>{spotItemStatus[item.review_status]}</span></td>
    </tr>;
   })}</tbody></table></div>
   {canRecord&&<footer className="spot-footer"><span role="status">{busy?'儲存中…':uncertain?'儲存結果待確認':dirty?'尚未儲存':mobileMode?'已儲存・後勤同步更新':'已暫存'}</span><button className="shell-secondary" disabled={blocked||!dirty} onClick={()=>void saveQuantities()}>儲存</button><button className="shell-primary" disabled={blocked||detail.items.some(i=>detail.status==='OPEN'&&!validSpotQuantity(values[i.entry_id]||''))} onClick={()=>void submit()}>{mobileMode?'完成本次抽盤':'完成抽盤'}</button></footer>}
   <details className="spot-history"><summary>處理紀錄</summary>{detail.events.map(e=><p key={e.id}><strong>{spotActionLabel(e)}</strong>・{e.actor_name}<br/><small>{displayTime(e.at)}</small></p>)}</details>
  </>:<div className="spot-list">{tab==='pending'&&<p className="shell-note">包含其他月份尚未完成的抽盤及差異。</p>}<div className="spot-table-wrap"><table className="spot-table spot-list-table"><thead><tr><th>盤點月份</th><th>狀態</th><th>品項數</th><th>抽盤人員</th><th>建立時間</th><th>待處理</th><th>操作</th></tr></thead><tbody>{checks.map(c=><tr key={c.id}><td><strong>{c.source_month.slice(0,7)}</strong></td><td><span className={`spot-badge ${c.status==='CLOSED'?'done':''}`}>{spotStatus[c.status]}</span></td><td>{c.total} 項</td><td>{c.assignee_name}</td><td>{displayTime(c.created_at)}</td><td>{c.status==='REVIEWING'?`${c.pending_review+c.pending_close} 項`:'—'}</td><td><button className="spot-row-action" disabled={blocked||loading} onClick={()=>void open(c.id)}>{c.status==='CLOSED'?'查看':'進入抽盤'}</button></td></tr>)}{list&&!checks.length&&<tr><td colSpan={7} className="spot-empty-cell">目前沒有{tab==='pending'?'待處理抽盤':'這個月份的抽盤紀錄'}。</td></tr>}</tbody></table></div></div>}
 </section>;
 return showPlan&&draftId?<WorkspaceEditDialog title="編輯抽盤清單" busy={blocked} onClose={()=>void changeTab('pending')} wide>{content}</WorkspaceEditDialog>:content;
}
