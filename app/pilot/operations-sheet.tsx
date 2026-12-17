'use client';
import {InventoryLinkDialog,productId,type LinkControl} from './inventory-links';
import {inventoryValuationDraft,type InventoryValuationChoice} from '@/lib/inventory-valuation';
import {clearChangedAutomaticUnit} from '@/lib/cost-price';
import {usesPackageSpecification,formatPurchaseSpecification} from '@/lib/purchase-specification';
import {Fragment,useCallback,useEffect,useRef,useState,type ReactNode} from 'react';
import {exportRows} from './reports-workspace';
import {groupedInventoryImport} from '@/lib/inventory-workbook';
import {moneyAmount,measureUnit,measureOptions,sheetRowInDateRange,sortReceiptSheetRows,summarizeReceiptSheetRows,sortInventorySheetRows,type ReceiptSheetSortKey,sheetFingerprint,sheetImports,sheetNumber,changeSheetValues,changeReceiptSheetValues,sheetPage,type SheetColumn,type SheetRow,type SheetValues} from '@/lib/operations-sheet';
import {receiptCategoryOptions} from '@/lib/receipt-categories';
import {receiptHandling,receiptHandlingLabels} from '@/lib/receipt-review';
import {workspaceStorage} from '@/lib/workspace-storage';
import {sheetDraftKey,readSheetDraft,writeSheetDraft,draftStorageMessage,type SheetDraft} from '@/lib/operations-sheet-draft';
import {WorkDateRangePicker,WorkDayPicker,WorkMonthPicker} from './work-date-picker';
import type {WorkDateRange} from '@/lib/work-date-selection';
import WorkspaceEditDialog from './workspace-edit-dialog';
import './operations-sheet.css';
import './report-table.css';
import './backoffice-stock-display.css';
import {distinctCountName,groupStockRows,stockCategory} from '@/lib/backoffice-stock-display';
export type SheetProps={inventoryReceiptPartial?:boolean;inventoryLinks?:LinkControl;receiptSummary?:{active:boolean;onChange:(active:boolean)=>void};onInventoryValuation?:(row:SheetRow,apply?:(choice:InventoryValuationChoice)=>void)=>void;onInventoryPriceSource?:(batchId:string)=>void;onAdd?:()=>void;addLabel?:string;submitEligible?:(row:SheetRow)=>boolean;submitBatchKey?:(row:SheetRow)=>string;autoRefresh?:boolean;reportDate?:string|null;nameBadge?:(row:SheetRow)=>ReactNode;inventoryLayout?:boolean;inventoryBackoffice?:boolean;inventoryOpening?:{visible:boolean;onChange:(visible:boolean)=>void};reportLabel?:string;reportSummary?:(rows:SheetRow[])=>ReactNode;compactDetails?:boolean;cloudDraft?:{read:()=>Promise<SheetDraft|null>;save:(rows:SheetRow[],expected:string|null,token:string)=>Promise<SheetDraft>};userId:string;title:string;scope:string;rows:SheetRow[];columns:SheetColumn[];defaults:SheetValues;loading:boolean;error:string;month:string;dateRange?:WorkDateRange;onDateRange?:(range:WorkDateRange)=>void;onMonth:(month:string)=>void;onRefresh:()=>Promise<void>;onExport?:(rows:SheetRow[])=>Promise<void>;onSave:(row:SheetRow)=>Promise<void>;onRemove:(rows:SheetRow[],restore:boolean)=>Promise<void>;registerLeave?:(guard:(()=>Promise<boolean>)|null)=>void;summary?:ReactNode;special?:ReactNode;readOnly?:boolean;canExport?:boolean;deleteNote?:string;onSubmit?:(rows:SheetRow[])=>Promise<void>;onPrice?:(rows:SheetRow[])=>Promise<SheetRow[]>;onSource?:(row:SheetRow)=>void;openReceiptEditor?:boolean};
export default function OperationsSheet(p:SheetProps){
 const [saveProgress,setSaveProgress]=useState('');
 const [onlyMissing,setOnlyMissing]=useState(false),[draftView,setDraftView]=useState(false);
 const [zone,setZone]=useState('');
 const [filters,setFilters]=useState<Record<string,string>>({});
 const [query,setQuery]=useState(''),[state,setState]=useState('LIVE'),[editing,setEditing]=useState(false),[drafts,setDrafts]=useState<Record<string,SheetRow>>({}),[selected,setSelected]=useState<string[]>([]),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const desktopInventoryReading=!!p.inventoryBackoffice&&!editing;
 const inventoryGroup=(row:SheetRow)=>({
  supplier:row.values.supplier?.trim()||'供應商待確認',
  category:row.values.inventory_category||stockCategory(row.values.category),
 });
 const pendingConversion=(row:SheetRow)=>!row.values.price?.trim()&&(
  row.values.price_pending==='conversion'||row.values.price_source?.startsWith('盤點單位待確認')
 );
 const reportMode=!!p.reportLabel;
 const receiptSorting=p.scope.startsWith('receipt-');
 const movementDetails=!!p.compactDetails&&(p.scope.startsWith('transfer-')||p.scope.startsWith('waste-'));
 const combineQuantityUnit=p.compactDetails&&!receiptSorting;
 const [extraColumns,setExtraColumns]=useState<Record<string,boolean>>({});
 const [page,setPage]=useState(0),[pageSize,setPageSize]=useState(10);
 const [expandedReceiptGroup,setExpandedReceiptGroup]=useState<string|null>(null);
 const scrollRegion=useRef<HTMLDivElement>(null);
 const [sort,setSort]=useState<{key:ReceiptSheetSortKey;direction:'asc'|'desc'}>({key:'date',direction:'desc'});
 function sortHeading(c:SheetColumn){
  const sortable=receiptSorting&&['date','supplier','name'].includes(c.key),active=sortable&&sort.key===c.key;
  const inventoryLabels:Record<string,string>={code:'品號',name:'貨單品名',quantity:'期末庫存',purchase_price:'進價'};
  const label=desktopInventoryReading?inventoryLabels[c.key]||c.label
   :p.inventoryLayout&&editing&&c.key==='purchase_price'?'計價單價':c.label;
  return <th key={c.key} data-column={c.key} aria-sort={sortable?(active?(sort.direction==='asc'?'ascending':'descending'):'none'):undefined}>{combineQuantityUnit&&c.key==='quantity'?'數量／單位':receiptSorting?({category:'品項分類',review_status:'核對'} as Record<string,string>)[c.key]||label:label}{!p.compactDetails&&!p.inventoryLayout&&!receiptSorting&&['purchase_price','price_unit','amount'].includes(c.key)&&<small className="sheet-column-hint">{c.key==='amount'?'自動計算':'自動帶入'}</small>}</th>;
 }
 const filterColumns=p.columns.filter(c=>['supplier','receipt_categories','category','direction','reason'].includes(c.key));
 const [more,setMore]=useState<string|null>(null),[rowEditing,setRowEditing]=useState<string|null>(null);
 const detailKeys=receiptSorting?['specification',...['category','note'].filter(key=>!extraColumns[key])]:p.inventoryLayout?['zone','price_unit','field_note',...(desktopInventoryReading?['note']:[])]:['purchase_price','price_unit','actor','note'];
 const baseColumns=receiptSorting?p.columns.filter(c=>!['receipt_categories','finance_status',...detailKeys].includes(c.key)):p.inventoryLayout?p.columns.filter(c=>!detailKeys.includes(c.key)&&(c.key!=='opening'||p.inventoryOpening?.visible)):p.compactDetails?p.columns.filter(c=>!detailKeys.includes(c.key)&&c.key!=='unit').sort((a,b)=>['date','direction','name','quantity','reason','amount'].indexOf(a.key)-['date','direction','name','quantity','reason','amount'].indexOf(b.key)):p.columns;
 const mainColumns=desktopInventoryReading?['code','name','inventory_spec','purchase_price','opening','quantity','amount'].flatMap(key=>
  key==='inventory_spec'?[{key,label:'規格',readonly:true}]:baseColumns.filter(col=>col.key===key),
 ):baseColumns;
 const detailColumns=p.columns.filter(c=>detailKeys.includes(c.key));
 const showSelection=receiptSorting||!p.compactDetails&&!p.inventoryLayout;
 const showRowActions=receiptSorting||p.compactDetails||p.inventoryLayout;
 const showActionsColumn=showRowActions&&!desktopInventoryReading;
 const tableColumns=mainColumns.length+(showSelection?1:0)+(p.onSource?1:0)+(showActionsColumn?1:0);
 const registerLeave=p.registerLeave;
 const [recovery,setRecovery]=useState<SheetDraft|null>(null),[draftLoaded,setDraftLoaded]=useState(''),[draftStatus,setDraftStatus]=useState('');
 const draftKey=sheetDraftKey(p.userId,p.scope,p.month),draftToken=useRef<string|null>(null);
 const lock=useRef(false),input=useRef<HTMLInputElement>(null),composition=useRef(false),draftRef=useRef<SheetRow[]>([]);
 const dirty=Object.values(drafts).filter(r=>r.fresh||r.inventoryValuation||!p.rows.some(o=>o.id===r.id&&sheetFingerprint(o.values,p.columns)===sheetFingerprint(r.values,p.columns)));
 const dialogRow=!editing&&rowEditing?(drafts[rowEditing]||p.rows.find(row=>row.id===rowEditing)):undefined;
 const dialogDirty=dialogRow?dirty.find(row=>row.id===dialogRow.id):undefined;
 useEffect(()=>{draftRef.current=dirty;});
 const cloudToken=useRef<string|null>(null),cloudReady=useRef(false);
 const [cloudStatus,setCloudStatus]=useState('');
 const cloud=p.cloudDraft;
 useEffect(()=>{if(!cloud)return;let active=true;void cloud.read().then(saved=>{if(!active)return;cloudToken.current=saved?.token||null;cloudReady.current=true;if(saved?.rows.length){if(!draftRef.current.length)setRecovery(local=>local?.rows.length?local:saved);setCloudStatus('系統有已保存草稿，可恢復後繼續；若本機另有修改，優先保留本機版本。');}}).catch(()=>{if(active)setCloudStatus('系統草稿讀取失敗，請重新讀取頁面後再保存草稿；本機輸入仍保留。');});return()=>{active=false;};},[cloud]);
 async function saveCloud(rows:SheetRow[]){if(!cloud)return;if(!cloudReady.current)throw Error('系統草稿尚未讀取，請先重新讀取頁面。');const saved=await cloud.save(rows,cloudToken.current,crypto.randomUUID());cloudToken.current=saved.token;setCloudStatus(rows.length?'草稿已保存至系統，同帳號可換裝置接續；未計入正式金額。':'系統草稿已清除。');}
 async function keepDraft(){if(lock.current||!dirty.length)return;lock.current=true;setBusy(true);setError('');try{await saveCloud(dirty);}catch(e){setError(String(e&&typeof e==='object'&&'message' in e?e.message:e).includes('DRAFT_CHANGED')?'其他裝置已修改草稿，本頁輸入保留，請重新讀取後核對。':e instanceof Error?e.message:'草稿保存失敗，輸入保留。');}finally{lock.current=false;setBusy(false);}}


 useEffect(()=>{let active=true;queueMicrotask(()=>{if(!active)return;try{const saved=readSheetDraft(workspaceStorage(p.userId),draftKey);draftToken.current=saved?.token||null;setRecovery(saved?.rows.length?saved:null);}catch(e){setDraftStatus(draftStorageMessage(e));}setDraftLoaded(draftKey);});return()=>{active=false;};},[p.userId,draftKey]);
 useEffect(()=>{if(draftLoaded!==draftKey||recovery)return;let status='';try{const saved=writeSheetDraft(workspaceStorage(p.userId),draftKey,draftRef.current,draftToken.current);draftToken.current=saved?.token||null;status=saved?'草稿已暫存於此裝置，尚未正式儲存。':'';}catch(e){status=draftStorageMessage(e);}let active=true;queueMicrotask(()=>{if(active)setDraftStatus(status);});return()=>{active=false;};},[drafts,p.rows,p.userId,draftKey,draftLoaded,recovery]);
 const guard=useCallback(async()=>!lock.current&&(!draftRef.current.length||window.confirm('尚有未正式儲存的編輯，確定離開？請先確認草稿暫存狀態。')) ,[]);
 useEffect(()=>{registerLeave?.(guard);const before=(e:BeforeUnloadEvent)=>{if(lock.current||draftRef.current.length){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',before);return()=>{registerLeave?.(null);window.removeEventListener('beforeunload',before);};},[registerLeave,guard]);
 const currentIds=new Set(p.rows.map(r=>r.id));
 const dirtyIds=new Set(dirty.map(r=>r.id));
 function refreshLinkedDraft(draft:SheetRow,current:SheetRow){
  const d=draft.values,v=current.values;
  if(draft.inventoryValuation||d.unit!==v.unit||d.name!==v.name||
    (!d.catalog_basis&&(!v.catalog_basis||d.price?.trim()||d.purchase_price?.trim()||d.price_source==='手動輸入')))return d;
  return {...d,catalog_basis:v.catalog_basis||'',catalog_date:v.catalog_date||'',price:v.price,
   purchase_price:v.purchase_price,price_unit:v.price_unit,price_pending:v.price_pending,
   price_source:v.price_source,price_batch_id:v.price_batch_id,amount:moneyAmount(d.quantity,v.price)};
 }
 const base=[...Object.values(drafts).filter(r=>r.fresh||!currentIds.has(r.id)).map(r=>r.fresh?r:{...r,locked:true}),...p.rows.map(r=>{const draft=drafts[r.id];return draft&&r.id!==dialogRow?.id?{...draft,locked:r.locked,state:r.state,values:p.inventoryLayout?{...refreshLinkedDraft(draft,r),code:r.values.code,catalog_price:r.values.catalog_price,opening:r.values.opening,original_purchase:r.values.original_purchase,supplier:r.values.supplier,supplier_search:r.values.supplier_search,official_name:r.values.official_name,count_alias:r.values.count_alias,inventory_spec:r.values.inventory_spec,inventory_category:r.values.inventory_category}:draft.values}:r;})];
 const zoneMatch=(r:SheetRow)=>!zone||r.values.zone?.split('、').includes(zone);
 const isMissing=(r:SheetRow)=>r.values.amount==null||r.values.amount.trim()===''||desktopInventoryReading&&!!pendingConversion(r);
 const searchable=(r:SheetRow)=>{
  const text=Object.values(r.values).join(' ');
  return desktopInventoryReading?text.normalize('NFKC').toLocaleLowerCase().includes(query.trim().normalize('NFKC').toLocaleLowerCase())
   :text.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
 };
 const rowCategories=(r:SheetRow)=>(r.meta as {receipt_categories?:string[]}|undefined)?.receipt_categories||(r.values.receipt_categories||'').split('、').filter(Boolean);
 const inRange=(r:SheetRow)=>sheetRowInDateRange(r,p.dateRange);
 const periodRows=base.filter(inRange);
 const [pairId,pair]=useState('');
 const [unmatched,filterUnmatched]=useState(false);
 const matches=(r:SheetRow)=>(!unmatched||(!r.values.code&&!r.values.count_excluded))&&zoneMatch(r)&&Object.entries(filters).every(([key,value])=>!value||(key==='receipt_categories'?(value==='__uncategorized'?!rowCategories(r).length:rowCategories(r).includes(value)):key==='inventory_category'?inventoryGroup(r).category===value:key==='supplier'&&p.inventoryBackoffice?inventoryGroup(r).supplier===value:r.values[key]===value));
 const sorted=receiptSorting?sortReceiptSheetRows(base,p.rows,sort.key,sort.direction):p.inventoryLayout?sortInventorySheetRows(base,p.rows):base;
 const visible=sorted.filter(r=>(inRange(r)||dirtyIds.has(r.id))&&matches(r)&&(!draftView||dirtyIds.has(r.id))&&(!onlyMissing||isMissing(r)||editing&&dirtyIds.has(r.id))&&(r.state||'LIVE')===state&&searchable(r));
 const canShowReceiptSummary=receiptSorting&&!!p.receiptSummary&&!editing&&!rowEditing&&!draftView;
 const summaryActive=canShowReceiptSummary&&p.receiptSummary?.active;
 const receiptGroups=summaryActive?summarizeReceiptSheetRows(visible,sort.key,sort.direction):[];
 const summaryPage=sheetPage(receiptGroups,page,pageSize);
 const detailPage=sheetPage(visible,page,pageSize);
 const pagination=summaryActive?summaryPage:detailPage;
 const pageRows=receiptSorting?detailPage.rows:desktopInventoryReading?groupStockRows(visible,inventoryGroup).flatMap(group=>group.items):visible;
 const pageSelectable=pageRows.filter(r=>!r.locked),allSelectable=visible.filter(r=>!r.locked);
 function changePage(next:number){setPage(next);setExpandedReceiptGroup(null);if(scrollRegion.current)scrollRegion.current.scrollTop=0;}
 function changeFilter(key:string,value:string){setFilters(old=>({...old,[key]:value}));changePage(0);}
 function selectPage(checked:boolean){const ids=new Set(pageSelectable.map(r=>r.id));setSelected(old=>checked?[...new Set([...old,...ids])]:old.filter(id=>!ids.has(id)));}
 const chosen=visible.filter(r=>selected.includes(r.id)&&!r.locked);
 const submitRows=p.submitEligible?visible.filter(r=>!r.locked&&p.submitEligible!(r)):chosen;
 const submitCount=p.submitBatchKey?new Set(submitRows.map(p.submitBatchKey)).size:submitRows.length;
 const showCostTotal=p.columns.some(c=>c.key==='amount');
 const costAmounts=showCostTotal?visible.filter(r=>!isMissing(r)).map(r=>Number(r.values.amount.replace(/[,\sNT$]/g,''))).filter(Number.isFinite):[];
 const costTotal=costAmounts.reduce((sum,value)=>sum+value,0);
 const costMissing=showCostTotal?visible.filter(isMissing).length:0;
 const missingLabel=p.scope.startsWith('inventory-')&&visible.some(r=>isMissing(r)&&!r.values.quantity?.trim())?'資料未完整':p.inventoryLayout?visible.some(r=>isMissing(r)&&(p.inventoryBackoffice?pendingConversion(r):r.values.price_source?.startsWith('盤點單位待確認')))?'待核對':'待補價格':'價格未完整';
 const formattedCostTotal=costAmounts.length||!visible.length?`NT$ ${costTotal.toLocaleString('zh-TW',{maximumFractionDigits:2})}`:'';
 const awaitingDraft=draftLoaded!==draftKey||!!recovery;
 useEffect(()=>{if(!p.autoRefresh)return;
  const sync=()=>{if(document.visibilityState!=='visible'||lock.current||p.loading||editing||rowEditing||draftRef.current.length||recovery)return;void refresh();};
  const timer=window.setInterval(sync,30000);window.addEventListener('focus',sync);document.addEventListener('visibilitychange',sync);
  return()=>{window.clearInterval(timer);window.removeEventListener('focus',sync);document.removeEventListener('visibilitychange',sync);};
 // Refresh only between edits; local and recovered drafts always win.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[p.autoRefresh,p.onRefresh,p.loading,editing,rowEditing,recovery]);
 const blocked=!!(p.readOnly||p.loading||p.error||awaitingDraft);
 function recover(){if(!recovery)return;setDrafts(Object.fromEntries(recovery.rows.map(r=>[r.id,r])));setRecovery(null);setEditing(true);setQuery('');setZone('');setFilters({});setOnlyMissing(false);setState('LIVE');changePage(0);setNotice('已恢復草稿，確認內容後再按「儲存變更」。');}
 async function discardRecovery(){if(!window.confirm('捨棄這份尚未儲存的草稿？'))return;try{if(cloud)await saveCloud([]);writeSheetDraft(workspaceStorage(p.userId),draftKey,[],draftToken.current);draftToken.current=null;setRecovery(null);setDraftStatus('');}catch(e){setDraftStatus(draftStorageMessage(e));}}
 async function refresh(){if(lock.current||p.loading)return;lock.current=true;setBusy(true);setError('');try{await p.onRefresh();}catch(e){setError(e instanceof Error?e.message:'讀取失敗，輸入仍保留，請重試。');}finally{lock.current=false;setBusy(false);}}
 function change(row:SheetRow,key:string,value:string){
  const resetPrice=['name','unit','date','from','direction','price','purchase_price','price_unit','content_quantity','content_unit','purchase_specification'].includes(key);
  const inventoryValuation=resetPrice&&row.values[key]!==value?undefined:row.inventoryValuation;
  let values=clearChangedAutomaticUnit((receiptSorting?changeReceiptSheetValues:changeSheetValues)(row.values,key,value),row,key,value);
  if(resetPrice&&value!==row.values[key]&&row.values.catalog_basis){
   values={...values,catalog_basis:'',catalog_date:''};
   if(key==='unit')values={...values,price:'',purchase_price:'',price_unit:value,amount:'',price_source:'待帶入確認進價'};
  }
  if(inventoryValuation)values=inventoryValuationDraft(values,inventoryValuation);
  else if(row.inventoryValuation&&key==='unit')values={...values,price:'',purchase_price:'',price_unit:value,amount:'',price_source:'待帶入確認進價',price_batch_id:''};
  setDrafts(old=>({...old,[row.id]:{...row,meta:resetPrice?{...row.meta as object,costQuote:undefined}:row.meta,inventoryValuation,values,requestId:crypto.randomUUID()}}));
 }
 function openInventoryValuation(row:SheetRow){
  if(!editing){p.onInventoryValuation?.(row);return;}
  p.onInventoryValuation?.(row,choice=>{
   const requestId=crypto.randomUUID();
   setDrafts(old=>{
    const current=old[row.id]||row;
    return {...old,[row.id]:{...current,values:inventoryValuationDraft({...current.values,catalog_basis:'',catalog_date:''},choice),inventoryValuation:choice,requestId}};
   });
  });
 }

 async function autoPrice(row:SheetRow){if(!p.onPrice||lock.current||blocked||row.inventoryValuation||row.values.price!==''||row.values.purchase_price||!row.values.name||!row.values.unit)return;const snapshot=JSON.stringify(row.values);try{const [priced]=await p.onPrice([row]);setDrafts(old=>{const current=old[row.id];return current&&current.requestId===row.requestId&&JSON.stringify(current.values)===snapshot?{...old,[row.id]:priced}:old;});}catch{setNotice('進價暫時無法帶入，輸入已保留；可稍後重新編輯該列，或直接填寫進價。');}}
 function add(){if(p.onAdd){p.onAdd();return;}const id=crypto.randomUUID();setState('LIVE');setQuery('');setZone('');setFilters({});setOnlyMissing(false);setEditing(true);changePage(0);setDrafts(old=>({...old,[id]:{id,values:{...p.defaults},fresh:true,state:'LIVE',requestId:id}}));}
 async function cancel(){
  if(lock.current||(dialogRow?!!dialogDirty:dirty.length>0)&&!window.confirm('取消尚未儲存的修改？'))return;
  if(cloud&&(!dialogRow||dialogDirty&&cloudToken.current)){
   lock.current=true;setBusy(true);
   try{await saveCloud(dialogRow?dirty.filter(row=>row.id!==dialogRow.id):[]);}
   catch{setError('系統草稿尚未清除，輸入保留，請重試。');return;}
   finally{lock.current=false;setBusy(false);}
  }
  if(dialogRow)setDrafts(old=>{const next={...old};delete next[dialogRow.id];return next;});
  else setDrafts({});
  composition.current=false;setEditing(false);setRowEditing(null);setError('');setNotice('');
 }
 async function save(){if(lock.current||blocked)return;if(composition.current){setError('文字尚在選字，請完成選字或點一下其他欄位，再按儲存。');return;}lock.current=true;setBusy(true);setError('');setNotice('');const targets=dialogRow?(dialogDirty?[dialogDirty]:[]):dirty;setSaveProgress(`正在儲存 0／${targets.length} 筆`);let saved=0;let remaining=[...dirty];
  try{for(const row of targets){const original=p.rows.find(r=>r.id===row.id);if(!row.fresh&&(!original||original.locked||original.state==='REMOVED'))throw Error(`「${row.values.name||'此筆資料'}」目前已移除、鎖定或不在${p.dateRange?'目前載入的期間':'此月份'}，草稿保留，請核對資料狀態。`);for(const col of p.columns){if(col.required&&!row.values[col.key]?.trim())throw Error(`「${col.label}」尚未填寫。`);if(col.type==='number')sheetNumber(row.values[col.key]||'');}setSaveProgress(`正在儲存 ${saved+1}／${targets.length} 筆：${row.values.name}`);await p.onSave(row);saved++;remaining=remaining.filter(draft=>draft.id!==row.id);setDrafts(old=>{const next={...old};delete next[row.id];return next;});}setEditing(false);setRowEditing(null);setNotice(`已儲存 ${saved} 筆。`);if(cloud&&cloudReady.current)try{await saveCloud(remaining);}catch{setCloudStatus('正式資料已儲存，但系統草稿清理失敗；請勿在其他裝置重複提交，重新核對草稿。');}await p.onRefresh();}
  catch(e){if(saved){if(cloud&&cloudReady.current)try{await saveCloud(remaining);}catch{setCloudStatus('部分資料已儲存，系統草稿未同步，請核對後重試。');}try{await p.onRefresh();}catch{/* Keep the original save error and all remaining inputs. */}}const failed=targets[saved];setError(`${failed?`「${failed.values.date||''} ${failed.values.name||'此筆資料'}」：`:''}${e instanceof Error?e.message:'儲存未確認，請重試。'} 已完成 ${saved} 筆，其餘輸入保留；重試不會重複建立已成功資料。`);}
  finally{lock.current=false;setBusy(false);setSaveProgress('');}
 }
 async function remove(targets=chosen){if(lock.current||p.readOnly||p.loading||p.error||!targets.length)return;const restore=state==='REMOVED';if(!window.confirm(restore?`還原 ${targets.length} 筆？`:`將 ${targets.length} 筆移至已移除？${p.deleteNote||'歷史紀錄會保留。'}`))return;lock.current=true;setBusy(true);setError('');try{const saved=targets.filter(r=>!r.fresh);if(saved.length)await p.onRemove(saved,restore);setDrafts(old=>Object.fromEntries(Object.entries(old).filter(([id])=>!targets.some(r=>r.id===id))));setSelected([]);await p.onRefresh();}catch(e){setError(e instanceof Error?e.message:'操作未完成，請重試。');}finally{lock.current=false;setBusy(false);}}
 async function submit(){if(lock.current||p.readOnly||p.loading||p.error||dirty.length||!submitRows.length||!p.onSubmit)return;lock.current=true;setBusy(true);setError('');try{await p.onSubmit(submitRows);setSelected([]);setNotice('已加入對帳單。');await p.onRefresh();}catch(e){setError(e instanceof Error?e.message:'加入對帳單未完成，請重試。');await p.onRefresh();}finally{lock.current=false;setBusy(false);}}
 async function importFiles(files:FileList|null){if(!files?.length||lock.current||blocked)return;lock.current=true;setBusy(true);setError('');try{const XLSX=await import('xlsx');const records:Record<string,unknown>[]=[];for(const file of Array.from(files)){if(!/\.(xlsx?|csv)$/i.test(file.name))throw Error('請使用 Excel 或 CSV。');const book=XLSX.read(await file.arrayBuffer(),{type:'array',cellDates:false});const grouped=p.onExport?groupedInventoryImport(XLSX,book):null;if(grouped)records.push(...grouped);else for(const name of book.SheetNames)records.push(...XLSX.utils.sheet_to_json<Record<string,unknown>>(book.Sheets[name],{defval:'',raw:false}));}if(records.length>2000)throw Error('每次最多匯入 2,000 列。');const result=sheetImports(records,p.columns,periodRows,p.defaults,()=>crypto.randomUUID());setDrafts(old=>({...old,...Object.fromEntries(result.rows.map(r=>[r.id,r]))}));setQuery('');setZone('');setFilters({});setOnlyMissing(false);setState('LIVE');setEditing(true);changePage(0);if(receiptSorting)setDraftView(true);setNotice(`匯入預覽 ${result.rows.length} 筆，略過 ${result.skipped} 筆重複資料；確認表格後按「儲存變更」才會建檔。`);}catch(e){setError(e instanceof Error?e.message:'檔案讀取失敗。');}finally{lock.current=false;setBusy(false);if(input.current)input.current.value='';}}
 async function download(template=false,selectedOnly=!receiptSorting){
  if(lock.current||p.loading||p.error||p.canExport===false&&!template)return;
  if(!template&&(dirty.length||recovery)&&!window.confirm('有尚未儲存的修改。此次只匯出已儲存版本，不包含草稿修改與新增列，是否繼續？'))return;
  const persistedVisible=p.rows.filter(r=>inRange(r)&&matches(r)&&(!onlyMissing||isMissing(r))&&(r.state||'LIVE')===state&&searchable(r));
  const persisted=selectedOnly&&chosen.length?p.rows.filter(r=>inRange(r)&&chosen.some(c=>c.id===r.id)):persistedVisible;
  if(!template&&!persisted.length){setError('目前沒有可匯出的已儲存資料；新增列請先儲存。');return;}
  lock.current=true;setBusy(true);setError('');
  try{
   if(!template&&p.onExport){await p.onExport(persisted);return;}
   const rows=template?[{...Object.fromEntries(p.columns.filter(c=>!c.readonly).map(c=>[c.label,''])),...(p.columns.some(c=>c.pricingBasis)?{'包裝規格':''}:{})}]:persisted.map(r=>({'資料編號':r.id,...Object.fromEntries(p.columns.map(c=>[c.label,r.values[c.key]??''])),...(p.columns.some(c=>c.pricingBasis)?{'包裝規格':r.values.purchase_specification||''}:{})}));
   await exportRows(rows,'xlsx',`${p.title}_${template?'匯入範本':p.month}`);
  }catch(e){
   const message=e instanceof Error?e.message:'';
   setError(message==='INVENTORY_EXPORT_CODES_UNAVAILABLE'?'食材編碼未能載入，請重試匯出。':
    message==='INVENTORY_EXPORT_SUPPLIERS_UNAVAILABLE'?'供應商主檔未能載入，請重試匯出。':
    message==='DATA_EXPORT_REQUIRED'?'目前身分沒有此門市的匯出權限。':'匯出失敗，請重試。');
  }finally{lock.current=false;setBusy(false);}
 }

 function isRowEditing(row:SheetRow){return editing||!!((p.compactDetails||receiptSorting)&&(rowEditing===row.id&&!dialogRow||row.fresh));}
 const canEditCell=(row:SheetRow,col:SheetColumn)=>!p.readOnly&&!col.readonly&&(!col.editable||col.editable(row))&&!row.locked&&state!=='REMOVED';
 function cell(row:SheetRow,col:SheetColumn,inDialog=false){
  const editable=(inDialog||isRowEditing(row))&&canEditCell(row,col);
  const isUnit=col.key==='unit'||col.key==='price_unit'||col.key==='content_unit';
  const value=isUnit?measureUnit(row.values[col.key]):row.values[col.key]||(col.key==='purchase_specification'?formatPurchaseSpecification(row.values.content_quantity,row.values.content_unit):'');
  const label=`${row.values.name||'新增'} ${p.inventoryLayout&&col.key==='purchase_price'?'計價單價':col.label}`;
  const compositionEvents={onCompositionStart:()=>{composition.current=true;},onCompositionEnd:()=>{composition.current=false;},onBlur:()=>{composition.current=false;void autoPrice(row);}};
  return <>{editable?<>{col.pricingBasis?<div className="sheet-price-basis"><select aria-label={`${row.values.name||'新增'} 計價單位`} value={measureUnit(row.values.price_unit)} disabled={busy||p.loading} onChange={e=>change(row,'price_unit',e.target.value)}><option value="">請選擇</option>{measureOptions([...(col.options||[]),row.values.price_unit]).map(v=><option key={v} value={v}>{v}</option>)}</select>{usesPackageSpecification(row.values.price_unit||'')&&<input aria-label={`${row.values.name||'新增'} 包裝規格`} placeholder="例如 750ml，可後補" value={row.values.purchase_specification||formatPurchaseSpecification(row.values.content_quantity,row.values.content_unit)} disabled={busy||p.loading} onCompositionStart={()=>composition.current=true} onCompositionEnd={()=>composition.current=false} onBlur={()=>{composition.current=false;}} onChange={e=>change(row,'purchase_specification',e.target.value)}/>}</div>:col.select?<select aria-label={label} value={value} disabled={busy||p.loading} onBlur={compositionEvents.onBlur} onChange={e=>change(row,col.key,e.target.value)}><option value="">請選擇</option>{(isUnit?measureOptions([...(col.options||[]),value]):[...new Set([...(col.options||[]),...(value?[value]:[])])]).map(v=><option key={v} value={v}>{v}</option>)}</select>:col.type==='date'?<WorkDayPicker label={label} value={value} disabled={busy||p.loading} onChange={next=>change(row,col.key,next)}/>: (receiptSorting||inDialog)&&col.key==='note'?<textarea aria-label={label} rows={2} value={value} disabled={busy||p.loading} {...compositionEvents} onChange={e=>change(row,col.key,e.target.value)}/>:<input aria-label={label} list={col.options?`${p.scope}-${col.key}`:undefined} placeholder={col.placeholder} type={col.type||'text'} step={col.type==='number'?'any':undefined} value={value} disabled={busy||p.loading} {...compositionEvents} onChange={e=>change(row,col.key,e.target.value)}/>}</>:col.key==='amount'&&row.values.amount===''&&row.values.price_source?<small title={row.values.price_source}>{row.values.price_source}</small>:receiptSorting&&col.key==='review_status'?<span className={`receipt-list-progress ${row.values[col.key]==='已完成核對'?'reviewed':row.values[col.key]==='待核對'||row.values[col.key]==='待建檔'?'pending':'finance'}`}>{row.values[col.key]}</span>:col.display?col.display(row):value}{col.key==='name'&&p.nameBadge?.(row)}</>;
 }
 function canValueInventory(row:SheetRow){
  return p.onInventoryValuation&&!blocked&&!busy&&!rowEditing&&!row.locked&&!row.fresh&&state==='LIVE'&&(editing||isMissing(row))&&Number(row.values.quantity)>0;
 }
 const pairing=pairId?p.rows.find(r=>r.id===pairId):undefined;
 const unpaired=pairing?visible.filter(r=>!r.fresh&&r.state==='LIVE'&&!r.values.code&&!r.values.count_excluded&&productId(r)&&productId(r)!==productId(pairing)):[];
 const pendingIds=new Set(unpaired.map(r=>r.id));
 const following=pairing?(visible.slice(visible.findIndex(v=>v.id===pairId)+1).find(r=>pendingIds.has(r.id))||unpaired[0]):undefined;
 function mainCell(row:SheetRow,col:SheetColumn){
  if(col.key==='code'&&p.inventoryLinks&&!row.fresh){
   const code=row.values.code;
   if(!p.inventoryLinks.data?.editable||!productId(row)||row.state!=='LIVE')return code||'—';
   return <button type="button" className="stock-link-code" disabled={busy||p.loading}
    title={code?'修改配對 '+(row.values.catalog_price||''):'對應食材價格表'}
    aria-label={row.values.name+(code?' 修改配對 '+code:' 配對')} onClick={()=>pair(row.id)}>{code||'配對'}</button>;
  }
  if(desktopInventoryReading){
   const {name,official_name,count_alias,inventory_spec,unit,quantity,price,amount,price_source,original_purchase}=row.values;
   if(col.key==='name'){
    const formal=official_name||name;
    const alias=distinctCountName(formal,count_alias||name);
    return <><button type="button" className="inventory-name-details" aria-label={`${formal} 更多明細`} aria-expanded={more===row.id||!!row.fresh}
     onClick={()=>setMore(more===row.id?null:row.id)}><strong className="inventory-formal-name">{formal}</strong></button>{alias&&<small className="stock-count-alias">門市別名　{alias}</small>}</>;
   }
   if(col.key==='inventory_spec')return inventory_spec||'—';
   if(col.key==='quantity')return quantity?.trim()?<>
    <strong className="inventory-result-number">{Number(quantity).toLocaleString('zh-TW',{maximumFractionDigits:8})}</strong>{' '}
    <span className="inventory-result-unit">{measureUnit(unit)}</span>
   </>:'—';
   if(col.key==='purchase_price'){
    const conversion=pendingConversion(row);
    if(price?.trim()&&!conversion){
     const purchaseUnit=measureUnit(row.values.receipt_unit||unit);
     const raw=row.values.receipt_price||price;
     return <>{Number(raw).toLocaleString('zh-TW',{maximumFractionDigits:8})}{purchaseUnit&&purchaseUnit!==measureUnit(unit)&&<span className="inventory-result-unit">／{purchaseUnit}</span>}</>;
    }
    if(row.values.code&&!row.locked&&p.inventoryLinks?.pending)return '讀取進價中…';
    const status=conversion?(row.values.catalog_basis?'待換算':'單位待核'):'待補價';
    const purchase=original_purchase||price_source?.split(' · 原進價 ')[1];
    return <div title={price_source||undefined}>
     {canValueInventory(row)?<button type="button" className="sheet-link inventory-price-pending" onClick={()=>openInventoryValuation(row)}>{status}</button>:<strong className="inventory-price-pending">{status}</strong>}
     {conversion&&purchase&&<small className="inventory-original-price">原進價 {purchase}</small>}
    </div>;
   }
   if(col.key==='amount')return isMissing(row)?'—':<>
    <span className="inventory-result-unit">NT$</span>{' '}
    <strong className="inventory-result-number">{Number(amount).toLocaleString('zh-TW',{maximumFractionDigits:2})}</strong>
   </>;
  }

  if(movementDetails&&col.key==='amount'&&!isMissing(row)&&row.values.price?.trim()){
   const price=Number(row.values.price).toLocaleString('zh-TW',{maximumFractionDigits:6});
   return <div title={row.values.price_source||undefined}>{cell(row,col)}<div className="sheet-column-hint"><small>NT$ {price}／{measureUnit(row.values.unit)}</small></div></div>;
  }
  if(p.inventoryLayout&&col.key==='supplier'&&!row.values.supplier?.trim()&&!row.fresh)return '供應商待確認';
  if(p.inventoryLayout&&col.key==='amount'&&row.values.quantity?.trim()&&isMissing(row)){
   const source=row.values.price_source||'';
   const conversion=row.values.price_pending==='conversion';
   const label=conversion||source.startsWith('盤點單位待確認')?'待換算':'待補價';
   if(conversion&&!editing&&canValueInventory(row))return <button type="button" className="sheet-link inventory-price-pending" title={source||undefined} onClick={()=>openInventoryValuation(row)}>{label}</button>;
   return <small className="inventory-price-pending" title={source||undefined}>{label}</small>;
  }
  if(p.inventoryLayout&&col.key==='purchase_price'&&editing&&canValueInventory(row)){
   return <div className="inventory-price-edit">{cell(row,col)}<button type="button" className="sheet-link" aria-haspopup="dialog" aria-label={`${row.values.name} 查價`} onClick={()=>openInventoryValuation(row)}>查價</button></div>;
  }
  if(p.inventoryLayout&&col.key==='purchase_price'&&!isRowEditing(row)){
   if(canValueInventory(row)&&row.values.price_pending!=='conversion')return <button type="button" className="sheet-link" onClick={()=>openInventoryValuation(row)}>查價</button>;
   return row.values.original_purchase||row.values.price_source?.split(' · 原進價 ')[1]||'—';
  }
  if(combineQuantityUnit&&col.key==='quantity'){
   const unitColumn=p.columns.find(c=>c.key==='unit');
   return <div className="sheet-quantity-pair">{cell(row,col)} {unitColumn&&cell(row,unitColumn)}</div>;
  }
  if(receiptSorting&&col.key==='supplier'){
   const tags=[...new Set(rowCategories(row).map(tag=>tag.trim()).filter(tag=>tag&&!['待分類','未分類'].includes(tag)))];
   return <div className="receipt-supplier-cell"><span className="receipt-supplier-name">{cell(row,col)}</span>{tags.length>0&&<span className="receipt-category-tags" aria-label={`貨單分類：${tags.join('、')}`} title={tags.join('、')}>{tags.slice(0,2).map(tag=><small key={tag}>{tag}</small>)}{tags.length>2&&<small>+{tags.length-2}</small>}</span>}</div>;
  }
  if(receiptSorting&&col.key==='name')return <div className="receipt-name-cell"><span>{cell(row,col)}</span>{row.values.specification?.trim()&&<small title={row.values.specification}>{row.values.specification}</small>}</div>;
  return cell(row,col);
 }
 const dialogKeys=receiptSorting?['date','supplier','name','specification','quantity','unit','price','amount','note']:['date','direction','reason','name','quantity','unit','price','purchase_price','amount','note'];
 const dialogColumns=dialogKeys.flatMap(key=>p.columns.filter(col=>col.key===key));
 const dialogExtras=p.columns.filter(col=>!dialogKeys.includes(col.key));
 const dialogField=(row:SheetRow,col:SheetColumn)=>{
  const wide=['name','note','price_unit'].includes(col.key)?'workspace-edit-wide':undefined;
  return canEditCell(row,col)
   ?<label key={col.key} className={wide}><span>{col.label}</span>{cell(row,col,true)}</label>
   :<div key={col.key} className={wide||'sheet-editor-value'}><small>{col.label}</small><div>{(col.display?col.display(row):row.values[col.key])||(col.key==='amount'?row.values.price_source:'')||'—'}</div></div>;
 };
 const editAllButton=<button className="sheet-button" title={receiptSorting?editing?'儲存全部頁面的修改':`可跨頁編輯全部 ${visible.length} 筆篩選結果`:undefined} disabled={busy||blocked||state==='REMOVED'||(!receiptSorting&&editing)||receiptSorting&&editing&&!dirty.length} onClick={()=>receiptSorting&&editing?void save():setEditing(true)}>{receiptSorting&&editing?'儲存':p.openReceiptEditor?'批次編輯':'編輯全部'}</button>;
 const actions=<div className="sheet-actions sheet-report-actions">
  {(!p.openReceiptEditor||editing)&&editAllButton}
  {!receiptSorting&&<><button className="sheet-button primary" disabled={busy||blocked} onClick={add}>{p.addLabel||'新增'}</button><button className="sheet-button" disabled={busy||blocked} onClick={()=>input.current?.click()}>匯入</button></>}
  <input ref={input} type="file" accept=".xlsx,.xls,.csv" multiple hidden onChange={e=>void importFiles(e.target.files)}/>
  <button className="sheet-button" title={receiptSorting?'匯出全部篩選結果，包含其他頁':undefined} disabled={busy||p.loading||!!p.error||p.canExport===false} onClick={()=>void download()}>{summaryActive?'匯出明細':'匯出'}</button>
  {receiptSorting&&<details className="sheet-more receipt-column-picker"><summary>顯示欄位</summary><div className="sheet-more-menu receipt-column-menu">{p.columns.filter(c=>['category','note'].includes(c.key)).map(col=><label key={col.key}><input type="checkbox" aria-label={`顯示${col.key==='category'?'品項分類':col.label}`} checked={!!extraColumns[col.key]} onChange={e=>setExtraColumns(old=>({...old,[col.key]:e.target.checked}))}/>{col.key==='category'?'品項分類':col.label}</label>)}</div></details>}
  <details className="sheet-more"><summary>更多</summary><div className="sheet-more-menu">
   {receiptSorting&&<>{p.openReceiptEditor&&!editing&&editAllButton}<button disabled={busy||blocked} onClick={add}>{p.addLabel||'新增'}</button><button disabled={busy||blocked} onClick={()=>input.current?.click()}>匯入</button>{filterColumns.filter(c=>!['supplier','receipt_categories'].includes(c.key)).map(col=><label className="receipt-more-filter" key={col.key}>{col.label}<select aria-label={`篩選${col.label}`} value={filters[col.key]||''} onChange={e=>changeFilter(col.key,e.target.value)}><option value="">全部{col.label}</option>{[...new Set(base.map(r=>r.values[col.key]).filter(Boolean))].sort().map(v=><option key={v}>{v}</option>)}</select></label>)}<details className="receipt-amount-details"><summary>稅額與含稅金額</summary>{p.reportSummary?.(visible)}</details>{p.onSubmit&&<button className="sheet-button primary" disabled={busy||blocked||dirty.length>0||!submitRows.length||state!=='LIVE'} onClick={()=>void submit()}>{p.submitBatchKey?`送對帳單（${submitCount}張）`:'加入對帳單'}</button>}</>}
   {p.inventoryLayout&&<><button disabled={busy||blocked} onClick={add}>新增品項</button><button disabled={busy||blocked} onClick={()=>input.current?.click()}>匯入品項</button></>}
   <button disabled={busy||p.loading} onClick={()=>void refresh()}>{dirty.length?'保留輸入並重試讀取':'重新讀取'}</button>
   <button disabled={busy||p.readOnly} onClick={()=>void download(true)}>下載匯入範本</button>
   <button disabled={busy} onClick={()=>{setState('LIVE');setDraftView(false);changePage(0);}}>正式資料</button>
   <button disabled={busy} onClick={()=>{setState('LIVE');setDraftView(true);changePage(0);}}>草稿（{dirty.length||recovery?.rows.length||0}）</button>
   <button disabled={busy||dirty.length>0||awaitingDraft} onClick={()=>{setState('REMOVED');setDraftView(false);changePage(0);}}>已移除紀錄</button>
  </div></details>{p.special}
  {!receiptSorting&&p.onSubmit&&<button className="sheet-button primary" disabled={busy||blocked||dirty.length>0||!submitRows.length||state!=='LIVE'} onClick={()=>void submit()}>{p.submitBatchKey?`送對帳單（${submitCount}張）`:'加入對帳單'}</button>}
 </div>;
 const inventoryFilters=p.inventoryBackoffice?([
  ['supplier','供應商'],['inventory_category','類別'],
 ] as const).map(([key,label])=><select key={key} aria-label={label} value={filters[key]||''} onChange={e=>changeFilter(key,e.target.value)}>
  <option value="">全部{label}</option>
  {[...new Set(periodRows.map(row=>key==='supplier'?inventoryGroup(row).supplier:inventoryGroup(row).category))]
   .sort((a,b)=>a.localeCompare(b,'zh-Hant')).map(value=><option key={value}>{value}</option>)}
 </select>):null;
 const filtersBar=<div className="sheet-report-filters">
  {p.dateRange&&p.onDateRange?<WorkDateRangePicker label="明細日期區間" value={p.dateRange} disabled={busy||dirty.length>0||awaitingDraft} onChange={value=>{setSelected([]);changePage(0);p.onDateRange?.(value);}}/>:
    <WorkMonthPicker label="明細月份" value={p.month} disabled={busy||dirty.length>0||awaitingDraft} onChange={p.onMonth}/>}
  {!p.inventoryLayout&&p.scope.startsWith('inventory-')&&<select aria-label="篩選儲物區" value={zone} onChange={e=>{setZone(e.target.value);changePage(0);}}><option value="">全部儲物區</option>{[...new Set(base.flatMap(r=>(r.values.zone||'').split('、')).filter(Boolean))].sort().map(z=><option key={z}>{z}</option>)}</select>}
  {!p.inventoryLayout&&filterColumns.filter(c=>!receiptSorting||['supplier','receipt_categories'].includes(c.key)).map(col=><select key={col.key} aria-label={`篩選${col.label}`} value={filters[col.key]||''} onChange={e=>changeFilter(col.key,e.target.value)}><option value="">全部{col.label}</option>{col.key==='receipt_categories'&&<option value="__uncategorized">未分類</option>}{(col.key==='receipt_categories'?receiptCategoryOptions(periodRows.map(r=>({receipt_categories:rowCategories(r)}))):[...new Set(periodRows.map(r=>r.values[col.key]).filter(Boolean))].sort()).map(v=><option key={v}>{v}</option>)}</select>)}
  <input aria-label="搜尋明細" type="search" placeholder={p.inventoryBackoffice?'搜尋品名、別名或品號':p.inventoryLayout?'搜尋品名、編碼或供應商':'搜尋品名、供應商、備註…'} value={query} onChange={e=>{setQuery(e.target.value);changePage(0);}}/>
  {inventoryFilters}
  {p.inventoryLinks&&(p.inventoryLinks.error?<button type="button" className="sheet-button" onClick={p.inventoryLinks.retry}>{p.inventoryLinks.data?'進價暫缺，重試':'品號讀取失敗，重試'}</button>:<label className="inventory-opening-toggle"><input type="checkbox" disabled={!p.inventoryLinks.data} checked={unmatched} onChange={e=>{filterUnmatched(e.target.checked);changePage(0);}}/>{p.inventoryLinks.data?'未配對':'讀取品號中…'}</label>)}
  {p.inventoryOpening&&<label className="inventory-opening-toggle"><input type="checkbox" checked={p.inventoryOpening.visible} onChange={e=>p.inventoryOpening?.onChange(e.target.checked)}/>顯示期初</label>}
 </div>;
 function sourceButton(row:SheetRow){
  return !row.fresh&&<button type="button" className="sheet-link" aria-haspopup={receiptSorting?'dialog':undefined}
   disabled={busy||p.loading||!!p.error||dirty.length>0||p.openReceiptEditor&&awaitingDraft}
   onClick={()=>p.onSource?.(row)}>{receiptSorting?p.openReceiptEditor&&!row.locked&&state==='LIVE'?'編輯貨單':'查看貨單':'查看'}</button>;
 }
 const receiptSummaryTable=summaryActive&&<table className="receipt-summary-table" aria-label="進貨品項加總">
  <colgroup><col/><col className="receipt-summary-supplier"/><col className="receipt-summary-quantity"/>
   <col className="receipt-summary-amount"/><col className="receipt-summary-count"/></colgroup>
  <thead><tr><th>品名</th><th>供應商</th><th data-column="quantity">數量合計</th><th data-column="amount">未稅金額</th><th>原始明細</th></tr></thead>
  <tbody>{summaryPage.rows.map(group=>{
   const row=group.rows[0],{name,supplier,specification,unit,handling}=row.values;
   const receiptKind=receiptHandling({handling});
   const expanded=expandedReceiptGroup===group.key;
   const money=group.amount.toLocaleString('zh-TW',{maximumFractionDigits:2,minimumFractionDigits:2});
   const quantity=group.quantity.toLocaleString('zh-TW',{maximumFractionDigits:8});
   return <Fragment key={group.key}>
    <tr className={expanded?'receipt-summary-expanded':undefined}>
     <td><strong>{name||'未填品名'}</strong>{specification?.trim()&&<small>{specification}</small>}
      {receiptKind!=='NORMAL'&&<small>{receiptHandlingLabels[receiptKind]}</small>}</td>
     <td>{supplier||'供應商待確認'}</td>
     <td data-column="quantity"><strong>{group.missingQuantity===group.rows.length?'—':quantity}</strong>{` ${unit||''}`}
      {group.missingQuantity>0&&<small>{group.missingQuantity} 筆缺數量</small>}</td>
     <td data-column="amount"><strong>{group.missingAmount===group.rows.length?'—':money}</strong>
      {group.missingAmount>0&&<small>{group.missingAmount} 筆金額待補</small>}</td>
     <td><button type="button" className="sheet-link receipt-summary-disclosure" aria-expanded={expanded}
      aria-label={`${name||'未填品名'} ${group.rows.length} 筆原始明細`}
      onClick={()=>setExpandedReceiptGroup(expanded?null:group.key)}>{group.rows.length} 筆 <span aria-hidden="true">{expanded?'▴':'▾'}</span></button></td>
    </tr>
    {expanded&&<tr className="receipt-summary-detail"><td colSpan={5}><table aria-label={`${name||'未填品名'}的逐筆進貨`}>
     <thead><tr><th>日期</th><th>貨單品名</th><th data-column="quantity">數量</th><th data-column="price">未稅單價</th>
      <th data-column="amount">未稅金額</th>{p.onSource&&<th>貨單</th>}</tr></thead>
     <tbody>{group.rows.map(original=>{
      const {date,name,quantity,price,amount}=original.values;
      return <tr key={original.id}><td>{date||'—'}</td><td>{name||'—'}</td><td data-column="quantity">{quantity||'—'}</td>
       <td data-column="price">{price||'—'}</td><td data-column="amount">{amount||'—'}</td>{p.onSource&&<td>{sourceButton(original)}</td>}</tr>;
     })}</tbody>
    </table></td></tr>}
   </Fragment>;
  })}{!receiptGroups.length&&<tr><td colSpan={5}>{p.loading?'讀取中…':p.error?'讀取未完成，請重試。':'目前沒有符合條件的資料。'}</td></tr>}</tbody>
 </table>;
 const content=<section className={`operations-sheet ${p.compactDetails?'sheet-compact':''}${receiptSorting?' receipt-sheet-streamlined':''}${p.inventoryLayout?' inventory-sheet-streamlined':''}${p.inventoryBackoffice?' inventory-backoffice':''}${desktopInventoryReading?' inventory-backoffice-reading':''}`} data-module={p.scope} data-editing={editing||rowEditing!==null}>
  <header hidden={p.inventoryLayout&&!p.inventoryBackoffice}><h1>{p.title}</h1>{p.inventoryBackoffice?
   <div className="inventory-backoffice-total">
    <strong>已計價小計 <span>{p.loading?'讀取中…':p.error?'資料尚未更新':formattedCostTotal||'—'}</span></strong>
    {!p.loading&&!p.error&&costMissing>0&&<button className="sheet-link report-missing" onClick={()=>setOnlyMissing(value=>!value)}>{missingLabel} {costMissing} 筆 ›</button>}
    {dirty.length>0&&<small>含未儲存修改</small>}
   </div>:receiptSorting?<div className="receipt-header-actions"><span className="receipt-inline-total" title={`全部 ${visible.length} 筆篩選結果的未稅合計`}>未稅合計 <strong>{p.loading?'讀取中…':p.error?'尚未更新':formattedCostTotal}</strong>{dirty.length>0&&<small>含未儲存修改</small>}</span>{actions}</div>:!reportMode&&!p.compactDetails&&<button className="sheet-button" disabled={busy||p.loading} onClick={()=>void refresh()}>{dirty.length?'保留輸入並重試讀取':'重新讀取'}</button>}</header>
  {p.inventoryBackoffice&&p.reportDate&&<p className="inventory-backoffice-date">盤點日期 {p.reportDate}</p>}
  {!reportMode&&!p.compactDetails&&p.summary&&<div className="sheet-summary">{p.summary}</div>}
  <div className="inventory-toolbar-group">{filtersBar}{!receiptSorting&&actions}</div>
  {receiptSorting&&<div className="receipt-text-sort" role="group" aria-label="進貨明細排序">
   {canShowReceiptSummary&&<div className="receipt-view-switch" role="group" aria-label="進貨檢視方式">
    <button type="button" aria-pressed={!summaryActive} onClick={()=>{if(summaryActive){p.receiptSummary?.onChange(false);changePage(0);}}}>逐筆明細</button>
    <button type="button" aria-pressed={!!summaryActive} onClick={()=>{if(!summaryActive){p.receiptSummary?.onChange(true);changePage(0);}}}>品項加總</button>
   </div>}<span>排序：</span>{([['date','日期'],['supplier','供應商'],['name','品名']] as const).map(([key,label])=><button type="button" key={key} aria-label={`依${label}排序`} aria-pressed={sort.key===key} onClick={()=>{setSort(old=>({...old,key}));changePage(0);}}>{label}</button>)}<button type="button" className="receipt-sort-direction" aria-label="切換排序方向" onClick={()=>{setSort(old=>({...old,direction:old.direction==='asc'?'desc':'asc'}));changePage(0);}}>{sort.key==='date'?(sort.direction==='desc'?'新到舊 ↓':'舊到新 ↑'):(sort.direction==='asc'?'正序 ↑':'反序 ↓')}</button>{costMissing>0&&<button className="sheet-link" onClick={()=>{setOnlyMissing(value=>!value);changePage(0);}}>{missingLabel} {costMissing} 筆 ›</button>}</div>}
  {(state!=='LIVE'||draftView||onlyMissing)&&<p className="sheet-view-label">{state==='REMOVED'?'已移除紀錄':state==='TEST'?'測試資料':draftView?'草稿':missingLabel} <button className="sheet-link" disabled={busy} onClick={()=>{setState('LIVE');setDraftView(false);setOnlyMissing(false);changePage(0);}}>返回全部明細</button></p>}
  {!summaryActive&&chosen.length>0&&<div className="sheet-selection"><span>已勾選 {chosen.length} 筆{receiptSorting?'（含其他頁）':''}</span>{receiptSorting&&<>{chosen.length<allSelectable.length&&<button className="sheet-button" disabled={busy} onClick={()=>setSelected(old=>[...new Set([...old,...allSelectable.map(r=>r.id)])])}>選取全部篩選結果（{allSelectable.length} 筆）</button>}<button className="sheet-button" disabled={busy} onClick={()=>setSelected([])}>取消選取</button><button className="sheet-button" disabled={busy||p.loading||!!p.error||p.canExport===false} onClick={()=>void download(false,true)}>匯出已選項目</button></>}<button className="sheet-button" disabled={busy||blocked||dirty.some(r=>!r.fresh)} onClick={()=>void remove()}>{state==='REMOVED'?'還原已選項目':'移除已選項目'}</button></div>}
  {recovery&&<div className="sheet-recovery" role="status"><span>發現上次未儲存的 {recovery.rows.length} 筆草稿（此裝置）。</span><button className="sheet-button primary" disabled={busy||p.loading} onClick={recover}>恢復草稿</button><button className="sheet-button" disabled={busy} onClick={discardRecovery}>捨棄草稿</button></div>}
  {cloudStatus&&<p className="sheet-draft-status" role="status">{cloudStatus}</p>}{draftStatus&&<p className="sheet-draft-status" role="status">{draftStatus}</p>}
  {p.inventoryBackoffice&&!p.loading&&!p.error&&p.inventoryReceiptPartial&&<p role="status">進貨明細尚未載入，進貨量暫缺。 <button type="button" className="sheet-link" disabled={busy} onClick={()=>void refresh()}>重新讀取</button></p>}
  {!dialogRow&&(error||p.error)&&<p className="sheet-error" role="alert">{error||p.error}{p.inventoryBackoffice&&p.error&&<button type="button" className="sheet-button" disabled={busy||p.loading} onClick={()=>void refresh()}>保留輸入並重試讀取</button>}</p>}{notice&&<p className="sheet-notice" role="status">{notice}</p>}
  <div className="sheet-scroll" ref={scrollRegion}>{summaryActive?receiptSummaryTable:<table style={receiptSorting?{minWidth:972+(extraColumns.category?130:0)+(extraColumns.note?180:0)+(editing||rowEditing!==null?150:0)}:undefined}>
   {receiptSorting&&<colgroup>{showSelection&&<col data-column="selection"/>}{mainColumns.map(col=><col key={col.key} data-column={col.key}/>)}{p.onSource&&<col data-column="source"/>}{showActionsColumn&&<col data-column="actions"/>}</colgroup>}
   <thead>
    {reportMode&&!receiptSorting&&!p.inventoryBackoffice&&<tr className="sheet-report-row"><th colSpan={tableColumns}><div className="report-summary">{(!p.inventoryLayout||!p.reportDate)&&<span>期間：{p.dateRange?`${p.dateRange.from} – ${p.dateRange.to}`:p.month}</span>}{p.reportDate&&<span>盤點日期：{p.reportDate}</span>}{p.loading?<span>讀取中…</span>:p.error?<span>資料尚未更新</span>:<>{p.reportSummary?p.reportSummary(visible):showCostTotal&&<strong>{p.reportLabel}：{formattedCostTotal}</strong>}{costMissing>0&&<button className="sheet-link report-missing" onClick={()=>setOnlyMissing(value=>!value)}>{missingLabel} {costMissing} 筆 ›</button>}{p.scope.startsWith('inventory-')&&<details className="inventory-info"><summary aria-label="合計說明">ⓘ</summary><p>合計依目前篩選資料計算；尚未盤點或缺少價格的品項未計入，可先儲存再補齊。</p></details>}{dirty.length>0&&<small>含未儲存修改</small>}</>}</div></th></tr>}
    <tr>{showSelection&&<th data-column="selection"><input type="checkbox" aria-label={receiptSorting?'選取本頁明細':'選取全部明細'} checked={pageSelectable.length>0&&pageSelectable.every(r=>selected.includes(r.id))} disabled={busy||!pageSelectable.length} onChange={e=>receiptSorting?selectPage(e.target.checked):setSelected(e.target.checked?allSelectable.map(r=>r.id):[])}/></th>}{mainColumns.map(sortHeading)}{p.onSource&&<th data-column="source">{receiptSorting?'貨單':'原始資料'}</th>}{showActionsColumn&&<th data-column="actions">{receiptSorting?<span className="receipt-sr-only">操作</span>:'操作'}</th>}</tr>
   </thead>
   <tbody>{pageRows.map((row,index)=>{
    const group=inventoryGroup(row);
    const previous=index>0?inventoryGroup(pageRows[index-1]):null;
    const showGroup=desktopInventoryReading&&(!previous||previous.supplier!==group.supplier||previous.category!==group.category);
    return <Fragment key={row.id}>
    {showGroup&&<tr className="backoffice-table-section"><th colSpan={tableColumns}>
     {!filters.supplier&&<span>{group.supplier}</span>}<strong>{group.category}</strong>
    </th></tr>}
    <tr className={row.fresh?'sheet-new':''}>
     {showSelection&&<td data-column="selection"><input type="checkbox" aria-label={`選取 ${row.values.name||row.id}`} disabled={row.locked||busy} checked={selected.includes(row.id)} onChange={e=>setSelected(old=>e.target.checked?[...new Set([...old,row.id])]:old.filter(id=>id!==row.id))}/></td>}
     {mainColumns.map(col=><td key={col.key} data-column={col.key} title={desktopInventoryReading&&col.key==='purchase_price'&&row.values.price?.trim()
      ?[(row.values.receipt_unit||row.values.unit)&&`每${row.values.receipt_unit||row.values.unit}`,row.values.price_source].filter(Boolean).join(' · ')
      :col.key==='purchase_price'||col.key==='price_unit'?row.values.price_source:desktopInventoryReading&&col.key==='name'?row.values.official_name||row.values.name:
      (receiptSorting||p.inventoryLayout)&&['name','supplier','note'].includes(col.key)?col.display?.(row)||row.values[col.key]:undefined}>{mainCell(row,col)}</td>)}
     {p.onSource&&<td data-column="source">{sourceButton(row)}</td>}
     {showActionsColumn&&<td className="sheet-row-actions" data-column="actions">{receiptSorting?<button type="button" className="sheet-button receipt-row-more" aria-label={`${row.values.name||'新增'} 更多明細${row.values.note?.trim()?'（有備註）':''}`} title={row.values.note?.trim()?'備註與其他明細':'其他明細'} aria-expanded={more===row.id||!!row.fresh} onClick={()=>setMore(more===row.id?null:row.id)}>⋯</button>:<>{!p.inventoryLayout&&(!movementDetails||!editing)&&<button className="sheet-button" aria-haspopup="dialog" disabled={busy||blocked||row.locked||state==='REMOVED'} onClick={()=>{setRowEditing(row.id);setError('');setNotice('');}}>編輯</button>}<button className="sheet-button" aria-expanded={more===row.id||!!row.fresh} onClick={()=>setMore(more===row.id?null:row.id)}>{more===row.id?'收起':'更多'} {more===row.id?'⌃':'⌄'}</button></>}</td>}
    </tr>
    {showRowActions&&(more===row.id||row.fresh||(!receiptSorting&&!p.inventoryLayout&&!movementDetails&&editing))&&<tr className="sheet-inline-details"><td colSpan={tableColumns}>
     <div className="sheet-detail-grid">{detailColumns.map(col=><label key={col.key} data-detail={col.key}><span>{receiptSorting&&col.key==='category'?'品項分類':col.label}</span><div>{desktopInventoryReading&&col.key==='note'?row.values.note||'—':cell(row,col)}</div></label>)}{p.columns.some(c=>c.key==='purchase_price')&&<label><span>價格依據</span><div>{p.inventoryLayout&&row.values.price_batch_id&&p.onInventoryPriceSource
      ?<button type="button" className="sheet-link" title="檢視原始貨單" onClick={()=>p.onInventoryPriceSource?.(row.values.price_batch_id)}>{row.values.price_source||'檢視原始貨單'}</button>
      :row.values.price_source||'未記載'}</div></label>}</div>
     <div className="sheet-detail-bottom"><span>{row.fresh?'新增資料，儲存後建檔':row.values.status||'已保存紀錄'}</span><div className="sheet-detail-actions">{receiptSorting&&!p.openReceiptEditor&&!editing&&!isRowEditing(row)&&<button className="sheet-button" disabled={busy||blocked||row.locked||state==='REMOVED'} aria-haspopup="dialog" onClick={()=>{if(editing)return;setRowEditing(row.id);setError('');setNotice('');}}>編輯此筆</button>}<button className="sheet-link" disabled={busy||blocked||row.locked||dirty.some(r=>!r.fresh)} onClick={()=>void remove([row])}>{state==='REMOVED'?'恢復此筆':receiptSorting&&!row.fresh?'移除此張貨單':'移除此筆'}</button></div></div>
    </td></tr>}
   </Fragment>;})}{!visible.length&&<tr><td colSpan={tableColumns}>{p.loading?'讀取中…':p.error?'讀取未完成，請重試。':p.inventoryLayout&&!p.rows.length?'本月尚無盤點紀錄。':'目前沒有符合條件的資料。'}</td></tr>}</tbody>
  </table>}</div>
  {p.columns.filter(c=>c.options).map(c=><datalist key={c.key} id={`${p.scope}-${c.key}`}>{c.options?.map(v=><option key={v} value={v}/>)}</datalist>)}
  <footer className={receiptSorting?'receipt-sheet-footer':undefined}>{receiptSorting?<><span>{summaryActive?`共 ${receiptGroups.length} 項・${visible.length} 筆進貨・顯示 ${pagination.start}–${pagination.end} 項`:`共 ${visible.length} 筆・顯示 ${pagination.start}–${pagination.end} 筆`}{!summaryActive&&chosen.length?`・已選取 ${chosen.length} 筆（含其他頁）`:''}{dirty.length?`・${dirty.length} 筆尚未儲存`:''}</span><nav className="receipt-pagination" aria-label="進貨明細分頁"><label><span className="receipt-sr-only">每頁筆數</span><select aria-label="每頁筆數" value={pageSize} onChange={e=>{setPageSize(Number(e.target.value));changePage(0);}}>{[10,20,50].map(size=><option key={size} value={size}>每頁 {size} {summaryActive?'項':'筆'}</option>)}</select></label><button className="sheet-button" aria-label="上一頁明細" disabled={busy||pagination.page===0} onClick={()=>changePage(pagination.page-1)}>上一頁</button><span aria-live="polite">{pagination.page+1}／{pagination.pages}</span><button className="sheet-button" aria-label="下一頁明細" disabled={busy||pagination.page+1>=pagination.pages} onClick={()=>changePage(pagination.page+1)}>下一頁</button></nav></>:<>{(p.compactDetails||p.inventoryBackoffice)?`共 ${visible.length} 筆`:`已選取 ${chosen.length} 筆`}{dirty.length?`・${dirty.length} 筆尚未儲存`:''}</>}</footer>
  {pairing&&p.inventoryLinks?.data&&<InventoryLinkDialog key={pairing.id} row={pairing} control={p.inventoryLinks} onClose={()=>pair('')} next={following&&!pairing.values.code?()=>pair(following.id):undefined}/>}
  {dialogRow&&<WorkspaceEditDialog title={p.scope.startsWith('transfer-')?'編輯調撥':p.scope.startsWith('waste-')?'編輯廢棄':'編輯明細'} busy={busy} onClose={()=>void cancel()}>
   <div className="workspace-edit-fields">{dialogColumns.map(col=>dialogField(dialogRow,col))}</div>
   {dialogExtras.length>0&&<details className="workspace-edit-more">
    <summary>{dialogExtras.some(col=>col.pricingBasis)?'計價規格與經手人':'其他資料'}</summary>
    <div className="workspace-edit-fields">
     {dialogExtras.map(col=>dialogField(dialogRow,col))}
     {dialogRow.values.price_source&&<div className="sheet-editor-value"><small>價格依據</small><div>{dialogRow.values.price_source}</div></div>}
    </div>
   </details>}
   {(error||p.error)&&<p className="workspace-edit-error" role="alert">{error||p.error}{p.error&&<button type="button" className="sheet-button" disabled={busy||p.loading} onClick={()=>void refresh()}>重新讀取</button>}</p>}
   {(cloudStatus||draftStatus&&!draftStatus.startsWith('草稿已暫存'))&&<p className="workspace-edit-notice" role="status">{cloudStatus||draftStatus}</p>}
   {saveProgress&&<p className="workspace-edit-notice" role="status">{saveProgress}</p>}
   <div className="workspace-edit-actions">
    <button type="button" className="shell-secondary" disabled={busy} onClick={()=>void cancel()}>取消</button>
    {cloud&&<button type="button" className="shell-secondary" disabled={busy||blocked||!dialogDirty} onClick={()=>void keepDraft()}>保存草稿</button>}
    <button type="button" className="shell-primary" disabled={busy||blocked||!dialogDirty} onClick={()=>void save()}>{busy?'處理中…':'儲存變更'}</button>
   </div>
  </WorkspaceEditDialog>}
  {!dialogRow&&(editing||((p.compactDetails||receiptSorting)&&(rowEditing!==null||dirty.length>0)))&&<div className="sheet-save-bar" role="region" aria-label="編輯操作列"><div className="sheet-save-feedback">{(error||p.error)?<p className="sheet-error" role="alert">{error||p.error}</p>:saveProgress?<p role="status">{saveProgress}</p>:null}<span className="sheet-edit-status">✎　{receiptSorting?'可跨頁編輯':'編輯模式'}　　已修改 {dirty.length} 筆{receiptSorting?'（全部頁面）':''}</span></div><span className="sheet-spacer"/><button className="sheet-button" disabled={busy} onClick={cancel}>取消編輯</button>{cloud&&<button className="sheet-button" disabled={busy||blocked||!dirty.length} onClick={()=>void keepDraft()}>保存草稿</button>}<button className="sheet-button primary" disabled={busy||blocked||!dirty.length} onClick={()=>void save()}>{busy?'處理中…':'儲存變更'}</button></div>}
 </section>;
 return editing?<WorkspaceEditDialog title={`編輯${p.title}`} busy={busy} onClose={()=>void cancel()} wide>{content}</WorkspaceEditDialog>:content;
}
