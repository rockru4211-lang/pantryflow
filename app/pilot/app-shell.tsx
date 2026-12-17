"use client";
import "./admin-workspace-layout.css";
import "./mobile-work-pages.css";
import "./brand-loading.css";
import "./workspace-standard.css";
import "./store-picker.css";

import { useEffect, useState, type ReactNode } from "react";
import {
  Bell,
  Settings,
  CalendarClock,
  Trash2,
  Truck,
  ClipboardList,
  ShoppingCart,
  Home,
  ListChecks,
  UserRound,
  Package,
  Tags,
  ChartNoAxesCombined,
  ArrowLeftRight,
  Warehouse,
  Users,
  Wrench,
  FileText,
  Store,
  ChevronDown,
} from "lucide-react";
import { supabase } from "@/lib/supabase-browser";
import { displayTime } from "./inventory-catalog";
import DaisyLogo from "./daisy-logo";
import {roleLabel} from '@/lib/app-workspace';

export type ShellRole = "STAFF" | "SUPERVISOR" | "LOGISTICS" | "OWNER";
export type ShellView = "code-management" | "margin-review" | "purchase-notes" | "equipment" | "contracts" | "administrative" | "finance-accounts" | "ingredient-prices" | "recipes" | "spot-check" | "home" | "inventory-monthly" | "count" | "manual" | "settings" | "activity" | "tasks" | "notifications" | "receiving-inbox" | "receiving" | "procurement" | "receiving-issue" | "expiry" | "waste" | "other" | "transfers" | "incidents" | "handover" | "bulletins" | "company-tasks" | "catalog" | "suppliers" | "members" | "permissions" | "business" | "reports" | "exports" | "costs" | "audit" | "preferences" | "shortages" | "stock";

const roleMeta: Record<ShellRole, { label: string; tone: string; homeTitle: string; homeCopy: string }> = {
  STAFF: { label: "員工", tone: "green", homeTitle: "歡迎回來", homeCopy: "先完成今天的工作" },
  SUPERVISOR: { label: "店長／主管", tone: "orange", homeTitle: "今日營運重點", homeCopy: "處理門市事項，確認營運順暢" },
  LOGISTICS: { label: "後勤／管理", tone: "blue", homeTitle: "營運總覽", homeCopy: "核對資料，掌握營運成果" },
  OWNER: { label: "Owner／管理者", tone: "purple", homeTitle: "營運總覽", homeCopy: "管理商家，掌握全局" },
};

function navIcon(name: string) {
  const props = { className: "ui-icon", strokeWidth: 2 };
  if (name === "activity") return <ClipboardList {...props} />;
  if (name === "tasks") return <ListChecks {...props} />;
  if (name === "notifications") return <Bell {...props} />;
  if (name === "settings") return <UserRound {...props} />;
  return <Home {...props} />;
}

function adminNavIcon(view: ShellView) {
  const props = { className: "ui-icon", strokeWidth: 1.9 };
  if (view === "receiving" || view === "receiving-inbox") return <Truck {...props} />;
  if (view === "procurement") return <ShoppingCart {...props} />;
  if (view === "catalog") return <Package {...props} />;
  if (view === "ingredient-prices") return <Tags {...props} />;
  if (view === "suppliers") return <Truck {...props} />;
  if (view === "stock" || view === "inventory-monthly") return <Warehouse {...props} />;
  if (view === "spot-check") return <ListChecks {...props} />;
  if (view === "transfers") return <ArrowLeftRight {...props} />;
  if (view === "waste") return <Trash2 {...props} />;
  if (view === "reports" || view === "costs") return <ChartNoAxesCombined {...props} />;
  if (view === "activity") return <ClipboardList {...props} />;
  if (view === "equipment") return <Wrench {...props} />;
  if (view === "contracts") return <FileText {...props} />;
  if (view === "business") return <Users {...props} />;
  if (view === "settings") return <UserRound {...props} />;
  return <Home {...props} />;
}

export function AuthShell({ children, compact=false }: { children: ReactNode; compact?: boolean }) {
  return (
    <main className={`formal-auth-stage${compact ? " compact-login-stage" : ""}`}>
      <div className="shell-preview-role role-green">
        <div className="phone-app auth-phone">{children}</div>
      </div>
    </main>
  );
}

export function BrandLoadingScreen() {
  return (
    <main className="beape-loading-screen" aria-labelledby="beape-loading-title">
      <section className="beape-loading-lockup">
        <DaisyLogo className="beape-loading-logo" />
        <h1 id="beape-loading-title">百花猿</h1>
        <p className="beape-loading-english">BeApe · Gras</p>
        <div className="beape-loading-status" role="status">
          <span className="beape-loading-track" aria-hidden="true"><span /></span>
          <p>正在載入…</p>
        </div>
      </section>
    </main>
  );
}

export function AuthBrand() {
  return (
    <div className="brand-lockup">
      <span className="brand-glyph"><DaisyLogo title="百花猿" /></span>
      <span><strong>百花猿</strong><small>BeApe・Gras</small></span>
    </div>
  );
}

export function AuthTopbar() {
  return (
    <header className="admin-login-topbar">
      <span className="topbar-daisy"><DaisyLogo title="百花猿" /></span>
      <strong>百花猿</strong>
    </header>
  );
}

export function FormalAppShell({
  role,
  businessType,
  storeName,
  functionLabel,
  stores,
  storeId,
  crossStoreEnabled=false,
  reportsEnabled=true,
  mobileWorkflow=false,
  canNavigate=()=>true,
  peopleManagementEnabled=false,
  accountControl,
  readOnly=false,
  switchingStore=false,
  onStoreChange,
  view,
  activeView=view,
  onNavigate,
  children,
}: {
  role: ShellRole;
  businessType: string;
  storeName: string;
  functionLabel?:string;
  stores: { id: string; name: string; access_mode?:'EDIT'|'VIEW' }[];
  storeId: string;
  crossStoreEnabled?: boolean;
  reportsEnabled?: boolean;
  mobileWorkflow?: boolean;
  canNavigate?:(view:ShellView)=>boolean;
  peopleManagementEnabled?: boolean;
  accountControl?: ReactNode;
  readOnly?: boolean;
  switchingStore?: boolean;
  onStoreChange: (storeId: string) => void;
  view: ShellView;
  activeView?: ShellView;
  onNavigate: (view: ShellView) => void;
  children: ReactNode;
}) {
  const meta = roleMeta[role];
  const desktopAdmin = !mobileWorkflow && !readOnly && role === "LOGISTICS" && businessType === "SINGLE_RESTAURANT";
  const adminLinks: { view: ShellView; label: string }[] = [
    { view: "home", label: "營運總覽" },
    { view: "receiving", label: "進貨" },
    { view: "inventory-monthly", label: "庫存" },
    ...(crossStoreEnabled ? [{ view: "transfers" as ShellView, label: "調撥" }] : []),
    { view: "waste", label: "廢棄" },
    { view: "suppliers", label: "供應商" },
    { view: "recipes", label: "食譜成本" },
    { view: "ingredient-prices", label: ["BeApe", "Gras"].includes(storeName) ? "百花猿食材價格表" : "食材價格表" },
    { view: "margin-review", label: "毛利檢討・待開發" },
    { view: "equipment", label: "設備維修" },
    { view: "purchase-notes", label: "待購事項" },
    { view: "contracts", label: "合約管理" },
    ...(peopleManagementEnabled ? [{ view: "business" as ShellView, label: "人員管理" }] : []),
  ];

  return (
    <main className={`formal-app-stage${desktopAdmin?" admin-wide-stage":""}`}>
      <div className={`shell-preview-role role-${meta.tone} ${desktopAdmin?"admin-web-shell":""}`}>
        <div className={`phone-app ${mobileWorkflow||["STAFF","SUPERVISOR"].includes(role)?"beape-field-shell":""} ${view==="home"?"beape-home-shell":""}`} data-shell-role={role} data-unified-mobile={mobileWorkflow?"true":undefined} data-mobile-work={["receiving","transfers","waste","suppliers","recipes"].includes(view) ? "true" : undefined}>
          <header className="shell-topbar">
            {stores.length>1?<label className="shell-store shell-store-picker"><Store className="store-picker-icon" size={16} strokeWidth={1.7} aria-hidden="true"/><select aria-label="目前門市" value={storeId} disabled={switchingStore} onChange={event=>onStoreChange(event.target.value)}>{stores.map(store=><option key={store.id} value={store.id}>{store.name}{store.access_mode==='VIEW'?'（僅查看）':''}</option>)}</select><ChevronDown className="store-picker-chevron" size={15} strokeWidth={1.8} aria-hidden="true"/></label>:<span className="shell-store">{storeName}</span>}
            <span className="shell-brand"><DaisyLogo title="百花猿" /><span className="beape-brand-copy"><b>百花猿</b>{(mobileWorkflow||["STAFF","SUPERVISOR"].includes(role))&&<small>BeApe</small>}</span></span>
            <div className={accountControl?"shell-desktop-account":"shell-top-actions"}>
              {accountControl ?? (!mobileWorkflow&&!["STAFF","SUPERVISOR"].includes(role)&&<button type="button" aria-label="設定" onClick={()=>onNavigate("settings")}><UserRound className="ui-icon" /></button>)}
            </div>
          </header>
          {!mobileWorkflow&&<div className="role-ribbon"><span>{functionLabel||roleLabel(role,businessType)}</span><small>{storeName}{readOnly?'・僅查看':''}</small></div>}
          {desktopAdmin && <aside className="admin-desktop-nav" aria-label="行政後勤導覽">
            <strong className="admin-desktop-nav-title">行政／後勤</strong>
            <nav>{adminLinks.filter(item=>canNavigate(item.view)).map(item => <button key={item.view} type="button" className={(view===item.view||(item.view==='receiving'&&view==='receiving-inbox')||(item.view==='inventory-monthly'&&view==='spot-check')||(item.view==='equipment'&&['incidents','administrative'].includes(view)))?"active":""} onClick={()=>onNavigate(item.view)}>{adminNavIcon(item.view)}<span>{item.label}</span></button>)}</nav>
            {!accountControl&&<button type="button" className={`admin-desktop-account ${view==="settings"?"active":""}`} onClick={()=>onNavigate("settings")}>{adminNavIcon("settings")}<span>設定</span></button>}
          </aside>}
          {mobileWorkflow&&view==="count"&&<div id="count-entry-controls" className="count-entry-controls-host"/>}
          <div className="shell-content" data-workspace-standard>{children}</div>
          <nav className={`shell-bottom-nav ${mobileWorkflow?"mobile-capsule-nav":""}`} aria-label="主要導覽">
            {(mobileWorkflow?[["home","首頁"],["settings","設定"]]:readOnly?[["home","門市資料"],["settings","設定"]]:role==='OWNER'
              ? [["home","首頁"],["tasks","待辦"],["notifications","通知"],["business","人員管理"]]
              : ["STAFF","SUPERVISOR"].includes(role)?[["home","首頁"],["activity","紀錄"],["notifications","通知"],["settings","設定"]]: [["home","首頁"],["tasks","待辦"],["notifications","通知"],["settings","設定"]]
            ).filter(([id])=>!accountControl||id!=="settings").map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={id===activeView || (id==="business"&&view==="business") ? "active" : ""}
                aria-current={id===activeView || (id==="business"&&view==="business") ? "page" : undefined}
                onClick={() => {
                  if (id === "activity" || id === "home" || id === "tasks" || id === "notifications" || id === "settings" || id === "business") onNavigate(id as ShellView);
                }}
              >
                {mobileWorkflow&&id==="settings"?<Settings className="ui-icon"/>:id==="business"?<Users className="ui-icon"/>:navIcon(id)}<span>{label}</span>
              </button>
            ))}
          </nav>
        </div>
      </div>
    </main>
  );
}

export function FormalHome({role,storeId,businessType,onImport,onCount,onManagement,onReceiving,onExpiry,onWaste,expirySummary,versionPanel}:{role:ShellRole;storeId:string;businessType:string;onImport:()=>void;onCount:(start?:boolean)=>void;onManagement:()=>void;onReceiving:()=>void;onExpiry:()=>void;onWaste:()=>void;expirySummary:ReactNode;versionPanel:ReactNode}) {
 const meta=roleMeta[role];const [state,setState]=useState<{status:string;items:number;completed:string|null;pending:number;zones:number;total:number}>({status:"loading",items:0,completed:null,pending:0,zones:0,total:0});
 useEffect(()=>{let active=true;async function refresh(){
  if(businessType==='CHAIN_RESTAURANT'&&['STAFF','SUPERVISOR'].includes(role)) await supabase.rpc('ensure_pilot_daily_count',{p_store_id:storeId});
  const [sessions,zones]=await Promise.all([supabase.from('inventory_count_sessions').select('id,status,completed_at,paper_required,paper_completed_at,paper_reviewed_at,snapshot').eq('store_id',storeId).order('started_at',{ascending:false}),supabase.from('count_zones').select('id,zone_products(product_id)').eq('store_id',storeId).eq('is_active',true)]);
  if(!active)return; const latest=sessions.data?.[0];const itemCount=zones.data?.reduce((n,z)=>n+z.zone_products.length,0)||0;const scope=(latest?.snapshot as {zones?:{zone_id:string}[]}|null)?.zones;const counting=latest&&['DRAFT','IN_PROGRESS'].includes(latest.status);
  setState({status:sessions.error||zones.error?'error':latest?.status||'empty',items:counting&&scope?scope.length:itemCount,completed:latest?.completed_at||null,pending:sessions.data?.filter(s=>s.status==='REVIEWING'||(s.paper_required&&!s.paper_reviewed_at)).length||0,zones:counting&&scope?new Set(scope.map(r=>r.zone_id)).size:zones.data?.filter(z=>z.zone_products.length).length||0,total:sessions.data?.filter(s=>['CLOSED','REVIEWING'].includes(s.status)).length||0});
 } void refresh();let last=Date.now();
 const wake=()=>{if(document.visibilityState==='visible'&&document.hasFocus?.()!==false&&Date.now()-last>=12000){last=Date.now();void refresh();}};
 const timer=setInterval(wake,30000);window.addEventListener('focus',wake);return()=>{active=false;clearInterval(timer);window.removeEventListener('focus',wake);};},[storeId,businessType,role]);
 const doing=['DRAFT','IN_PROGRESS'].includes(state.status);const done=['CLOSED','REVIEWING'].includes(state.status);const field=role==='STAFF'||role==='SUPERVISOR';
 return <><div className="role-home-title"><div><span>{new Date().toLocaleDateString('zh-TW')}</span><h1>{meta.homeTitle}</h1><p>{meta.homeCopy}</p></div></div>
 <section className="shell-section"><div className="shell-section-head"><h2>{role==='STAFF'?'今天先看':role==='SUPERVISOR'?'今日重點':'今日待核對'}</h2></div><div className="shell-card shell-list"><button className="shell-list-row" disabled={state.status==='loading'||state.status==='error'} onClick={()=>onCount(!doing&&!done&&role!=='STAFF'&&state.items>0)}><span><strong>{state.status==='loading'?'正在讀取盤點':state.status==='error'?'盤點資料暫時無法讀取':done?'盤點完成':doing?'本店盤點進行中':state.items?'尚未開始盤點':'尚無盤點品項'}</strong><small>{state.completed?displayTime(state.completed):`${state.zones} 個區域・${state.items} 項`}</small></span><b>›</b></button></div></section>
 {expirySummary}
 {field?<section className="shell-section"><div className="shell-section-head"><h2>每日作業</h2></div><div className="shell-tile-grid"><button className="shell-icon-tile" disabled={state.status==='loading'||state.status==='error'} onClick={()=>onCount(!doing&&!done&&role==='SUPERVISOR'&&state.items>0)}><span><ClipboardList className="ui-icon"/></span><strong>盤點</strong></button><button className="shell-icon-tile" onClick={onReceiving}><span><Truck className="ui-icon"/></span><strong>進貨</strong></button><button className="shell-icon-tile" onClick={onWaste}><span><Trash2 className="ui-icon"/></span><strong>廢棄</strong></button><button className="shell-icon-tile" onClick={onExpiry}><span><CalendarClock className="ui-icon"/></span><strong>效期提醒</strong></button></div></section>:<section className="shell-section"><div className="shell-section-head"><h2>營運成果</h2></div><div className="shell-metric-grid"><div><span>已保存盤點</span><strong>{state.total} 次</strong></div><div><span>待確認</span><strong>{state.pending} 次</strong></div></div><button className="shell-secondary full" onClick={()=>onCount()}>查看盤點完整資料</button></section>}
 {role!=='STAFF'&&<section className="shell-section"><div className="shell-section-head"><h2>{role==='SUPERVISOR'?'需要處理':role==='OWNER'?'管理設定':'管理功能'}</h2></div>{state.pending>0&&<button className="shell-secondary full" onClick={()=>onCount()}>待確認盤點（{state.pending}）</button>}{state.items===0&&role==='SUPERVISOR'&&<button className="shell-secondary full" onClick={onImport}>匯入品項檔案</button>}<button className="text-button" onClick={onManagement}>盤點設定與資料 ›</button></section>}
 {!field&&<section className="shell-section"><div className="shell-card shell-list"><button className="shell-list-row" onClick={onReceiving}><Truck className="ui-icon"/><span><strong>{role==='OWNER'?'進貨管理摘要':businessType==='CHAIN_RESTAURANT'?'跨店進貨追蹤':'收貨待核對'}</strong><small>進貨資料與處理進度</small></span><b>›</b></button></div></section>}{!field&&<section className="shell-section"><div className="shell-card shell-list"><button className="shell-list-row" onClick={onExpiry}><CalendarClock className="ui-icon"/><span><strong>效期提醒</strong><small>查看門市待處理事項</small></span><b>›</b></button><button className="shell-list-row" onClick={onWaste}><Trash2 className="ui-icon"/><span><strong>廢棄紀錄</strong><small>查看門市廢棄資料</small></span><b>›</b></button></div></section>}{versionPanel}</>;
}

export function WorkspaceBack({ onBack, children }: { onBack: () => void; children: ReactNode }) {
  return <><button className="shell-back" type="button" onClick={onBack}>‹ <span>返回首頁</span></button>{children}</>;
}
