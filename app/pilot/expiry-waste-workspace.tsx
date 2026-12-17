"use client";
import {measureUnit} from '@/lib/measure-unit';
import {WorkDayPicker,WorkMonthPicker} from './work-date-picker';
import WorkspaceEditDialog from './workspace-edit-dialog';
import FieldProductForm from "./field-product-form";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  CalendarClock,
  TriangleAlert,
  Search,
  CircleHelp,
  Trash2,
  ClipboardList,
  Check,
  Eye,
} from "lucide-react";
import { supabase } from "@/lib/supabase-browser";
import type { Json } from "@/lib/database.types";
import {
  attentionReasons,
  cadences,
  expiryCategory,
  expiryError,
  monthRange,
  taipeiDate,
  units,
  wasteReasons,
  wasteSummary,
  type ExpiryItem,
  type WasteRecord,
  type ExpiryWorkspaceData,
  type RiskLocation,
} from "@/lib/expiry-waste";
import { ExpiryFoodList, WasteHistoryRows, WasteDetail } from "./expiry-waste-cards";
import AdminWasteList from "./admin-waste-list";
import {useDesktopAdmin} from "./use-desktop-admin";
import { displayTime } from "./inventory-catalog";
import {operationProduct} from "@/lib/operation-integrity";
import {workspaceStorage} from "@/lib/workspace-storage";
import {operationDeadline} from "@/lib/operation-deadline";
import {recoveryJournal,recoveryKey,recoveryError,definitiveOperationFailure} from "@/lib/operation-recovery";
import "./field-operation-date.css";
import {validWasteRecovery,confirmedWasteReceipt,type WasteRecovery,type WasteDraft,type WastePending,type WasteReceipt} from "@/lib/waste-recovery";

export type ExpiryWastePage =
  | "expiry"
  | "urgent"
  | "upcoming"
  | "special"
  | "reminder"
  | "risks"
  | "risk-detail"
  | "risk-settings"
  | "risk-form"
  | "risk-result"
  | "risk-issue"
  | "risk-expired"
  | "used"
  | "waste"
  | "waste-new"
  | "discard"
  | "complete"
  | "waste-detail"
  | "history"
  | "erp";
type WasteState='LIVE'|'TEST'|'REMOVED';
type WasteWithState=WasteRecord & {record_state?:WasteState;can_remove_pending_waste?:boolean};
const stateOfWaste=(row:WasteWithState)=>row.record_state??'LIVE';
const changed = "pantryflow-expiry-waste-changed";
function useWorkspace(storeId: string, from: string, until: string) {
  const [data, setData] = useState<ExpiryWorkspaceData | null>(null),
    [error, setError] = useState("");
  const sequence = useRef(0);
  const pending = useRef<AbortController | null>(null);
  const refresh = useCallback(
    async (force = false) => {
      if (pending.current && !force) return;
      pending.current?.abort();
      const controller = new AbortController();
      pending.current = controller;
      const current = ++sequence.current;
      const timer = setTimeout(() => controller.abort(), 20000);
      try {
        const { data: value, error: failure } = await supabase
          .rpc("get_pilot_expiry_waste", {
            p_store_id: storeId,
            p_from: from,
            p_until: until,
          })
          .abortSignal(controller.signal);
        if (current !== sequence.current) return;
        if (failure) throw failure;
        setData(value as unknown as ExpiryWorkspaceData);
        setError("");
        return value as unknown as ExpiryWorkspaceData;
      } catch {
        if (current === sequence.current)
          setError("資料暫時無法讀取，請重試。");
      } finally {
        clearTimeout(timer);
        if (pending.current === controller) pending.current = null;
      }
    },
    [storeId, from, until],
  );
  useEffect(() => {
    const refreshVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    // RPC results update state after the network response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
    const timer = setInterval(()=>{if(document.hasFocus?.()!==false&&!pending.current)refreshVisible();}, 20000);
    window.addEventListener("focus", refreshVisible);
    window.addEventListener(changed, refreshVisible);
    document.addEventListener("visibilitychange", refreshVisible);
    // This is a request generation counter, not a DOM ref.
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps
      sequence.current++;
      pending.current?.abort();
      pending.current = null;
      clearInterval(timer);
      window.removeEventListener("focus", refreshVisible);
      window.removeEventListener(changed, refreshVisible);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [refresh]);
  return { data, error, refresh, setData };
}
function Intro({
  title,
  copy = "",
  badge = "",
}: {
  title: string;
  copy?: string;
  badge?: string;
}) {
  return (
    <div className="shell-page-intro">
      {badge && <span className="shell-kicker">{badge}</span>}
      <h1>{title}</h1>
      {copy && <p>{copy}</p>}
    </div>
  );
}
function Back({ label, onBack }: { label: string; onBack: () => void }) {
  return (
    <button className="shell-back" onClick={onBack}>
      ‹ <span>{label}</span>
    </button>
  );
}
function Empty({ children }: { children: ReactNode }) {
  return (
    <section className="shell-card expiry-empty-state">
      <span>
        <ClipboardList className="ui-icon" />
      </span>
      <div>
        <strong>{children}</strong>
      </div>
    </section>
  );
}

export default function ExpiryWasteWorkspace({
  storeId,
  userId,registerLeave,
  initialPage = "expiry",
  initialRecordId,initialMonth,
  onBack,
  returnLabel = "返回首頁",
}: {
  storeId: string;
  userId:string;registerLeave?:(guard:(()=>Promise<boolean>)|null)=>void;
  initialPage?: ExpiryWastePage;
  initialRecordId?:string;initialMonth?:string;
  onBack: () => void;
  returnLabel?: string;
}) {
  const desktop=useDesktopAdmin();
  const [addingProduct,setAddingProduct]=useState(false);
  const [page, setPage] = useState<ExpiryWastePage>(initialPage),
    [filter, setFilter] = useState<"today" | "month" | "choose">(initialMonth?"choose":"today"),
    [month, setMonth] = useState(initialMonth||taipeiDate().slice(0, 7)),
    [showAmount, setShowAmount] = useState(false);
  const today = taipeiDate(),
    range =
      filter === "today"
        ? [today, today]
        : monthRange(filter === "month" ? today.slice(0, 7) : month);
  const { data, error, refresh, setData } = useWorkspace(storeId, range[0], range[1]);
  const [item, setItem] = useState<ExpiryItem | null>(null),
    [risk, setRisk] = useState<RiskLocation | null>(null),
    [issueType, setIssueType] = useState<"LABEL" | "OTHER">("LABEL");
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [result, setResult] = useState<WasteReceipt | null>(null);
  const [formOpenedAt, setFormOpenedAt] = useState(0);
  const [name, setName] = useState(""),
    [unit, setUnit] = useState(""),
    [date, setDate] = useState(""),
    [riskExpiryDate,setRiskExpiryDate]=useState(""),
    [attention, setAttention] = useState(attentionReasons[0]);
  const[attentionOther,setAttentionOther]=useState("");
  const [erpRows, setErpRows] = useState<ExpiryWorkspaceData["erp_pending"]>(
      [],
    ),
    [erpDay, setErpDay] = useState("");
  const [completionOrigin, setCompletionOrigin] = useState<
    "expiry" | "waste" | "risk" | "erp"
  >("expiry");
  const erpSnapshot = useRef(false);
  // Capture the opened server snapshot once so new waste cannot be accidentally acknowledged.
  useEffect(() => {
    if (page === "erp" && data && !erpSnapshot.current) {
      erpSnapshot.current = true;
      const day = data.erp_pending[0]?.work_date || data.today;
      setErpDay(day);
      setErpRows(data.erp_pending.filter((w) => w.work_date === day));
    }
  }, [page, data]);
  const lock = useRef(false),
    request = useRef<WastePending | null>(null);
  const [selectedWasteDetail,setWasteDetail]=useState<WasteRecord|null>(null);
  const [wasteReviewDraft,setWasteReviewDraft]=useState({quantity:"",unit_price:""});
  const [wasteBackfillOpen,setWasteBackfillOpen]=useState(false);
  const [wasteBackfill,setWasteBackfill]=useState({occurred_at:"",product_id:"",quantity:"",unit:"",reason:wasteReasons[0],unit_price:"",original_actor_name:"",backfill_reason:"門市漏登",note:""});
  const [wasteRecordView,setWasteRecordView]=useState<'LIVE'|'TEST'|'REMOVED'>('LIVE');
  const [wasteFlagBusy,setWasteFlagBusy]=useState<string|null>(null);
  const wasteStates=new Map(data?.waste.map(w=>[w.id,stateOfWaste(w)]));
  const wasteState=(id:string)=>wasteStates.get(id)??'LIVE';
  const canDeleteWaste=(w:WasteWithState)=>!desktop&&w.can_remove_pending_waste===true&&w.review_status==='PENDING'&&wasteState(w.id)==='LIVE';
  const changeWasteState=async(id:string,state:WasteState,pending?:WasteRecord)=>{
    if(lock.current||wasteFlagBusy||busy||uncertain)return;
    let reason:string|null=null;
    if(pending){
      if(!canDeleteWaste(pending)||id!==pending.id)return;
      const w=pending;
      if(!window.confirm(['確定刪除此筆廢棄？',w.store_name+' ・ '+w.work_date,w.name+' '+w.quantity+' '+w.unit+' ・ '+w.reason,w.actor_name+' ・ '+displayTime(w.created_at),'此筆將移出清單與統計，後勤可從「已移出」恢復。'].join('\n')))return;
      reason='原紀錄誤登或重複登記';
    }else if(state==='REMOVED'){
      reason=window.prompt("請輸入移出原因，例如：重複建立、登記錯誤");if(!reason?.trim())return;
    }
    lock.current=true;setWasteFlagBusy(id);setMessage("");
    try{
      const{error:failure}=await supabase.rpc("set_baihuayuan_record_state",{p_store_id:storeId,p_entity_type:"WASTE",p_entity_id:id,p_state:pending?'REMOVE_PENDING_WASTE':state,p_reason:reason});
      if(failure)throw failure;
      setData(prev=>prev?{...prev,waste:prev.waste.map(w=>w.id===id?{...w,record_state:state}:w)}:prev);
      if(pending&&page==='waste-detail'){
        setWasteDetail(null);
        if(initialRecordId)onBack();else setPage('history');
      }
      window.dispatchEvent(new Event(changed));
    }catch(failure){
      setMessage((failure as {message?:string})?.message?.includes('WASTE_NOT_REMOVABLE')?'此筆已確認或帳號無權刪除，請重新核對。':expiryError(failure));
      void refresh(true);
    }finally{lock.current=false;setWasteFlagBusy(null);}
  };
  const deleteWasteButton=(w:WasteRecord,detail=false)=>canDeleteWaste(w)?(
    <button type="button" className={detail?'shell-secondary full':'text-button danger-text'}
      style={detail?{width:'100%',marginTop:12,minHeight:46,color:'#a32f26',background:'#fff9f7',border:'1px solid #e7bdb6'}:{minWidth:54,minHeight:44,color:'#a32f26'}}
      disabled={!!wasteFlagBusy||busy||uncertain} aria-label={detail?'刪除此筆廢棄':'刪除 '+w.name+' '+w.quantity+w.unit}
      onClick={()=>void changeWasteState(w.id,'REMOVED',w)}>{wasteFlagBusy===w.id?'刪除中…':detail?'刪除此筆廢棄':'刪除'}</button>
  ):null;
  const wasteDetail=data?.waste.find(w=>w.id===(selectedWasteDetail?.id??initialRecordId))??selectedWasteDetail;
  const [historyBack, setHistoryBack] = useState<ExpiryWastePage>("waste");
  function go(next: ExpiryWastePage) {
    if(request.current||lock.current){setMessage("上次送出結果尚待確認，請先核對儲存結果。");return;}
    if (next === "history")
      setHistoryBack(
        ["urgent", "discard", "used"].includes(page) ? "urgent" : "waste",
      );
    setMessage("");
    setPage(next);
    document.querySelector(".shell-content")?.scrollTo({ top: 0 });
  }
  function openForm(next: ExpiryWastePage, selected?: ExpiryItem, workDate?: string) {
    if(request.current||lock.current){setMessage("請先確認上次送出結果。");return;}
    try{journal.current?.write(null);draftRef.current=null;setRestoredFields(workDate?{work_date:workDate}:{});}catch(e){setMessage(recoveryError(e));return;}
    // This function only runs from the new-record button.
    // eslint-disable-next-line react-hooks/purity
    setFormOpenedAt(Date.now());
    setName("");
    setUnit(selected?.unit || "");
    setDate("");
    setAttention(attentionReasons[0]);
    setItem(selected || null);
    go(next);
  }
  const [riskWaste,setRiskWaste]=useState(false);
  const journal=useRef<ReturnType<typeof recoveryJournal<WasteRecovery>>|null>(null),draftRef=useRef<WasteDraft|null>(null);
  const [uncertain,setUncertain]=useState(false),[storageProblem,setStorageProblem]=useState(false),[restoredFields,setRestoredFields]=useState<Record<string,string>>({});
  const registerRef=useRef(registerLeave);useEffect(()=>{registerRef.current=registerLeave;},[registerLeave]);
  useEffect(()=>{
    let live=true;queueMicrotask(()=>{if(!live)return;
    try{
      const saved=recoveryJournal(workspaceStorage(userId),recoveryKey(userId,storeId,'waste'),validWasteRecovery);journal.current=saved;
      const recovery=saved.value;
      if(recovery?.draft){const d=recovery.draft;draftRef.current=d;setRestoredFields(d.fields);setName(d.fields.name||'');setUnit(d.fields.unit||'');setItem(d.item);setRisk(d.risk);setRiskWaste(d.riskWaste);setFormOpenedAt(d.openedAt);setPage(d.page);setMessage('已恢復尚未完成的廢棄草稿，尚未新增正式紀錄。');}
      if(recovery?.pending){request.current=recovery.pending;setUncertain(true);setMessage('已恢復上次待確認的操作，請按「確認上次送出／重試」。');}
      if(recovery?.completed&&!initialRecordId&&!['history','waste-detail'].includes(initialPage)){setResult(recovery.completed.receipt);setCompletionOrigin(recovery.completed.origin);setPage('complete');}
    }catch(e){setStorageProblem(true);setMessage(recoveryError(e));}
    });return()=>{live=false;};
  },[userId,storeId,initialRecordId,initialPage]);
  const canLeave=useCallback(async()=>{
    if(request.current||lock.current)return false;
    return !storageProblem||window.confirm('此裝置未能保留草稿，離開可能失去尚未送出的輸入，確定離開？');
  },[storageProblem]);
  useEffect(()=>{
    registerRef.current?.(canLeave);
    const warn=(e:BeforeUnloadEvent)=>{if(request.current||lock.current||storageProblem){e.preventDefault();e.returnValue='';}};
    window.addEventListener('beforeunload',warn);
    return()=>{registerRef.current?.(null);window.removeEventListener('beforeunload',warn);};
  },[canLeave,storageProblem]);
  function rememberWasteForm(event:FormEvent<HTMLFormElement>){
    persistWasteForm(event.currentTarget, (event.target as HTMLInputElement).name);
  }
  const wasteFormRef=useRef<HTMLFormElement>(null);
  function persistWasteForm(form: HTMLFormElement, changedField?: string, changedDate?: string) {
    if(page!=='waste-new'&&page!=='discard'||request.current)return;
    const fields=Object.fromEntries([...new FormData(form)].map(([key,value])=>[key,String(value)]));
    if(changedDate!==undefined)fields.work_date=changedDate;
    if(changedField==='name'){
      const matches=data?.products.filter(p=>p.name===fields.name)||[];
      fields.unit=matches.length===1?matches[0].base_unit||'':'';
    }
    if (page === "waste-new") setRestoredFields(previous => ({...previous, work_date: fields.work_date}));
    const draft:WasteDraft={page,fields,item,risk,riskWaste,openedAt:formOpenedAt};
    // Form change handler; only the ref pointer changes, never a React state object.
    // eslint-disable-next-line react-hooks/immutability
    draftRef.current=draft;
    try{if(!journal.current)throw Error('RECOVERY_UNAVAILABLE');journal.current.write({draft,pending:null,completed:null});setStorageProblem(false);setMessage('草稿已保留於此裝置，尚未送出。');}
    catch(e){setStorageProblem(true);setMessage(recoveryError(e));}
  }
  async function save(
    action: string,
    payload: Json,
    done: (saved: WasteReceipt) => void,
  ) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    const operation:WastePending=request.current||{id:crypto.randomUUID(),action,payload,origin:page==='erp'?'erp':page.startsWith('risk')?'risk':page==='waste-new'?'waste':'expiry'};
    request.current=operation;
    try {
      if(!journal.current)throw Error('RECOVERY_UNAVAILABLE');
      journal.current.write({draft:draftRef.current,pending:operation,completed:null});
      const {data:saved,error:failure}=await operationDeadline(signal=>supabase.rpc("save_pilot_expiry_waste",{
        p_store_id:storeId,p_request_id:operation.id,p_action:operation.action,p_data:operation.payload,
      }).abortSignal(signal));
      if(failure)throw failure;
      if(!confirmedWasteReceipt(saved)||!(saved.type===operation.action||saved.already_completed&&['WASTE','USED'].includes(saved.type)))throw Error('UNCONFIRMED_WASTE');
      const expectedDate = operation.payload && typeof operation.payload === "object" && !Array.isArray(operation.payload)
        ? operation.payload.work_date : undefined;
      if (operation.action === "WASTE" && operation.origin === "waste" && expectedDate && saved.work_date !== expectedDate)
        throw Error('UNCONFIRMED_WASTE');
      journal.current.write({draft:null,pending:null,completed:{receipt:saved,origin:operation.origin}});
      // A server receipt has been durably recorded; release this event-handler draft.
      // eslint-disable-next-line react-hooks/immutability
      request.current=null;draftRef.current=null;setUncertain(false);setStorageProblem(false);setRestoredFields({});
      setResult(saved);lock.current=false;
      done(saved);
      window.dispatchEvent(new Event(changed));void refresh(true);
    } catch (failure) {
      if(definitiveOperationFailure(failure)){
        request.current=null;setUncertain(false);
        try{journal.current?.write({draft:draftRef.current,pending:null,completed:null});}catch{setStorageProblem(true);}
      }else setUncertain(true);
      setMessage(failure instanceof Error&&failure.message.startsWith('RECOVERY_')?recoveryError(failure):expiryError(failure));
    } finally {lock.current=false;setBusy(false);}
  }
  async function retrySavedOperation(){
    const operation=request.current;if(!operation)return;
    await save(operation.action,operation.payload,()=>{setCompletionOrigin(operation.origin);go(operation.action==='REMINDER'?'expiry':operation.action==='RISK_SAVE'?'risk-settings':'complete');});
  }
  async function saveWasteBackfill(){
    if(lock.current)return;
    const qty=Number(wasteBackfill.quantity);
    const price=wasteBackfill.unit_price.trim()===""?null:Number(wasteBackfill.unit_price);
    if(!wasteBackfill.occurred_at||!wasteBackfill.product_id||!Number.isFinite(qty)||qty<=0||!wasteBackfill.unit.trim()||!wasteBackfill.reason||!wasteBackfill.backfill_reason.trim()||(price!==null&&(!Number.isFinite(price)||price<0))){
      setMessage("請完整填寫發生時間、品項、數量、單位、原因與補登原因。");return;
    }
    lock.current=true;setBusy(true);setMessage("");
    try{
      const{error:failure}=await supabase.rpc("create_baihuayuan_waste_backfill",{
        p_store_id:storeId,p_product_id:wasteBackfill.product_id,p_quantity:qty,p_unit:wasteBackfill.unit,
        p_reason:wasteBackfill.reason,p_unit_price:price,p_occurred_at:new Date(wasteBackfill.occurred_at).toISOString(),
        p_original_actor_name:wasteBackfill.original_actor_name,p_backfill_reason:wasteBackfill.backfill_reason,p_note:wasteBackfill.note||null
      });
      if(failure)throw failure;
      setWasteBackfill({occurred_at:"",product_id:"",quantity:"",unit:"",reason:wasteReasons[0],unit_price:"",original_actor_name:"",backfill_reason:"門市漏登",note:""});
      setWasteBackfillOpen(false);
      await refresh(true);
      window.dispatchEvent(new Event(changed));
    }catch(failure){setMessage(expiryError(failure));}
    finally{lock.current=false;setBusy(false);}
  }
    async function confirmWaste(row:WasteRecord){
    if(lock.current)return;
    const qty=Number(wasteReviewDraft.quantity||row.quantity);
    const price=Number(wasteReviewDraft.unit_price);
    if(!Number.isFinite(qty)||qty<=0){setMessage("請確認廢棄數量。");return;}
    if(wasteReviewDraft.unit_price!==""&&(!Number.isFinite(price)||price<0)){setMessage("請確認廢棄單價。");return;}
    lock.current=true;setBusy(true);setMessage("");
    try{
      const{data:saved,error:failure}=await supabase.rpc("confirm_baihuayuan_waste",{
        p_store_id:storeId,p_waste_id:row.id,p_quantity:qty,p_unit_price:wasteReviewDraft.unit_price===""?null:price
      });
      if(failure)throw failure;
      setResult(saved as unknown as {id:string;type:string;already_completed?:boolean});
      await refresh(true);
      window.dispatchEvent(new Event(changed));
      setCompletionOrigin("waste");go("complete");
    }catch(failure){setMessage(expiryError(failure));}
    finally{lock.current=false;setBusy(false);}
  }
  const formValues = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    return new FormData(event.currentTarget);
  };
  const text = (form: FormData, key: string) =>
    String(form.get(key) || "").trim();
  const back = (label: string, target: ExpiryWastePage) => (
    // The callback reads the operation lock only when the back button is clicked.
    // eslint-disable-next-line react-hooks/refs
    <Back label={label} onBack={() => go(target)} />
  );
  const rootBack = () => <Back label={returnLabel} onBack={()=>void canLeave().then(ok=>{if(ok)onBack();})} />;
  const status = (
    <>
      {error && (
        <p role="alert">
          {error}{" "}
          <button className="text-button" onClick={() => void refresh()}>
            重試
          </button>
        </p>
      )}
      {message && <p role="alert">{message}</p>}
      {uncertain&&<section className="shell-card" role="status"><p>上次送出結果待確認，請先核對，避免重複登記。</p><button type="button" className="shell-primary" disabled={busy} onClick={()=>void retrySavedOperation()}>{busy?'確認中…':'確認上次送出／重試'}</button></section>}
    </>
  );
  if (!data)
    return (
      <>
        {rootBack()}
        {status}
        {!error && <p role="status">正在讀取資料…</p>}
      </>
    );
  const { permissions } = data;
  const field = permissions.field;
  const pendingWasteReviews=data.waste.filter(w=>w.review_status==="PENDING"&&wasteState(w.id)==='LIVE');
  const urgent = data.items.filter((i) => i.category === "urgent");
  const risks = data.risks.filter((r) => r.is_active && r.due);
  const selectedLive = item?.id
    ? data.items.find((i) => i.id === item.id)
    : item;
  const selectedMissing = item?.id && !selectedLive;
  const completion = data.waste.find((r) => r.id === result?.id);
  const used = data.used.find((r) => r.id === result?.id);
  const unitOptions = [
    ...new Set([
      ...(item?.unit ? [item.unit] : []),
      ...data.products.flatMap((p) => (p.base_unit ? [p.base_unit] : [])),
      ...units,
    ].map(measureUnit)),
  ];
  const unitInput = (label: string) => (
    <select
      name="unit"
      aria-label={label}
      required
      value={measureUnit(unit)}
      onChange={(e) => setUnit(e.target.value)}
    >
      <option value="">選擇單位</option>
      {unitOptions.map((u) => (
        <option key={u}>{u}</option>
      ))}
    </select>
  );
  const zoneInput = (label: string, defaultValue = "") => (
    <select
      name="zone_id"
      aria-label={label}
      required
      defaultValue={defaultValue}
    >
      <option value="">選擇儲放區</option>
      {data.zones.map((z) => (
        <option key={z.id} value={z.id}>
          {z.name}
        </option>
      ))}
    </select>
  );
  const confirmResult = (origin: "expiry" | "waste" | "risk" | "erp") => () => {
    setCompletionOrigin(origin);
    go("complete");
  };
  let content: ReactNode;
  if (page === "expiry")
    content = (
      <>
        {rootBack()}
        <Intro
          title="效期提醒"
          copy="現場效期表負責完整記錄，百花猿只提醒容易被遺漏的事情。"
        />
        <section className="shell-section">
          <div className="shell-section-head">
            <h2>今天需要看</h2>
            <span>只顯示重點</span>
          </div>
          <div className="expiry-entry-grid">
            {(
              [
                [
                  "urgent",
                  "立即處理",
                  urgent.length,
                  "已到期或今天到期",
                  "danger",
                  TriangleAlert,
                ],
                [
                  "upcoming",
                  "預告",
                  data.items.filter((i) => i.category === "upcoming").length,
                  "即將到期，提前留意",
                  "warning",
                  CalendarClock,
                ],
                [
                  "risks",
                  "風險區",
                  risks.length,
                  "容易遺漏的儲物死角",
                  "risk",
                  Search,
                ],
                [
                  "special",
                  "特別注意",
                  data.items.filter((i) => i.category === "special").length,
                  "使用週期長的邊緣食材",
                  "special",
                  CircleHelp,
                ],
              ] as const
            ).map(([route, title, count, copy, tone, Icon]) => (
              <button
                className={`expiry-entry-card ${tone}`}
                key={route}
                onClick={() => go(route)}
              >
                <span className="expiry-entry-icon">
                  <Icon className="ui-icon" />
                </span>
                <span className="expiry-entry-copy">
                  <strong>{title}</strong>
                  <small>{copy}</small>
                </span>
                <b>
                  {count} {route === "risks" ? "處" : "項"}
                </b>
                <i aria-hidden="true">›</i>
              </button>
            ))}
          </div>
        </section>
        {field && (
          <button
            className="expiry-suggest-link"
            onClick={() => openForm("reminder")}
          >
            ＋ 新增現場提醒 <b>›</b>
          </button>
        )}
        <p className="shell-note">
          員工、店長與主管共用同一份待處理清單。完成廢棄或確認已用完後，品項會移出效期頁，完成資料保留在作業紀錄／廢棄紀錄。
        </p>
      </>
    );
  else if (page === "urgent" || page === "upcoming" || page === "special") {
    const rows = data.items.filter((i) => i.category === page && (!initialRecordId || i.id===initialRecordId));
    content = (
      <>
        {initialRecordId?rootBack():back("返回效期提醒", "expiry")}
        <Intro
          title={
            page === "urgent"
              ? "立即處理"
              : page === "upcoming"
                ? "預告"
                : "特別注意"
          }
          badge={`${rows.length} 項`}
          copy={
            page === "urgent"
              ? "只顯示尚未完成的品項；完成資料保存於作業紀錄。"
              : page === "upcoming"
                ? "即將到期，提前留意。"
                : "使用週期長、容易被遺忘的食材。"
          }
        />
        {rows.length ? (
          <ExpiryFoodList
            items={rows}
            today={data.today}
            canOperate={field}
            onDiscard={(i) => openForm("discard", i)}
            onUsed={(i) => openForm("used", i)}
          />
        ) : (
          <>
            <Empty>
              {page === "urgent"
                ? "目前沒有需要立即處理的效期品項"
                : page === "upcoming"
                  ? "目前沒有預告品項"
                  : "目前沒有特別注意品項"}
            </Empty>
            {page === "urgent" && (
              <button
                className="shell-secondary full"
                onClick={() => go("history")}
              >
                查看廢棄紀錄
              </button>
            )}
          </>
        )}
      </>
    );
  } else if (page === "reminder")
    content = (
      <>
        {back("返回效期提醒", "expiry")}
        <Intro
          title="新增現場提醒"
          copy="巡視現場時，補記自製、分裝、開封或容易遺忘的少數食材。"
          badge="現場巡視"
        />
        {field && (
          <form
            onSubmit={(e) => {
              const f = formValues(e);
              void save(
                "REMINDER",
                {
                  name: text(f, "name"),
                  expires_on: text(f, "date"),
                  zone_id: text(f, "zone_id"),
                  attention_reason: attention==="其他"?`其他：${attentionOther.trim()}`:attention,
                },
                () => go("expiry"),
              );
            }}
          >
            <fieldset disabled={busy||uncertain}>
              <section className="shell-card expiry-suggest-form">
                <label>
                  <span>品項名稱</span>
                  <input
                    name="name"
                    aria-label="品項名稱"
                    required
                    maxLength={200}
                  />
                </label>
                <label>
                  <span>到期日</span>
                  <WorkDayPicker name="date" label="到期日" required value={date} onChange={setDate}/>
                </label>
                <label>
                  <span>目前儲放區</span>
                  {zoneInput("目前儲放區")}
                  <small>請確認現場實際儲放位置。</small>
                </label>
                <label>
                  <span>為什麼需要注意</span>
                  <select
                    aria-label="注意原因"
                    value={attention}
                    onChange={(e) => setAttention(e.target.value)}
                  >
                    {attentionReasons.map((a) => (
                      <option key={a}>{a}</option>
                    ))}
                  </select>
                </label>
                {attention==="其他"&&<label><span>其他注意原因</span><input required maxLength={160} value={attentionOther} onChange={e=>setAttentionOther(e.target.value)}/></label>}
              </section>
              <section className="shell-card expiry-no-action">
                <strong>資料來源：現場巡視</strong>
                <span>
                  補充現場發現的提醒。
                </span>
              </section>
              {date && (
                <section className="shell-card expiry-no-action">
                  <strong>
                    系統判定：
                    {(
                      {
                        urgent: "立即處理",
                        upcoming: "預告",
                        special: "特別注意",
                      } as Record<string, string>
                    )[expiryCategory(date, attention, data.today) || ""] ||
                      "尚未進入提前提醒"}
                  </strong>
                  <span>依日期與注意原因提醒，進入提前 3 日時顯示於預告。</span>
                </section>
              )}
              <button className="shell-primary full">
                {busy ? "儲存中…" : "新增提醒"}
              </button>
            </fieldset>
          </form>
        )}
      </>
    );
  else if (page === "risks")
    content = (
      <>
        {back("返回效期提醒", "expiry")}
        <Intro
          title="風險區"
          copy="容易遺漏的儲物死角。"
          badge={`${risks.length} 處`}
        />
        <div className="expiry-risk-list">
          {risks.map((r) => (
            <button
              key={r.id}
              className="shell-card expiry-risk-card expiry-risk-link"
              onClick={() => {
                setRisk(r);
                go("risk-detail");
              }}
            >
              <span>
                <Search className="ui-icon" />
              </span>
              <div>
                <strong>{r.name}</strong>
                <small>
                  {r.zone_name}｜{r.detail}
                </small>
                <em>{cadences[r.cadence]}提醒</em>
              </div>
              <b>›</b>
            </button>
          ))}
        </div>
        {!risks.length && <Empty>目前沒有需要提醒的風險位置</Empty>}
        {(permissions.manage || !field) && (
          <button
            className="shell-secondary full"
            onClick={() => go("risk-settings")}
          >
            {permissions.manage ? "設定本店風險區" : "查看門市風險區設定"}
          </button>
        )}
      </>
    );
  else if (page === "risk-detail" && risk)
    content = (
      <>
        {back("返回風險區", "risks")}
        <Intro
          title={risk.name}
          copy={`${risk.zone_name}｜${risk.detail}`}
          badge={`${cadences[risk.cadence]}提醒`}
        />
        <section className="shell-card expiry-risk-focus">
          <span>
            <Eye className="ui-icon" />
          </span>
          <div>
            <strong>本位置的查看重點</strong>
            <p>
              查看{risk.detail}
              ，留意到期品、日期標示與保存狀況。現場正常時直接返回即可。
            </p>
          </div>
        </section>
        {field && (
          <section className="shell-section">
            <div className="shell-section-head">
              <h2>只有發現問題時才回報</h2>
            </div>
            <div className="shell-button-stack">
              <button
                className="shell-primary"
                onClick={() => {setRiskWaste(true);openForm("waste-new");}}
              >
                登記廢棄
              </button>
              <button
                className="shell-secondary"
                onClick={() => {
                  if(request.current||lock.current){setMessage("請先確認上次送出結果。");return;}
                  setIssueType("OTHER");
                  go("risk-issue");
                }}
              >
                其他狀況
              </button>
            </div>
          </section>
        )}
      </>
    );
  else if (page === "risk-settings")
    content = (
      <>
        {back("返回風險區", "risks")}
        <Intro
          title="本店風險區設定"
          copy="依本店格局設定容易遺漏的位置；不需要加入食材。"
        />
        {permissions.manage && (
          <button
            className="shell-primary full"
            onClick={() => {
              setRisk(null);
              if(request.current||lock.current){setMessage("請先確認上次送出結果。");return;}
              go("risk-form");
            }}
          >
            ＋ 新增風險位置
          </button>
        )}
        <div className="expiry-risk-list">
          {data.risks.map((r) => (
            <article className="shell-card expiry-risk-card" key={r.id}>
              <span>
                <Search className="ui-icon" />
              </span>
              <div>
                <strong>
                  {r.name}
                  {!r.is_active ? "（已停用）" : ""}
                </strong>
                <small>
                  {r.zone_name}｜{r.detail}・{cadences[r.cadence]}提醒
                </small>
              </div>
              {permissions.manage ? (
                <button
                  onClick={() => {
                    setRisk(r);
                    if(request.current||lock.current){setMessage("請先確認上次送出結果。");return;}
                    go("risk-form");
                  }}
                >
                  編輯
                </button>
              ) : (
                <b>唯讀</b>
              )}
            </article>
          ))}
        </div>
        {!data.risks.length && <Empty>尚未設定風險位置</Empty>}
      </>
    );
  else if (page === "risk-form" && permissions.manage)
    content = (
      <WorkspaceEditDialog title={risk?"編輯風險位置":"新增風險位置"} busy={busy||uncertain} onClose={()=>go("risk-settings")}>
        {status}
        <form
          onSubmit={(e) => {
            const native = e.nativeEvent as SubmitEvent;
            const f = formValues(e);
            void save(
              "RISK_SAVE",
              {
                id: risk?.id || null,
                updated_at: risk?.updated_at || null,
                name: text(f, "name"),
                detail: text(f, "detail"),
                zone_id: text(f, "zone_id"),
                cadence: text(f, "cadence"),
                is_active:
                  (native.submitter as HTMLButtonElement)?.value !== "pause",
              },
              () => go("risk-result"),
            );
          }}
        >
          <fieldset disabled={busy||uncertain}>
            <section className="shell-card expiry-suggest-form expiry-risk-form">
              <label>
                <span>所屬儲物區</span>
                {zoneInput("所屬儲物區", risk?.zone_id)}
              </label>
              <label>
                <span>死角位置名稱</span>
                <input
                  name="name"
                  aria-label="死角位置名稱"
                  required
                  maxLength={200}
                  defaultValue={risk?.name}
                  placeholder="例如：工作台抽屜"
                />
              </label>
              <label>
                <span>補充位置</span>
                <input
                  name="detail"
                  aria-label="補充位置"
                  required
                  maxLength={500}
                  defaultValue={risk?.detail}
                  placeholder="例如：抽屜最內側"
                />
              </label>
              <label>
                <span>提醒頻率</span>
                <select
                  name="cadence"
                  aria-label="提醒頻率"
                  defaultValue={risk?.cadence || "DAILY"}
                >
                  {Object.entries(cadences).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
            </section>
            <div className="shell-button-stack">
              <button className="shell-primary" value="save">
                {busy
                  ? "儲存中…"
                  : risk && !risk.is_active
                    ? "重新啟用此風險位置"
                    : "儲存風險位置"}
              </button>
              {risk?.is_active && (
                <button className="shell-ghost" value="pause">
                  停用此風險位置
                </button>
              )}
              <button
                className="shell-secondary"
                type="button"
                onClick={() => go("risk-settings")}
              >
                取消
              </button>
            </div>
          </fieldset>
        </form>
      </WorkspaceEditDialog>
    );
  else if (page === "risk-result")
    content = (
      <>
        {back("返回風險區設定", "risk-settings")}
        <section className="completion-state">
          <span>
            <Check className="ui-icon" />
          </span>
          <h1>{result?.active ? "風險位置已儲存" : "風險位置已停用"}</h1>
        </section>
        <section className="shell-card completion-card">
          <strong>
            {result?.active ? "已套用本店風險區提醒" : "員工不再收到此位置提醒"}
          </strong>
          <p>
            {result?.active
              ? "員工會依設定頻率看到這個位置。"
              : "歷史異常紀錄仍會保留，需要時可重新啟用。"}
          </p>
        </section>
        <button
          className="shell-primary full"
          onClick={() => go("risk-settings")}
        >
          返回風險區設定
        </button>
      </>
    );
  else if (page === "risk-issue" && risk && field)
    content = (
      <>
        {back("返回風險位置", "risk-detail")}
        <Intro
          title={issueType === "LABEL" ? "日期／標示異常" : "回報其他問題"}
          copy={`${risk.name}・${risk.zone_name}｜${risk.detail}`}
        />
        <form
          onSubmit={(e) => {
            const f = formValues(e);
            void save(
              "RISK_ISSUE",
              { risk_id: risk.id, type: issueType, note: text(f, "note") },
              confirmResult("risk"),
            );
          }}
        >
          <fieldset disabled={busy||uncertain}>
            <section className="shell-card expiry-suggest-form">
              <label>
                <span>現場狀況</span>
                <textarea
                  name="note"
                  aria-label="現場狀況"
                  required
                  maxLength={2000}
                />
              </label>
            </section>
            <button className="shell-primary full">
              {busy ? "儲存中…" : "回報異常"}
            </button>
          </fieldset>
        </form>
      </>
    );
  else if (page === "risk-expired" && risk && field)
    content = (
      <>
        {back("返回風險位置", "risk-detail")}
        <Intro
          title="發現到期品"
          copy={`${risk.name}・${risk.zone_name}｜${risk.detail}`}
        />
        <form
          onSubmit={(e) => {
            const f = formValues(e);
            const action = (e.nativeEvent as SubmitEvent)
              .submitter as HTMLButtonElement;
            const expiry = text(f, "date");
            if (expiry > data.today) {
              setMessage("請確認現場到期日；此入口處理已到期品。");
              return;
            }
            setItem({
              id: "",
              name: text(f, "name"),
              expires_on: expiry,
              zone_id: text(f, "zone_id"),
              zone_name:
                data.zones.find((z) => z.id === text(f, "zone_id"))?.name || "",
              attention_reason: "保存期限短",
              source: "FIELD",
              unit: null,
              category: "urgent",
              created_at: "",
            });
            setUnit("");
            if(request.current||lock.current){setMessage("請先確認上次送出結果。");return;}
            go(action.value === "used" ? "used" : "discard");
          }}
        >
          <section className="shell-card expiry-suggest-form">
            <label>
              <span>品項名稱</span>
              <input
                name="name"
                aria-label="品項名稱"
                required
                maxLength={200}
              />
            </label>
            <label>
              <span>到期日</span>
              <WorkDayPicker name="date" label="到期日" required max={data.today}
                value={riskExpiryDate} onChange={setRiskExpiryDate}/>
            </label>
            <label>
              <span>目前儲放區</span>
              {zoneInput("目前儲放區", risk.zone_id)}
            </label>
          </section>
          <div className="shell-button-stack">
            <button className="shell-primary" value="discard">
              登記廢棄
            </button>
            <button className="shell-secondary" value="used">
              已使用完
            </button>
          </div>
        </form>
      </>
    );
  else if ((page === "used" || page === "discard") && item) {
    const overdue = item.expires_on < data.today;
    const base = item.id
      ? { expiry_id: item.id }
      : {
          new_expiry: {
            name: item.name,
            expires_on: item.expires_on,
            zone_id: item.zone_id,
            risk_id: risk?.id,
          },
        };
    content = (
      <>
        {back(
          item.id ? "返回立即處理" : "返回到期品",
          item.id ? "urgent" : "risk-expired",
        )}
        <Intro
          title={
            page === "used"
              ? "確認已使用完"
              : overdue
                ? "登記廢棄並回報延誤"
                : "登記廢棄"
          }
          copy={
            page === "used"
              ? "確認現場已無此批次，再移除效期提醒。"
              : overdue
                ? "請填寫延誤原因，完成廢棄紀錄。"
                : "正常處理今日到期品，只需確認廢棄數量與單位。"
          }
          badge={item.name}
        />
        {selectedMissing ? (
          <>
            <Empty>此品項已處理完成</Empty>
            <button
              className="shell-secondary full"
              onClick={() => go("history")}
            >
              查看廢棄紀錄
            </button>
          </>
        ) : page === "used" ? (
          <>
            <section className="shell-card result-list">
              <div>
                <span>品項</span>
                <strong>{item.name}</strong>
              </div>
              <div>
                <span>效期批次</span>
                <strong>{item.expires_on}</strong>
              </div>
              <div>
                <span>儲放區</span>
                <strong>{item.zone_name}</strong>
              </div>
            </section>
            <section className="shell-card expiry-no-action">
              <strong>只結束這個批次與區域的追蹤</strong>
              <span>
                商品與歷史效期紀錄仍會保留；其他批次或其他區域不受影響。
              </span>
            </section>
            {field && (
              <button
                className="shell-primary full"
                disabled={busy||uncertain}
                onClick={() => void save("USED", base, confirmResult("expiry"))}
              >
                {busy ? "儲存中…" : "確認使用完並移除"}
              </button>
            )}
          </>
        ) : (
          field && (
            <form
              onChange={rememberWasteForm}
              onSubmit={(e) => {
                const f = formValues(e);
                void save(
                  "WASTE",
                  {
                    ...base,
                    quantity: text(f, "quantity"),
                    unit,
                    delay_reason: text(f, "delay_reason"),
                  },
                  confirmResult("expiry"),
                );
              }}
            >
              <fieldset disabled={busy||uncertain}>
                {overdue && (
                  <section className="shell-card quantity-reason-card">
                    <header>
                      <span>
                        <strong>{item.name}</strong>
                        <small>
                          {item.zone_name}・到期日 {item.expires_on}
                        </small>
                      </span>
                      <b>已逾期</b>
                    </header>
                    <label className="quantity-reason-note">
                      <span>為什麼未在到期前處理？（必填）</span>
                      <textarea
                        name="delay_reason"
                        defaultValue={restoredFields.delay_reason||""}
                        aria-label="為什麼未在到期前處理？"
                        required
                        rows={3}
                        maxLength={2000}
                      />
                    </label>
                  </section>
                )}
                <section className="shell-card expiry-discard-form">
                  <div>
                    <span>儲放區</span>
                    <strong>{item.zone_name}</strong>
                  </div>
                  <div>
                    <span>標籤到期日</span>
                    <strong>{item.expires_on}</strong>
                  </div>
                  <div>
                    <span>廢棄原因</span>
                    <strong>效期到期</strong>
                  </div>
                  <label>
                    <span>廢棄數量</span>
                    <div className="expiry-discard-quantity">
                      <input
                        name="quantity"
                        defaultValue={restoredFields.quantity||""}
                        type="number"
                        aria-label="廢棄數量"
                        required
                        min="0.001"
                        step="0.001"
                      />
                      {unitInput("廢棄單位")}
                    </div>
                  </label>
                </section>
                <button className="shell-primary full">
                  {busy
                    ? "儲存中…"
                    : overdue
                      ? "回報延誤並記錄廢棄"
                      : "確認並記錄廢棄"}
                </button>
              </fieldset>
            </form>
          )
        )}
      </>
    );
  } else if (page === "waste")
    content = (
      <>
        {rootBack()}
        <div className="workspace-heading admin-waste-heading"><Intro title="廢棄" badge={data.store_name} copy="現場只記實際廢棄；金額由食材價格表帶入，必要時再由行政調整。" />{permissions.review&&<button type="button" className="shell-secondary" onClick={()=>setWasteBackfillOpen(v=>!v)}>{wasteBackfillOpen?"收起補登":"＋ 行政補登"}</button>}</div>
        {permissions.review&&wasteBackfillOpen&&<section className="shell-card admin-backfill-form"><div className="shell-section-head"><div><h2>行政補登廢棄</h2><small>僅補登已實際發生但門市漏記的廢棄。</small></div></div><div className="admin-backfill-grid">
          <label><span>實際發生時間</span><input type="datetime-local" value={wasteBackfill.occurred_at} onChange={e=>setWasteBackfill({...wasteBackfill,occurred_at:e.target.value})}/></label>
          <label><span>品項</span><select value={wasteBackfill.product_id} onChange={e=>{const p=data.products.find(p=>p.id===e.target.value);setWasteBackfill({...wasteBackfill,product_id:e.target.value,unit:p?.base_unit||wasteBackfill.unit});}}><option value="">選擇品項</option>{data.products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label><span>數量</span><input type="number" min="0.001" step="0.001" value={wasteBackfill.quantity} onChange={e=>setWasteBackfill({...wasteBackfill,quantity:e.target.value})}/></label>
          <label><span>單位</span><select value={measureUnit(wasteBackfill.unit)} onChange={e=>setWasteBackfill({...wasteBackfill,unit:e.target.value})}><option value="">選擇單位</option>{unitOptions.map(u=><option key={u}>{u}</option>)}</select></label>
          <label><span>廢棄原因</span><select value={wasteBackfill.reason} onChange={e=>setWasteBackfill({...wasteBackfill,reason:e.target.value})}>{wasteReasons.map(r=><option key={r}>{r}</option>)}</select></label>
          <label><span>成本單價（選填；留空帶入食材價格表）</span><input type="number" min="0" step="any" value={wasteBackfill.unit_price} onChange={e=>setWasteBackfill({...wasteBackfill,unit_price:e.target.value})}/></label>
          <label><span>原現場經手人（選填）</span><input value={wasteBackfill.original_actor_name} onChange={e=>setWasteBackfill({...wasteBackfill,original_actor_name:e.target.value})}/></label>
          <label><span>補登原因</span><select value={wasteBackfill.backfill_reason} onChange={e=>setWasteBackfill({...wasteBackfill,backfill_reason:e.target.value})}><option>門市漏登</option><option>紙本補登</option><option>主管回報</option><option>其他</option></select></label>
          <label className="admin-backfill-wide"><span>備註（選填）</span><input value={wasteBackfill.note} onChange={e=>setWasteBackfill({...wasteBackfill,note:e.target.value})}/></label>
        </div><div className="admin-backfill-actions"><button type="button" className="shell-secondary" onClick={()=>setWasteBackfillOpen(false)}>取消</button><button type="button" className="shell-primary" disabled={busy||uncertain} onClick={()=>void saveWasteBackfill()}>{busy?"儲存中…":"完成補登"}</button></div></section>}
        {permissions.review&&pendingWasteReviews.length>0&&<section className="shell-section"><div className="shell-section-head"><h2>待行政確認</h2><span>{pendingWasteReviews.length} 筆</span></div><div className="shell-card shell-list">{pendingWasteReviews.map(w=><button type="button" className="shell-list-row" key={w.id} onClick={()=>{setWasteDetail(w);setWasteReviewDraft({quantity:String(w.quantity),unit_price:w.suggested_price===null||w.suggested_price===undefined?"":String(w.suggested_price)});go("waste-detail");}}><span><strong>{w.name} {w.quantity} {measureUnit(w.unit)}</strong><small>{w.reason}・{w.actor_name}・待確認</small></span><b>›</b></button>)}</div></section>}
        <div className="transfer-entry-grid">
          {field && (
            <button
              className="transfer-status-card"
              onClick={() => {
                openForm("waste-new");
                setRiskWaste(false);
                setFilter("today");
              }}
            >
              <span>
                <Trash2 className="ui-icon" />
              </span>
              <span>
                <strong>新增廢棄</strong>
                <small>現場只記品項、數量與原因</small>
              </span>
              <b>新增 ›</b>
            </button>
          )}
          <button
            className="transfer-status-card"
            onClick={() => go("history")}
          >
            <span>
              <ClipboardList className="ui-icon" />
            </span>
            <span>
              <strong>廢棄紀錄</strong>
              <small>查看現場紀錄與行政確認</small>
            </span>
            <b>紀錄 ›</b>
          </button>
        </div>
      </>
    );
  else if (page === "waste-new" && field) {
    const term = name.trim().normalize("NFKC").toLocaleLowerCase();
    const showAddProduct = !!term && !data.products.some(p => p.name.normalize("NFKC").toLocaleLowerCase().includes(term));
    const workDate = restoredFields.work_date ?? today;
    const duplicate = data.waste.find(
      (w) =>
        stateOfWaste(w)==='LIVE' && w.name === name && w.work_date === workDate && Math.abs(formOpenedAt - Date.parse(w.created_at)) < 30 * 60000,
    );
    content = (
      <>
        {back(riskWaste?"返回風險位置":"返回廢棄", riskWaste?"risk-detail":"waste")}
        <Intro title="新增廢棄" badge={data.store_name} copy={riskWaste&&risk?`${risk.name}・${risk.zone_name}`:undefined} />
        <form
          key={formOpenedAt}
          ref={wasteFormRef}
          onChange={rememberWasteForm}
          onSubmit={(e) => {
            const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
            const f = formValues(e);
            const workDate = text(f, "work_date");
            const matchedProduct = operationProduct(data.products,name,unit);
            void save(
              "WASTE",
              {
                name,
                work_date: workDate,
                quantity: text(f, "quantity"),
                unit,
                reason: text(f, "reason"),
                note: text(f, "note"),
                product_id: matchedProduct?.id || null,
                ...(riskWaste&&risk?{risk_id:risk.id}:{}),
              },
              saved => {
                if (submitter?.value === "next" && !riskWaste) {
                  openForm("waste-new", undefined, workDate);
                  setMessage(`已儲存 ${workDate} 的廢棄紀錄。`);
                } else {
                  confirmResult("waste")();
                  if (saved.work_date && saved.work_date !== today) {
                    setMonth(saved.work_date.slice(0, 7));
                    setFilter("choose");
                  }
                }
              },
            );
          }}
        >
          <fieldset disabled={busy||uncertain}>
            <section className="shell-card transfer-form">
              <div className="field-operation-date">
                <label htmlFor="waste-work-date">廢棄日期</label>
                <WorkDayPicker id="waste-work-date" name="work_date" label="廢棄日期" required value={workDate} max={today}
                  disabled={busy||uncertain} onChange={date=>{
                    const form=wasteFormRef.current;
                    if(form)persistWasteForm(form,'work_date',date);
                  }}/>
              </div>
              <label>
                <span>品項</span>
                <input
                  name="name"
                  aria-label="品項"
                  list="waste-item-options"
                  placeholder="搜尋或輸入廢棄品項"
                  required
                  maxLength={200}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    const p = data.products.filter(
                      (p) => p.name === e.target.value,
                    );
                    if (p.length === 1 && p[0].base_unit)
                      setUnit(p[0].base_unit);
                    else setUnit("");
                  }}
                />
                <datalist id="waste-item-options">
                  {data.products.map((p) => (
                    <option key={p.id} value={p.name} />
                  ))}
                </datalist>
              </label>
              {showAddProduct && <div className="field-operation-no-results">
                <small>沒有符合的品項</small>
                <button type="button" onClick={() => setAddingProduct(true)}>＋ 新增「{name.trim()}」</button>
              </div>}
              <label>
                <span>數量</span>
                <div className="transfer-quantity">
                  <input
                    name="quantity"
                        defaultValue={restoredFields.quantity||""}
                    type="number"
                    aria-label="數量"
                    required
                    min="0.001"
                    step="0.001"
                  />
                  {unitInput("單位")}
                </div>
              </label>
              <label>
                <span>廢棄原因</span>
                <select name="reason" aria-label="廢棄原因" defaultValue={restoredFields.reason||wasteReasons[0]}>
                  {wasteReasons.map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </label>
              <label>
                <span>補充說明（選填）</span>
                <textarea rows={2} style={{minHeight: "3rem", height: "3rem"}}
                  name="note"
                  defaultValue={restoredFields.note||""}
                  aria-label="補充說明（選填）"
                  maxLength={2000}
                />
              </label>
            </section>

            {duplicate && (
              <p className="shell-note">
                {name} {displayTime(duplicate.created_at)} 已登記{" "}
                {duplicate.quantity} {measureUnit(duplicate.unit)}，仍要新增嗎？
              </p>
            )}
            <div className="field-operation-actions">

              <button type="submit" value="save" className="shell-primary full">
                {busy ? "保存中…" : "保存"}
              </button>
            </div>
          </fieldset>
        </form>
      </>
    );
  } else if (page === "history") {
    const visibleWaste=data.waste.filter(w=>wasteState(w.id)===wasteRecordView);
    const summary = wasteSummary(visibleWaste);
    const label =
      filter === "today" ? "今天" : filter === "month" ? "本月" : month;
    content = (
      <>
        {initialPage === "history"
          ? rootBack()
          : back(
              historyBack === "urgent" ? "返回立即處理" : "返回廢棄",
              historyBack,
            )}
        <div className="workspace-heading admin-waste-heading"><Intro title="廢棄紀錄" badge={desktop?label:undefined} />{permissions.review&&!desktop&&<button type="button" className="shell-secondary" onClick={()=>setWasteBackfillOpen(v=>!v)}>{wasteBackfillOpen?"收起補登":"＋ 行政補登"}</button>}</div>
        {permissions.review&&wasteBackfillOpen&&<section className="shell-card admin-backfill-form"><div className="shell-section-head"><div><h2>行政補登廢棄</h2><small>補登已實際發生、但門市當時未在系統登記的廢棄。</small></div></div><div className="admin-backfill-grid">
          <label><span>實際發生時間</span><input type="datetime-local" value={wasteBackfill.occurred_at} onChange={e=>setWasteBackfill({...wasteBackfill,occurred_at:e.target.value})}/></label>
          <label><span>品項</span><select value={wasteBackfill.product_id} onChange={e=>{const p=data.products.find(p=>p.id===e.target.value);setWasteBackfill({...wasteBackfill,product_id:e.target.value,unit:p?.base_unit||wasteBackfill.unit});}}><option value="">選擇品項</option>{data.products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label><span>數量</span><input type="number" min="0.001" step="0.001" value={wasteBackfill.quantity} onChange={e=>setWasteBackfill({...wasteBackfill,quantity:e.target.value})}/></label>
          <label><span>單位</span><select value={measureUnit(wasteBackfill.unit)} onChange={e=>setWasteBackfill({...wasteBackfill,unit:e.target.value})}><option value="">選擇單位</option>{unitOptions.map(u=><option key={u}>{u}</option>)}</select></label>
          <label><span>廢棄原因</span><select value={wasteBackfill.reason} onChange={e=>setWasteBackfill({...wasteBackfill,reason:e.target.value})}>{wasteReasons.map(r=><option key={r}>{r}</option>)}</select></label>
          <label><span>成本單價（選填；留空帶入食材價格表）</span><input type="number" min="0" step="any" value={wasteBackfill.unit_price} onChange={e=>setWasteBackfill({...wasteBackfill,unit_price:e.target.value})}/></label>
          <label><span>原現場經手人（選填）</span><input value={wasteBackfill.original_actor_name} onChange={e=>setWasteBackfill({...wasteBackfill,original_actor_name:e.target.value})}/></label>
          <label><span>補登原因</span><select value={wasteBackfill.backfill_reason} onChange={e=>setWasteBackfill({...wasteBackfill,backfill_reason:e.target.value})}><option>門市漏登</option><option>紙本補登</option><option>主管回報</option><option>其他</option></select></label>
          <label className="admin-backfill-wide"><span>備註（選填）</span><input value={wasteBackfill.note} onChange={e=>setWasteBackfill({...wasteBackfill,note:e.target.value})}/></label>
        </div><div className="admin-backfill-actions"><button type="button" className="shell-secondary" onClick={()=>setWasteBackfillOpen(false)}>取消</button><button type="button" className="shell-primary" disabled={busy||uncertain} onClick={()=>void saveWasteBackfill()}>{busy?"儲存中…":"完成補登"}</button></div></section>}
        {desktop&&permissions.review?<AdminWasteList rows={visibleWaste} canAmount={data.can_view_amount===true&&permissions.audit} filter={filter} onFilter={setFilter} month={month} onMonth={setMonth} state={wasteRecordView} onState={setWasteRecordView} onOpen={row=>{setWasteDetail(row);go("waste-detail");}} onAdd={()=>setWasteBackfillOpen(v=>!v)} adding={wasteBackfillOpen}/>:<>
        <div className="waste-period-selector" role="group" aria-label="紀錄期間">
          {(["today", "month", "choose"] as const).map((v, i) => (
            <button
              key={v}
              aria-pressed={filter === v}
              className={filter === v ? "active" : ""}
              onClick={() => setFilter(v)}
            >
              {["今天", "本月", "選擇月份"][i]}
            </button>
          ))}
        </div>
        {filter === "choose" && (
          <WorkMonthPicker label="廢棄月份" value={month} onChange={setMonth}/>
        )}
        {data.can_view_amount === true && permissions.audit && (
          <button
            className="shell-secondary full"
            onClick={() => setShowAmount((v) => !v)}
          >
            {showAmount ? "隱藏金額" : "顯示金額"}
          </button>
        )}
        <section className="shell-card result-list">
          <div>
            <span>{label}筆數</span>
            <strong>{summary.count} 筆</strong>
          </div>
          <div>
            <span>主要原因</span>
            <strong>{summary.reason}</strong>
          </div>
          {showAmount && data.can_view_amount === true && permissions.audit && (
            <div>
              <span>
                已提供參考金額
                {summary.unpriced > 0 ? `（${summary.unpriced} 筆未提供）` : ""}
              </span>
              <strong>
                {summary.unpriced === summary.count
                  ? "未提供"
                  : `NT$${summary.amount.toLocaleString("zh-TW", { maximumFractionDigits: 2 })}`}
              </strong>
            </div>
          )}
        </section>
        {visibleWaste.length ? (
          <WasteHistoryRows
            rows={visibleWaste}
            renderAction={row=>deleteWasteButton(row)}
            onOpen={row=>{setWasteDetail(row);go("waste-detail");}}
          />
        ) : (
          <Empty>此期間沒有廢棄紀錄</Empty>
        )}
        </>}
        {!data.has_erp && (
          <p className="shell-note">
            參考金額依食材價格表計算；缺少價格時不補
            0。
          </p>
        )}
      </>
    );
  } else if(page==="waste-detail"&&(!wasteDetail||(!permissions.review&&wasteState(wasteDetail.id)!=='LIVE'))){
    content=<>{rootBack()}<Empty>此筆廢棄已移出或不存在。</Empty></>;
  } else if (page === "waste-detail" && wasteDetail) {
    content=<><Back label={initialRecordId?returnLabel:"返回廢棄紀錄"} onBack={()=>initialRecordId?onBack():go('history')}/><Intro title="廢棄明細" badge={wasteDetail.review_status==="PENDING"?"待行政確認":"已確認"}/>{data.can_view_amount===true&&permissions.audit&&wasteDetail.review_status!=="PENDING"&&<button className="shell-secondary full" onClick={()=>setShowAmount(v=>!v)}>{showAmount?'隱藏金額':'顯示金額'}</button>}<WasteDetail row={wasteDetail} audit={permissions.audit} showAmount={showAmount&&data.can_view_amount===true&&permissions.audit}/>
    {deleteWasteButton(wasteDetail,true)}
    {permissions.review&&!canDeleteWaste(wasteDetail)&&(desktop||wasteState(wasteDetail.id)!=='LIVE')&&<div className="record-detail-actions">{wasteState(wasteDetail.id)==='LIVE'?<><button type="button" className="text-button danger-text" disabled={wasteFlagBusy===wasteDetail.id} onClick={()=>void changeWasteState(wasteDetail.id,'REMOVED')}>移出正式資料</button></>:<button type="button" className="shell-secondary" disabled={wasteFlagBusy===wasteDetail.id} onClick={()=>void changeWasteState(wasteDetail.id,'LIVE')}>恢復為正式資料</button>}{wasteState(wasteDetail.id)==='TEST'&&<span className="record-flag test">測試</span>}{wasteState(wasteDetail.id)==='REMOVED'&&<span className="record-flag removed">已移出</span>}</div>}
        {wasteState(wasteDetail.id)==='LIVE'&&wasteDetail.review_status==="PENDING"&&permissions.review&&<form onSubmit={e=>{e.preventDefault();void confirmWaste(wasteDetail);}}><section className="shell-card transfer-form"><h2>行政確認廢棄</h2><p className="shell-note">系統由食材價格表帶入成本；只需核對數量，必要時覆寫成本。</p><label><span>確認數量</span><div className="transfer-quantity"><input type="number" min="0.001" step="0.001" value={wasteReviewDraft.quantity} onChange={e=>setWasteReviewDraft({...wasteReviewDraft,quantity:e.target.value})} required/><b>{wasteDetail.unit}</b></div></label><label><span>成本單價（食材價格表；必要時覆寫）</span><input type="number" min="0" step="any" value={wasteReviewDraft.unit_price} placeholder={wasteDetail.suggested_price===null||wasteDetail.suggested_price===undefined?"未提供":"建議 "+wasteDetail.suggested_price} onChange={e=>setWasteReviewDraft({...wasteReviewDraft,unit_price:e.target.value})}/></label><div className="shell-card" style={{padding:12,background:"var(--beape-canvas)"}}><span>廢棄金額</span><strong style={{display:"block",fontSize:22}}>{wasteReviewDraft.unit_price&&wasteReviewDraft.quantity?`NT${(Number(wasteReviewDraft.unit_price)*Number(wasteReviewDraft.quantity)).toLocaleString()}`:"未提供單價"}</strong></div><button className="shell-primary full" disabled={busy||uncertain}>{busy?"確認中…":"確認廢棄"}</button></section></form>}
    </>;
  } else if (page === "erp") {
    const rows = erpRows;
    const day = erpDay;
    content = (
      <>
        {rootBack()}
        <Intro
          title="登入 ERP 輸入今日廢棄"
          copy="依下列彙整一次輸入。"
          badge={`${rows.length} 筆`}
        />
        {!data.has_erp ? (
          <Empty>此門市未啟用公司流程</Empty>
        ) : (
          <>
            <section className="shell-card result-list">
              <div>
                <span>門市</span>
                <strong>{data.store_name}</strong>
              </div>
              <div>
                <span>廢棄日期</span>
                <strong>{day || data.today}</strong>
              </div>
              <div>
                <span>統一輸入時間</span>
                <strong>{data.erp_time}</strong>
              </div>
              <div>
                <span>目前狀態</span>
                <strong>{rows.length ? "等待輸入 ERP" : "已完成"}</strong>
              </div>
            </section>
            {[...new Set(data.erp_pending.map((w) => w.work_date))].length >
              1 && (
              <div className="filter-chips">
                {[...new Set(data.erp_pending.map((w) => w.work_date))].map(
                  (d) => (
                    <button
                      key={d}
                      onClick={() => {
                        setErpDay(d);
                        setErpRows(
                          data.erp_pending.filter((w) => w.work_date === d),
                        );
                        if(request.current||lock.current){setMessage("請先確認上次送出結果。");return;}
                      }}
                    >
                      {d}
                    </button>
                  ),
                )}
              </div>
            )}
            <div className="shell-card result-list">
              {rows.map((w) => (
                <div key={w.id}>
                  <span>
                    {w.name}
                    <small>
                      {w.reason}・{w.actor_name}・{displayTime(w.created_at)}
                    </small>
                  </span>
                  <strong>
                    {w.quantity} {measureUnit(w.unit)}
                  </strong>
                </div>
              ))}
            </div>
            {permissions.manage && rows.length > 0 && (
              <button
                className="shell-primary full"
                disabled={busy||uncertain}
                onClick={() => {
                  setErpRows(rows);
                  setErpDay(day);
                  void save(
                    "ERP_COMPLETE",
                    { work_date: day, waste_ids: rows.map((w) => w.id) },
                    confirmResult("erp"),
                  );
                }}
              >
                {busy ? "儲存中…" : "確認已完成 ERP 輸入"}
              </button>
            )}
            <p className="shell-note">
              百花猿保存應輸入明細、現場紀錄人、完成回報人與時間，供主管查核。
            </p>
          </>
        )}
      </>
    );
  } else if (page === "complete")
    content = (
      <>
        {rootBack()}
        <section className="completion-state">
          <span>
            <Check className="ui-icon" />
          </span>
          <h1>
            {result?.type === "USED"
              ? "已使用完，提醒已移除"
              : result?.type === "RISK_ISSUE"
                ? "異常已回報"
                : result?.type === "ERP_COMPLETE"
                  ? "已回報完成 ERP 輸入"
                  : result?.type === "WASTE_CONFIRM"
                    ? "廢棄已確認"
                    : "廢棄紀錄已完成"}
          </h1>
          {result?.work_date && <p>廢棄日期 {result.work_date}</p>}
          {result?.already_completed && (
            <p>此筆已由門市人員處理，沒有重複新增。</p>
          )}
          {(completion || used) && (
            <p>
              {(completion || used)!.actor_name}・
              {displayTime((completion || used)!.created_at)}
            </p>
          )}
        </section>
        {completion && (
          <section className="shell-card completion-card">
            <strong>{completion.review_status==="PENDING"?"現場廢棄已登記":"本次廢棄紀錄"}</strong>
            <p>
              品項：{completion.name}
              <br />
              數量：{completion.quantity} {measureUnit(completion.unit)}
              <br />
              原因：{completion.reason}
              {completion.zone_name && (
                <>
                  <br />
                  儲放區：{completion.zone_name}
                </>
              )}
              {permissions.audit && completion.delay_reason && (
                <>
                  <br />
                  未處理原因：{completion.delay_reason}
                </>
              )}
            </p>
            {completion.review_status==="PENDING"&&<p>狀態：待行政／後勤確認金額與庫存。</p>}
          </section>
        )}
        {used && (
          <section className="shell-card completion-card">
            <strong>{used.name}</strong>
            <p>
              {used.expires_on}・{used.zone_name}
            </p>
          </section>
        )}
        {completion && data.has_erp && (
          <section className="shell-card completion-card erp">
            <strong>已加入 {completion.work_date} ERP 廢棄彙整</strong>
            <p>{data.erp_time} 提醒負責人登入 ERP 輸入。</p>
          </section>
        )}
        {completionOrigin === "waste" && result?.work_date && !riskWaste &&
          <button type="button" className="shell-secondary full" onClick={() => openForm("waste-new", undefined, result.work_date)}>新增下一筆</button>}
        <button
          className="shell-primary full"
          onClick={() =>
            (initialRecordId || completionOrigin === "erp")
              ? onBack()
              : go(
                  completionOrigin === "waste"
                    ? "waste"
                    : completionOrigin === "risk"
                      ? "risks"
                      : "urgent",
                )
          }
        >
          {initialRecordId ? returnLabel : completionOrigin === "erp"
            ? "返回公司流程待辦"
            : completionOrigin === "waste"
              ? "返回廢棄"
              : completionOrigin === "risk"
                ? "返回風險區"
                : "返回立即處理"}
        </button>
      </>
    );
  else
    content = (
      <>
        {rootBack()}
        <Empty>目前身份無法執行此操作</Empty>
      </>
    );
  return (
    <div className="expiry-waste-flow" data-work-page={page}>
      {content}
      {addingProduct&&<FieldProductForm storeId={storeId} initialName={name} saveLabel="儲存並帶入廢棄" onClose={()=>setAddingProduct(false)} onSaved={async p=>{if(!await refresh(true))throw Error('WASTE_REFRESH_REQUIRED');setName(p.name);setUnit(p.unit);setAddingProduct(false);}}/>}
      {page!=="risk-form"&&status}
    </div>
  );
}

export function ExpiryWasteActivity({
  storeId,
  mode,
  onOpen,
}: {
  storeId: string;
  mode: "home" | "activity" | "tasks" | "notifications";
  onOpen: (page: ExpiryWastePage) => void;
}) {
  const today = taipeiDate(),
    [month, setMonth] = useState(today.slice(0, 7));
  const range = mode === "activity" ? monthRange(month) : [today, today];
  const { data, error, refresh } = useWorkspace(storeId, range[0], range[1]);
  if (error)
    return (
      <p role="alert">
        效期與廢棄{error}
        <button className="text-button" onClick={() => void refresh()}>
          重試
        </button>
      </p>
    );
  if (!data) return null;
  const urgent = data.items.filter((i) => i.category === "urgent");
  const erpDue = data.erp_pending.filter(
    (w) => w.work_date < data.today || data.erp_reminder_due,
  );
  const row = (title: string, copy: string, page: ExpiryWastePage) => (
    <button className="shell-list-row" onClick={() => onOpen(page)}>
      <span>
        <strong>{title}</strong>
        <small>{copy}</small>
      </span>
      <b>›</b>
    </button>
  );
  if (mode === "activity")
    return (
      <section className="shell-section">
        <div className="shell-section-head">
          <h2>效期與廢棄紀錄</h2>
        </div>
        <label>
          月份{" "}
          <WorkMonthPicker label="效期與廢棄紀錄月份" value={month} onChange={setMonth}/>
        </label>
        <div className="shell-card shell-list">
          {row("廢棄紀錄", `${data.waste.filter(w=>stateOfWaste(w)==='LIVE').length} 筆`, "history")}
        </div>
        <div className="shell-card timeline-list">
          {data.used.map((r) => (
            <article key={r.id}>
              <i />
              <div>
                <strong>{r.name}・已使用完</strong>
                <small>
                  {r.expires_on}・{r.zone_name}・{r.actor_name}・
                  {displayTime(r.created_at)}
                </small>
              </div>
            </article>
          ))}
          {data.issues.map((r) => (
            <article key={r.id}>
              <i />
              <div>
                <strong>
                  {r.type === "LABEL" ? "日期／標示異常" : "其他問題"}・
                  {r.snapshot.name}
                </strong>
                <small>
                  {r.snapshot.zone_name}｜{r.snapshot.detail}・{r.actor_name}・
                  {displayTime(r.created_at)}
                </small>
                <p>{r.note}</p>
              </div>
            </article>
          ))}
        </div>
      </section>
    );
  return (
    <>
      {urgent.length > 0 && (
        <section className="shell-section">
          <div className="shell-card shell-list">
            {row(
              "效期需要處理",
              `${urgent.length} 項已到期或今天到期`,
              "urgent",
            )}
          </div>
        </section>
      )}
      {mode !== "home" &&
        data.has_erp &&
        (mode === "tasks" ? data.erp_pending : erpDue).length > 0 && (
          <section className="shell-section">
            <div className="shell-section-head">
              <h2>公司流程待辦</h2>
            </div>
            <div className="shell-card shell-list">
              {row(
                "今日 ERP 廢棄彙整",
                `${data.erp_pending.length} 筆・${data.erp_time} 統一輸入`,
                "erp",
              )}
            </div>
          </section>
        )}
    </>
  );
}
