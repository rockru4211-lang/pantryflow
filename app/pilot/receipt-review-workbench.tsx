'use client';
import {ReceiptEntryCache,accessLost} from '@/lib/receipt-entry-cache';
import {CatalogDialog,CatalogMenu,type Selection} from './catalog-actions';
import {isHistoricalUsageLabel,uniqueCatalogCodes} from '@/lib/catalog-quick-pick';
import type {PurchaseBaselineRow} from './purchase-baseline-table';
import {WorkDayPicker} from './work-date-picker';
import {Fragment,useCallback,useEffect,useLayoutEffect,useRef,useState,type CSSProperties} from 'react';
import {supabase} from '@/lib/supabase-browser';
import {operationDeadline} from '@/lib/operation-deadline';
import {receiptRead,receiptReadError} from '@/lib/receipt-read';
import {removeDuplicateReceipt,readIngredientMatching,readSharedReceiptProducts,readScopedReceiptAccounts,saveReceiptReview,createReceiptSupplier,correctReceiptStore,createReceiptSamePhoto} from '@/lib/receipt-accounting-api';
import {accountMoney} from '@/lib/receipt-accounting';
import ReceiptHandlingFields from './receipt-handling-fields';
import {discountFreight,discountDisplay,distributeReceiptDiscount,chooseReceiptTaxPolicy,receiptGross,receiptExclusive,receiptPriceField,changeReceiptPriceField,receiptTaxPolicies,applyReceiptTax,type ReceiptTaxPolicy,applyReviewCategoryDefaults,receiptDocumentTypes,receiptDocumentDiscount,receiptEntryDraft,setReceiptDocumentDiscount,type ReceiptEquipmentDocument,canExcludeReceiptCatalogLine,receiptCompletionError,receiptFinanceSent,receiptLineDifference,receiptHandling,receiptMissingPrices,isFreightName,changeReviewLine,changeReviewTax,reviewDraft,reviewError,reviewPayload,receiptEntryAmounts,enteredSubtotal,taxExclusivePrice,type ReviewAccount,type ReviewDraft} from '@/lib/receipt-review';
import ReceiptStoreField from './receipt-store-field';
import ReceiptEntryMore from './receipt-entry-more';
import ReceiptPackageInput from './receipt-package-input';
import {chooseReceiptIngredient,emptyIngredientMatching,ingredientLabel,restoreReceiptSupplierAliases,sameReviewedReceiptName,searchReceiptIngredients,type IngredientMatching,type MatchIngredient} from '@/lib/receipt-ingredient-matching';
import {ingredientHistoryCutoff,isHistoricalIngredientSource} from '@/lib/ingredient-source-age';
import UnitSelect from './unit-select';
import {costingUnits} from '@/lib/operations-sheet';
import ReceiptSourceViewer from './receipt-source-viewer';
import ReceiptDuplicateCheck,{type DuplicateCheck} from './receipt-duplicate-check';
import {receiptDuplicateMatches,type DuplicateInput} from '@/lib/receipt-review';
import ReceiptRetakeDialog from './receipt-retake-dialog';
import {pendingReceiptPurchases,receiptError,receiptReviewFields,type ReceiptField} from '@/lib/receipt-workflow';
import {catalogOriginalPrice,resolvePendingQuotes,supplierReceiptCategories,supplierReceiptCategory,supplierItems,applySupplierItem,applySharedReceiptProduct,keepReceiptProductName,matchSharedReceiptProducts,sameReceiptProduct,matchSupplierItems,matchReceiptSuppliers,exactReceiptSupplier,itemsForSupplier,receiptItemQuery,type ReceiptSupplierChoice,type SharedReceiptProduct,type SupplierItem} from '@/lib/receipt-supplier-items';
import {SUPPLIER_CATEGORIES,supplierCategory,type SupplierCategory} from '@/lib/supplier-categories';
import './receipt-review-workbench.css';
type Props={entryCache?:ReceiptEntryCache;storeId:string;batchId:string;initialRowKey?:string;nextId:string|null;previousId?:string|null;positionLabel?:string;onNavigate?:(id:string,created?:ReviewAccount,removedId?:string)=>void;manualEntry?:boolean;onRemoved?:(id:string,number:string)=>void;onClose:()=>void;onSaved:(row:ReviewAccount,next:boolean)=>void};
import {measureUnit,receiptReleaseOptions,releaseDraftLine} from '@/lib/receipt-supplier-items';
import {useCustodyReminders} from './custody-reminder-badge';
export default function ReceiptReviewWorkbench({entryCache,storeId,batchId,initialRowKey,nextId,previousId,positionLabel,onNavigate,manualEntry=false,onRemoved,onClose,onSaved}:Props){
 const [row,setRow]=useState<ReviewAccount|null>(null),[draft,writeDraft]=useState<ReviewDraft|null>(null),[original,setOriginal]=useState('');
 const [urls,setUrls]=useState<Record<string,string>>({}),[error,setError]=useState(''),[saving,setSaving]=useState(false),[reload,setReload]=useState(0);
 const dialog=useRef<HTMLDialogElement>(null),lock=useRef(false),retry=useRef<{key:string;id:string}|null>(null),alive=useRef(true);
 const [sourceVisible,setSourceVisible]=useState(true);
 const [suggestions,setSuggestions]=useState<{supplier:string;items:SupplierItem[];balances?:ReviewAccount[];store?:string;batch?:string}>({supplier:'',items:[]}),[itemPicker,setItemPicker]=useState<number|null>(null),[historyError,setHistoryError]=useState('');
 const [uncertainFields,setUncertainFields]=useState<ReceiptField[]>([]);
 const historyRequest=useRef(0);
 const [sourceWidth,setSourceWidth]=useState(27);
 const split=useRef<HTMLDivElement>(null);
 const [historyLoading,setHistoryLoading]=useState(false);
 const [sharedProducts,setSharedProducts]=useState<{store:string;rows:SharedReceiptProduct[];error?:true}>();
 const [extraColumns,setExtraColumns]=useState(false);

 const [purchaseCatalog,setPurchaseCatalog]=useState<PurchaseBaselineRow[]>();
 const [localCache]=useState(()=>new ReceiptEntryCache());
 const cache=entryCache||localCache;
 const lastRead=(time:number)=>new Date(time).toLocaleTimeString('zh-TW',{hour12:false,timeZone:'Asia/Taipei'});
 const [priceTime,setPriceTime]=useState(0),[supplierTime,setSupplierTime]=useState(0);
 const [supplierFailed,setSupplierFailed]=useState(false),[supplierRetryCount,retrySuppliers]=useState(0);
 const [priceLoading,setPriceLoading]=useState(false),[directoryLoading,setDirectoryLoading]=useState(false);
 const [purchaseCatalogError,setPurchaseCatalogError]=useState(false);
 const catalogRequest=useRef<AbortController|null>(null);
 const draftRef=useRef({dirty:false,row:null as ReviewAccount|null});
 const loadCatalog=useCallback((reset=false,force=false)=>{
  catalogRequest.current?.abort();
  const controller=new AbortController();catalogRequest.current=controller;
  const cached=cache.peek<PurchaseBaselineRow[]>('prices');
  if(cached){setPurchaseCatalog(cached.value);setPriceTime(cached.time);}
  setPriceLoading(force||!cached?.fresh);
  let priced=false;
  const read=(name:string,timeout:number)=>cache.read(name==='receipt_catalog_codes'?'codes':'prices',async shared=>{
   const result=await receiptRead(signal=>supabase.rpc(name as never,{p_store_id:storeId} as never).abortSignal(signal),shared,timeout);
   if(result.error)throw result.error;
   if(!Array.isArray(result.data))throw Error('CATALOG_UNAVAILABLE');
   return result.data as PurchaseBaselineRow[];
  },60000,force);
  if(!cached)void read('receipt_catalog_codes',12000).then(rows=>{
   if(!controller.signal.aborted&&!priced)setPurchaseCatalog(old=>{const prices=new Map((reset?undefined:old)?.map(r=>[r.source_row,r]));return rows.map(r=>{const last=prices.get(r.source_row);return last&&last.item_code===r.item_code&&last.revision===r.revision?last:{...r,listed_price:null,pricePending:true};});});
  }).catch(()=>{});
  void (async()=>{
   if(!controller.signal.aborted){
    try{
     const rows=await read('get_purchase_catalog_baseline',20000);
     if(!controller.signal.aborted){priced=true;setPriceTime(cache.peek('prices')?.time||Date.now());setPurchaseCatalog(rows);setPurchaseCatalogError(false);
       const source=draftRef.current.row;
       const keep=source?.source_total!=null||source?.amount_override?.total!=null;
       writeDraft(current=>{
        if(!current)return current;
        const next=resolvePendingQuotes(current,rows);
        return next===current?current:applyReceiptTax(next,current,keep);
       });
      }
     return;
    }catch(e){if(!controller.signal.aborted){if(accessLost(e)){priced=true;setPurchaseCatalog(undefined);setPriceTime(0);}setPurchaseCatalogError(true);}}
    finally{if(!controller.signal.aborted)setPriceLoading(false);}
   }
  })();
 },[storeId,cache]);
 useEffect(()=>{
  let mounted=true;
  void Promise.resolve().then(()=>{if(mounted)loadCatalog(true);});
  const refreshPrices=()=>{
   if(document.visibilityState==='visible'&&!lock.current&&!cache.peek('prices')?.fresh)loadCatalog();
  };
  const timer=setInterval(refreshPrices,120000);
  window.addEventListener('online',refreshPrices);
  return()=>{mounted=false;clearInterval(timer);window.removeEventListener('online',refreshPrices);catalogRequest.current?.abort();};
 },[loadCatalog,cache]);
 type Choice={kind:'nature'|'category';label:string};
 const [suppliers,setSuppliers]=useState<{store:string;rows:ReceiptSupplierChoice[];options?:Choice[]}>({store:storeId,rows:[]});
 const [supplierOpen,setSupplierOpen]=useState(false),[supplierError,setSupplierError]=useState('');
 const balances=useCustodyReminders(storeId);

 const historyCache=useRef<SupplierItem[]|null>(null);
 const [knownUnits,setKnownUnits]=useState<{store:string;units:string[]}>({store:storeId,units:[]});
 const [removed,setRemoved]=useState<{line:ReviewDraft['lines'][number];index:number}[]>([]);
 const [taxLine,setTaxLine]=useState(0),[grossPrice,setGrossPrice]=useState(''),[taxRate,setTaxRate]=useState('');
 const [retakePage,setRetakePage]=useState('');
 const [retakePending,setRetakePending]=useState<string[]>([]);
 const [retakeReadError,setRetakeReadError]=useState('');
 const [retakeNeedsSave,setRetakeNeedsSave]=useState(false);
 const [retakeAlreadyRequested,setRetakeAlreadyRequested]=useState(false);
 const [retakeRevision,setRetakeRevision]=useState(0);
 const [supplierEditable,setSupplierEditable]=useState(false),[supplierNotice,setSupplierNotice]=useState('');
 const [newSupplierCategory,setNewSupplierCategory]=useState<SupplierCategory>('');
 const [candidate,setCandidate]=useState<ReviewAccount|null>(null);
 const [targetStore,setTargetStore]=useState(storeId);
 const [discountOpen,setDiscountOpen]=useState(false),[discountKind,setDiscountKind]=useState<'PERCENT'|'AMOUNT'>('AMOUNT'),[discountValue,setDiscountValue]=useState('');
 const [skipFreight,setSkipFreight]=useState(true);
 const [action,setAction]=useState<'save'|'move'|'same-photo'|'remove'>('save');
 const [excludeKeys,setExcludeKeys]=useState<string[]|null>(null);
 const [pickerCatalog,setPickerCatalog]=useState<{store:string;catalog:IngredientMatching}>();

 const refreshLock=useRef(false),refreshEpoch=useRef(0);
 const supplierRetry=useRef<{key:string;id:string}|null>(null);
 const suppliersRef=useRef<{store:string;rows:ReceiptSupplierChoice[];options?:Choice[]}>({store:storeId,rows:[]});
 const matchingRef=useRef<{store:string;catalog?:IngredientMatching}>({store:storeId});
 const setDraft=useCallback((edit:ReviewDraft|null|((value:ReviewDraft|null)=>ReviewDraft|null))=>{
  const source=draftRef.current.row;
  const keepTotal=source?.source_total!=null||source?.amount_override?.total!=null;
  writeDraft(previous=>{
   const next=typeof edit==='function'?edit(previous):edit;
   if(!previous||!next||previous===next)return next;
   if(next.lines===previous.lines&&next.adjustment===previous.adjustment&&
      next.entryMetadata?.discount===previous.entryMetadata?.discount&&
      next.entryMetadata?.taxPolicy===previous.entryMetadata?.taxPolicy&&next.supplier===previous.supplier)return next;
   return applyReceiptTax(next,previous,keepTotal);
  });
 },[]);
 const categoryContext=useCallback((value:ReviewDraft,current:ReviewAccount|null=draftRef.current.row)=>({supplierCategory:supplierReceiptCategory(suppliersRef.current.store===storeId?suppliersRef.current.rows:[],value.supplier),catalog:matchingRef.current.store===storeId?matchingRef.current.catalog:undefined,original:current??undefined}),[storeId]);
 const withCategoryDefaults=useCallback((value:ReviewDraft,current:ReviewAccount|null=draftRef.current.row,supplierCreated=false)=>{
  if((!supplierCreated&&lock.current)||current&&(current.can_edit===false||current.record_state!=='LIVE'))return value;
  const context=categoryContext(value,current);
  const suppliers=suppliersRef.current.store===storeId?suppliersRef.current.rows:[];
  const categories=current&&!value.entryMetadata?.equipment
   ?supplierReceiptCategories(current,suppliers,value.supplier,context.supplierCategory)
   :value.receiptCategories||[];
  const next=JSON.stringify(value.receiptCategories||[])===JSON.stringify(categories)?value:{...value,receiptCategories:categories};
  return applyReviewCategoryDefaults(next,context);
 },[categoryContext,storeId]);
 useEffect(()=>{const controller=new AbortController();historyCache.current=null;
  type Directory={suppliers:ReceiptSupplierChoice[];receipt_options?:Choice[];editable?:boolean};
  const apply=(data:Directory)=>{
   suppliersRef.current={store:storeId,rows:data.suppliers,options:data.receipt_options};
   setSuppliers(suppliersRef.current);setSupplierEditable(data.editable===true);
  };
  const previous=cache.peek<Directory>('suppliers');
  void Promise.resolve().then(()=>{
  if(controller.signal.aborted)return;
  if(previous){apply(previous.value);setSupplierTime(previous.time);if(!previous.fresh||supplierRetryCount)setSupplierEditable(false);}
  setDirectoryLoading(!previous?.fresh||supplierRetryCount>0);
  });
  void cache.read('suppliers',async shared=>{
   const result=await receiptRead(signal=>supabase.rpc('app_workspace',{p_store_id:storeId,p_section:'suppliers',p_filter:{}}).abortSignal(signal),shared);
   if(result.error)throw result.error;
   const data=result.data as unknown as Directory;
   if(!Array.isArray(data?.suppliers))throw Error('INVALID_RESPONSE');
   return data;
  },120000,supplierRetryCount>0).then(data=>{
   if(controller.signal.aborted)return;
   apply(data);setSupplierTime(cache.peek('suppliers')?.time||Date.now());setSupplierFailed(false);setSupplierError('');
   const current=draftRef.current.row;
   setDraft(d=>{
    if(!d||!current)return d;
    const classified=withCategoryDefaults(d,current);
    // A typed supplier can arrive before the directory. Never replace an existing tax or saved choice.
    if(d.supplier===current.supplier_name||d.tax.trim()||d.entryMetadata?.taxPolicy||d.entryMetadata?.equipment)return classified;
    const match=exactReceiptSupplier(data.suppliers||[],d.supplier);
    return match?.receipt_tax_policy&&match.is_active!==false&&!match.is_removed
     ?chooseReceiptTaxPolicy(classified,match.receipt_tax_policy):classified;
   });
  }).catch(e=>{
   if(controller.signal.aborted)return;
   if(accessLost(e)){suppliersRef.current={store:storeId,rows:[]};setSuppliers(suppliersRef.current);setSupplierTime(0);}
   setSupplierEditable(false);setSupplierFailed(true);
  }).finally(()=>{if(!controller.signal.aborted)setDirectoryLoading(false);});
  return()=>controller.abort();
 },[storeId,withCategoryDefaults,setDraft,cache,supplierRetryCount]);
 useEffect(()=>{const controller=new AbortController();
  void cache.read('matching',async signal=>{
   // The editor already started both lookups. Passing rows avoids a second full price query.
   const rows=await cache.existing<PurchaseBaselineRow[]>('prices')??await cache.existing<PurchaseBaselineRow[]>('codes')??[];
   return readIngredientMatching(storeId,signal,rows);
  }).then(catalog=>{if(controller.signal.aborted||!Array.isArray(catalog?.ingredients)||!Array.isArray(catalog?.bindings))return;matchingRef.current={store:storeId,catalog};setPickerCatalog({store:storeId,catalog});setDraft(d=>d&&draftRef.current.row?withCategoryDefaults(d,draftRef.current.row):d);}).catch(()=>{});
  return()=>controller.abort();
 },[storeId,withCategoryDefaults,setDraft,cache]);
 async function createSupplier(){
  if(!draft||lock.current||!mayCreate)return;const name=candidateName;if(!name)return;
  const existing=exactReceiptSupplier(suppliers.rows,name);
  if(existing){if(existing.is_active===false||existing.is_removed){setSupplierError('已有同名停用或移除的供應商，請至供應商資料確認。');return;}chooseSupplier(existing.name);return;}
  if(!newSupplierCategory){setSupplierError('請先選擇供應商分類。');return;}
  if(supplierMatches.length&&!window.confirm('已有相似廠商「'+supplierMatches[0].name+'」。確定另外建立「'+name+'」？'))return;
  const switching=name!==draft.supplier.trim();
  if(switching&&draft.lines.some(l=>l.row_key.startsWith('local-catalog-')&&l.quantity.trim())&&!window.confirm('更換廠商會清除常購品項的數量，確定繼續？'))return;
  const key=JSON.stringify({storeId,name,category:newSupplierCategory});if(supplierRetry.current?.key!==key)supplierRetry.current={key,id:crypto.randomUUID()};
  lock.current=true;setSaving(true);setSupplierError('');
  try{const saved=await createReceiptSupplier(storeId,name,supplierRetry.current.id,newSupplierCategory);if(!alive.current)return;supplierRetry.current=null;
   const next={...suppliersRef.current,store:storeId,rows:[...suppliersRef.current.rows.filter(s=>s.id!==saved.id),saved]};
   cache.invalidate('suppliers');suppliersRef.current=next;setSuppliers(next);setNewSupplierCategory('');
   setDraft(current=>current?withCategoryDefaults(selectSupplierTax(switching?{...current,lines:current.lines.filter(l=>!l.row_key.startsWith('local-catalog-'))}:current,saved.name),row,true):current);
   historyRequest.current++;setHistoryLoading(false);setCommonOpen(false);closeSupplier();setSupplierNotice('已建立供應商，聯絡資料可之後補。');}
  catch(e){if(alive.current){const m=e&&typeof e==='object'&&'message'in e?String(e.message):String(e);setSupplierError(/EXISTS|duplicate|23505/.test(m)?'已有同名或別名供應商，請重新讀取清單後選用。':'供應商尚未建立，名稱仍保留，可重試。');}}
  finally{lock.current=false;if(alive.current)setSaving(false);}
 }

 async function loadHistory(supplier:string){
  const sequence=++historyRequest.current;setHistoryLoading(true);setHistoryError('');
  try{const records=historyCache.current?null:await cache.read('history',signal=>readScopedReceiptAccounts(storeId,signal,'','',''),45000);
   const items=historyCache.current??supplierItems(records||[],'',batchId,true);
   if(alive.current&&sequence===historyRequest.current){

    historyCache.current=items;setSuggestions({supplier,store:storeId,batch:batchId,balances:records?records.filter(r=>r.lines.some(l=>l.handling==='CUSTODY_RELEASE')):suggestions.balances,items:itemsForSupplier(items,exactReceiptSupplier(suppliersRef.current.rows,supplier)?.name||supplier)});}}
  catch{if(alive.current&&sequence===historyRequest.current)setHistoryError('歷史品項暫時無法讀取，仍可直接輸入。');}
  finally{if(alive.current&&sequence===historyRequest.current)setHistoryLoading(false);}
 }
 function convertPrice(){if(!draft)return;try{if(!draft.lines[taxLine]||receiptHandling(draft.lines[taxLine])!=='NORMAL')throw Error('請選擇一般進貨明細。');const price=taxExclusivePrice(grossPrice,taxRate);setDraft(changeReviewLine(draft,taxLine,'unit_price',String(price)));setError('');}catch(e){setError(e instanceof Error?e.message:'請檢查單價與稅率。');}}
 const dirty=targetStore!==storeId||!!draft&&JSON.stringify({...draft,lines:draft.lines.filter(line=>!line.row_key.startsWith('local-catalog-')||line.quantity.trim())})!==original;
 useLayoutEffect(()=>{draftRef.current={dirty,row};},[dirty,row]);
 const readRecognitionFields=useCallback(async(signal:AbortSignal)=>{
  const result=await receiptRead(request=>supabase.rpc('get_pilot_receipt',{p_batch_id:batchId}).abortSignal(request),signal);
  if(signal.aborted||!alive.current||result.error)return;
  const data=result.data as {fields?:ReceiptField[];line_states?:{row_key:string;decision?:string|null}[]}|null;
  setUncertainFields(receiptReviewFields(data?.fields||[],data?.line_states||[]));
 },[batchId]);
 async function readRecognition(){
  if(refreshLock.current||lock.current)return;refreshLock.current=true;const epoch=refreshEpoch.current;
  setRetakeRevision(value=>value+1);
  try{const rows=await readScopedReceiptAccounts(storeId,new AbortController().signal,'','','ALL',batchId);if(!alive.current||lock.current||epoch!==refreshEpoch.current)return;const fresh=rows.find(r=>r.batch_id===batchId);if(!fresh)throw Error('RECEIPT_ACCESS_DENIED');
   setRow(current=>current?{...current,documents:fresh.documents}:current);
   if(fresh.source_fingerprint===draftRef.current.row?.source_fingerprint){await readRecognitionFields(new AbortController().signal);setError('');return;}
   if(draftRef.current.dirty){setCandidate(fresh);return;}applyRecognition(fresh);
  }catch(e){if(alive.current)setError(receiptReadError(e));}finally{refreshLock.current=false;}
 }

 function applyRecognition(fresh:ReviewAccount){void readRecognitionFields(new AbortController().signal).catch(()=>{});draftRef.current={dirty:false,row:fresh};setRow(fresh);const d=withCategoryDefaults(reviewDraft(fresh),fresh);writeDraft(d);setOriginal(JSON.stringify(d));setCandidate(null);setRemoved([]);setExcludeKeys(null);setError('');retry.current=null;}
 useEffect(()=>{dialog.current?.showModal();const controller=new AbortController();alive.current=true;
  async function load(){try{const rows=await readScopedReceiptAccounts(storeId,controller.signal,'','','ALL',batchId);const current=rows.find(a=>a.batch_id===batchId);if(!current)throw Error('RECEIPT_ACCESS_DENIED');if(controller.signal.aborted)return;setSkipFreight(true);setDiscountOpen(false);setDiscountValue('');setTargetStore(storeId);draftRef.current={dirty:false,row:current};setRow(current);const d=withCategoryDefaults(reviewDraft(current),current);writeDraft(d);setOriginal(JSON.stringify(d));setRemoved([]);setExcludeKeys(null);setError('');retry.current=null;
   void readRecognitionFields(controller.signal).catch(()=>{});
  }catch(e){if(!controller.signal.aborted)setError(receiptReadError(e));}}
  void load();return()=>{alive.current=false;controller.abort();};
 },[storeId,batchId,reload,manualEntry,withCategoryDefaults,readRecognitionFields]);
 const sourcePaths=JSON.stringify(row?.documents?.map(document=>document.path)||[]);
 const hasPhotos=!!row?.documents?.length;
 useEffect(()=>{
  return ()=>{setUrls({});};
 },[sourcePaths,retakeRevision]);
 useEffect(()=>{
  if(!hasPhotos)return;
  const controller=new AbortController();
  void receiptRead(signal=>supabase.rpc('baihuayuan_receipt_photo',{
   p_action:'list',p_store:storeId,p_data:{batch_id:batchId},
  }).abortSignal(signal),controller.signal).then(result=>{
   if(controller.signal.aborted)return;
   if(result.error||!Array.isArray(result.data))throw Error('PHOTO_RETAKE_READ_FAILED');
   const tasks=result.data as unknown as {batch_id:string;document_id:string}[];
   setRetakePending(tasks.filter(task=>task.batch_id===batchId).map(task=>task.document_id));
   setRetakeReadError('');
  }).catch(()=>{if(!controller.signal.aborted)setRetakeReadError('重拍狀態暫時無法讀取。');});
  return()=>controller.abort();
 },[storeId,batchId,hasPhotos,retakeRevision]);
 useEffect(()=>{if(!dirty&&!saving)return;const warn=(e:BeforeUnloadEvent)=>e.preventDefault();window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[dirty,saving]);
 useEffect(()=>{
  const controller=new AbortController();
  void cache.read('products',signal=>readSharedReceiptProducts(storeId,signal)).then(rows=>{
   if(!controller.signal.aborted)setSharedProducts({store:storeId,rows});
  }).catch(()=>{
   if(!controller.signal.aborted)setSharedProducts({store:storeId,rows:[],error:true});
  });
  return()=>controller.abort();
 },[storeId,reload,cache]);
 const readyForFocus=!!draft;
 useEffect(()=>{
  if(!initialRowKey||!readyForFocus)return;
  const rows=dialog.current?.querySelectorAll<HTMLTableRowElement>('tr[data-receipt-row]');
  const target=rows&&Array.from(rows).find(line=>line.dataset.receiptRow===initialRowKey);
  target?.focus({preventScroll:true});
  target?.scrollIntoView({block:'nearest',inline:'nearest'});
 },[initialRowKey,readyForFocus]);
 const canRemoveDuplicate=!!row&&row.batch_id===batchId&&row.can_edit&&row.record_state==='LIVE'
  &&!row.received_at&&row.receipt_status!=='COMPLETED'&&!row.lines.some(l=>l.custody_posted);
 async function deleteDuplicate(){
  if(!row||!canRemoveDuplicate||lock.current)return;
  const number=row.batch_number||batchId;
  const title=[number,row.supplier_name,row.receipt_date].filter(Boolean).join(' · ');
  if(!window.confirm(['確定刪除這張重複貨單？',title,
   dirty?'這張貨單尚未儲存的修改會一併捨棄。':'',
   receiptFinanceSent(row)?'這張貨單已送對帳，請確認保留的貨單正確。':'',
   '只移除本張及其明細，保留原始照片與其他貨單。可從貨單管理的「已刪除的重複貨單」復原。'].filter(Boolean).join('\n')))return;
  lock.current=true;setSaving(true);setAction('remove');setError('');refreshEpoch.current++;
  try{
   await removeDuplicateReceipt(storeId,batchId,number);
   if(!alive.current)return;
   draftRef.current={dirty:false,row:null};
   cache.invalidate('history');cache.stale('prices');onRemoved?.(batchId,number);
   if(nextId&&onNavigate)onNavigate(nextId,undefined,batchId);else onClose();
  }catch(e){
   if(alive.current)setError(/APP_FORBIDDEN|42501/.test(String((e as {message?:string})?.message))?'沒有移除此貨單的權限。':'未能確認刪除結果，請重新讀取貨單清單。');
  }finally{lock.current=false;if(alive.current)setSaving(false);}
 }
 function close(){if(lock.current)return;if(dirty&&!window.confirm('還有未儲存修正。確定捨棄並關閉？'))return;onClose();}
 function navigate(id:string|null|undefined){if(!id||lock.current||!onNavigate)return;if(dirty){void save(false,false,false,id);return;}onNavigate(id);}
 function reloadData(){if(lock.current)return;if(row){void readRecognition();return;}setError('');setReload(n=>n+1);}
 async function checkDuplicate(input:DuplicateInput){
  if(!row||row.record_state!=='LIVE'||row.received_at||row.receipt_status==='COMPLETED'||row.review_completed||row.entry_completed)return true;
  const supplier=input.header.supplier_name;
  if(!supplier||(!input.header.document_number&&(!input.header.receipt_date||!input.total)))return true;
  lock.current=true;setSaving(true);setError('');refreshEpoch.current++;
  let choice:'keep'|'exclude'|'cancel'='cancel';
  try{
   const existing=await readScopedReceiptAccounts(targetStore,new AbortController().signal,'','',supplier);
   if(!alive.current)return false;
   const matches=receiptDuplicateMatches(batchId,input,existing);
   if(!matches.length)return true;
   choice=await new Promise<'keep'|'exclude'|'cancel'>(decide=>setComparison({store:targetStore,current:row,input,matches,decide}));
  }catch{
   if(alive.current)setError('重複貨單比對暫時失敗，尚未儲存。請再試一次。');
  }finally{
   lock.current=false;
   if(alive.current){setComparison(undefined);setSaving(false);}
  }
  if(choice==='exclude'&&alive.current)await deleteDuplicate();
  return alive.current&&choice==='keep';
 }
 async function save(checked:boolean,next:boolean,finished=false,targetId?:string,continuePhoto=false){
  setPendingUnit(undefined);
  if(!row||!draft||lock.current)return;
  const catalog=matchingRef.current.store===storeId?matchingRef.current.catalog:undefined;
  if(draft.lines.some(l=>l.releaseSupplier&&(!localStore||l.releaseSupplier!==canonicalSupplier||l.releaseDate&&draft.date&&draft.date<l.releaseDate))){
   setError('供應商、門市或日期與原寄庫資料不符，請重新選取寄庫品項。');return;
  }
  const resolvedDraft=catalog&&targetStore===storeId&&!row.received_at&&row.receipt_status!=='COMPLETED'&&!draft.entryMetadata?.equipment
   ?restoreReceiptSupplierAliases(draft,catalog,exactReceiptSupplier(suppliersRef.current.rows,draft.supplier)?.name||draft.supplier):draft;
  const previousLines=new Map(row.lines.map(line=>[line.row_key,line]));
  const confirming=finished||(
   row.review_completed&&row.receipt_status!=='COMPLETED'&&!row.received_at&&targetStore===storeId&&!draft.entryMetadata?.equipment
   &&resolvedDraft.lines.some(line=>{
    const previous=previousLines.get(line.row_key);
    return !!line.create_ingredient||Boolean(line.ingredient_match_pending)!==Boolean(previous?.ingredient_match_pending)
     ||(line.ingredient_id||null)!==(previous?.ingredient_id||null)
     ||previous?.ingredient_status==='REVIEW'&&line.ingredient_status!=='REVIEW'&&!!line.ingredient_id;
   })
  );
  if(confirming&&supplierEditable&&supplierChoices.length&&localStore&&draft.supplier.trim()&&!selectedSupplier&&draft.supplier!==row.supplier_name){
   setSupplierOpen(true);setError('請選擇已有的供應商，或選好分類並建立新供應商。可先儲存草稿。');return;
  }
  if(confirming&&!draft.entryMetadata?.equipment&&pendingReceiptPurchases(uncertainFields).length){setError('請先核對待確認品項，逐筆加入明細或略過。');return;}
  if((confirming||checked||continuePhoto)&&(retakePending.length||retakeReadError)){setError(receiptError('PHOTO_RETAKE_REQUIRED'));return;}
  let data:ReturnType<typeof reviewPayload>&{entry_completed?:boolean;review_completed?:boolean};
  try{
   const classified=withCategoryDefaults(catalogSupplier&&localStore&&draft.supplier!==row.supplier_name?{...resolvedDraft,supplier:catalogSupplier.name}:resolvedDraft,row);
   const prepared=confirming?receiptEntryDraft(classified):{...classified,lines:classified.lines.filter(line=>!line.row_key.startsWith('local-catalog-')||line.quantity.trim())};
   if(confirming){const issue=receiptCompletionError(prepared);if(issue)throw Error(issue);}
   data=reviewPayload(row,prepared,checked);
   if(confirming)data={...data,entry_completed:true,review_completed:true};
  }catch(e){setError(e instanceof Error?e.message:'請檢查輸入');return;}
  if(!await checkDuplicate(data))return;
  if(continuePhoto){await samePhoto(data);return;}
  const key=JSON.stringify({storeId,batchId,targetStore,data});if(retry.current?.key!==key)retry.current={key,id:crypto.randomUUID()};lock.current=true;setAction(targetStore!==storeId?'move':'save');setSaving(true);setError('');refreshEpoch.current++;setCandidate(null);
  try{const saved=await (targetStore!==storeId?correctReceiptStore(storeId,batchId,targetStore,data,retry.current.id):saveReceiptReview(storeId,batchId,data,retry.current.id,!!(row.review_completed||row.entry_completed||row.received_at)));if(!alive.current)return;retry.current=null;
   const priorHistory=cache.peek<ReviewAccount[]>('history');
   if(priorHistory?.fresh&&targetStore===storeId){
    const others=priorHistory.value.filter(a=>a.batch_id!==saved.batch_id);
    cache.replace('history',[saved,...others]);
   }else cache.invalidate('history');
   draftRef.current={dirty:false,row:saved};setRow(saved);if(manualEntry&&(confirming||saved.review_completed||saved.entry_completed||saved.received_at)){
    historyCache.current=null;historyRequest.current++;setHistoryLoading(false);setSuggestions({supplier:'',items:[]});cache.stale('prices');cache.invalidate('codes','matching','products');loadCatalog(true);
   }const fresh=reviewDraft(saved);writeDraft(fresh);setOriginal(JSON.stringify(fresh));setRemoved([]);setRetakeNeedsSave(false);window.dispatchEvent(new Event('custody-reminder-change'));onSaved(saved,false);if(targetStore!==storeId){window.dispatchEvent(new Event('receipt-store-change'));const destination=targetId||(next?nextId:null);if(destination&&onNavigate)onNavigate(destination);else onClose();return;}const destination=targetId||(next?nextId:null);if(destination&&onNavigate)onNavigate(destination);}
  catch(e){
   if(alive.current){
    const message=e&&typeof e==='object'&&'message' in e?String(e.message):String(e);
    if(message.includes('PHOTO_RETAKE_REQUIRED')){
     setError(receiptError(e));
     setRetakeRevision(value=>value+1);
    }else setError(targetStore!==storeId?`門市移轉未完成。${reviewError(e)}`:reviewError(e));
   }
  }finally{lock.current=false;if(alive.current)setSaving(false);}
 }
 const samePhotoRetry=useRef<{key:string;id:string}|null>(null);
 async function samePhoto(completed?:ReturnType<typeof reviewPayload>){
  if(!row||!draft||lock.current||!onNavigate||!allowSamePhoto||!row.can_edit||row.record_state!=='LIVE')return;
  if(targetStore!==storeId){setError('請先儲存門市變更，再新增同照片貨單。');return;}
  let data:ReturnType<typeof reviewPayload>|null=completed??null;try{if(!completed&&dirty)data=reviewPayload(row,withCategoryDefaults(receiptEntryDraft(draft),row),false);}catch(e){setError(e instanceof Error?e.message:'請檢查輸入');return;}
  if(!completed&&data&&!await checkDuplicate(data))return;
  const key=JSON.stringify({storeId,batchId,data});if(samePhotoRetry.current?.key!==key)samePhotoRetry.current={key,id:crypto.randomUUID()};
  lock.current=true;setAction('same-photo');setSaving(true);setError('');refreshEpoch.current++;
  try{const result=await createReceiptSamePhoto(storeId,batchId,data,samePhotoRetry.current.id);if(!alive.current)return;samePhotoRetry.current=null;cache.invalidate('history');cache.stale('prices');onSaved(result.source_account,false);onSaved(result.account,false);onNavigate(result.account.batch_id,result.account);}
  catch(e){if(alive.current)setError(`同照片新增未完成。${reviewError(e)}`);}finally{lock.current=false;if(alive.current)setSaving(false);}
 }
 async function showItems(index:number){
  setPendingUnit(undefined);
  setSupplierOpen(false);setItemPicker(index);if(!draft||targetStore!==storeId)return;
  const supplier=draft.supplier.trim();if(suggestions.supplier===supplier&&suggestions.items.length)return;
  await loadHistory(supplier);

 }
 function updateLine(index:number,key:string,value:string){
  if(key==='product_name')setPendingUnit(undefined);
  setDraft(current=>{
   const originalLine=current?.lines[index];
   if(!current||!originalLine)return current;
   const changed=changeReceiptPriceField(current,index,key,value);
   if(['unit_price','subtotal','product_name','unit','specification'].includes(key))delete changed.lines[index].pendingQuote;
   if(key==='product_name'&&originalLine.ingredient_code&&originalLine.row_key.startsWith('local-')&&!originalLine.quantity){changed.lines[index].unit_price='';changed.lines[index].unit='';changed.lines[index].specification='';}
   if(originalLine.create_ingredient&&(key==='unit'||key==='specification')){
    changed.lines[index]=chooseReceiptIngredient(changed.lines[index],null,categoryContext(current).catalog||emptyIngredientMatching,current.supplier);
   }
   // A newly entered name can match supplier memory. Keep an explicitly cleared association null.
   if(key==='product_name'||originalLine.ingredient_id===undefined&&['unit','specification'].includes(key)){
    delete changed.lines[index].ingredient_id;
   }
   return withCategoryDefaults(changed);
  });
 }
 function resolveIngredient(index:number,ingredient:MatchIngredient|null,confirmAlias=false){
  if(!row||lock.current||targetStore!==storeId)return;
  const catalog=pickerCatalog?.store===storeId?pickerCatalog.catalog:emptyIngredientMatching;
  setDraft(current=>{
   const line=current?.lines[index];
   if(!current||!line)return current;
   const original=row.lines.find(saved=>saved.row_key===line.row_key);
   const receiptName=line.supplier_item_name||original?.supplier_item_name||original?.source_product||(confirmAlias?line.product_name:'');
   const productName=ingredient?(receiptName||ingredientLabel(ingredient.name)):line.product_name;
   const resolved=chooseReceiptIngredient({...line,product_name:productName},ingredient,catalog,current.supplier);
   return {...current,lines:current.lines.map((value,i)=>i===index?{
    ...resolved,product_name:productName,unit:line.unit||resolved.unit,specification:line.specification,
   }:value)};
  });
  setItemPicker(null);
 }
 function addFreight(){
  if(!draft||lock.current)return;
  const existing=draft.lines.findIndex(line=>line.product_name==='運費'&&receiptHandling(line)==='FREIGHT');
  if(existing>=0){setError('這張貨單已有運費，請直接修改該筆金額。');return;}
  const fee={row_key:'local-fee-'+crypto.randomUUID(),product_name:'運費',unit:'筆',quantity:'1',specification:'',unit_price:'',subtotal:'',note:'',handling:'FREIGHT' as const,category:'其他'};
  setDraft({...draft,lines:[...draft.lines,fee]});setError('');setItemPicker(null);
 }
 function addRow(){
  if(!draft||lock.current)return;
  const line={row_key:`local-${crypto.randomUUID()}`,product_name:'',specification:'',unit:'',quantity:'',unit_price:'',subtotal:'',category:'待分類',note:''};
  setDraft(d=>d?withCategoryDefaults({...d,lines:[...d.lines,line]}):d);setItemPicker(null);setError('');
 }
 function removeRow(index:number){
  setPendingUnit(undefined);
  if(!draft||lock.current)return;
  const line=draft.lines[index];if(!line||line.custody_posted||(line.custody_reminder_id&&line.releaseStart==null)||line.custody_event_id)return;
  setRemoved(items=>[...items,{line,index}]);setDraft(d=>d?{...d,lines:d.lines.filter(l=>l.row_key!==line.row_key)}:d);setItemPicker(null);
 }
 function excludeCatalogRows(){
  if(!draft||!row?.can_edit||row.record_state!=='LIVE'||row.received_at||row.receipt_status==='COMPLETED'||lock.current||!excludeKeys?.length)return;
  const keys=new Set(excludeKeys);
  const items=draft.lines.map((line,index)=>({line,index})).filter(({line})=>keys.has(line.row_key)&&canExcludeReceiptCatalogLine(line));
  const removedKeys=new Set(items.map(({line})=>line.row_key));
  setRemoved(previous=>[...previous,...items.reverse()]);
  setDraft({...draft,lines:draft.lines.filter(line=>!removedKeys.has(line.row_key))});
  setExcludeKeys(null);setItemPicker(null);
 }
 async function decidePurchase(rowKey:string,decision:'INCLUDE'|'IGNORE'){
  if(!row?.run_id||!row.can_edit||row.record_state!=='LIVE'||row.received_at||row.receipt_status==='COMPLETED'||lock.current)return;
  if(dirty){setError('請先儲存目前明細，再處理待核對品項。');return;}
  lock.current=true;setSaving(true);setError('');
  try{
   const result=await receiptRead(signal=>supabase.rpc('set_baihuayuan_receipt_line_decision',{p_store_id:storeId,p_batch_id:batchId,p_run_id:row.run_id!,p_row_key:rowKey,p_decision:decision}).abortSignal(signal),new AbortController().signal);
   if(result.error)throw result.error;
   const fresh=(await readScopedReceiptAccounts(storeId,new AbortController().signal,'','','ALL',batchId)).find(r=>r.batch_id===batchId);
   if(!fresh)throw Error('RECEIPT_ACCESS_DENIED');
   if(alive.current){setUncertainFields(fields=>fields.filter(field=>field.row_key!==rowKey));applyRecognition(fresh);}
  }catch{if(alive.current)setError('無法重新載入待核對品項，請重新讀取貨單後確認。');}
  finally{lock.current=false;if(alive.current)setSaving(false);}
 }
 function undoRemove(){
  if(lock.current||!removed.length)return;
  const last=removed[removed.length-1];setDraft(d=>{if(!d)return d;const lines=[...d.lines];lines.splice(Math.min(last.index,lines.length),0,last.line);return {...d,lines};});setRemoved(items=>items.slice(0,-1));setItemPicker(null);
 }
 function needsCheck(index:number,key:string){
  const line=draft?.lines[index];if(!line)return false;
  if(line.row_key.startsWith('local-catalog-')&&!line.quantity.trim())return false;
  if(['product_name','quantity','unit','unit_price'].includes(key)&&!line[key as keyof typeof line])return true;
  const fieldName=key==='product_name'?'product':key==='unit_price'?'unit_price_ex_tax':key;
  return uncertainFields.some(f=>f.row_key===line.row_key&&f.field_name===fieldName&&String(f.value??'')===String(line[key as keyof typeof line]??''))&&!(row?.edit_revision);
 }
 function selectSupplierTax(current:ReviewDraft,name:string){
  const supplier=exactReceiptSupplier(suppliersRef.current.rows,name);
  const policy=supplier?.is_active!==false&&!supplier?.is_removed?supplier?.receipt_tax_policy:null;
  const prior=current.entryMetadata?.taxPolicy;
  if(name===current.supplier&&prior)return current;
  if(current.entryMetadata?.equipment||(!policy&&!prior))return {...current,supplier:name};
  if(policy==='INCLUDED5')return chooseReceiptTaxPolicy({...current,supplier:name},policy);
  const cleared=prior&&prior!=='MANUAL'&&(!policy||policy==='MANUAL')?changeReviewTax(receiptEntryDraft(current),'',row?.source_total!=null||row?.amount_override?.total!=null):current;
  return {...current,tax:cleared.tax,total:cleared.total,supplier:name,entryMetadata:{...current.entryMetadata,taxPolicy:policy||undefined}};
 }
 async function saveSupplierTax(){
  const policy=draft?.entryMetadata?.taxPolicy;
  if(!catalogSupplier||!policy||!supplierEditable||lock.current||readOnly)return;
  if(!window.confirm('將「'+catalogSupplier.name+'」設為「'+receiptTaxPolicies[policy]+'」？共用此廠商的門市將套用於新貨單。'))return;
  lock.current=true;setSaving(true);setSupplierNotice('');setSupplierError('');
  try{
   const result=await supabase.rpc('set_supplier_receipt_tax' as never,{p_store:storeId,p_supplier:catalogSupplier.id,p_policy:policy} as never);
   if(result.error||result.data!==policy)throw Error('SUPPLIER_TAX_SAVE');
   if(!alive.current)return;
   const next={...suppliersRef.current,store:storeId,rows:suppliersRef.current.rows.map(s=>s.id===catalogSupplier.id?{...s,receipt_tax_policy:policy}:s)};
   cache.invalidate('suppliers');suppliersRef.current=next;setSuppliers(next);setSupplierNotice(catalogSupplier.name+' 已預設為'+receiptTaxPolicies[policy]);
  }catch{if(alive.current)setError('未能儲存廠商計稅方式，請重試。');}
  finally{lock.current=false;if(alive.current)setSaving(false);}
 }
 function overrideTax(current:ReviewDraft,value:string):ReviewDraft{
  const changed=changeReviewTax(receiptEntryDraft(current),value,row?.source_total!=null||row?.amount_override?.total!=null);
  const entryMetadata=current.entryMetadata?.taxPolicy?{...current.entryMetadata,taxPolicy:'MANUAL' as const}:current.entryMetadata;
  return {...current,entryMetadata,tax:value,total:changed.total};
 }
 function update(key:keyof Omit<ReviewDraft,'lines'|'receiptCategories'|'entryMetadata'>,value:string){if(key==='supplier'&&draft&&value!==draft.supplier){
  if(draft.lines.some(line=>line.row_key.startsWith('local-catalog-')&&line.quantity.trim())&&!window.confirm('更換供應商會清除目前從常購品項填入的數量。繼續？'))return;
  setDraft(current=>current?{...current,lines:current.lines.filter(line=>!line.row_key.startsWith('local-catalog-'))}:current);
  }if(key==='supplier'){setPendingUnit(undefined);setCommonOpen(false);historyRequest.current++;setItemPicker(null);setHistoryLoading(false);}setDraft(d=>d?(key==='tax'?overrideTax(d,value):key==='supplier'?withCategoryDefaults(selectSupplierTax(d,value)):{...d,[key]:value}):d);}
 const billableDraft=draft?receiptEntryDraft(draft):null;
 let amounts:ReturnType<typeof receiptEntryAmounts>|null=null;try{if(billableDraft)amounts=receiptEntryAmounts(billableDraft);}catch{/* Invalid input remains in the draft, never coerced to zero. */}
 const equipment=draft?.entryMetadata?.equipment;
 const included=!equipment&&draft?.entryMetadata?.taxPolicy==='INCLUDED5';
 const priceLabel=included?'含稅':'未稅';
 const documentType=equipment?.kind||'PURCHASE';
 const documentDiscount=draft?.entryMetadata?.discount;
 const summary={original:0,goods:0,freight:0};
 if(discountOpen)for(const item of billableDraft?.lines||[]){
  if(receiptHandling(item)==='CUSTODY_RELEASE')continue;
  const display=discountDisplay(item,included);
  if(!display)continue;
  if(discountFreight(item))summary.freight+=display.amount;
  else{summary.original+=display.original;summary.goods+=display.amount;}
 }
 let discountAmount:number|undefined;
 try{if(billableDraft)discountAmount=receiptDocumentDiscount(billableDraft)?.amount;}catch{/* Show the validation message when saving. */}
 function changeDocumentType(kind:string){
  if(kind==='new'){void editOption('nature');return;}

  setDraft(current=>{
   if(!current)return current;
   const entryMetadata={...current.entryMetadata};
   delete entryMetadata.nature;delete entryMetadata.skipPrice;
   if(kind.startsWith('n:')||kind==='PURCHASE'){
    delete entryMetadata.equipment;
    if(kind.startsWith('n:')){entryMetadata.nature=kind.slice(2);entryMetadata.skipPrice=true;}
   }
   else {delete entryMetadata.taxPolicy;entryMetadata.equipment={name:'',date:'',model:'',warranty_until:'',...entryMetadata.equipment,kind:kind as ReceiptEquipmentDocument["kind"]};}
   return {...current,entryMetadata};
  });
  setError('');
 }
 function updateEquipment(key:Exclude<keyof ReceiptEquipmentDocument,'kind'>,value:string){
  setDraft(current=>current?.entryMetadata?.equipment?{...current,entryMetadata:{...current.entryMetadata,equipment:{...current.entryMetadata.equipment,[key]:value}}}:current);
 }
 function toggleDiscount(){
  if(!discountOpen){setDiscountKind(documentDiscount?.kind||'AMOUNT');setDiscountValue(documentDiscount?included&&documentDiscount.kind==='AMOUNT'?receiptGross(String(documentDiscount.value)):String(documentDiscount.value):'');}
  setSkipFreight(!draft?.lines.some(line=>discountFreight(line)&&line.discountValue?.trim()));
  setDiscountOpen(!discountOpen);
 }
 function applyDiscount(value:string){
  if(!draft)return;
  try{
   if(!value.trim())throw Error('請先輸入折扣。');
   const next=distributeReceiptDiscount(draft,discountKind,included&&discountKind==='AMOUNT'?receiptExclusive(value):value,skipFreight,row?.source_total!=null||row?.amount_override?.total!=null);
   setDraft(next);
   setDiscountValue('');
   setError('');
  }catch(e){setError(e instanceof Error?e.message:'請檢查折扣。');}
 }
 const missingPrices=billableDraft?receiptMissingPrices(billableDraft.lines):0;
 const receivingLocked=!!row?.received_at;
 const readOnly=!!row&&(!row.can_edit||row.record_state!=='LIVE');
 const natureLocked=receivingLocked||row?.receipt_status==='COMPLETED'||(!row?.receipt_entry_metadata?.equipment&&(!!row?.finance_sent_at||!!row?.review_completed||!!row?.checked_at));
 const localStore=targetStore===storeId;
 const supplierName=draft?.supplier.trim()||'';
 const supplierChoices=suppliers.store===storeId?suppliers.rows:[];
 const selectedSupplier=exactReceiptSupplier(supplierChoices,supplierName);
 const canonicalSupplier=selectedSupplier?.name||supplierName;
 const catalogSupplier=selectedSupplier?.is_active===false||selectedSupplier?.is_removed?undefined:selectedSupplier;
 const options=suppliers.store===storeId?suppliers.options||[]:[];
 const natures=options.filter(o=>o.kind==='nature').map(o=>o.label);
 const nature=draft?.entryMetadata?.nature;
 const natureChoices=[...new Set(['雜購','贊助',...natures,...(nature?[nature]:[])])];
 const categories=[...new Set([...SUPPLIER_CATEGORIES,...options.filter(o=>o.kind==='category').map(o=>o.label),...supplierChoices.map(s=>supplierCategory(s.supplier_category)).filter(Boolean)])];
 async function editOption(kind:Choice['kind'],previous?:string,remove=false,assign?:string){
  if(lock.current||!supplierEditable||readOnly)return;
  const supplier=assign?catalogSupplier:undefined;
  const label=remove?'':assign||window.prompt(kind==='nature'?'單據性質名稱':'供應商分類名稱',previous||'')?.trim();
  if(!remove&&!label)return;
  if(remove&&!window.confirm('停用「'+previous+'」？已儲存的貨單會保留原名稱。'))return;
  if(!assign&&label&&label!==previous&&(kind==='nature'?[...Object.values(receiptDocumentTypes),...natureChoices]:categories).includes(label)){setError('已有相同名稱。');return;}
  if(assign&&(!supplier||!window.confirm('將「'+supplier.name+'」的供應商分類設為「'+assign+'」？共用此廠商的門市將同步更新。')))return;
  lock.current=true;setSaving(true);setError('');
  try{
   const r=await supabase.rpc('receipt_option' as never,{p_store:storeId,p_kind:kind,p_label:label,p_previous:previous||null,p_supplier:supplier?.id||null} as never);
   if(r.error||r.data!==label)throw Error('OPTION_FAILED');
   if(!alive.current)return;
   const next={...suppliersRef.current};
   if(supplier)next.rows=next.rows.map(s=>s.id===supplier.id?{...s,supplier_category:assign}:s);
   else next.options=[...options.filter(o=>o.kind!==kind||o.label!==previous),...(label?[{kind,label}]:[])];
   cache.invalidate('suppliers');suppliersRef.current=next;setSuppliers(next);
   if(supplier)setDraft(d=>d?withCategoryDefaults(d,row,true):d);
   else if(kind==='nature')changeDocumentType(label?'n:'+label:'PURCHASE');
   else if(label&&(creating||!catalogSupplier)){setNewSupplierCategory(label);setSupplierOpen(true);}
  }catch{if(alive.current)setError('無法儲存，請確認名稱在 30 字內及供應商編輯權限。');}
  finally{lock.current=false;if(alive.current)setSaving(false);}
 }
 const [manage,setManage]=useState<Selection>();
 const [commonOpen,setCommonOpen]=useState(false);
 const [packPicker,setPackPicker]=useState('');
 const [activeChoice,setActiveChoice]=useState(0);
 const [newName,setNewName]=useState<string|null>(null);
 const catalogRetry=useRef<{key:string;id:string}|null>(null);
 const [registered,setRegistered]=useState<{batch:string;key:string;code:string}>();
 const [pendingUnit,setPendingUnit]=useState<{key:string;name:string;supplier:string;batch:string}>();
 const [registering,setRegistering]=useState<string>();
 const [comparison,setComparison]=useState<DuplicateCheck>();
 const creating=newName!==null;
 const candidateName=(newName??supplierName).trim();
 const existingChoice=exactReceiptSupplier(supplierChoices,candidateName);
 const supplierMatches=matchReceiptSuppliers(supplierChoices,candidateName);
 const mayCreate=supplierEditable&&suppliers.store===storeId&&localStore&&!readOnly&&!receivingLocked;
 function closeSupplier(){
  setSupplierOpen(false);setNewName(null);setNewSupplierCategory('');
 }
 function chooseSupplier(name:string){
  if(catalogSupplier?.name===name)setDraft(current=>current?withCategoryDefaults({...current,supplier:name}):current);
  else update('supplier',name);
  closeSupplier();
 }
 const norm=(value?:string|null)=>value?.normalize('NFKC').replace(/\s+/gu,'').toLowerCase()||'';
 const sameVendor=(item:PurchaseBaselineRow)=>!!supplierName&&(item.catalog_aliases?.some(a=>norm(a.supplier)===norm(canonicalSupplier))||norm(item.supplier_name)===norm(canonicalSupplier)
  ||!!catalogSupplier&&exactReceiptSupplier(supplierChoices,item.supplier_name)?.id===catalogSupplier.id);
 const available=localStore&&!equipment&&!readOnly&&!receivingLocked&&row?.receipt_status!=='COMPLETED'
  ?(purchaseCatalog||[]).filter(item=>!item.archived&&/^CP-\d+$/.test(item.item_code||'')&&!isHistoricalUsageLabel(catalogName(item))):[];
 const common=available.filter(sameVendor);
 function visibleCode(code?:string|null){return /^(BH-|F\d)/i.test(code||'')?'':code;}
 function catalogName(item:PurchaseBaselineRow){return item.display_name||item.item_name;}
 function showOriginal(item:PurchaseBaselineRow){
  const price=catalogOriginalPrice(item);
  if(price==null)return item.pricePending?'原價讀取中 · ':'';
  return '原價 $'+(included?receiptGross(String(price)):price)+'／';
 }
 function catalogKey(item:PurchaseBaselineRow){return item.item_code||item.legacy_item_code||String(item.source_row);}
 function alternateNames(item:PurchaseBaselineRow){return (item.catalog_aliases||[]).flatMap(a=>[a.name,a.display,a.code,a.legacy]);}
 function searchBaseline(query:string){
  const key=norm(query);
  if(!key)return [];
  return uniqueCatalogCodes(available.filter(item=>[item.item_name,item.display_name,item.store_alias,item.item_code,item.pack_code,item.pack_name,item.legacy_item_code,...alternateNames(item)]
   .some(name=>norm(name).includes(key))).sort((a,b)=>Number(sameVendor(b))-Number(sameVendor(a))
    ||Number(norm(catalogName(b))===key)-Number(norm(catalogName(a))===key)
    ||(b.listed_purchase_date||'').localeCompare(a.listed_purchase_date||'')),catalogKey);
 }
 function selectBaseline(item:PurchaseBaselineRow,index:number){
  setPendingUnit(undefined);setPackPicker('');
  if(lock.current||!localStore)return;
  const id=crypto.randomUUID();
  setDraft(current=>{
   if(!current)return current;
   const empty={row_key:'local-'+id,product_name:'',specification:'',unit:'',quantity:'',unit_price:'',subtotal:'',category:'待分類',note:''};
   const base:ReviewDraft=index===current.lines.length?{...current,lines:[...current.lines,empty]}:current;
   const original=base.lines[index];
   if(!original||original.custody_posted)return current;
   const next=applySupplierItem(base,index,{name:catalogName(item),unit:item.purchase_unit,specification:item.specification,
    category:item.category,price:current.entryMetadata?.nature==='贊助'?0:catalogOriginalPrice(item),date:item.listed_purchase_date||''},categoryContext(current));
   const line=next.lines[index];
   const catalog=matchingRef.current.store===storeId?matchingRef.current.catalog:undefined;
   const codes=[item.legacy_item_code,item.item_code].filter(Boolean);
   const match=catalog?.ingredients.find(i=>!i.archived&&[i.canonical_code,i.ingredient_code].some(c=>c&&codes.includes(c)));
   const chosen=match&&catalog?chooseReceiptIngredient(line,match,catalog,current.supplier):line;
   next.lines[index]={...chosen,pendingQuote:item.pricePending&&!chosen.unit_price.trim()&&!chosen.subtotal.trim()?{row:item.source_row,supplier:current.supplier}:undefined,product_name:catalogName(item),ingredient_code:item.item_code||chosen.ingredient_code,
    specification:item.specification,unit:item.purchase_unit,ingredient_id:match?.id};
   return next;
  });
  setCommonOpen(false);setItemPicker(null);setActiveChoice(0);
 }
 function beginRegistration(index:number,name:string,history?:SupplierItem){
  const line=draft?.lines[index];
  if(!line||lock.current)return;
  if(history?.unit||line.unit.trim())return registerItem(index,name,history);
  setItemPicker(null);setActiveChoice(0);
  setPendingUnit({key:line.row_key,name,supplier:canonicalSupplier,batch:batchId});
  const select=dialog.current?.querySelector<HTMLSelectElement>(`select[aria-label="第 ${index+1} 筆 單位"]`);
  select?.focus();
  try{select?.showPicker?.();}catch{/* Unsupported pickers still receive keyboard focus. */}
 }
 async function registerItem(index:number,name:string,history?:SupplierItem,selectedUnit?:string){
  const line=draft?.lines[index];
  if(!row||!draft||!line||!manualEntry||!localStore||!purchaseCatalog||lock.current||readOnly||receivingLocked||equipment||
   row.receipt_status==='COMPLETED'||line.custody_posted||receiptHandling(line)!=='NORMAL'||isFreightName(name))return;
  const source=history?applySupplierItem(draft,index,history,categoryContext(draft)).lines[index]:line;
  const unit=measureUnit(selectedUnit??source.unit);
  if(!canonicalSupplier||!unit||!name.trim())return;
  const item={supplier_name:canonicalSupplier,item_name:name.trim(),purchase_unit:unit,specification:source.specification.trim(),
   category:source.category==='酒水'||source.category==='耗材'?source.category:'食材'};
  const key=JSON.stringify([storeId,batchId,line.row_key,item]);
  if(catalogRetry.current?.key!==key)catalogRetry.current={key,id:crypto.randomUUID()};
  const requestId=catalogRetry.current.id;
  setPendingUnit(undefined);lock.current=true;setSaving(true);setRegistering(line.row_key);setError('');refreshEpoch.current++;
  try{
   const result=await operationDeadline(signal=>supabase.rpc('create_purchase_catalog_item' as never,{
    p_store_id:storeId,p_request_id:requestId,p_item:item,
   } as never).abortSignal(signal));
   if(!alive.current||draftRef.current.row?.batch_id!==batchId)return;
   const duplicate=result.error?.message?.includes('DUPLICATE_CATALOG_ITEM');
   if(result.error?.code==='23505'&&!duplicate){
    loadCatalog(false,true);setError('此食材的編碼資料有衝突，明細已保留。請核對現有品號、規格及單位。');return;
   }
   if(result.error?.code==='42501'){setError('目前帳號無法新增價格表品項。');return;}
   // Another session may have already registered the same pack.
   const confirmed=duplicate?await operationDeadline(signal=>supabase.rpc('get_purchase_catalog_baseline' as never,{
    p_store_id:storeId,
   } as never).abortSignal(signal)):result;
   if(!alive.current||draftRef.current.row?.batch_id!==batchId)return;
   if(confirmed.error||!Array.isArray(confirmed.data))throw Error('UNCONFIRMED');
   const rows=confirmed.data as PurchaseBaselineRow[];
   catalogRequest.current?.abort();setPriceTime(cache.put('prices',rows));cache.invalidate('codes','matching','products');setPriceLoading(false);setPurchaseCatalog(rows);setPurchaseCatalogError(false);
   const matches=rows.filter(r=>!r.archived&&/^CP-\d+$/.test(r.item_code||'')&&norm(r.item_name)===norm(item.item_name)
    &&norm(r.specification)===norm(item.specification)&&measureUnit(r.purchase_unit)===unit&&norm(r.supplier_name)===norm(canonicalSupplier));
   const entry=matches[0],code=entry?.item_code;
   if(matches.length!==1||!code){setError(duplicate?'已有相似品項，請點選品名核對供應商、規格及單位。':'品號無法唯一確認，請重新點選品名核對價格表。');return;}
   catalogRetry.current=null;
   const catalog=await readIngredientMatching(storeId,new AbortController().signal,rows).catch(()=>undefined);
   if(!alive.current||draftRef.current.row?.batch_id!==batchId)return;
   if(catalog){matchingRef.current={store:storeId,catalog};setPickerCatalog({store:storeId,catalog});}
   const match=catalog?.ingredients.find(i=>!i.archived&&(i.catalog_code===code||
    !!entry.legacy_item_code&&[i.canonical_code,i.ingredient_code].includes(entry.legacy_item_code)));
   setDraft(d=>{
    if(!d||d.lines[index]?.row_key!==line.row_key||d.supplier!==draft.supplier)return d;
    const next=applySupplierItem(d,index,{name:item.item_name,unit,specification:item.specification,category:entry.category,
     price:d.entryMetadata?.nature==='贊助'?0:catalogOriginalPrice(entry)??history?.price??null,date:history?.date||''},categoryContext(d));
    const selected={...next.lines[index],supplier_item_name:item.item_name,supplier_item_unit:unit,supplier_item_specification:item.specification};
    const linked=catalog&&match?chooseReceiptIngredient(selected,match,catalog,d.supplier):{...selected,ingredient_id:undefined,ingredient_match_pending:undefined,ingredient_status:undefined};
    next.lines[index]={...linked,product_name:item.item_name,unit,specification:item.specification,ingredient_code:code,create_ingredient:false};
    return next;
   });
   setRegistered(duplicate?undefined:{batch:batchId,key:line.row_key,code});setItemPicker(null);setActiveChoice(0);
   if(dialog.current)requestAnimationFrame(()=>{
    const quantity=dialog.current?.querySelector<HTMLInputElement>(`input[aria-label="第 ${index+1} 筆 數量"]`);
    quantity?.focus();quantity?.select();
   });
  }catch{if(alive.current)setError('尚未確認編碼結果，明細已保留。請點選品名重試。');}
  finally{lock.current=false;if(alive.current){setSaving(false);setRegistering(undefined);}}
 }
 function pickerKey(e:React.KeyboardEvent<HTMLInputElement>){
  if(e.nativeEvent?.isComposing||e.keyCode===229)return;
  if(e.key==='Escape'&&itemPicker!==null){e.preventDefault();setItemPicker(null);return;}
  if(!['ArrowDown','ArrowUp','Enter'].includes(e.key))return;
  const options=e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('.receipt-item-picker >button:not(:disabled):not(.receipt-picker-dismiss),.receipt-item-picker .receipt-quick-option:not(:disabled)');
  if(!options?.length)return;
  e.preventDefault();
  if(e.key==='Enter'){
   const option=options[activeChoice];
   if(!option)return;
   const quantity=e.currentTarget.closest('tr')?.querySelector<HTMLInputElement>('input[aria-label$=" 數量"]');
   if(manualEntry&&option.classList?.contains('receipt-create-option')){option.click();return;}
   if(option.dataset.pack){option.click();return;}
   option.click();quantity?.focus();quantity?.select();return;
  }
  const pos=(activeChoice+(e.key==='ArrowDown'?1:-1)+options.length)%options.length;
  options.forEach((button,i)=>button.dataset.highlight=String(i===pos));setActiveChoice(pos);options[pos].scrollIntoView({block:'nearest'});
 }

 const selectedSupplierCategory=supplierReceiptCategory(supplierChoices,supplierName);
 const categoryLabels=draft?.receiptCategories||[];
 const cutoff=ingredientHistoryCutoff();
 const historyItems=localStore&&suggestions.supplier===supplierName
  ?suggestions.items.filter(item=>!isHistoricalIngredientSource(item.date,cutoff)):[];
 const retakeAllowed=!!row&&!readOnly&&!receivingLocked&&row.receipt_status!=='COMPLETED'&&!row.checked_at&&!receiptFinanceSent(row);
 const retakeDocuments=row?.documents?.filter(document=>!retakePending.includes(document.id))||[];
 const pendingRetake=retakePending.length>0;
 const allowSamePhoto=!pendingRetake&&!retakeReadError&&!row?.review_completed&&!row?.entry_completed&&!row?.received_at&&row?.receipt_status!=='COMPLETED'&&!row?.documents?.some(doc=>doc.path?.includes('/retake-')||'retaken_at' in doc);
 const catalogRows=draft?.lines.filter(canExcludeReceiptCatalogLine)||[];
 const pendingPurchases=pendingReceiptPurchases(uncertainFields);
 const canTidyLines=!!row&&!readOnly&&!receivingLocked&&row.receipt_status!=='COMPLETED'&&targetStore===storeId;
 const reconciliationAvailable=!!row&&!equipment&&(row.status==='CHECKED'||receiptFinanceSent(row)||row.review_completed===true);
 const entryCompleted=row?.review_completed===true;
 function openRetake(documentId:string){
  if(lock.current||!retakeAllowed||retakePending.includes(documentId))return;
  setRetakeNeedsSave(dirty);
  if(!dirty)setRetakePage(documentId);
 }
 return <dialog ref={dialog} className={`receipt-review-workbench receipt-account-dialog receipt-manual-workbench receipt-unified-workbench${extraColumns?" extra-columns":""}`} aria-label="貨單核對" onCancel={e=>{e.preventDefault();close();}}>
  <header><div><h2>貨單建檔</h2>{!draft?.number&&row?.batch_number&&<small>{row.batch_number}</small>}</div><div className="receipt-entry-navigation">{canRemoveDuplicate&&<button type="button" className="text-button danger-text" disabled={saving} onClick={()=>void deleteDuplicate()}>刪除重複貨單</button>}{onNavigate&&<><button type="button" className="shell-secondary" disabled={saving||!previousId} onClick={()=>navigate(previousId)}>上一張</button><small>{positionLabel}</small><button type="button" className="shell-secondary" disabled={saving||!nextId} onClick={()=>navigate(nextId)}>下一張</button></>}<button type="button" className="shell-secondary" disabled={saving} onClick={close}>關閉</button></div></header>
  {supplierNotice&&<p className="receipt-account-help" role="status">{supplierNotice}</p>}
  {error&&!draft&&<p className="sheet-error" role="alert">{error} <button type="button" className="text-button" disabled={saving} onClick={reloadData}>重新讀取</button></p>}
  {!draft&&!error&&<p role="status">正在讀取這張貨單…</p>}
  {row&&draft&&<div ref={split} style={{"--source-width":`${sourceWidth}%`} as CSSProperties} className={`receipt-review-split${sourceVisible?'':' source-hidden'}`}>
   {sourceVisible&&<aside aria-label="原始貨單">

    {dirty&&retakeNeedsSave&&<p className="receipt-retake-status" role="status">請先儲存目前明細，再退回重拍。</p>}
    {(pendingRetake||retakeReadError)&&<div className="receipt-retake-status" role="status">
     {pendingRetake&&<strong>已退回，待門市重拍（{retakePending.length} 張）</strong>}
     {pendingRetake&&retakeAlreadyRequested&&<small>這張照片已有重拍要求，原先的原因與說明已保留。</small>}
     {retakeReadError&&<small>{retakeReadError}</small>}
     <button type="button" className="text-button" disabled={saving} onClick={()=>void readRecognition()}>重新讀取</button>
    </div>}
    <ReceiptSourceViewer key={retakeRevision} documents={row.documents||[]} onUrls={setUrls} documentAction={retakeAllowed?document=>
     <button type="button" className="shell-secondary receipt-retake-button" disabled={saving||retakePending.includes(document.id)}
      onClick={()=>openRetake(document.id)}>{retakePending.includes(document.id)?'待重拍':'退回重拍'}</button>:undefined}/>
   </aside>}
   {sourceVisible&&<div className="receipt-split-handle" role="separator" tabIndex={0} aria-label="調整貨單與明細寬度" aria-orientation="vertical" aria-valuemin={25} aria-valuemax={55} aria-valuenow={sourceWidth} onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();setSourceWidth(v=>Math.max(25,Math.min(55,v+(e.key==='ArrowLeft'?-2:2))));}}} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);}} onPointerMove={e=>{if(!e.currentTarget.hasPointerCapture(e.pointerId)||!split.current)return;const rect=split.current.getBoundingClientRect();setSourceWidth(Math.max(25,Math.min(55,100*(e.clientX-rect.left)/rect.width)));}} onPointerUp={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);}}/>}
   <section className="receipt-review-edit" aria-label={equipment?receiptDocumentTypes[documentType]:'可更正進貨明細'}>
    <fieldset className="receipt-entry-metadata" disabled={saving||readOnly}>
     <div className="receipt-entry-primary">
      <label>{equipment?'單據日期':'貨單日期'}<WorkDayPicker disabled={receivingLocked} label={equipment?'單據日期':'貨單日期'} value={draft.date} onChange={date=>update('date',date)}/></label>
      <div className="receipt-supplier-field" onMouseDown={e=>{if((e.target as HTMLElement).closest('button'))e.preventDefault();}} onBlur={e=>{
       if(e.currentTarget.contains(e.relatedTarget)||saving)return;
       if(!creating&&supplierOpen&&catalogSupplier&&supplierName!==canonicalSupplier)chooseSupplier(canonicalSupplier);
       else if(!creating||e.relatedTarget)closeSupplier();
      }}>
       <div className="receipt-supplier-label"><span>供應商</span>
        {mayCreate&&<button type="button" className="text-button" disabled={saving} onClick={()=>{
         setNewName(selectedSupplier?'':supplierName);setSupplierOpen(true);setNewSupplierCategory('');setSupplierError('');setSupplierNotice('');setItemPicker(null);
        }}>＋ 新增廠商</button>}
       </div>
       <input disabled={receivingLocked} aria-label="貨單供應商" autoComplete="off" placeholder="輸入關鍵字選供應商" value={draft.supplier} maxLength={160}
        onFocus={()=>{if(creating){setNewName(null);setNewSupplierCategory('');}setSupplierOpen(true);setItemPicker(null);}} onClick={()=>setSupplierOpen(true)}
        onKeyDown={e=>{
         if(e.nativeEvent.isComposing)return;
         if(e.key==='Escape'&&supplierOpen){e.stopPropagation();e.preventDefault();closeSupplier();}
         if(e.key==='Enter'&&supplierOpen&&catalogSupplier){e.preventDefault();chooseSupplier(canonicalSupplier);}
        }}
        onChange={e=>{setNewName(null);setSupplierError('');setSupplierNotice('');setNewSupplierCategory('');update('supplier',e.target.value);setSupplierOpen(true);}}/>
       {supplierOpen&&<div className="receipt-supplier-picker" aria-label="供應商快選">
        {supplierError&&<small role="alert">{supplierError}</small>}
        {creating&&mayCreate&&<input aria-label="新廠商名稱" autoFocus autoComplete="off" maxLength={160} placeholder="輸入新廠商名稱" value={newName}
         onChange={e=>{setNewName(e.target.value);setSupplierError('');}}
         onKeyDown={e=>{if(e.key==='Escape'&&!e.nativeEvent.isComposing){e.stopPropagation();e.preventDefault();closeSupplier();}}}/>}
        {existingChoice&&(existingChoice.is_active===false||existingChoice.is_removed)&&<small>同名廠商已停用或移除，請至供應商資料確認。</small>}
        {existingChoice&&existingChoice.name!==candidateName&&existingChoice.is_active!==false&&!existingChoice.is_removed&&<small>「{candidateName}」為「{existingChoice.name}」的別名</small>}
        {mayCreate&&!existingChoice&&creating&&<div className="receipt-create-supplier">
         <select aria-label="新供應商分類" value={newSupplierCategory} onChange={e=>e.target.value==='__add'?void editOption('category'):setNewSupplierCategory(supplierCategory(e.target.value))}><option value="">請選供應商分類</option>{categories.map(category=><option key={category}>{category}</option>)}<option value="__add">＋ 新增分類</option></select>
         <button type="button" disabled={saving||!candidateName||!newSupplierCategory} onClick={()=>void createSupplier()}>儲存並帶入</button>
        </div>}
        {!creating&&mayCreate&&candidateName&&!supplierMatches.length&&!existingChoice&&<small>查無供應商</small>}
        {(!creating||candidateName)&&supplierMatches.map(s=><button type="button" key={s.id} onClick={()=>chooseSupplier(s.name)}>{s.name}</button>)}
        <button type="button" onClick={closeSupplier}>{creating?'取消':'收起'}</button>
       </div>}
      </div>
      {catalogSupplier&&supplierEditable&&!readOnly&&<label>供應商分類<select aria-label="編輯供應商分類" disabled={saving} value={selectedSupplierCategory||''}
       onChange={e=>e.target.value==='__add'?void editOption('category'):void editOption('category',undefined,false,e.target.value)}>
       <option value="" disabled>請選分類</option>{categories.map(c=><option key={c}>{c}</option>)}<option value="__add">＋ 新增分類</option>
      </select></label>}
      {!equipment&&catalogSupplier&&<>
       <label>計稅方式<select aria-label="貨單計稅方式" disabled={readOnly||saving} value={draft.entryMetadata?.taxPolicy||'MANUAL'}
        onChange={e=>{const taxPolicy=e.target.value as ReceiptTaxPolicy;setDraft(d=>d?chooseReceiptTaxPolicy(d,taxPolicy):d);}}>
        {Object.entries(receiptTaxPolicies).map(([value,label])=><option key={value} value={value}>{label}</option>)}
       </select></label>
       {supplierEditable&&!readOnly&&draft.entryMetadata?.taxPolicy&&draft.entryMetadata.taxPolicy!==(catalogSupplier.receipt_tax_policy||'MANUAL')&&
        <button type="button" className="shell-secondary" disabled={saving} onClick={()=>void saveSupplierTax()}>設為廠商預設</button>}
      </>}
      {!equipment&&(!supplierEditable||!catalogSupplier||categoryLabels.length>1||categoryLabels[0]!==selectedSupplierCategory)&&categoryLabels.length>0&&<div className="receipt-category-summary" aria-label="貨單分類">
       <span className="receipt-supplier-category">{categoryLabels.join('、')}</span>
       {categoryLabels.length===1&&categoryLabels[0]===selectedSupplierCategory&&<small>依供應商帶入</small>}
      </div>}
     </div>
     <div className="receipt-entry-secondary">
      <label>單據性質<select aria-label="單據性質" value={nature?'n:'+nature:documentType} disabled={natureLocked||readOnly} onChange={e=>changeDocumentType(e.target.value)}>
       <option value="PURCHASE">一般進貨</option>
       {natureChoices.map(n=><option key={n} value={'n:'+n}>{n}</option>)}
       {Object.entries(receiptDocumentTypes).filter(([id])=>id!=='PURCHASE').map(([id,label])=><option key={id} value={id} disabled={!row.documents?.length}>{label}</option>)}
       {supplierEditable&&<option value="new">＋ 新增單據性質</option>}
      </select></label>
      {nature&&supplierEditable&&!natureLocked&&natures.includes(nature)&&<div>
       <button type="button" className="text-button" onClick={()=>void editOption('nature',nature)}>改名</button>
       <button type="button" className="text-button" onClick={()=>void editOption('nature',nature,true)}>停用</button>
      </div>}
      {nature==='贊助'?<small>贊助不更新進價</small>:nature&&<label><input type="checkbox" style={{height:'auto',width:'auto'}} checked={!draft.entryMetadata?.skipPrice} disabled={natureLocked} onChange={e=>{const skipPrice=!e.target.checked;setDraft(d=>d?{...d,entryMetadata:{...d.entryMetadata,skipPrice}}:d);}}/>更新進價及品號</label>}
      <ReceiptStoreField storeId={storeId} storeName={row.store_name} value={targetStore} onChange={id=>{setTargetStore(id);setError('');}} disabled={saving||readOnly}/>
      <label hidden={!extraColumns&&!draft.number}>貨單號碼<input disabled={receivingLocked} aria-label="貨單號碼" value={draft.number} maxLength={160} onChange={e=>update('number',e.target.value)}/></label>
     </div>
    </fieldset>
    <div className="receipt-entry-sheet-heading">
     <h3>{equipment?receiptDocumentTypes[documentType]:'進貨明細'} {!equipment&&missingPrices>0&&<small className="receipt-pending-price">待補價格・{missingPrices} 項</small>}</h3>
     <div className="receipt-entry-sheet-tools" role="group" aria-label="明細操作">
      {common.length>0&&<button type="button" className="shell-secondary" disabled={saving} aria-expanded={commonOpen} onClick={()=>setCommonOpen(v=>!v)}>常購品項 {commonOpen?'▴':'▾'}</button>}
      <button type="button" className="shell-secondary" disabled={saving} onClick={()=>setSourceVisible(v=>!v)}>{sourceVisible?'收起原單':'顯示原單'}</button>
       {!equipment&&<button type="button" className="shell-secondary" aria-expanded={discountOpen} disabled={saving||readOnly} onClick={toggleDiscount}>{discountOpen?'收起折扣':'折扣'}</button>}
      <ReceiptEntryMore key={batchId} storeId={storeId} batchId={batchId} disabled={saving||readOnly} hasSavedData={!!row.edit_revision||!!row.received_at||row.receipt_status==='COMPLETED'||row.lines.length>0} showPhotoRequest={false} onResult={()=>void readRecognition()}>
       <button type="button" className="receipt-more-row" data-close-receipt-more aria-expanded={extraColumns} onClick={()=>setExtraColumns(v=>!v)}>{extraColumns?'收起其他欄位':equipment?'貨單號碼':'包裝、分類、備註與寄庫'}</button>
       {allowSamePhoto&&!readOnly&&onNavigate&&!!row.documents?.length&&<button type="button" className="receipt-more-row" data-close-receipt-more disabled={saving} onClick={()=>void samePhoto()}>同照片新增貨單</button>}
      </ReceiptEntryMore>
     </div>
    </div>
    {(supplierFailed||directoryLoading||purchaseCatalogError||priceLoading)&&<div className="shell-note" role="status">
     {(supplierFailed||directoryLoading)&&<div>{directoryLoading?'供應商更新中…':'供應商清單暫時無法讀取。'}
      {supplierTime>0?' 使用 '+lastRead(supplierTime)+' 的清單。':supplierFailed?'可先直接填寫。':''}
      {supplierFailed&&<button type="button" className="text-button" disabled={directoryLoading||saving} onClick={()=>retrySuppliers(n=>n+1)}>重新讀取供應商</button>}</div>}
     {(purchaseCatalogError||priceLoading)&&<div>{priceLoading?'進價更新中…':'最新進價暫時無法讀取，可先輸入明細。'}
      {priceTime>0&&' 使用 '+lastRead(priceTime)+' 的進價，請核對原單。'}
      {purchaseCatalogError&&<button type="button" className="text-button" disabled={priceLoading||saving} onClick={()=>loadCatalog(false,true)}>重新讀取價格表</button>}</div>}
    </div>}
    {candidate&&<div className="receipt-account-warning" role="status">新結果有 {candidate.lines.length} 筆明細，已保留目前輸入。<details><summary>比較辨識結果</summary><ul>{candidate.lines.map(l=><li key={l.row_key}>{l.product_name||'品名待確認'} · {l.quantity??'數量待確認'} {l.unit} · 單價 {accountMoney(l.unit_price)}</li>)}</ul></details><button type="button" className="text-button" disabled={saving} onClick={()=>{if(window.confirm('套用辨識結果會取代此視窗尚未儲存的輸入，確定套用？'))applyRecognition(candidate);}}>套用辨識結果</button><button type="button" className="text-button" onClick={()=>setCandidate(null)}>保留目前輸入</button></div>}
    {row.source_changed&&<p className="receipt-account-warning">原始資料已有新修正，請重新核對原單與本次明細。</p>}
    {!equipment&&row.pending&&<p className="receipt-account-warning">照片已保存，缺單價也能先儲存，補齊核對後再按完成。</p>}
    {equipment?<fieldset className="receipt-equipment-entry" disabled={saving||readOnly}>
     <div className="receipt-review-head">
      <label>設備名稱<input value={equipment.name} maxLength={160} onChange={e=>updateEquipment('name',e.target.value)}/></label>
      <label>{equipment.kind==='MAINTENANCE'?'處理日期':'採購日期'}<WorkDayPicker label={equipment.kind==='MAINTENANCE'?'處理日期':'採購日期'} value={equipment.date||draft.date} onChange={date=>updateEquipment('date',date)}/></label>
      <label>金額（NT$）<input aria-label="設備單據金額" inputMode="decimal" value={draft.total} onChange={e=>update('total',e.target.value)}/></label>
     </div>
     {equipment.kind==='EQUIPMENT_PURCHASE'&&<div className="receipt-review-head">
      <label>型號（選填）<input value={equipment.model} maxLength={160} onChange={e=>updateEquipment('model',e.target.value)}/></label>
      <label>保固到期日（選填）<WorkDayPicker label="保固到期日" value={equipment.warranty_until} clearable onChange={date=>updateEquipment('warranty_until',date)}/></label>
     </div>}
     <label>{equipment.kind==='MAINTENANCE'?'處理內容':'備註'}<textarea aria-label="設備單據備註" value={draft.note} maxLength={2000} onChange={e=>update('note',e.target.value)}/></label>
    </fieldset>:<fieldset disabled={saving||readOnly}>
     {pendingPurchases.length>0&&<details className="receipt-account-warning">
      <summary>待核對品項 · {pendingPurchases.length} 項</summary>
      <ul>{pendingPurchases.map(item=><li key={item.key}>{item.name||'品名待確認'}{item.quantity&&` · 數量 ${item.quantity}`}{item.amount&&` · 金額 ${item.amount}`}
       {canTidyLines&&<><button type="button" className="text-button" onClick={()=>void decidePurchase(item.key,'INCLUDE')}>加入明細</button><button type="button" className="text-button" onClick={()=>void decidePurchase(item.key,'IGNORE')}>略過</button></>}
      </li>)}</ul>
     </details>}
     {canTidyLines&&catalogRows.length>0&&<div className="receipt-review-actions">
      {excludeKeys===null?<button type="button" className="shell-secondary" onClick={()=>setExcludeKeys([])}>批次排除未採購列</button>:<section className="receipt-account-warning" aria-label="預覽排除未採購列">
       <strong>核對原單後，勾選本次未採購的列</strong> <button type="button" className="text-button" onClick={()=>setExcludeKeys(catalogRows.map(line=>line.row_key))}>全選建議排除列</button>
       <ul>{catalogRows.map(line=><li key={line.row_key}><label><input type="checkbox" checked={excludeKeys.includes(line.row_key)} onChange={e=>setExcludeKeys(keys=>e.target.checked?[...(keys||[]),line.row_key]:(keys||[]).filter(key=>key!==line.row_key))}/>{line.product_name}{line.unit&&` · ${measureUnit(line.unit)}`}</label></li>)}</ul>
       <button type="button" className="shell-secondary" disabled={!excludeKeys.length} onClick={excludeCatalogRows}>排除已勾選 {excludeKeys.length} 列</button><button type="button" className="text-button" onClick={()=>setExcludeKeys(null)}>取消</button>
      </section>}
     </div>}
     {discountOpen&&<section className="receipt-discount-panel" aria-label="貨單折扣設定">
      <div className="bulk-discount">
       <strong>整單折扣</strong>
       <input aria-label="整張折扣" inputMode="decimal" placeholder={discountKind==='AMOUNT'?'折抵金額':'折扣比例'} value={discountValue} onChange={e=>setDiscountValue(e.target.value)}/>
       <select aria-label="整張折扣方式" value={discountKind} onChange={e=>{setDiscountKind(e.target.value as 'PERCENT'|'AMOUNT');setDiscountValue('');}}><option value="AMOUNT">元</option><option value="PERCENT">%</option></select>
       <label><input type="checkbox" checked={skipFreight} onChange={e=>{
        const skip=e.target.checked;
        setSkipFreight(skip);
        if(skip)setDraft(d=>d?{...d,lines:d.lines.map(l=>discountFreight(l)&&l.discountValue?.trim()?changeReceiptPriceField({...d,lines:[l]},0,'discountValue','').lines[0]:l)}:d);
       }}/>運費不打折</label>
       <button type="button" className="shell-secondary" disabled={saving||readOnly||!discountValue.trim()} onClick={()=>applyDiscount(discountValue)}>套用折扣</button>
       <strong>{included?'商品已含稅':'未稅單價'}</strong>
      </div>
      {documentDiscount&&<small>原單另有整單折抵，重新套用後改依品項計算。 <button type="button" className="text-button" onClick={()=>setDraft(setReceiptDocumentDiscount(draft,discountKind,'',true))}>移除整單折扣</button></small>}
      {discountValue.trim()&&<small>套用會取代目前適用品項的折扣{discountKind==='AMOUNT'?'，金額按原價比例分攤':''}。</small>}
     </section>}

     {commonOpen&&common.length>0&&<div className="receipt-common-options">{common.map(item=><button type="button" key={item.source_row} onClick={()=>selectBaseline(item,draft.lines.length)}>
      {catalogName(item)} <small>{item.pack_code||item.item_code} {showOriginal(item)}{measureUnit(item.purchase_unit)}</small></button>)}</div>}
     {included&&<small className="receipt-discount-hint">直接輸入含稅價，系統自動拆出 5% 稅額。價格表沿用未稅進價。</small>}
     <div className="receipt-review-lines"><table className={discountOpen?'inline-discounts':undefined}><thead><tr>{['品名','數量','單位','包裝內容（選填）',...(discountOpen?['原單價','折扣','折後單價','金額']:['原單價（'+priceLabel+'）','金額（'+priceLabel+'）']),'分類','備註'].map(v=><th hidden={!extraColumns&&["包裝內容（選填）","分類","備註"].includes(v)} key={v}>{v}</th>)}<th className="receipt-delete-column" aria-label="刪除明細"/></tr></thead><tbody>{draft.lines.map((line,index)=>{
      const checkingCodes=localStore&&!equipment&&!purchaseCatalog;
      const sharedCatalog=sharedProducts?.store===storeId?sharedProducts:undefined;
      const query=receiptItemQuery(line.product_name);
      const awaitingUnit=pendingUnit?.key===line.row_key&&pendingUnit.batch===batchId&&pendingUnit.supplier===canonicalSupplier&&pendingUnit.name===query.trim()&&(!line.ingredient_code||line.ingredient_status==='REVIEW')&&receiptHandling(line)==='NORMAL';
      const canResolve=localStore&&!readOnly&&receiptHandling(line)==='NORMAL'&&!isFreightName(line.product_name)
       &&!receivingLocked&&row.receipt_status!=='COMPLETED';
      const allMatches=itemPicker===index&&canResolve?searchBaseline(query):[];
      const releases=itemPicker===index&&canResolve&&!line.custody_reminder_id&&!line.custody_lot_id&&!line.custody_event_id&&!line.custody_posted
       ?receiptReleaseOptions(suggestions.store===storeId&&suggestions.batch===batchId?suggestions.balances||[]:[],balances.rows,[canonicalSupplier,...selectedSupplier?.aliases||[]],query,batchId,draft.date).filter(option=>!draft.lines.some(l=>l.handling==='CUSTODY_RELEASE'&&(option.id?l.custody_reminder_id===option.id:l.product_name===option.name&&l.unit===option.unit&&l.specification===option.specification))):[];
      const packKey=(item:PurchaseBaselineRow)=>[line.row_key,query,item.pack_code,item.supplier_name].join('|');
      const quick=allMatches.filter((item,i)=>!item.pack_code||packPicker===packKey(item)||allMatches.findIndex(x=>packKey(x)===packKey(item))===i).slice(0,8);
      const folded=(item:PurchaseBaselineRow)=>!!item.pack_code&&packPicker!==packKey(item)&&allMatches.filter(x=>packKey(x)===packKey(item)).length>1;
      const known=(name:string,code?:string|null)=>!!purchaseCatalog?.some(item=>item.archived&&[item.item_name,item.display_name,item.item_code,item.legacy_item_code,...alternateNames(item)].some(n=>n&&(norm(n)===norm(name)||n===code)))||allMatches.some(item=>norm(catalogName(item))===norm(name)||!!code&&[item.item_code,item.legacy_item_code].includes(code));
      const ingredientMatches=!checkingCodes&&itemPicker===index&&canResolve&&pickerCatalog?.store===storeId
       ?uniqueCatalogCodes(searchReceiptIngredients(pickerCatalog.catalog,canonicalSupplier,line,query,40)
         .filter(({ingredient:i})=>!isHistoricalUsageLabel(ingredientLabel(i.name))&&!known(ingredientLabel(i.name),i.canonical_code||i.ingredient_code)),
          ({ingredient:i})=>manualEntry?(/^CP-\d+$/.test(i.catalog_code||'')?i.catalog_code:undefined):i.canonical_code||i.ingredient_code).slice(0,8):[];
      const isReviewedName=(name:string,unit:string,specification:string)=>ingredientMatches.some(({ingredient})=>sameReviewedReceiptName(ingredient,name,unit,specification));
      const sharedMatches=!checkingCodes&&itemPicker===index&&receiptHandling(line)==='NORMAL'
       ?matchSharedReceiptProducts(sharedCatalog?.rows||[],query,line,8,{
        catalog:localStore&&pickerCatalog?.store===storeId?pickerCatalog.catalog:undefined,
        supplier:localStore?canonicalSupplier:undefined,history:historyItems,
       }).filter(item=>!isHistoricalUsageLabel(item.name)&&!known(item.name,item.product_code)&&!isReviewedName(item.name,item.base_unit||'',item.specification||''))
       :[];
      const historyMatches=!checkingCodes&&itemPicker===index?matchSupplierItems(historyItems.filter(item=>!isHistoricalUsageLabel(item.name)&&!known(item.name)&&!isReviewedName(item.name,item.unit,item.specification||'')&&!sharedMatches.some(product=>sameReceiptProduct(item,product)||(norm(item.name)===norm(product.name)&&measureUnit(item.unit)===measureUnit(product.base_unit||'')))),query):[];
      const exact=allMatches.some(item=>[item.item_name,item.display_name,item.item_code,...alternateNames(item)].some(name=>norm(name)===norm(query)))||ingredientMatches.some(({ingredient:i})=>norm(ingredientLabel(i.name))===norm(query));
      const unnumbered=historyItems.filter(h=>norm(h.name)===norm(query)&&(!h.supplier||norm(h.supplier)===norm(supplierName))
       &&(!line.unit||measureUnit(line.unit)===measureUnit(h.unit))&&(!line.specification||norm(line.specification)===norm(h.specification)));
      const history=unnumbered.length===1?unnumbered[0]:undefined;
      const canRegister=manualEntry&&canResolve&&!equipment&&!line.custody_posted&&!exact&&!releases.length&&!!purchaseCatalog;
      const byCode=line.ingredient_code?available.find(item=>[item.item_code,item.legacy_item_code].includes(line.ingredient_code)):undefined;
      const candidates=byCode||!line.product_name?[]:available.filter(item=>{
       if(norm(measureUnit(item.purchase_unit))!==norm(measureUnit(line.unit))||norm(item.specification)!==norm(line.specification))return false;
       const key=norm(line.product_name);
       return [catalogName(item),item.item_name,...alternateNames(item)].some(n=>norm(n)===key||!!line.specification&&norm(n)===key+norm(line.specification));
      });
      const scoped=candidates.filter(sameVendor);
      const baseline=byCode||(scoped.length===1?scoped[0]:candidates.length===1?candidates[0]:undefined);
      const reference=baseline??(line.row_key.startsWith('local-catalog-')?purchaseCatalog?.find(item=>'local-catalog-'+item.source_row===line.row_key):undefined);
      const prior=reference&&measureUnit(line.unit)===measureUnit(reference.purchase_unit)?catalogOriginalPrice(reference):null;
      const displayCode=baseline?.pack_code||baseline?.item_code;
      const ingredientStatus=line.ingredient_match_pending||(!displayCode&&line.ingredient_status==='REVIEW')?'品項待核對'
       :displayCode||(line.create_ingredient?'新增':visibleCode(line.ingredient_code));

      const effective=discountOpen?discountDisplay(line,included):null;
      return <Fragment key={line.row_key}><tr data-receipt-row={line.row_key} tabIndex={-1} className={line.row_key===initialRowKey?'receipt-focused-row':undefined}>
      {line.releaseStart!=null&&receiptHandling(line)==='CUSTODY_RELEASE'?<td colSpan={(extraColumns?8:5)+(discountOpen?2:0)}>
       <div className="release-entry">
        <div><strong>{line.product_name}</strong><small>{line.specification}</small>
         <select aria-label={`第 ${index+1} 筆 處理方式`} value="CUSTODY_RELEASE" disabled={saving||receivingLocked||!!line.custody_posted} onChange={()=>updateLine(index,'handling','NORMAL')}>
          <option value="CUSTODY_RELEASE">寄庫領回</option><option value="NORMAL">一般進貨</option>
         </select> <small>本次不計款</small></div>
        <div><small>{line.releaseDate?line.releaseDate+' 單上餘量':'寄庫帳餘量'}</small>{line.releaseStart} {measureUnit(line.unit)}</div>
        <label>本次領回<input autoFocus inputMode="decimal" aria-label={`第 ${index+1} 筆 本次領回`} value={line.quantity} disabled={saving||receivingLocked} onChange={e=>updateLine(index,'quantity',e.target.value)}/></label>
        <label>領回後餘量（{measureUnit(line.unit)}）<input inputMode="decimal" aria-label={`第 ${index+1} 筆 單上寄庫餘量`} value={line.custody_remaining??''} placeholder="自動計算" onChange={e=>updateLine(index,'custody_remaining',e.target.value)}/></label>
       </div>
       {Number(line.quantity)>line.releaseStart&&<small role="alert">本次領回超過寄庫餘量</small>}
       {!!line.custody_reminder_id&&line.quantity&&Number(line.custody_remaining)!==Math.round((line.releaseStart-Number(line.quantity))*10000)/10000&&<small>單上餘量已修改，寄庫帳依領回數量扣除。</small>}
      </td>:!discountOpen&&line.product_name==='運費'&&line.quantity==='1'&&line.unit==='筆'&&!line.discountValue&&receiptHandling(line)==='FREIGHT'&&!extraColumns?<td colSpan={extraColumns?8:5}>
       <div className="receipt-fee"><strong>運費</strong><small>計入貨單，不列入食材價格表</small>
        <label>運費金額（{priceLabel}）<input autoFocus inputMode="decimal" value={receiptPriceField(line,'unit_price',included)} placeholder="輸入金額" onChange={e=>updateLine(index,'unit_price',e.target.value)}/></label>
       </div>
      </td>:<>
      {(['product_name','quantity','unit','specification','unit_price','subtotal'] as const).map((key,i)=><Fragment key={key}><td hidden={key==='specification'&&!extraColumns} className={key==='unit'&&needsCheck(index,key)?'receipt-needs-check':undefined} onBlur={key==='product_name'?e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setItemPicker(null);}:undefined}>{receiptHandling(line)==='CUSTODY_RELEASE'&&['unit_price','subtotal'].includes(key)?<span className="receipt-nonbilling">{key==='subtotal'?'本次不計款':'—'}</span>:key==='specification'?<ReceiptPackageInput label={`第 ${index+1} 筆 包裝內容`} value={line.specification} unit={measureUnit(line.unit)} disabled={receivingLocked||!!line.custody_posted} onChange={value=>updateLine(index,'specification',value)}/>:key==='unit'?<UnitSelect ariaLabel={`第 ${index+1} 筆 單位`} required={false} units={[...costingUnits,...(knownUnits.store===storeId?knownUnits.units:[]),...draft.lines.map(l=>l.unit)]} onUnitAdded={unit=>setKnownUnits(old=>({store:storeId,units:[...new Set([...(old.store===storeId?old.units:[]),unit])]}))} value={line.unit} disabled={!!line.custody_posted||receivingLocked} onChange={value=>{setItemPicker(null);updateLine(index,'unit',value);}}
       onCommit={awaitingUnit?unit=>registerItem(index,query.trim(),undefined,unit):undefined}/>:<input readOnly={key==='subtotal'&&!!line.discountValue?.trim()} disabled={!!line.custody_posted&&['quantity','unit'].includes(key)||receivingLocked&&['product_name','specification','quantity','unit'].includes(key)} aria-label={`第 ${index+1} 筆 ${['品名','數量','單位','包裝內容',priceLabel+'單價',priceLabel+'金額'][i]}`} inputMode={['quantity','unit_price','subtotal'].includes(key)?'decimal':undefined} className={needsCheck(index,key)?'receipt-needs-check':undefined} title={needsCheck(index,key)?'待核對，可先儲存':undefined} autoFocus={key==='product_name'&&line.row_key.startsWith('local-')&&!line.row_key.startsWith('local-catalog-')} autoComplete="off" placeholder={key==='product_name'?'輸入品名關鍵字':key==='unit_price'?(line.pendingQuote&&!purchaseCatalogError?'讀取中':'待補'):key==='subtotal'?'—':undefined} onFocus={key==='product_name'?e=>{setActiveChoice(0);e.currentTarget.select();void showItems(index);}:()=>{setItemPicker(null);setSupplierOpen(false);}} onKeyDown={key==='product_name'?pickerKey:key==='subtotal'?e=>{
       if(e.key==='Enter'&&!e.nativeEvent.isComposing&&index===draft.lines.length-1&&line.product_name.trim()&&line.quantity.trim()&&row.receipt_status!=='COMPLETED'&&!receivingLocked){e.preventDefault();addRow();}
      }:undefined} value={key==='product_name'?receiptItemQuery(line[key]):key==='unit_price'||key==='subtotal'?receiptPriceField(line,key,included):line[key]} onChange={e=>{updateLine(index,key,e.target.value);if(key==='product_name'){setActiveChoice(0);setItemPicker(index);}}}/ >}{key==='product_name'&&itemPicker===index&&receiptItemQuery(line.product_name).trim().length>0&&<div className="receipt-item-picker" aria-label="品項快選" data-choice={activeChoice}>
       {releases.map((option,pos)=><button type="button" className="receipt-quick-option release-choice" key={'release-'+pos} data-highlight={activeChoice===pos}
        onClick={()=>{
         setDraft(d=>d?{...d,lines:d.lines.map((l,i)=>i===index?{...releaseDraftLine(l,option),releaseSupplier:canonicalSupplier}:l)}:d);
         setItemPicker(null);
        }}>
        <span><strong>{option.name}</strong><small>{[option.specification,option.date?option.date+' 單上餘量':'寄庫帳餘量'].filter(Boolean).join(' · ')}</small></span>
        <b>寄庫 · 剩餘 {option.remaining} {measureUnit(option.unit)}</b>
       </button>)}
       {query&&balances.error&&<small>{balances.error}</small>}
       {quick.map((item,pos)=><div className="catalog-option" key={item.source_row}><button type="button" className="receipt-quick-option" data-highlight={activeChoice===pos+releases.length} key={item.source_row} data-pack={folded(item)?'true':undefined} onClick={()=>folded(item)?setPackPicker(packKey(item)):selectBaseline(item,index)}>
        <span><strong>{folded(item)?item.pack_name:catalogName(item)}</strong><small>{[item.pack_code||item.item_code,item.specification,!sameVendor(item)&&item.supplier_name].filter(Boolean).join(' · ')}</small></span>
        {folded(item)?<span>選擇包裝 ▾</span>:<span>{releases.length?'一般進貨 · ':''}{showOriginal(item)}{measureUnit(item.purchase_unit)}</span>}
       </button>{!folded(item)&&item.can_manage&&<CatalogMenu row={item} open={selection=>{setManage(selection);setItemPicker(null);}}/>}</div>)}{receiptHandling(line)==='NORMAL'&&<>
       {checkingCodes?<small role="status">{purchaseCatalogError?'品號讀取失敗，請重試':'核對 CP 品號中…'}</small>:quick.length?null:!sharedCatalog?<small role="status">讀取共用品項…</small>:sharedCatalog.error?<small>共用品項暫時無法讀取。</small>:sharedMatches.length===0?null:sharedMatches.map((item,position)=><Fragment key={item.id}>
        {(position===0||sharedMatches[position-1].supplierConfirmed!==item.supplierConfirmed)&&<small>{item.supplierConfirmed?'本供應商已核對':'兩店共用品項'}</small>}
        <button type="button" disabled={!!line.custody_posted||receivingLocked} onClick={()=>{
         setDraft(d=>d?applySharedReceiptProduct(d,index,item,localStore?categoryContext(d,row):{}):d);setItemPicker(null);
        }}><strong>{item.name}</strong><small>{[item.sameItemSuggestion?'可能是同一品項':'',item.specification,item.base_unit,visibleCode(item.product_code)].filter(Boolean).join(' · ')}</small></button>
       </Fragment>)}
      </>}{!quick.length&&localStore&&(historyLoading||historyError||historyMatches.length>0)&&<><small>本店歷史品項 · {draft.supplier.trim()||'所有供應商'}</small>{historyLoading?<small role="status">讀取歷史資料…</small>:historyError?<small>{historyError}</small>:historyMatches.map(item=><button type="button" key={`${item.supplier}:${item.name}:${item.unit}:${item.specification}`} disabled={!!line.custody_posted||receivingLocked} onClick={()=>{setDraft(d=>d?applySupplierItem(d,index,item,categoryContext(d)):d);setItemPicker(null);}}><strong>{item.name}</strong>{canRegister&&history===item&&<small className="receipt-no-code">尚未編碼</small>}<small>{item.supplier} · {measureUnit(item.unit)} {item.specification}{item.price!==null?` · 最近原價 ${accountMoney(item.price)}`:''}</small><small>{item.date}</small></button>)}</>}
      {!quick.length&&!!ingredientMatches.length&&<><small>食材價格表</small>{ingredientMatches.map(({ingredient:item,similar})=><button type="button" key={item.id}
       onClick={()=>resolveIngredient(index,item,similar)}><strong>{ingredientLabel(item.name)}</strong>
       <small>{[similar?'可能是同一品項':'',visibleCode(item.catalog_code||item.canonical_code||item.ingredient_code),item.purchase?.unit||item.unit].filter(Boolean).join(' · ')}</small>
      </button>)}</>}
      {canResolve&&(!!purchaseCatalog||equipment)&&!isHistoricalUsageLabel(query)&&!exact&&!releases.length&&query.trim()&&!line.create_ingredient&&(!line.ingredient_code||line.ingredient_status==='REVIEW')&&
       (!manualEntry?<button type="button" className="receipt-create-option" onClick={()=>resolveIngredient(index,null)}>＋ 新增「{query.trim()}」</button>:
        canRegister&&(!canonicalSupplier?<small>請先選擇供應商再編碼</small>:unnumbered.length>1?<small>請先選擇歷史品項的單位及規格</small>:<>
         <button type="button" className="receipt-create-option" disabled={saving||historyLoading&&!history}
          onClick={()=>beginRegistration(index,history?.name||query.trim(),history)}>{history?'＋ 補編碼並加入價格表':`＋ 新增並編碼「${query.trim()}」`}</button>
        </>))}
      <button type="button" className="receipt-picker-dismiss" onClick={()=>{
       if(canResolve){
        const originalLine=row.lines.find(saved=>saved.row_key===line.row_key);
        setDraft(d=>{
         if(!d)return d;
         const retained=keepReceiptProductName(d,index,originalLine?.supplier_item_name||originalLine?.source_product);
         return {...retained,lines:retained.lines.map((item,i)=>i===index?{...item,ingredient_match_pending:true}:item)};
        });
       }
       setItemPicker(null);
      }}>{canResolve?'保留原單品名，稍後核對':'保留目前品名'}</button></div>}


      {key==='unit_price'&&prior!=null&&line.unit_price.trim()&&Number(line.unit_price)!==prior&&<small className="receipt-discount-hint">上次原價 {accountMoney(included?Number(receiptGross(String(prior))):prior)}</small>}
      {key==='subtotal'&&receiptLineDifference(line)!==null&&<small className="receipt-line-warning" title="保留原單金額，可先儲存後核對">與數量 × 單價差 {accountMoney(receiptLineDifference(line))}</small>}
      {key==='product_name'&&!discountOpen&&!!line.discountValue?.trim()&&<small className="receipt-discount-hint">折讓 {receiptPriceField(line,'discountValue',included)}{line.discountKind==='AMOUNT'?' 元':'%'}</small>}
      {key==='product_name'&&ingredientStatus&&<small className="receipt-discount-hint">{ingredientStatus}{registered?.batch===batchId&&registered.key===line.row_key&&registered.code===ingredientStatus&&<span role="status" className="receipt-code-added"> ✓ 已加入食材價格表</span>}</small>}
      {key==='product_name'&&awaitingUnit&&<small className="receipt-discount-hint" role="status">請在右側選擇單位 <button type="button" className="text-button" onMouseDown={e=>e.preventDefault()} onClick={()=>setPendingUnit(undefined)}>取消新增</button></small>}
      {key==='product_name'&&registering===line.row_key&&<small role="status">編碼中…</small>}
      {key==='product_name'&&<ReceiptHandlingFields line={line} index={index} editing={extraColumns&&!readOnly} disabled={saving} handlingLocked={receivingLocked||!!(line.custody_posted||line.custody_reminder_id||line.custody_lot_id)} onChange={(key,val)=>setDraft(d=>d?changeReviewLine(d,index,key,val):d)}/>}</td>
      {discountOpen&&key==='unit_price'&&<>
       <td>{receiptHandling(line)==='CUSTODY_RELEASE'||(skipFreight&&discountFreight(line)&&!line.discountValue)?'—':<div className="inline-rebate">
        <input aria-label={`第 ${index+1} 筆 折讓`} inputMode="decimal" placeholder="—" value={receiptPriceField(line,'discountValue',included)} onChange={e=>setDraft(d=>d?changeReceiptPriceField(d,index,'discountValue',e.target.value):d)}/>
        <select aria-label={`第 ${index+1} 筆 折讓方式`} value={line.discountKind||'PERCENT'} onChange={e=>setDraft(d=>d?changeReceiptPriceField(changeReceiptPriceField(d,index,'discountValue',''),index,'discountKind',e.target.value):d)}><option value="PERCENT">%</option><option value="AMOUNT">元</option></select>
       </div>}</td>
       <td className="effective-price">{effective&&receiptHandling(line)!=='CUSTODY_RELEASE'?effective.price.toLocaleString('zh-TW',{maximumFractionDigits:2}):'—'}</td>
      </>}
      </Fragment>)}
      <td hidden={!extraColumns}><select aria-label={`第 ${index+1} 筆 分類`} value={line.category} onChange={e=>setDraft(d=>d?changeReviewLine(d,index,'category',e.target.value):d)}>{[...new Set(['食材','酒水','耗材',line.category,'待分類'].filter(Boolean))].map(c=><option key={c}>{c}</option>)}</select></td><td hidden={!extraColumns}><input aria-label={`第 ${index+1} 筆 備註`} value={line.note} maxLength={2000} onChange={e=>setDraft(d=>d?changeReviewLine(d,index,'note',e.target.value):d)}/></td>
      </>}
      <td className="receipt-delete-column"><button type="button" className="receipt-delete-line" aria-label={`刪除第 ${index+1} 筆`} disabled={row.receipt_status==='COMPLETED'||!!line.custody_posted||!!line.custody_reminder_id&&line.releaseStart==null||!!line.custody_event_id} title={row.receipt_status==='COMPLETED'?'已入庫明細不可直接刪除':line.custody_posted||line.custody_reminder_id&&line.releaseStart==null||line.custody_event_id?'已關聯寄庫紀錄，請先處理關聯':undefined} onClick={()=>removeRow(index)}><span aria-hidden="true">⊖</span> 刪除</button></td>
     </tr>
     </Fragment>;})}</tbody></table></div>
     {!draft.lines.length&&!readOnly&&!receivingLocked&&row.receipt_status!=='COMPLETED'&&<input className="receipt-first-input" aria-label="輸入第一項" placeholder="輸入品名關鍵字" onFocus={addRow}/>}
     {row.receipt_status!=='COMPLETED'&&<div className="receipt-add-actions"><button type="button" className="receipt-add-line"  onClick={addRow}>＋ 輸入下一項</button>
      {!receivingLocked&&!readOnly&&<button type="button" className="shell-secondary" onClick={addFreight} disabled={draft.lines.some(l=>l.product_name==='運費'&&receiptHandling(l)==='FREIGHT')}>＋ 運費</button>}</div>}
     {removed.length>0&&<div className="receipt-undo" role="status">已移除 {removed.length} 項，儲存後生效。<button type="button" className="text-button" onClick={undoRemove}>復原上一項</button></div>}
     <div className="receipt-review-head" hidden={!extraColumns&&!Number(draft.adjustment)&&!draft.adjustmentNote}><label>其他金額調整{included?'（未稅）':''}<input aria-label="貨單調整金額" inputMode="decimal" value={draft.adjustment} onChange={e=>update('adjustment',e.target.value)}/></label><label className="wide">調整說明（可後補）<input aria-label="貨單調整說明" placeholder="折讓、運費或尾差，可之後補充" value={draft.adjustmentNote} maxLength={2000} onChange={e=>update('adjustmentNote',e.target.value)}/></label></div>
     {discountOpen&&<div className="discount-breakdown">
      <span>商品原價 <b>{accountMoney(Math.round(summary.original))}</b></span>
      <span>商品折扣 <b>{accountMoney(-Math.round(summary.original-summary.goods)||0)}</b></span>
      <span>折後小計 <b>{accountMoney(Math.round(summary.goods))}</b></span>
      <span>運費 <b>{accountMoney(Math.round(summary.freight))}</b></span>
     </div>}
     <div className="receipt-review-head"><div><span>{included?'未稅小計':'明細小計'}</span><strong>{accountMoney(enteredSubtotal(billableDraft??draft).subtotal)}</strong>{documentDiscount&&<small>整單折抵{included?'（未稅）':''} {discountAmount===undefined?'待確認':accountMoney(discountAmount)}</small>}</div><label>{included?'內含稅額（5%）':'稅額（選填）'}<input readOnly={included} aria-label="貨單稅額" inputMode="decimal" placeholder="月底才有可留空，確認免稅填 0" value={draft.tax} onChange={e=>update('tax',e.target.value)}/></label><label>原單總額<input aria-label="貨單含稅金額" inputMode="decimal" placeholder={amounts?.suggested!==null&&amounts?.suggested!==undefined?`自動加總 ${amounts.suggested}`:'依原單填寫'} value={draft.total} onChange={e=>update('total',e.target.value)}/></label></div>
     {(enteredSubtotal(billableDraft??draft).missing>0||(!amounts?.roundedNet&&Math.abs(amounts?.difference??0)>0.00001))&&<p className="receipt-account-help">{enteredSubtotal(billableDraft??draft).missing>0&&<span>尚有 {enteredSubtotal(billableDraft??draft).missing} 筆金額未填，小計僅計已填項目。 </span>}{amounts?.difference!==null&&amounts?.difference!==undefined&&!amounts.roundedNet&&Math.abs(amounts.difference)>0.00001&&<span>原單差額 {amounts.difference>0?'+':''}{accountMoney(amounts.difference)} · 依原單總額儲存。 </span>}</p>}
     {reconciliationAvailable&&<div className="receipt-review-actions"><small>{row.status==='CHECKED'?'已完成對帳':draft.tax.trim()===''?'待補稅額':'待對帳'}</small>{!readOnly&&<button type="button" className="shell-secondary" disabled={saving||dirty||pendingRetake||targetStore!==storeId||!['UNCHECKED','CHECKED'].includes(row.status)} onClick={()=>void save(row.status!=='CHECKED',false)}>{row.status==='CHECKED'?'取消對帳':'完成對帳'}</button>}</div>}
     <details hidden={!extraColumns||included} className="receipt-tax-converter"><summary>含稅價換算</summary><div className="receipt-review-head"><label>換算明細<select aria-label="換算明細" value={taxLine} onChange={e=>setTaxLine(Number(e.target.value))}>{draft.lines.map((line,i)=><option key={line.row_key} value={i}>{i+1}. {line.product_name||'未命名'}</option>)}</select></label><label>含稅單價<input aria-label="含稅單價" inputMode="decimal" value={grossPrice} onChange={e=>setGrossPrice(e.target.value)}/></label><label>稅率（%）<input aria-label="換算稅率" inputMode="decimal" placeholder="自行填寫" value={taxRate} onChange={e=>setTaxRate(e.target.value)}/></label></div><button type="button" className="shell-secondary" onClick={convertPrice}>換算並套用未稅單價</button><small>僅修改所選明細單價；整張貨單稅額依原單填寫。</small></details>
     <details className="receipt-tax-converter"><summary>{draft.note.trim()?'備註（已有內容）':'備註'}</summary><label>貨單備註<textarea aria-label="貨單對帳備註" rows={2} value={draft.note} maxLength={2000} onChange={e=>update('note',e.target.value)}/></label></details>
    </fieldset>}
   </section>
  </div>}
  {draft&&<footer>
   {error&&<p className="sheet-error receipt-entry-error" role="alert">{error} {/重新讀取/.test(error)&&<button type="button" className="text-button" disabled={saving} onClick={reloadData}>重新讀取</button>}</p>}
   <div className="receipt-entry-totals">
    <strong>合計 {accountMoney(amounts?.total??null)}</strong>
    {!!draft.total.trim()&&amounts?.difference!=null&&(amounts.roundedNet||Math.abs(amounts.difference)<0.00001)&&<small role="status">金額相符</small>}
    <small role="status">{saving?(action==='remove'?'移除中…':action==='move'?'移轉門市中…':action==='same-photo'?'使用同一張原單新增中…':'儲存中…'):dirty?'未儲存':pendingRetake?'待重拍':row?.review_completed?'已完成建檔':row?.edit_revision?'已儲存':'待建檔'}</small>
   </div>
   <div>
    <button type="button" className="shell-secondary" disabled={saving||readOnly} onClick={()=>void save(false,false)}>儲存</button>
    {allowSamePhoto&&!entryCompleted&&!pendingRetake&&!readOnly&&onNavigate&&targetStore===storeId&&!!row?.documents?.length&&<button type="button" className="shell-secondary" disabled={saving} onClick={()=>void save(false,false,true,undefined,true)}>儲存・同照再建</button>}
    {(pendingRetake||entryCompleted)&&nextId&&onNavigate
     ?<button type="button" className="shell-secondary" disabled={saving} onClick={()=>navigate(nextId)}>下一張 →</button>
     :!entryCompleted&&<button type="button" className="shell-primary" disabled={saving||readOnly||pendingRetake||!!retakeReadError} onClick={()=>void save(false,!!nextId&&!!onNavigate,true)}>{nextId&&onNavigate?'完成建檔並下一張 →':'完成建檔'}</button>}
   </div>
  </footer>}
  {comparison&&<ReceiptDuplicateCheck check={comparison} canExclude={canRemoveDuplicate&&!receiptFinanceSent(comparison.current)&&targetStore===storeId}/>}
  {retakePage&&<ReceiptRetakeDialog key={retakePage} storeId={storeId} documentId={retakePage} documents={retakeDocuments}
   imageUrls={urls} blocked={dirty?'請先儲存目前明細，再退回重拍。':!retakeAllowed?'貨單狀態已變更，請重新讀取。':''}
   onClose={()=>setRetakePage('')} onRequested={(documentId,alreadyRequested)=>{
    setRetakePage('');
    setRetakeAlreadyRequested(alreadyRequested);
    setRetakePending(current=>[...new Set([...current,documentId])]);
    setRetakeRevision(value=>value+1);
   }}/>}

 {manage&&<CatalogDialog selection={manage} rows={purchaseCatalog||[]} storeId={storeId} close={()=>setManage(undefined)}
   updated={(rows,keeper)=>{
    catalogRequest.current?.abort();setPriceTime(cache.put('prices',rows));cache.invalidate('codes','matching','products');setPriceLoading(false);setPurchaseCatalog(rows);setPurchaseCatalogError(false);
    setDraft(d=>d?resolvePendingQuotes(d,rows):d);
    if(!keeper)return;
    setDraft(d=>d?{...d,lines:d.lines.map(l=>{
     if(!l.ingredient_code||l.ingredient_code!==manage.row.item_code||!l.row_key.startsWith('local-'))return l;
     if(manage.action==='merge'){
      const catalog=matchingRef.current.catalog;
      const found=catalog?.ingredients.find(i=>!i.archived&&[keeper.legacy_item_code,keeper.item_code].some(c=>c&&(i.canonical_code===c||i.ingredient_code===c)));
      const next=changeReviewLine({...d,lines:[l]},0,'product_name',catalogName(keeper)).lines[0];
      const linked=found&&catalog?chooseReceiptIngredient(next,found,catalog,d.supplier):{...next,ingredient_id:undefined};
      return {...linked,product_name:catalogName(keeper),ingredient_code:keeper.item_code||undefined,unit:l.unit,specification:l.specification};
     }
     return {...l,product_name:catalogName(keeper),supplier_item_name:catalogName(keeper)};
    })}:d);
   }}/>}
 </dialog>;
}
