'use client';
import './cost-directory-theme.css';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {ArrowLeft} from 'lucide-react';
import {appError,canExportData,type AppStore} from '@/lib/app-workspace';
import {supabase} from '@/lib/supabase-browser';
import {catalogSupplyIndex,emptyPriceSheet,type PriceSheetData,type PriceSheetEdit,type PriceSupplierProfile} from '@/lib/ingredient-price-sheet';
import {canData} from '@/lib/data-access';
import CodeManagement from './code-management';
import RecipeRowMenu from './recipe-row-menu';
import CatalogPriceChanges from './catalog-price-changes';
import {SupplyRecords,PriceChanges} from './ingredient-hub-records';
import './code-management.css';
import IngredientPriceSheet from './ingredient-price-sheet';
import PurchaseBaselineTable,{type PurchaseBaselineRow,type BaselineAction,type NewPurchaseCatalogItem} from './purchase-baseline-table';
import {coalescedRead} from '@/lib/coalesced-read';
import {recipeAliasUpdate,usageNamesError,type IngredientUsageNames} from '@/lib/ingredient-usage-names';
import {operationDeadline} from '@/lib/operation-deadline';
import {countDisplayByCode,type CountDisplay} from '@/lib/backoffice-stock-display';
import type {CountIngredientName} from '@/lib/ingredient-usage-names';
import type {CatalogItem} from './inventory-catalog';
import './recipes.css';
import './ingredient-catalog.css';
type Props={store:AppStore;onBack:()=>void;initialTab?:'prices'|'codes';backoffice?:boolean;registerLeave?:(handler:(()=>Promise<boolean>)|null)=>void};
const readMessages={
 timeout:'食材資料讀取逾時。',
 connection:'食材資料連線暫時中斷。',
 access:'目前登入身分無法讀取此門市的食材資料。',
 unavailable:'食材資料讀取失敗。',
};
class PriceReadError extends Error {
 constructor(readonly issue:keyof typeof readMessages){super(readMessages[issue]);}
}
function priceReadError(error:unknown,status?:number){
 const failure=error as {code?:string;message?:string;name?:string}|null;
 if(failure?.code==='57014'||failure?.message==='REQUEST_TIMEOUT'||status===408||status===504||status===524)return new PriceReadError('timeout');
 if(status===401||status===403||failure?.code==='42501')return new PriceReadError('access');
 if((status!==undefined&&[0,502,503,520,521,522,523].includes(status))
   ||(failure?.name==='TypeError'&&/fetch|network|load failed/i.test(failure.message||'')))return new PriceReadError('connection');
 return new PriceReadError('unavailable');
}
export default function IngredientPricesWorkspace(props:Props){return <IngredientSession key={props.store.id} {...props}/>;}
function IngredientSession({store,onBack,registerLeave,initialTab='prices',backoffice=false}:Props){
 const [supplyRow,showSupply]=useState<number>();
 const [tab,setTab]=useState<string>(initialTab);
 const [priceView,setPriceView]=useState<'current'|'history'>('current');
 const [baseline,commitBaseline]=useState<PurchaseBaselineRow[]|null>();
 const [baselineError,setBaselineError]=useState('');
 const mounted=useRef(false),lastAttempt=useRef(0);
 const version=useRef(0),freshAt=useRef(0);
 const setBaseline=useCallback((value:Parameters<typeof commitBaseline>[0])=>{
  version.current++;
  freshAt.current=Date.now();
  commitBaseline(value);
  setBaselineError('');
 },[]);
 const sharedStore=store.business_type==='SINGLE_RESTAURANT'&&['BeApe','Gras'].includes(store.name);
 const readBaseline=useCallback(async()=>{
  const revision=version.current;
  setBaselineError('');
  for(let attempt=0;attempt<2;attempt++){
   try{
    const result=await operationDeadline(signal=>supabase.rpc('get_purchase_catalog_baseline' as never,{
     p_store_id:store.id,
    } as never).abortSignal(signal));
    if(result.error)throw priceReadError(result.error,result.status);
    if(!Array.isArray(result.data))throw new PriceReadError('unavailable');
    if(mounted.current&&version.current===revision)setBaseline(result.data as PurchaseBaselineRow[]);
    return;
   }catch(e){
    if(!mounted.current||version.current!==revision)return;
    const issue=e instanceof PriceReadError?e:priceReadError(e);
    if(!attempt&&(issue.issue==='timeout'||issue.issue==='connection')){
     await new Promise(resolve=>window.setTimeout(resolve,800));
     if(!mounted.current||version.current!==revision)return;
     continue;
    }
    if(issue.issue==='access')commitBaseline(undefined);
    freshAt.current=0;
    setBaselineError(issue.message);
    return;
   }
  }
 },[store.id,setBaseline]);
 // The coalescer only stores the callback. It reads refs when an event starts the request.
 // eslint-disable-next-line react-hooks/refs
 const loadBaseline=useMemo(()=>coalescedRead(readBaseline),[readBaseline]);
 const refreshIfStale=useCallback(()=>{if(Date.now()-freshAt.current>=30000)void loadBaseline();},[loadBaseline]);
 const hasBaseline=Array.isArray(baseline);
 const activeBaseline=(baseline??[]).filter(row=>/^CP-\d+$/.test(row.item_code||''));
 async function saveBaseline(row:PurchaseBaselineRow,action:BaselineAction,values:Record<string,string|number|null>={}){
  const result=await operationDeadline(signal=>supabase.rpc('manage_purchase_catalog_item' as never,{
   p_store_id:store.id,p_row:row.source_row,p_revision:row.revision??0,p_action:action,p_values:values,
  } as never).abortSignal(signal));
  if(result.error){
   if(result.error.code==='40001'){void loadBaseline();throw Error('品項已被更新，請關閉後再開啟核對。');}
   throw Error('變更未確認，請重新開啟價格表後核對。');
  }
  if(!Array.isArray(result.data))throw Error('變更未確認，請重新開啟價格表後核對。');
  setBaseline(result.data as PurchaseBaselineRow[]);
 }

 async function createBaseline(item:NewPurchaseCatalogItem,requestId:string){
  const result=await operationDeadline(signal=>supabase.rpc('create_purchase_catalog_item' as never,{
   p_store_id:store.id,p_item:item,p_request_id:requestId,
  } as never).abortSignal(signal));
  if(result.error?.message.includes('DUPLICATE_CATALOG_ITEM')){
   void loadBaseline();throw Error('使用中或歷史紀錄已有相同品項，請沿用原品號。');
  }
  if(result.error?.code==='42501')throw Error('目前帳號沒有新增品項的權限。');
  if(result.error||!Array.isArray(result.data))throw Error('新增未確認，請重試。');
  setBaseline(result.data as PurchaseBaselineRow[]);
 }
 const [catalog,setCatalog]=useState<PriceSheetData>(emptyPriceSheet),[loaded,setLoaded]=useState(false),[error,setError]=useState(''),[user,setUser]=useState(''),[syncing,setSyncing]=useState(false);
 const [supplierProfiles,setSupplierProfiles]=useState<PriceSupplierProfile[]>([]);
 const [countDisplay,setCountDisplay]=useState<ReadonlyMap<string,CountDisplay>>();
 const cloudDraft=useMemo(()=>({read:async()=>{const {data,error}=await supabase.rpc('baihuayuan_sheet_draft' as never,{p_store_id:store.id,p_scope:'ingredient',p_month:'all'} as never);if(error)throw error;const d=data as unknown as {token:string;rows:[string,PriceSheetEdit][]}|null;return d?{token:d.token,edits:Object.fromEntries(d.rows)}:null;},save:async(edits:Record<string,PriceSheetEdit>,expected:string|null,token:string)=>{const {data,error}=await supabase.rpc('baihuayuan_sheet_draft' as never,{p_store_id:store.id,p_scope:'ingredient',p_month:'all',p_action:'save',p_rows:Object.entries(edits),p_expected:expected,p_token:token} as never);if(error)throw error;return data as unknown as {token:string};}}),[store.id]);
 const rpc=useCallback(async(action:string,payload:Record<string,unknown>={},request:string|null=null)=>{const {data,error}=await supabase.rpc('baihuayuan_ingredient_prices' as never,{p_store_id:store.id,p_action:action,p_data:payload,p_request_id:request} as never);if(error)throw error;return data;},[store.id]);
 const readLatest=useCallback(async()=>{
  lastAttempt.current=Date.now();
  if(mounted.current)setSyncing(true);
  const read=async()=>{
   const result=await operationDeadline(signal=>supabase.rpc((sharedStore?'catalog_supply_index':'baihuayuan_ingredient_prices') as never,{p_store_id:store.id,p_action:'read'} as never).abortSignal(signal))
    .catch(error=>{throw priceReadError(error);});
   if(result.error)throw priceReadError(result.error,result.status);
   const data=result.data as unknown as PriceSheetData|null;
   if(!data||typeof data.can_price!=='boolean'||!Array.isArray(data.ingredients)||!Array.isArray(data.suppliers)
     ||!Array.isArray(data.supply_states)||!Array.isArray(data.supply_events))throw new PriceReadError('unavailable');
   return data;
  };
  try {
   const data=await read().catch(error=>{
    if(mounted.current&&error instanceof PriceReadError&&error.issue==='connection')return read();
    throw error;
   });
   if(mounted.current){setCatalog(data);setLoaded(true);setError('');}
  } catch(e) {
   if(mounted.current)setError(e instanceof PriceReadError?e.message:readMessages.unavailable);
   throw e;
  } finally {if(mounted.current)setSyncing(false);}
 },[store.id,sharedStore]);
 // This factory stores the callback; it never invokes it or reads refs during render.
 // eslint-disable-next-line react-hooks/refs
 const reload=useMemo(()=>coalescedRead(readLatest),[readLatest]);
 useEffect(()=>{
  mounted.current=true;
  void supabase.auth.getUser().then(({data})=>{if(mounted.current)setUser(data.user?.id||'');});
  if(store.role==='STAFF'||sharedStore)return()=>{mounted.current=false;};
  const refresh=()=>{if(document.visibilityState==='visible'&&Date.now()-lastAttempt.current>=30000)void reload().catch(()=>{});};
  void reload().catch(()=>{});
  window.addEventListener('focus',refresh);
  const timer=setInterval(refresh,60000);
  return()=>{mounted.current=false;window.removeEventListener('focus',refresh);clearInterval(timer);};
 },[reload,store.role,sharedStore]);
 useEffect(()=>{
  if(sharedStore&&hasBaseline&&store.role!=='STAFF')void reload().catch(()=>{});
 },[sharedStore,hasBaseline,store.role,reload]);
 useEffect(()=>{
  if(!sharedStore||store.role==='STAFF')return;
  const timer=window.setTimeout(()=>void loadBaseline(),0);
  return()=>window.clearTimeout(timer);
 },[sharedStore,store.role,loadBaseline]);
 useEffect(()=>{
  if(sharedStore||!loaded||store.role==='STAFF'||!canData(store,'SUPPLIERS'))return;
  const controller=new AbortController();
  const refresh=async()=>{
   try{
    const result=await operationDeadline(signal=>supabase.rpc('app_workspace',{
     p_store_id:store.id,p_section:'suppliers',p_filter:{},
    }).abortSignal(AbortSignal.any([signal,controller.signal])));
    if(result.error||controller.signal.aborted)return;
    const data=result.data as unknown as {suppliers?:PriceSupplierProfile[]};
    if(Array.isArray(data?.suppliers))setSupplierProfiles(data.suppliers);
   }catch{/* Ingredient prices remain available independently of directory metadata. */}
  };
  const refreshOnFocus=()=>{if(document.visibilityState==='visible')void refresh();};
  void refresh();
  window.addEventListener('focus',refreshOnFocus);
  return()=>{controller.abort();window.removeEventListener('focus',refreshOnFocus);};
 },[loaded,store,sharedStore]);
 useEffect(()=>{
  if(sharedStore||!loaded||!backoffice||tab!=='prices'||store.role==='STAFF')return;
  const controller=new AbortController();
  void operationDeadline(async signal=>{
   const cancel=AbortSignal.any([signal,controller.signal]);
   const [identities,products]=await Promise.all([
    supabase.rpc('get_count_ingredient_names' as never,{p_store_id:store.id} as never).abortSignal(cancel),
    supabase.rpc('get_pilot_inventory_catalog',{p_store_id:store.id}).abortSignal(cancel),
   ]);
   if(!identities.error&&!products.error&&!cancel.aborted)
    setCountDisplay(countDisplayByCode((identities.data||[]) as unknown as CountIngredientName[],(products.data||[]) as unknown as CatalogItem[]));
  }).catch(()=>{});
  return ()=>controller.abort();
 },[backoffice,loaded,store.id,store.role,tab,sharedStore]);
 async function save(action:string,data:Record<string,unknown>,request:string){
  try{await rpc(action,data,request);}
  catch(e){const raw=e instanceof Error?e.message:String((e as {message?:string})?.message||e);if(/SUPPLY_STOPPED_REVIEW_REQUIRED/.test(raw))throw Error('此食材或供應商曾停用，請先查看紀錄並確認恢復。');if(/INGREDIENT_DUPLICATE_LINK_CONFLICT/.test(raw))throw Error('品項已有共用連結或停供紀錄，請先核對編碼管理。');if(/INVALID_INGREDIENT_DUPLICATE/.test(raw))throw Error('請核對所選品項的規格、單位和分類。');if(/REVISION_CONFLICT/.test(raw))throw Error('資料已由其他人修改，請重新同步後核對；您的輸入仍保留。');throw Error(appError(e));}
  // A committed write is successful even when the follow-up read fails.
  await reload(true).catch(()=>{if(mounted.current)setError('修改已儲存，但最新資料尚未讀取成功，請重新同步。');});
 }
 async function saveRecipeAlias(id:string,alias:string,previous:string|undefined,requestId:string){
  async function names(payload?:ReturnType<typeof recipeAliasUpdate>){
   try{
    return await operationDeadline(async signal=>{
     const result=await supabase.rpc('baihuayuan_ingredient_names' as never,{
      p_store_id:store.id,p_ingredient_id:id,...(payload?{p_data:payload,p_request_id:requestId}:{}),
     } as never).abortSignal(signal);
     if(result.error)throw result.error;
     return result.data as unknown as IngredientUsageNames;
    });
   }catch(e){throw Error(usageNamesError(e));}
  }
  const current=await names();
  const payload=recipeAliasUpdate(current,alias,previous);
  const saved=payload?await names(payload):current;
  if(mounted.current)setCatalog(old=>({...old,ingredients:old.ingredients.map(row=>
   (row.canonical_ingredient_id||row.id)===saved.id?{...row,recipe_aliases:saved.recipe_aliases}:row)}));
  await reload(true).catch(()=>{if(mounted.current)setError('別名已儲存，最新食材資料暫時讀取不到。');});
 }
 const supply=useMemo(()=>sharedStore&&baseline&&loaded?catalogSupplyIndex(baseline,catalog):undefined,[sharedStore,baseline,catalog,loaded]);
 const selected=activeBaseline.find(r=>r.source_row===supplyRow);
 if(store.role==='STAFF')return <p role="alert">請使用主管或行政帳號查看食材價格。</p>;
 return <div className="recipe-workspace ingredient-prices-workspace"><div className={tab==='prices'?'price-hub-reading':undefined}>
 <div className="code-tabs" role="tablist" aria-label="食材價格表功能">{[['prices','食材價格'],['changes','價格漲跌']].map(([id,label])=><button key={id} role="tab" aria-selected={tab===id} onClick={()=>{setTab(id);if(sharedStore)refreshIfStale();else void reload().catch(()=>{});}}>{label}</button>)}</div>
 <header className="price-hub-heading">
  {sharedStore&&tab==='prices'?<div className="shared-price-title">
   <div><h1>百花猿食材價格表</h1><span>BeApe × Gras</span></div>
   <p>兩店共用料號、品名、規格及進價，進貨、庫存與盤點分店管理。</p>
  </div>:<h1>{tab==='changes'&&sharedStore?'價格漲跌':'食材價格表'} {tab==='prices'&&hasBaseline&&<small className="sheet-count">{new Set(activeBaseline.filter(r=>!r.archived).map(r=>r.pack_code||r.item_code||r.source_row)).size} 項使用中</small>}</h1>}
  {tab==='prices'&&hasBaseline&&<nav className="price-sheet-tabs" aria-label="共用價格表範圍">
  <button type="button" aria-pressed={priceView==='current'} onClick={()=>{setPriceView('current');refreshIfStale();}}>使用中</button>
  <button type="button" aria-pressed={priceView==='history'} onClick={()=>{setPriceView('history');refreshIfStale();}}>歷史紀錄</button>
 </nav>}
 {tab==='prices'&&<RecipeRowMenu label="食材價格表更多操作"><button type="button" onClick={()=>setTab('codes')}>跨店品項核對</button></RecipeRowMenu>}
 <button className="recipe-back" onClick={tab==='codes'?()=>setTab('prices'):onBack}><ArrowLeft size={16}/>{tab==='codes'?'返回食材價格':'返回首頁'}</button></header>
 {error&&!syncing&&<div className="recipe-alert" role="alert">{error}{loaded&&'目前保留已顯示的資料與編輯內容。'}<button className="text-button" onClick={()=>void reload().catch(()=>{})}>重新同步</button></div>}
 {tab==='codes'&&<CodeManagement embedded store={store} onBack={onBack} onPrices={()=>setTab('prices')} onRecipes={()=>{}} onProducts={()=>{}}/>}
 {!loaded&&(!error||syncing)&&!sharedStore&&tab!=='prices'&&tab!=='codes'&&<p role="status">讀取紀錄中…</p>}
 {selected&&supply&&<SupplyRecords key={selected.source_row} data={catalog} members={supply.rows.get(selected.source_row)||[]} code={selected.item_code!} label={selected.display_name||selected.item_name} supplier={selected.supplier_name} save={save} disabled={!!error||!selected.can_manage||!!selected.archived} onClose={()=>showSupply(undefined)}/>}
 {tab==='changes'&&sharedStore&&hasBaseline&&<CatalogPriceChanges items={activeBaseline} storeId={store.id}
  onReview={(start,end,review)=>setBaseline(prev=>prev?.map(item=>({...item,
   purchase_history:item.purchase_history?.map(p=>p.token===end?{...p,reviews:{...p.reviews,[start]:review}}:p)
  }))??prev)}/>}
 {(tab==='changes'||tab==='prices')&&sharedStore&&hasBaseline&&baselineError&&<p role="alert">{baselineError}目前顯示上次讀取的資料。<button onClick={()=>void loadBaseline()}>重試</button></p>}
 {tab==='changes'&&!sharedStore&&loaded&&<PriceChanges data={catalog} codes={supply?.display}/>}
 {(tab==='prices'||tab==='changes')&&sharedStore&&!hasBaseline&&<p role="status">{baselineError||'讀取共用清單…'}{baselineError&&<button type="button" onClick={()=>void loadBaseline()}>重新讀取</button>}</p>}

 {tab==='prices'&&hasBaseline&&priceView==='current'&&<PurchaseBaselineTable onSupply={supply?showSupply:undefined} stopped={supply?.stopped} storeId={store.id} onCatalog={setBaseline} rows={activeBaseline} storeName={store.name} save={saveBaseline} create={baseline.some(row=>row.can_manage)?createBaseline:undefined} saveUnits={async changes=>{
 const result=await operationDeadline(signal=>supabase.rpc('save_catalog_units' as never,{p_store_id:store.id,p_changes:changes} as never).abortSignal(signal));
 if(result.error||!Array.isArray(result.data))throw Error('換算未儲存');
 setBaseline(result.data as PurchaseBaselineRow[]);
 }}/>}
 {tab==='prices'&&hasBaseline&&priceView==='history'&&<PurchaseBaselineTable onSupply={supply?showSupply:undefined} stopped={supply?.stopped} storeId={store.id} onCatalog={setBaseline} rows={activeBaseline} storeName={store.name} archived save={saveBaseline}/>}
 {!sharedStore&&<div hidden={tab!=='prices'}>{user&&<IngredientPriceSheet backoffice={backoffice} countDisplay={countDisplay} posStoreId={store.business_type==='SINGLE_RESTAURANT'&&['BeApe','Gras'].includes(store.name)?store.id:undefined} cloudDraft={cloudDraft} key={`${store.id}:${user}`} draftKey={`ingredient-sheet:${store.id}:${user}`} data={catalog} supplierProfiles={supplierProfiles} loaded={loaded} failed={!!error} syncing={syncing} canExport={canExportData(store)} save={save} saveRecipeAlias={saveRecipeAlias} registerLeave={registerLeave}/>}</div>}
 </div></div>;
}
