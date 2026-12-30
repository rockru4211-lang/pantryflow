"use client";
import {canData,officeAccess,viewAccess} from '@/lib/data-access';
import MobileWorkspaceHome from './mobile-workspace-home';
import {usesUnifiedMobile} from '@/lib/mobile-workflow';
import FieldRecipes from './field-recipes';
import InventoryWorkspace from './inventory-workspace';
import UnifiedOperationsWorkspace from './unified-operations-workspace';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {useDesktopAdmin} from './use-desktop-admin';
import type {Session} from '@supabase/supabase-js';
import type {WorkDateRange} from '@/lib/work-date-selection';
import {WorkspaceMemory,RememberPosition,useNavigationState,type StoreNavigation,type TableMonth} from './workspace-memory';
import StoreArchive,{ArchivedStoreLinks} from './store-archive';
import RecipesWorkspace from './recipes-workspace';
import IngredientPricesWorkspace from './ingredient-prices-workspace';
import StockWorkspace from './stock-workspace';
import SpotCheckWorkspace from './spot-check-workspace';
import InventoryMonthlyWorkspace from "./inventory-monthly-workspace";
import CountWorkspace from "./count-workspace";
import ReceivingWorkspace from "./receiving-workspace";
import ReceiptPhotoWorkspace from "./receipt-photo-workspace";
import ProcurementWorkspace from "./procurement-workspace";
import ExpiryWasteWorkspace, { ExpiryWasteActivity, type ExpiryWastePage } from "./expiry-waste-workspace";
import WorkFeed from "./work-feed";
import type {WorkEntry} from "@/lib/workflow-rules";
import OperationsOverview from './operations-overview';
import RoleHome, {OtherWorkspace,ShortagesWorkspace,viewTitles} from './role-home';
import TransfersWorkspace from './transfers-workspace';
import RecordsWorkspace, {type RecordSection} from './records-workspace';
import MarginReview from './margin-review';
import CatalogWorkspace from './catalog-workspace';
import AdministrativeDirectory from './administrative-directory';
import SupplierWorkspace from './supplier-workspace';
import ReportsWorkspace from './reports-workspace';
import BusinessSettings from './business-settings';
import MembersWorkspace from './members-workspace';
import {functionLabels} from '@/lib/people-settings';
import PartnersStoresWorkspace from './partners-stores-workspace';
import MyWorkspace from './my-workspace';
import MobileSettings from './mobile-settings';
import DesktopAccountMenu from './desktop-account-menu';
import EquipmentWorkspace from './equipment-workspace';
import PurchaseNotes from './purchase-notes';
import ChangePasswordForm from "./change-password-form";
import ReadOnlyStoreWorkspace from './read-only-store-workspace';
import {appError,isStoreReadOnly,canManageStores,canManageMembers,canManageBusiness,canViewReports,hasCrossStore,type AppStore,type ReauthStore} from "@/lib/app-workspace";
import {AuthShell,FormalAppShell,type ShellRole,type ShellView} from "./app-shell";

type Props={session:Pick<Session,'user'>;profile:{display_name:string|null;role:string|null};stores:AppStore[];reauthStores?:ReauthStore[];onVerifyStore?:(id:string)=>Promise<void>;selectedStoreId:string;versionPanel:ReactNode;onStoreChange:(id:string,navigation?:StoreNavigation)=>Promise<void>;onChanged:()=>Promise<void>;onSignOut:()=>Promise<void>;onChangePassword?:(current:string,next:string)=>Promise<string|null>;demo?:boolean;registerLeave?:(handler:(()=>Promise<boolean>)|null)=>void};
export default function AuthenticatedWorkspace(props:Props){return <WorkspaceMemory scope={`${props.session.user.id}:${props.selectedStoreId}`}><WorkspaceContent key={`${props.session.user.id}:${props.selectedStoreId}`} {...props}/></WorkspaceMemory>;}
function WorkspaceContent({session,profile,stores,reauthStores=[],onVerifyStore,selectedStoreId,versionPanel,onStoreChange,onChanged,onSignOut,onChangePassword,demo=false,registerLeave}:Props){
  const [advancedInventory,setAdvancedInventory]=useState(false);
  const [countStartPage, setCountStartPage] = useNavigationState<"overview" | "import" | "setup" | "management" | "catalog" | "start" | "details">('countStartPage',"overview");
  const [switchingTo,setSwitchingTo]=useState<string>();
  const switching=switchingTo!==undefined;
  const switchLock=useRef(false);
  const [switchError,setSwitchError]=useState('');
  const [businessEntry,setBusinessEntry]=useNavigationState<'home'|'store-home'>('businessEntry','home');
  const [memberStartPage,setMemberStartPage]=useNavigationState<'list'|'new'>('memberStartPage','list');
  const desktop = useDesktopAdmin();
  const checkAccess=useRef(onChanged);
  useEffect(()=>{checkAccess.current=onChanged;},[onChanged]);
  useEffect(()=>{
    let running=false,lastCheck=Date.now();
    const refresh=()=>{
      if(running||switchLock.current||document.visibilityState!=='visible'||Date.now()-lastCheck<15000)return;
      running=true;lastCheck=Date.now();
      void checkAccess.current().catch(()=>{}).finally(()=>{running=false;});
    };
    const timer=setInterval(refresh,30000);
    window.addEventListener('focus',refresh);
    return()=>{clearInterval(timer);window.removeEventListener('focus',refresh);};
  },[]);
  const selectedStore = stores.find(store => store.id === selectedStoreId);
  const mobileWorkflow=usesUnifiedMobile(desktop,profile.role,selectedStore?.business_type)&&!!selectedStore&&!isStoreReadOnly(selectedStore);
  const desktopAccount = desktop && !!selectedStore && !mobileWorkflow;
  const desktopDeviceAdmin = desktopAccount && canManageMembers(selectedStore) && canManageBusiness(selectedStore);
  const receivingHome = desktop && selectedStore?.role === 'LOGISTICS' && selectedStore.business_type === 'SINGLE_RESTAURANT' && !isStoreReadOnly(selectedStore) && selectedStore.is_active !== false;
  const [storedView, setStoredView] = useNavigationState<ShellView>('view',"home");
  const landingOnReceiving = false;
  const view: ShellView = landingOnReceiving || storedView==='finance-accounts' ? 'receiving' : desktopAccount && (storedView==='settings' || (storedView==='preferences' && !desktopDeviceAdmin)) ? 'home' : storedView;
  const titles = {...viewTitles, home: mobileWorkflow?'首頁':'營運總覽'};
  const [origins,setOrigins]=useNavigationState<Partial<Record<ShellView,ShellView>>>('origins',{});
  const [navRoot,setNavRoot]=useNavigationState<ShellView>('navRoot',"home");
  const [entryRevision,setEntryRevision]=useState(0);
  const [savedInventoryTab,setInventoryStartTab]=useNavigationState<'total'|'spot'>('inventoryStartTab','total');
  const inventoryStartTab=savedInventoryTab==='spot'?'spot':'total';
  const [tableMonth,setTableMonth]=useNavigationState<TableMonth>('tableMonth',undefined);
  const currentTableMonth=tableMonth?.view===view?tableMonth.month:undefined;
  const rememberTableMonth=(month:string)=>setTableMonth({view,month});
  const [receiptDateRange,setReceiptDateRange]=useNavigationState<WorkDateRange>('receiptDateRange',undefined);
  const [transferDateRange,setTransferDateRange]=useNavigationState<WorkDateRange>('transferDateRange',undefined);
  const [wasteDateRange,setWasteDateRange]=useNavigationState<WorkDateRange>('wasteDateRange',undefined);
  const [reportStartPage,setReportStartPage]=useNavigationState<'home'|'counts'>('reportStartPage',undefined);
  const backTo=(fallback:ShellView="home")=>setView(origins[view]||fallback);
  const editedScope = useRef('');
  const leaveCount = useRef<(() => Promise<boolean>) | null>(null);
  const [archiveId,setArchiveId]=useState<string>();
  const [homeRecipeSearch,setHomeRecipeSearch]=useState<{storeId:string;query:string}|null>(null);
  const [transferId,setTransferId]=useNavigationState<string>('transferId',undefined);
  const [targetMonth,setTargetMonth]=useNavigationState<string>('targetMonth',undefined);
  const [expiryId,setExpiryId]=useNavigationState<string>('expiryId',undefined);
  const [catalogId,setCatalogId]=useNavigationState<string>('catalogId',undefined);
  const [stockId,setStockId]=useNavigationState<string>('stockId',undefined);
  const [recordId,setRecordId]=useNavigationState<string>('recordId',undefined);
  const [recordWithinPage,setRecordWithinPage]=useNavigationState('recordWithinPage',false);
  const [recordReturn,setRecordReturn]=useNavigationState<ShellView>('recordReturn',"home");
  const [transferReturn,setTransferReturn]=useNavigationState<ShellView>('transferReturn',"home");
  const [countReturnView,setCountReturnView]=useNavigationState<ShellView>('countReturnView',"home");
  const [fieldReceipt,setFieldReceipt]=useState(false);
  const [receiptStartPage,setReceiptStartPage]=useNavigationState<"list"|"inbox"|"status"|"company-tasks"|"issue"|"retake"|"custody">('receiptStartPage',"list");
  const [receiptBatchId,setReceiptBatchId]=useNavigationState<string>('receiptBatchId',undefined);
  const [receiptSupplierNames,setReceiptSupplierNames]=useState<string[]>([]);
  const [receiptReturnView,setReceiptReturnView]=useNavigationState<ShellView>('receiptReturnView',"home");
  function setView(next: ShellView) {
    if (receivingHome && next === 'home') {
      setReceiptBatchId(undefined);
      setReceiptStartPage('list');
      setReceiptSupplierNames([]);
      setFieldReceipt(false);
      setEntryRevision(n => n + 1);
    }
    setStoredView(next);
  }
  const [expiryStartPage,setExpiryStartPage]=useNavigationState<ExpiryWastePage>('expiryStartPage',"expiry");
  const [expiryReturnView,setExpiryReturnView]=useNavigationState<ShellView>('expiryReturnView',"home");
  async function openExpiry(page:ExpiryWastePage,from:ShellView=view,id?:string,month?:string){
    if(leaveCount.current&&!await leaveCount.current())return;
    const next=page.startsWith('waste')||page==='history'?'waste':'expiry';
    setArchiveId(undefined);
    setExpiryId(id);setTargetMonth(month);setExpiryStartPage(page);
    if(from!==next)setExpiryReturnView(from);
    setReportStartPage(undefined);setEntryRevision(n=>n+1);setView(next);
  }
  const [historicSession,setHistoricSession]=useNavigationState<string>('historicSession',undefined);
  if(!selectedStore) return <AuthShell><p className="pilot-message" role="alert">目前沒有可使用的門市，請重新登入或洽商家管理者。</p><button className="text-button" onClick={()=>void onSignOut()}>返回登入</button></AuthShell>;
  const role: ShellRole = selectedStore.role;
  const canChangePassword = !demo && role !== 'STAFF' && profile.role !== 'STAFF' && !session.user.email?.endsWith('@auth.pantryflow.invalid') && !!onChangePassword;
  const currentBusinessType=selectedStore.business_type;
  const openCount = (page: "overview" | "import" | "setup" | "management" | "catalog" | "start" | "details",id?:string) => { if(view!=="count")setCountReturnView(view);setReportStartPage(undefined);setHistoricSession(id);setCountStartPage(page);setView("count"); };
  const openReceipt=(id?:string,supplierNames:string[]=[])=>{setFieldReceipt(false);setReceiptSupplierNames(supplierNames);if(view!=='receiving')setReceiptReturnView(view);setReportStartPage(undefined);setEntryRevision(n=>n+1);setReceiptBatchId(id);setReceiptStartPage(id?"status":"list");setView("receiving");};
  const openCountRecords=()=>{if(view!=='reports')setOrigins(o=>({...o,reports:view}));setReportStartPage('counts');setEntryRevision(n=>n+1);setView('reports');};
  const navigate=async(next:ShellView,entry?:{recordId?:string})=>{
    if(!viewAccess(selectedStore,next)){if(leaveCount.current&&!await leaveCount.current())return;setSwitchError('目前沒有此功能權限，請洽後勤。');return;}
    if(next==='expiry'||next==='waste'){await openExpiry(next==='waste'&&['LOGISTICS','OWNER'].includes(role)?'history':next);return;}
    if(leaveCount.current&&!await leaveCount.current())return;
    if(next!=='recipes'||entry)setHomeRecipeSearch(null);
    if(next!==view)setOrigins(o=>({...o,[next]:view}));
    setArchiveId(undefined);
    setReceiptSupplierNames([]);
    setEntryRevision(n=>n+1);
    setReportStartPage(['reports','exports','costs','audit'].includes(next)?'home':undefined);
    if(['home','activity','tasks','notifications','settings'].includes(next))setNavRoot(next);
    if(next==='count'&&!entry&&canData(selectedStore,'SPOT')&&!selectedStore.work_functions?.includes('FIELD')&&currentBusinessType==='SINGLE_RESTAURANT'&&['LOGISTICS','OWNER'].includes(role)){setOrigins(o=>({...o,'spot-check':view}));setView('spot-check');return;}
    if(next==='inventory-monthly'){setInventoryStartTab('total');setAdvancedInventory(false);}
    if(next==='count'){openCount('overview');return;}
    if(next==='manual'){openCount('catalog');return;}
    if(next==='receiving'){openReceipt();return;}
    if(next==='receiving-inbox'){if(view!=='receiving-inbox')setReceiptReturnView(view);setReceiptBatchId(undefined);setReceiptStartPage('inbox');setView('receiving-inbox');return;}
    if(next==='procurement'){setRecordReturn(view);setView('procurement');return;}
    if(next==='receiving-issue'){if(view!=='receiving')setReceiptReturnView(view);setReceiptBatchId(undefined);setReceiptStartPage('issue');setView('receiving');return;}
    if(next==='company-tasks'&&view==='home'){setReceiptReturnView('home');setReceiptBatchId(undefined);setReceiptStartPage('company-tasks');setView('receiving');return;}
    if(next==='transfers'){setTransferId(undefined);setTargetMonth(undefined);if(view!==next)setTransferReturn(view);setView(next);return;}
    if(next==='catalog')setCatalogId(undefined);
    if(next==='stock')setStockId(undefined);
    if(next==='business')setBusinessEntry('home');
    if(next==='members'||next==='permissions')setMemberStartPage('list');
    setRecordId(entry?.recordId);setRecordWithinPage(false);if(view!==next)setRecordReturn(view);setView(next==='permissions'?'members':next);
  };
  const changeStore=async(id:string,navigation?:StoreNavigation)=>{
    if(switchLock.current)return false;
    switchLock.current=true;setSwitchError('');
    try{
      if(leaveCount.current&&!await leaveCount.current())return false;
      if(id===selectedStoreId){
        if(navigation){setView(navigation.view);if(navigation.memberStartPage)setMemberStartPage(navigation.memberStartPage);if(navigation.businessEntry)setBusinessEntry(navigation.businessEntry);if(navigation.origins)setOrigins(navigation.origins);}
        return true;
      }
      if(!leaveCount.current&&editedScope.current===`${selectedStoreId}:${view}`&&!window.confirm('即將切換門市。若此頁還有未儲存的修改，請取消並先儲存。確定切換？'))return false;
      if(!navigation&&desktop&&!demo&&!archiveId&&currentBusinessType==='SINGLE_RESTAURANT'&&
        ['OWNER','LOGISTICS'].includes(role)&&['receiving','receiving-inbox','inventory-monthly','transfers','waste'].includes(view)){
        navigation={view,navRoot,inventoryStartTab,tableMonth:currentTableMonth?tableMonth:undefined,
          ...(view==='receiving'||view==='receiving-inbox'?{receiptDateRange}:view==='transfers'?{transferDateRange}:view==='waste'?{wasteDateRange}:{}),
          receiptStartPage:view==='receiving-inbox'?'inbox':'list',receiptBatchId:undefined,
          transferId:undefined,expiryId:undefined,recordId:undefined,targetMonth:undefined};
      }
      setSwitchingTo(stores.find(store=>store.id===id)?.name||'');
      await onStoreChange(id,navigation);editedScope.current='';return true;
    }catch(error){
      setSwitchError(error instanceof Error&&error.message==='STORE_REAUTH_REQUIRED'?'目標門市需要重新驗證，目前門市未變更。':error instanceof Error&&error.message==='REQUEST_TIMEOUT'?'切換門市逾時，請再選一次門市。':appError(error));
      return false;
    }finally{switchLock.current=false;setSwitchingTo(undefined);}
  };
  async function verifyStore(store:ReauthStore){
    if(switchLock.current||!onVerifyStore)return;
    switchLock.current=true;
    try{
      if(!window.confirm('要重新驗證並切換到 '+store.name+' 嗎？請先儲存目前的工作。'))return;
      if(leaveCount.current&&!await leaveCount.current())return;
      setSwitchingTo(store.name);
      await onVerifyStore(store.id);
    }catch{setSwitchError('無法重新驗證，請確認連線後重試。');}
    finally{switchLock.current=false;setSwitchingTo(undefined);}
  }
  const signOut=async()=>{if(leaveCount.current&&!await leaveCount.current())return;setView("home");await onSignOut();};
  const go=(next:ShellView)=>{if(!switchLock.current)void navigate(next);};
  const openWork=(row:WorkEntry,month:string)=>{
    if(row.target==='count'){openCount(row.page==='overview'?'overview':'details',row.id);return;}
    if(row.target==='receiving'&&row.page==='retake'){
      setReceiptReturnView(view);setReceiptBatchId(row.id);setReceiptStartPage('retake');setView('receiving');return;
    }
    if(row.target==='receiving'){setReceiptReturnView(view);setReceiptBatchId(row.id);setReceiptStartPage(row.page==='company-tasks'?'company-tasks':'status');setView('receiving');return;}
    if(row.target==='expiry'||row.target==='waste'){void openExpiry(row.page as ExpiryWastePage,view,row.id,month);return;}
    if(row.target==='transfers'){setTransferId(row.id);setTargetMonth(month);setTransferReturn(view);setView('transfers');return;}
    if(row.target==='stock'){setStockId(row.id);setOrigins(o=>({...o,stock:view}));setRecordReturn(view);setView('stock');return;}
    setRecordId(row.id);setRecordWithinPage(row.target===view);if(row.target!==view)setRecordReturn(view);setView(row.target as ShellView);
  };
  const activity=(mode:'activity'|'tasks'|'notifications')=><>{mode==='activity'&&<ArchivedStoreLinks store={selectedStore} onOpen={setArchiveId}/>}<WorkFeed userId={session.user.id} notificationUserId={mobileWorkflow?session.user.id:undefined} store={selectedStore} mode={mode} handover={view==='handover'} onOpen={openWork}/></>;
  const workspace=()=>{
    if(!viewAccess(selectedStore,view))return <><p role="alert">目前沒有此功能權限，請洽後勤。</p><button className="shell-back" onClick={()=>setView('home')}>返回首頁</button></>;
    if(view==='recipes'&&(!desktop||!officeAccess(selectedStore)))return <FieldRecipes key={selectedStoreId} storeId={selectedStoreId} editable={selectedStore.access_mode!=='VIEW'} registerLeave={handler=>{leaveCount.current=handler;registerLeave?.(handler);}} initialSearch={homeRecipeSearch?.storeId===selectedStoreId?homeRecipeSearch.query:undefined} onBack={()=>setView('home')}/>;
    if(view==='spot-check')return <SpotCheckWorkspace mobileMode={mobileWorkflow} key={`${selectedStoreId}:${recordId||'list'}`} store={selectedStore} userId={session.user.id} initialId={recordId} onBack={()=>backTo()} registerLeave={handler=>{leaveCount.current=handler;registerLeave?.(handler);}}/>;
    if(view==='purchase-notes')return <PurchaseNotes key={`${selectedStoreId}:purchase-notes`} store={selectedStore} registerLeave={handler=>{leaveCount.current=handler;registerLeave?.(handler);}}/>;
    if(view==='equipment')return <EquipmentWorkspace key={`${selectedStoreId}:equipment:${recordId||"list"}`} initialId={recordId} mobileMode={mobileWorkflow} store={selectedStore} onSuppliers={()=>go('suppliers')} registerLeave={handler=>{leaveCount.current=handler;registerLeave?.(handler);}}/>;

    if(isStoreReadOnly(selectedStore)&&!['recipes','suppliers'].includes(view))return view==='settings'?<><button className="shell-back" onClick={()=>setView('home')}>‹ 返回門市資料</button><h1>設定</h1><p>{profile.display_name||'目前帳號'}・{selectedStore.name}（僅查看）</p>{canChangePassword&&<ChangePasswordForm onChangePassword={onChangePassword!}/>}<button className="shell-secondary" onClick={()=>void signOut()}>登出此裝置</button>{versionPanel}</>:<ReadOnlyStoreWorkspace store={selectedStore} userId={session.user.id}/>;
    if(archiveId)return <StoreArchive key={archiveId} storeId={archiveId} baseStore={selectedStore} userId={session.user.id} onBack={()=>setArchiveId(undefined)}/>;
    if(selectedStore.is_active===false&&view!=='business')return <><p className="shell-note">目前門市已停用，僅可查看歷史紀錄。</p>{canManageStores(selectedStore)&&<button className="shell-secondary" onClick={()=>go('business')}>門市設定與恢復</button>}<StoreArchive storeId={selectedStoreId} baseStore={selectedStore} userId={session.user.id} onBack={()=>setView('business')}/></>;
    const stockBackoffice=desktop&&!demo&&currentBusinessType==='SINGLE_RESTAURANT'&&['BeApe','Gras'].includes(selectedStore.name);
    const receivingTabs=desktop&&!demo&&currentBusinessType==='SINGLE_RESTAURANT'&&['LOGISTICS','OWNER'].includes(role)?<nav className="admin-module-tabs" aria-label="進貨管理分頁">
      <button aria-pressed={view==='receiving'} onClick={()=>go('receiving')}>進貨明細</button>
      <button aria-pressed={view==='receiving-inbox'} onClick={()=>go('receiving-inbox')}>貨單管理</button>
    </nav>:null;
    if(!demo&&currentBusinessType==='SINGLE_RESTAURANT'&&['LOGISTICS','OWNER'].includes(role)&&view==='inventory-monthly')return <InventoryWorkspace backoffice={stockBackoffice} key={`${selectedStoreId}:${view}:${entryRevision}`} store={selectedStore} userId={session.user.id} initialTab={inventoryStartTab} initialMonth={currentTableMonth} onMonthChange={rememberTableMonth} onTabChange={setInventoryStartTab} registerLeave={handler=>{leaveCount.current=handler;registerLeave?.(handler);}}/>;
    const sheetKind=view==='receiving'&&(landingOnReceiving||!receiptBatchId&&!fieldReceipt)?'receipt':view==='inventory-monthly'&&!advancedInventory?'inventory':view==='transfers'&&!transferId?'transfer':view==='waste'&&!expiryId?'waste':null;
    if(desktop&&!demo&&currentBusinessType==='SINGLE_RESTAURANT'&&['LOGISTICS','OWNER'].includes(role)&&sheetKind)return <>{sheetKind==='receipt'&&receivingTabs}<UnifiedOperationsWorkspace userId={session.user.id} key={`${session.user.id}:${selectedStoreId}:${sheetKind}`} kind={sheetKind} store={selectedStore} initialMonth={currentTableMonth} onMonthChange={rememberTableMonth}
      initialDateRange={sheetKind==='receipt'?receiptDateRange:sheetKind==='transfer'?transferDateRange:sheetKind==='waste'?wasteDateRange:undefined}
      onDateRangeChange={sheetKind==='receipt'?setReceiptDateRange:sheetKind==='transfer'?setTransferDateRange:sheetKind==='waste'?setWasteDateRange:undefined} registerLeave={handler=>{leaveCount.current=handler;registerLeave?.(handler);}} onSpecial={(name,id)=>{void(async()=>{if(name==='photos'){go('receiving-inbox');return;}if(name==='spot'){go('spot-check');return;}if(leaveCount.current&&!await leaveCount.current())return;if(name==='inventory')setAdvancedInventory(true);else if(name==='source'){setReceiptReturnView('receiving');setReceiptBatchId(id);setReceiptStartPage('status');setView('receiving');}})();}}/></>;
    if(view==='inventory-monthly')return ['LOGISTICS','OWNER'].includes(role)?<>{advancedInventory&&<button className="shell-back" onClick={()=>{void(async()=>{if(!leaveCount.current||await leaveCount.current())setAdvancedInventory(false);})();}}>‹ 返回庫存明細</button>}<InventoryMonthlyWorkspace userId={session.user.id} key={`${selectedStoreId}:${inventoryStartTab}`} initialTab="total" store={selectedStore} stores={stores} onStoreChange={id=>void changeStore(id)} registerLeave={handler=>{leaveCount.current=handler;registerLeave?.(handler);}}/></>:<p role="alert">目前身分沒有庫存管理權限。</p>;
    if(view==='code-management')return <IngredientPricesWorkspace backoffice={stockBackoffice} key={selectedStoreId} store={selectedStore} initialTab="codes" onBack={()=>go('home')} registerLeave={handler=>{leaveCount.current=handler;registerLeave?.(handler);}}/>;
    if(view==='margin-review')return <MarginReview onBack={()=>go('home')}/>;
    if(view==='ingredient-prices')return <IngredientPricesWorkspace backoffice={stockBackoffice} key={selectedStoreId} store={selectedStore} onBack={()=>go('home')} registerLeave={handler=>{leaveCount.current=handler;registerLeave?.(handler);}}/>;
    if(view==='recipes')return <RecipesWorkspace initialRecipeId={recordId} initialSearch={homeRecipeSearch?.storeId===selectedStoreId?homeRecipeSearch.query:undefined} onFormula={()=>go('costs')} onPrices={()=>go('ingredient-prices')} key={`${session.user.id}:${selectedStoreId}`} store={canData(selectedStore,'RECIPE',true)?selectedStore:{...selectedStore,access_mode:'VIEW'}} userId={session.user.id} onBack={()=>setView('home')} registerLeave={handler=>{leaveCount.current=handler;registerLeave?.(handler);}}/>;
    if(view==='stock')return <StockWorkspace key={selectedStoreId} initialPositionId={stockId} storeId={selectedStoreId} userId={session.user.id} canManage={role==='SUPERVISOR'||role==='OWNER'||(role==='LOGISTICS'&&currentBusinessType==='SINGLE_RESTAURANT')} canOperate={['STAFF','SUPERVISOR'].includes(role)} onBack={()=>setView(recordReturn)}/>;
    if(view==='home'&&mobileWorkflow)return <MobileWorkspaceHome userId={session.user.id} store={selectedStore} onNavigate={go} onOpenWork={row=>openWork(row,new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}).slice(0,7))} onRecipeSearch={query=>{setHomeRecipeSearch({storeId:selectedStoreId,query});go('recipes');}}/>;
    if(view==='home'&&officeAccess(selectedStore))return <OperationsOverview key={selectedStoreId} store={selectedStore} stores={stores} onOpen={(id,target,recordId)=>{
      if(id===selectedStoreId){
        if(!switchLock.current)void navigate(target,{recordId});
      }else{
        const countEntry=target==='count'?{countStartPage:'overview' as const,historicSession:undefined,countReturnView:'home' as const}:{};
        void changeStore(id,{view:target,navRoot:target,recordId,...countEntry,...(recordId?{origins:{[target]:'home'}}:{})});
      }
    }}/>;
    if(view==='home')return <RoleHome onRecipeSearch={query=>{setHomeRecipeSearch({storeId:selectedStoreId,query});go('recipes');}} key={`${session.user.id}:${selectedStoreId}`} store={selectedStore} stores={stores} onNavigate={go} onCountRecords={openCountRecords} onUrgentExpiry={()=>void openExpiry('urgent')} onFieldUpload={()=>{openReceipt();setFieldReceipt(true);}} onStore={id=>void changeStore(id)} versionPanel={versionPanel} onOpenWork={row=>openWork(row,new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}).slice(0,7))}/>;
    if(view==='other')return <OtherWorkspace store={selectedStore} onNavigate={go} onBack={()=>setView('home')}/>;
    if(view==='shortages')return <ShortagesWorkspace onProduct={['OWNER','LOGISTICS'].includes(role)&&currentBusinessType==='SINGLE_RESTAURANT'?id=>{setOrigins(o=>({...o,catalog:view}));setCatalogId(id);setView('catalog');}:undefined} store={selectedStore} onNavigate={go} onBack={()=>setView('home')}/>;
    if(view==='transfers')return <TransfersWorkspace fieldMode={mobileWorkflow} initialPage="home" initialId={transferId} initialMonth={targetMonth} key={`${session.user.id}:${selectedStoreId}:${entryRevision}`} store={selectedStore} userId={session.user.id} returnLabel={`返回${titles[transferReturn]||'首頁'}`} onBack={()=>setView(transferReturn)}/>;
    if(['incidents','handover','bulletins','company-tasks'].includes(view))return <>
      {view==='company-tasks'&&<><ReceivingWorkspace embedded key={selectedStoreId} userId={session.user.id} storeId={selectedStoreId} organizationId={selectedStore.organization_id} role={role} businessType={currentBusinessType} initialPage="company-tasks" onBack={()=>setView(recordReturn)} onOpenReceipt={id=>{setReceiptReturnView('company-tasks');setReceiptBatchId(id);setReceiptStartPage('status');setView('receiving');}}/><ExpiryWasteActivity storeId={selectedStoreId} mode="tasks" onOpen={page=>openExpiry(page)}/></>}
      <RecordsWorkspace key={`${session.user.id}:${selectedStoreId}:${view}`} store={selectedStore} userId={session.user.id} section={view as RecordSection} pendingWork={view==='handover'?activity('tasks'):undefined} initialId={recordId} returnLabel={`返回${titles[recordId&&recordWithinPage?view:recordReturn]||'首頁'}`} onBack={()=>{setRecordId(undefined);if(!recordId||!recordWithinPage)setView(recordReturn);setRecordWithinPage(false);}}/>
    </>;
    if(view==='administrative'||view==='contracts')return ['OWNER','LOGISTICS'].includes(role)&&currentBusinessType==='SINGLE_RESTAURANT'&&(role==='OWNER'||!selectedStore.work_functions||selectedStore.work_functions.includes('OFFICE'))?<AdministrativeDirectory key={`${selectedStoreId}:${view}`} section={view==='contracts'?'contracts':undefined} store={selectedStore} onSuppliers={()=>go('suppliers')} registerLeave={handler=>{leaveCount.current=handler;registerLeave?.(handler);}}/>:<p role="alert">目前身分沒有行政資料權限。</p>;
    if(view==='suppliers'&&currentBusinessType!=='CHAIN_RESTAURANT')return <SupplierWorkspace mobileMode={mobileWorkflow} key={selectedStoreId} store={selectedStore} userId={session.user.id} onBack={()=>backTo()} registerLeave={handler=>{leaveCount.current=handler;registerLeave?.(handler);}}/>;
    if(view==='catalog'||view==='suppliers')return <CatalogWorkspace returnLabel={`返回${titles[origins[view]||"home"]||"上一頁"}`} initialProductId={catalogId} key={`${selectedStoreId}:${view}`} store={selectedStore} userId={session.user.id} section={view} onBack={()=>backTo()} onImport={()=>openCount('import')} onReceiving={()=>openReceipt()} onReceipt={openReceipt}/>;
    if(view==='reports'||view==='exports'||view==='costs'||view==='audit')return <ReportsWorkspace returnLabel={`返回${titles[origins[view]||"home"]||"上一頁"}`} key={`${selectedStoreId}:${view}:${entryRevision}`} initialPage={reportStartPage} userId={session.user.id} store={selectedStore} section={view} onBack={()=>backTo()} onCount={id=>openCount('details',id)} onReceipt={openReceipt} onNavigate={go} onWasteHistory={month=>void openExpiry('history',view,undefined,month)}/>;
    if(view==='business'&&!(businessEntry==='home'?canManageMembers(selectedStore):canManageStores(selectedStore)))return <p role="alert">目前身分沒有此門市的設定權限。</p>;
    if((view==='members'||view==='permissions')&&!canManageMembers(selectedStore))return <p role="alert">目前身分沒有此門市的人員管理權限。</p>;
    if(view==='business'&&businessEntry==='home')return <PartnersStoresWorkspace key={`${session.user.id}:${selectedStore.id}`} anchorStore={selectedStore} stores={stores.filter(canManageMembers)} onManageDevices={desktopDeviceAdmin?()=>go('preferences'):undefined} onBack={()=>backTo('settings')} onOpenPartners={async(id,startNew=false)=>{await changeStore(id,{view:'members',memberStartPage:startNew?'new':'list',origins:{members:'business'}});}} onOpenStore={async id=>{await changeStore(id,{view:'business',businessEntry:'store-home'});}}/>;
    if(view==='business'||view==='preferences')return <BusinessSettings returnLabel={`返回${titles[origins[view]||"settings"]||"上一頁"}`} key={`${selectedStoreId}:${view}:${businessEntry}`} store={selectedStore} userId={session.user.id} section={view} deviceAdministration={desktopDeviceAdmin&&view==='preferences'} stores={stores.filter(canManageStores)} initialPage={view==='business'?businessEntry:'home'} onManageStore={async id=>{await changeStore(id,{view:'business',businessEntry:'store-home'});}} onBack={()=>view==='business'&&businessEntry==='store-home'?setBusinessEntry('home'):backTo('settings')} onNavigate={go} onChanged={onChanged} accountContent={!desktopAccount&&<>{canChangePassword&&<ChangePasswordForm onChangePassword={onChangePassword!}/>}<p className="my-account-identity">{profile.display_name || '目前帳號'} · {selectedStore.name}（{selectedStore.store_code}）</p>{versionPanel}</>}/>;
    if(view==='members'||view==='permissions')return <MembersWorkspace returnLabel={origins[view]==='business'?'返回人員管理':`返回${titles[origins[view]||"settings"]||"上一頁"}`} key={`${selectedStoreId}:${view}:${memberStartPage}`} store={selectedStore} userId={session.user.id} section={view} initialPage={memberStartPage} onBack={()=>{setMemberStartPage('list');backTo('settings');}} onChanged={onChanged}/>;
    if(view==='expiry'||view==='waste')return <ExpiryWasteWorkspace userId={session.user.id} registerLeave={handler=>{leaveCount.current=handler;registerLeave?.(handler);}} initialRecordId={expiryId} initialMonth={targetMonth} key={`${selectedStoreId}:${expiryStartPage}:${entryRevision}`} storeId={selectedStoreId} initialPage={expiryStartPage} returnLabel={`返回${titles[expiryReturnView]||'上一頁'}`} onBack={()=>setView(expiryReturnView)}/>;
    if(view==='procurement')return <ProcurementWorkspace storeId={selectedStoreId} userId={session.user.id} onBack={()=>setView(recordReturn)}/>;
    if(view==='receiving'&&receiptStartPage==='retake'&&receiptBatchId)return <ReceiptPhotoWorkspace
      key={`${selectedStoreId}:retake:${receiptBatchId}`} storeId={selectedStoreId} batchId={receiptBatchId}
      returnLabel={`返回${titles[receiptReturnView]||'上一頁'}`} onBack={()=>{
        setReceiptBatchId(undefined);setReceiptStartPage('list');setView(receiptReturnView);
      }}/>;
    if(view==='receiving'||view==='receiving-inbox')return <>{receivingTabs}<ReceivingWorkspace externalTabs={!!receivingTabs} registerLeave={handler=>{leaveCount.current=handler;registerLeave?.(handler);}} fieldMode={mobileWorkflow&&view==='receiving'||fieldReceipt&&selectedStore.work_functions?.includes('FIELD')} userId={session.user.id} key={`${selectedStoreId}:${view}:${landingOnReceiving?'home':receiptBatchId||receiptStartPage}:${entryRevision}`} storeId={selectedStoreId} organizationId={selectedStore.organization_id} role={role} businessType={currentBusinessType} initialBatchId={landingOnReceiving?undefined:receiptBatchId} initialSupplierNames={receiptSupplierNames} initialDateRange={receiptDateRange} onDateRangeChange={setReceiptDateRange} initialPage={landingOnReceiving?'list':view==='receiving-inbox'?'inbox':receiptStartPage==='retake'||receiptStartPage==='custody'?'list':receiptStartPage} returnLabel={`返回${titles[receiptReturnView]||'上一頁'}`} onBack={()=>{if(view==='receiving'&&receiptReturnView==='receiving'){setReceiptBatchId(undefined);setReceiptStartPage('list');}else setView(receiptReturnView);}}/></>;
    if(view==='activity'||view==='tasks'||view==='notifications')return activity(view);
    if(view==='settings'&&mobileWorkflow)return <MobileSettings key={`${session.user.id}:${selectedStoreId}`} store={selectedStore} userId={session.user.id} displayName={profile.display_name||''} demo={demo} versionPanel={versionPanel} onNavigate={go} onSignOut={()=>void signOut()}/>;
    if(view==='settings')return <MyWorkspace store={selectedStore} canChangePassword={canChangePassword} demo={demo} onNavigate={go} onCountSettings={()=>openCount('catalog')} onSignOut={()=>void signOut()}/>;
    return <CountWorkspace simpleField={mobileWorkflow} key={`${selectedStoreId}:${historicSession||'current'}`} stores={[selectedStore]} organizationId={selectedStore.organization_id} session={session} initialPage={countStartPage} initialSessionId={historicSession} returnLabel={`返回${titles[countReturnView]||'首頁'}`} onBack={()=>setView(countReturnView)} canViewFullDetails={role!=='STAFF'} canOperateStock={['STAFF','SUPERVISOR'].includes(role)} canManage={role==='SUPERVISOR'||role==='OWNER'} canImport={role==='SUPERVISOR'||role==='OWNER'||(role==='LOGISTICS'&&currentBusinessType==='SINGLE_RESTAURANT')} businessType={currentBusinessType} registerLeave={handler=>{leaveCount.current=handler;registerLeave?.(handler);}}/>;
  };
  return <FormalAppShell mobileWorkflow={mobileWorkflow} accountControl={desktopAccount?<DesktopAccountMenu displayName={profile.display_name} storeName={selectedStore.name} demo={demo} disabled={switching} onChangePassword={canChangePassword?onChangePassword:undefined} onSignOut={signOut}/>:undefined} canNavigate={target=>viewAccess(selectedStore,target)} peopleManagementEnabled={canManageMembers(selectedStore)} role={role} functionLabel={selectedStore.work_functions?.map(f=>functionLabels[f]).join('・')} businessType={currentBusinessType} crossStoreEnabled={hasCrossStore(selectedStore)} reportsEnabled={canViewReports(selectedStore)} readOnly={isStoreReadOnly(selectedStore)} switchingStore={switching} storeName={selectedStore.name} stores={stores} storeId={selectedStoreId} onStoreChange={id=>void changeStore(id)} view={view==='count'&&!mobileWorkflow&&!selectedStore.work_functions?.includes('FIELD')&&currentBusinessType==='SINGLE_RESTAURANT'&&role==='LOGISTICS'?'inventory-monthly':view} activeView={desktopAccount&&navRoot==='settings'?'home':navRoot} onNavigate={go}>{reauthStores.length>0&&<p className="shell-note" role="status">{reauthStores.map(store=><span key={store.id}>{store.name} 登入已逾時。{onVerifyStore&&<button type="button" className="text-button" disabled={switching} onClick={()=>void verifyStore(store)}>重新驗證並切換至 {store.name}</button>}</span>)}</p>}{switchError&&<p className="pilot-message" role="alert">{switchError}</p>}{switching&&<p role="status">{switchingTo?`正在切換至 ${switchingTo}…`:'正在切換門市…'}</p>}<div inert={switching} aria-busy={switching} style={switching?{opacity:0.55}:undefined} onChangeCapture={()=>{editedScope.current=`${selectedStoreId}:${view}`;}}><RememberPosition key={`${selectedStoreId}:${view}`} name={view}>{workspace()}</RememberPosition></div></FormalAppShell>;
}
