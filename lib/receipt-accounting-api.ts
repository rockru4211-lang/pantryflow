import type {SupabaseClient} from '@supabase/supabase-js';
import type {Database,Json} from './database.types';
import {supabase} from './supabase-browser';
import {writeOperation} from './app-workspace';
import {emptySupplier,supplierPayload} from './supplier-directory';
import {supplierCategory,type SupplierCategory} from './supplier-categories';
import {operationDeadline} from './operation-deadline';
import {activePurchaseCatalogCodes,type PurchaseCatalogCodeRow} from './purchase-catalog-codes';
import {readPurchaseCatalogCodes} from './purchase-catalog-code-reader';
import {receiptRead,receiptReadRows} from './receipt-read';
import type {ReceiptAccount} from './receipt-accounting';
import {receiptPriceChangePrompt,type ReceiptPriceChange} from './receipt-review';
import {unambiguousReceiptProducts,type SharedReceiptProduct} from './receipt-supplier-items';
// Narrow extension for the two additive RPCs; existing generated contracts are unchanged.
type AccountingDatabase=Omit<Database,'public'>&{public:Omit<Database['public'],'Functions'>&{Functions:Database['public']['Functions']&{
 create_receipt_same_photo:{Args:{p_store_id:string;p_batch_id:string;p_data:Json;p_request_id:string};Returns:Json};
 get_receipt_store_choices:{Args:{p_store_id:string};Returns:Json};
 correct_receipt_store:{Args:{p_store_id:string;p_batch_id:string;p_target_store_id:string;p_data:Json;p_request_id:string};Returns:Json};
 submit_baihuayuan_receipt_finance:{Args:{p_store_id:string;p_batch_id:string;p_revision:number;p_source:string;p_request_id:string};Returns:Json};
 retry_baihuayuan_receipt_ocr:{Args:{p_store_id:string;p_batch_id:string};Returns:Json};
 get_baihuayuan_ingredient_matching:{Args:{p_store_id:string};Returns:Json};
 add_baihuayuan_receipt_items:{Args:{p_store_id:string;p_batch_id:string;p_data:Json;p_items:Json;p_request_id:string};Returns:Json};
 begin_baihuayuan_receipt_manual_review:{Args:{p_store_id:string;p_batch_id:string};Returns:string};
 add_baihuayuan_receipt_draft_row:{Args:{p_store_id:string;p_batch_id:string;p_run_id:string;p_request_id:string};Returns:string};
 get_baihuayuan_receipt_accounts:{Args:{p_store_id:string;p_from?:string|null;p_to?:string|null;p_supplier?:string|null;p_batch_id?:string|null};Returns:Json};
 baihuayuan_receipt_price_changes:{Args:{p_store_id:string;p_batch_id:string;p_data:Json};Returns:Json};
 receive_baihuayuan_receipt:{Args:{p_store_id:string;p_batch_id:string;p_data:Json;p_request_id:string};Returns:Json};
 save_baihuayuan_receipt_entry:{Args:{p_store_id:string;p_batch_id:string;p_data:Json;p_request_id:string};Returns:Json};
 save_baihuayuan_receipt_review:{Args:{p_store_id:string;p_batch_id:string;p_data:Json;p_request_id:string};Returns:Json};
 get_baihuayuan_receipt_accounting:{Args:{p_store_id:string};Returns:Json};
 save_baihuayuan_receipt_reconciliation:{Args:{p_store_id:string;p_batch_id:string;p_data:Json;p_request_id:string};Returns:Json};
}}};
const client=supabase as unknown as SupabaseClient<AccountingDatabase>;
export async function readReceiptAccounts(storeId:string,signal:AbortSignal){const r=await receiptRead(s=>client.rpc('get_baihuayuan_receipt_accounting',{p_store_id:storeId}).abortSignal(s),signal);return receiptReadRows<ReceiptAccount>(r);}
export async function saveReceiptAccount(storeId:string,batchId:string,data:Json,requestId:string){const r=await client.rpc('save_baihuayuan_receipt_reconciliation',{p_store_id:storeId,p_batch_id:batchId,p_data:data,p_request_id:requestId});if(r.error)throw r.error;if(!r.data||typeof r.data!=='object'||Array.isArray(r.data)||r.data.saved!==true)throw Error('SAVE_NOT_CONFIRMED');return r.data;}

export async function readScopedReceiptAccounts(storeId:string,signal:AbortSignal,from:string,to:string,supplier:string,batchId?:string){const r=await receiptRead(s=>client.rpc('get_baihuayuan_receipt_accounts',{p_store_id:storeId,p_from:from||null,p_to:to||null,p_supplier:['ALL','__SUPPLIER__'].includes(supplier)?null:supplier||null,p_batch_id:batchId||null}).abortSignal(s),signal);return receiptReadRows<import('./receipt-review').ReviewAccount>(r);}
async function confirmReceiptPrices(storeId:string,batchId:string,data:Json,alreadyPublished:boolean){
 if(typeof window==='undefined'||!data||typeof data!=='object'||Array.isArray(data)||!Array.isArray(data.lines)||!data.lines.length)return;
 const meta=data.receipt_entry_metadata;
 if(meta&&typeof meta==='object'&&!Array.isArray(meta)&&(meta.skipPrice===true||meta.nature==='贊助'))return;
 if(!alreadyPublished&&data.review_completed!==true&&data.entry_completed!==true&&data.checked!==true&&data.confirm_received!==true)return;
 // Only comparable purchase lines need historical prices. Save the full original payload below.
 const lines=data.lines.filter(line=>line&&typeof line==='object'&&!Array.isArray(line)
  &&(!line.handling||line.handling==='NORMAL')&&typeof line.unit_price==='number'
  &&typeof line.product_name==='string'&&line.product_name.trim()&&typeof line.unit==='string'&&line.unit.trim());
 if(!lines.length)return;
 let changes:ReceiptPriceChange[];
 try{
  const result=await operationDeadline(signal=>client.rpc('baihuayuan_receipt_price_changes',{
   p_store_id:storeId,p_batch_id:batchId,p_data:{header:data.header,lines},
  }).abortSignal(signal),12000);
  changes=receiptReadRows<ReceiptPriceChange>(result);
 }catch(error){
  // History is advisory. The write RPC independently checks permissions and revision.
  if(error&&typeof error==='object'&&'code' in error&&error.code==='42501')throw error;
  return;
 }
 if(changes.length&&!window.confirm(receiptPriceChangePrompt(changes)))throw Error('RECEIPT_PRICE_CHANGE_CANCELLED');
}
export async function saveReceiptReview(storeId:string,batchId:string,data:Json,requestId:string,alreadyPublished=false){
 await confirmReceiptPrices(storeId,batchId,data,alreadyPublished);
 const form=data&&typeof data==='object'&&!Array.isArray(data)?data:null;
 const action=form?.confirm_received===true?'receive_baihuayuan_receipt':form&&'removed_row_keys' in form?'save_baihuayuan_receipt_entry':'save_baihuayuan_receipt_review';
 const params={p_store_id:storeId,p_batch_id:batchId,p_data:data,p_request_id:requestId};
 const write=()=>operationDeadline(signal=>client.rpc(action,params).abortSignal(signal));
 let r=await write();
 // A server-side statement cancellation rolled back. Reuse the same id, never retry a conflict.
 if(r.error?.code==='57014')r=await write();
 if(r.error)throw r.error;
 if(!r.data||typeof r.data!=='object'||Array.isArray(r.data)||r.data.saved!==true
  ||!r.data.account||typeof r.data.account!=='object'||Array.isArray(r.data.account))throw Error('SAVE_NOT_CONFIRMED');
 if(typeof window!=='undefined')window.dispatchEvent(new Event('custody-reminder-change'));
 return r.data.account as unknown as import('./receipt-review').ReviewAccount;
}

export async function beginReceiptManualReview(storeId:string,batchId:string){const r=await operationDeadline(signal=>client.rpc('begin_baihuayuan_receipt_manual_review',{p_store_id:storeId,p_batch_id:batchId}).abortSignal(signal));if(r.error)throw r.error;return r.data;}
export async function addReceiptDraftRow(storeId:string,batchId:string,runId:string,requestId:string){const r=await operationDeadline(signal=>client.rpc('add_baihuayuan_receipt_draft_row',{p_store_id:storeId,p_batch_id:batchId,p_run_id:runId,p_request_id:requestId}).abortSignal(signal));if(r.error)throw r.error;return r.data;}

export async function readSharedReceiptProducts(storeId:string,signal:AbortSignal){
 return receiptRead(async readSignal=>{
  const store=await supabase.from('stores').select('organization_id').eq('id',storeId).eq('is_active',true).in('name',['BeApe','Gras']).abortSignal(readSignal).single();
  if(store.error)throw store.error;
  if(!store.data?.organization_id)throw Error('RECEIPT_READ_INVALID');
  const rows:SharedReceiptProduct[]=[];
  const pageSize=500;
  for(let from=0;!readSignal.aborted;from+=pageSize){
   const page=receiptReadRows<SharedReceiptProduct>(await supabase.from('products').select('id,name,product_code,base_unit,specification')
    .eq('organization_id',store.data.organization_id).eq('is_active',true).order('id').range(from,from+pageSize-1).abortSignal(readSignal));
   rows.push(...page);
   if(page.length<pageSize)return unambiguousReceiptProducts(rows);
  }
  throw Error('RECEIPT_READ_CANCELLED');
 },signal);
}

export async function readIngredientMatching(storeId:string,signal:AbortSignal,rows?:PurchaseCatalogCodeRow[]){
 const [result,codes]=await Promise.all([
  receiptRead(s=>client.rpc('get_baihuayuan_ingredient_matching',{p_store_id:storeId}).abortSignal(s),signal),
  rows?activePurchaseCatalogCodes(rows):readPurchaseCatalogCodes(storeId,signal).catch(()=>undefined),
 ]);
 if(result.error)throw result.error;
 const matching=result.data as unknown as import('./receipt-ingredient-matching').IngredientMatching;
 return {...matching,ingredients:matching.ingredients.map(item=>({
  ...item,catalog_code:codes?.[item.canonical_code||item.ingredient_code||'']?.code,
 }))};
}

export async function addReceiptItems(storeId:string,batchId:string,data:Json,items:Json,requestId:string){
 const r=await operationDeadline(signal=>client.rpc('add_baihuayuan_receipt_items',{p_store_id:storeId,p_batch_id:batchId,p_data:data,p_items:items,p_request_id:requestId}).abortSignal(signal));
 if(r.error)throw r.error;if(!r.data||typeof r.data!=='object'||Array.isArray(r.data)||r.data.saved!==true)throw Error('SAVE_NOT_CONFIRMED');
 return r.data.account as unknown as import('./receipt-review').ReviewAccount;
}

export async function createReceiptSupplier(storeId:string,name:string,requestId:string,category:SupplierCategory=''){
 const result=await operationDeadline(signal=>writeOperation<{id:string;value:{name:string;is_active:boolean;supplier_category?:string}}>(storeId,'supplier.save',supplierPayload({...emptySupplier,name,supplier_category:category}),requestId,signal));
 if(!result?.id||!result.value?.name)throw Error('SAVE_NOT_CONFIRMED');
 return {id:result.id,name:result.value.name,is_active:result.value.is_active,supplier_category:supplierCategory(result.value.supplier_category??category)};
}

export async function retryReceiptRecognition(storeId:string,batchId:string){const r=await operationDeadline(signal=>client.rpc('retry_baihuayuan_receipt_ocr',{p_store_id:storeId,p_batch_id:batchId}).abortSignal(signal));if(r.error)throw r.error;if(!r.data||typeof r.data!=='object'||Array.isArray(r.data)||r.data.queued!==true)throw Error('RETRY_NOT_CONFIRMED');return r.data;}

export async function submitReceiptFinance(storeId:string,row:import('./receipt-review').ReviewAccount,requestId:string){
 const r=await operationDeadline(signal=>client.rpc('submit_baihuayuan_receipt_finance',{p_store_id:storeId,p_batch_id:row.batch_id,p_revision:row.revision,p_source:row.source_fingerprint,p_request_id:requestId}).abortSignal(signal));
 if(r.error)throw r.error;
 if(!r.data||typeof r.data!=='object'||Array.isArray(r.data)||r.data.saved!==true)throw Error('SAVE_NOT_CONFIRMED');
 return r.data.account as unknown as import('./receipt-review').ReviewAccount;
}

export async function readReceiptStoreChoices(storeId:string,signal:AbortSignal){const r=await receiptRead(s=>client.rpc('get_receipt_store_choices',{p_store_id:storeId}).abortSignal(s),signal);if(r.error)throw r.error;if(!Array.isArray(r.data))throw Error('INVALID_RESPONSE');return r.data as {id:string;name:string}[];}
export async function correctReceiptStore(storeId:string,batchId:string,targetStoreId:string,data:Json,requestId:string){const r=await operationDeadline(signal=>client.rpc('correct_receipt_store',{p_store_id:storeId,p_batch_id:batchId,p_target_store_id:targetStoreId,p_data:data,p_request_id:requestId}).abortSignal(signal));if(r.error)throw r.error;if(!r.data||typeof r.data!=='object'||Array.isArray(r.data)||r.data.saved!==true||!r.data.account)throw Error('SAVE_NOT_CONFIRMED');return r.data.account as unknown as import('./receipt-review').ReviewAccount;}

export async function createReceiptSamePhoto(storeId:string,batchId:string,data:Json,requestId:string){
 const r=await operationDeadline(signal=>client.rpc('create_receipt_same_photo',{p_store_id:storeId,p_batch_id:batchId,p_data:data,p_request_id:requestId}).abortSignal(signal));
 if(r.error)throw r.error;if(!r.data||typeof r.data!=='object'||Array.isArray(r.data)||r.data.saved!==true||!r.data.account||!r.data.source_account)throw Error('SAVE_NOT_CONFIRMED');
 return r.data as unknown as {account:import('./receipt-review').ReviewAccount;source_account:import('./receipt-review').ReviewAccount};
}

/** Reversible batch flag only. The original photo may be shared by other receipts. */
export async function removeDuplicateReceipt(storeId:string,batchId:string,number:string){
 const {data,error}=await operationDeadline(signal=>supabase.rpc('set_baihuayuan_record_state',{
  p_store_id:storeId,p_entity_type:'RECEIPT_BATCH',p_entity_id:batchId,p_state:'REMOVED',
  p_reason:'重複貨單 · '+number,
 }).abortSignal(signal));
 if(error)throw error;
 if(!data||typeof data!=='object'||Array.isArray(data)||data.entity_id!==batchId||data.state!=='REMOVED')throw Error('REMOVE_NOT_CONFIRMED');
}
