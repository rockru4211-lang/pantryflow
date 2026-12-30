import {discountAmounts,validSavedDiscount,type ReceiptDiscount} from './receipt-discount.ts';
import {receiptCategories,receiptItemCategoryDefault,knownReceiptItemCategory,hasReceiptItemCategory,type ReceiptCategorySource} from './receipt-categories.ts';
import {clearReceiptIngredient,matchReceiptIngredient,type IngredientMatching} from './receipt-ingredient-matching.ts';
import {receiptAmountsMatch,receiptRoundingAdjustment,accountDate,parseAccountInput,type ReceiptAccount} from './receipt-accounting.ts';
export const receiptHandlingLabels={NORMAL:'一般進貨',FREIGHT:'運費／其他費用',CUSTODY_RELEASE:'寄庫領回'} as const;
export type ReceiptHandling=keyof typeof receiptHandlingLabels;
export function receiptHandling(line:{handling?:string;product_name?:string}):ReceiptHandling{return line.handling&&line.handling in receiptHandlingLabels?line.handling as ReceiptHandling:'NORMAL';}
export const isFreightName=(name:string)=>/^(?:其他)?(?:運費|運送費|配送費|宅配費)(?:[（(].*[）)])?$/.test(name.trim());
export type ReviewLine={custody_remaining?:number|null;discount?:ReceiptDiscount|null;remember_ingredient_alias?:boolean;custody_reminder_id?:string;custody_reminder_kind?:string;ingredient_id?:string|null;create_ingredient?:boolean;ingredient_match_pending?:boolean;ingredient_code?:string;ingredient_status?:'LINKED'|'REVIEW';supplier_item_name?:string;source_product?:string;supplier_item_unit?:string;supplier_item_specification?:string;ingredient_match_revision?:number;handling?:ReceiptHandling;custody_lot_id?:string;custody_event_id?:string;custody_posted?:boolean;custody_reference?:string;row_key:string;product_name:string;specification:string;unit:string;quantity:number|null;unit_price:number|null;subtotal:number|null;category:string;note:string;product_id?:string|null;product_code?:string|null};
export const receiptDocumentTypes={PURCHASE:'一般進貨',MAINTENANCE:'設備維修／保養',EQUIPMENT_PURCHASE:'設備採購'} as const;
export type ReceiptDocumentType=keyof typeof receiptDocumentTypes;
export type ReceiptEquipmentDocument={kind:Exclude<ReceiptDocumentType,'PURCHASE'>;name:string;date:string;model:string;warranty_until:string};
type DocumentDiscount={kind:'AMOUNT'|'PERCENT';value:number;amount:number};
export const receiptTaxPolicies={ADD5:'外加稅 5%',INCLUDED5:'商品已含稅',EXEMPT:'免稅',MONTHLY:'月底結算',MANUAL:'手動輸入'} as const;
export type ReceiptTaxPolicy=keyof typeof receiptTaxPolicies;
type ReceiptEntryMetadata={nature?:string;skipPrice?:boolean;taxPolicy?:ReceiptTaxPolicy;equipment?:ReceiptEquipmentDocument;discount?:DocumentDiscount};
export type ReviewAccount=ReceiptAccount&{supplier_category_default?:boolean;store_name?:string;receipt_entry_metadata?:ReceiptEntryMetadata;edited_at?:string|null;moved_to_store_id?:string;receipt_categories?:string[];review_completed?:boolean;finance_sent_at?:string|null;received_at?:string|null;entry_completed?:boolean;reviewed?:boolean;run_id:string|null;lines:ReviewLine[];edit_revision:number;adjustment:number;adjustment_note:string;source_changed:boolean;documents?:{id:string;name:string;path:string;mime_type:string;page_order:number}[]};
export type ReviewDraft={reserveMonth?:string;entryMetadata?:ReceiptEntryMetadata;receiptCategories?:string[];supplier:string;date:string;number:string;tax:string;total:string;note:string;adjustment:string;adjustmentNote:string;lines:(Omit<ReviewLine,'quantity'|'unit_price'|'subtotal'|'custody_remaining'>&{pendingQuote?:{row:number;supplier:string};priceInput?:Partial<Record<'unit_price'|'subtotal'|'discountValue',{raw:string;net:string}>>;releaseStart?:number;releaseSupplier?:string;releaseDate?:string;custody_remaining?:string;quantity:string;unit_price:string;subtotal:string;discountKind?:'PERCENT'|'AMOUNT';discountValue?:string;categorySource?:ReceiptCategorySource})[]};
export function reviewDraft(row:ReviewAccount):ReviewDraft{return {...(row.reserve_month?{reserveMonth:row.reserve_month}:{}),entryMetadata:row.receipt_entry_metadata||{},receiptCategories:receiptCategories(row.receipt_categories),supplier:row.supplier_name,date:accountDate(row.receipt_date),number:row.document_number||'',tax:String(row.tax??''),total:String(row.total??''),note:row.note,adjustment:String(roundReceipt((row.adjustment??0)+(row.receipt_entry_metadata?.discount?.amount??0))),adjustmentNote:row.adjustment_note||'',lines:row.lines.map(l=>({...l,custody_remaining:l.custody_remaining==null?undefined:String(l.custody_remaining),quantity:String(l.quantity??''),unit_price:String(validSavedDiscount(l)?l.discount?.base_price??'':l.unit_price??''),subtotal:String(l.subtotal??''),...(validSavedDiscount(l)?{discountKind:l.discount!.kind,discountValue:String(l.discount!.value)}:{})}))};}
const roundReceipt=(value:number)=>Math.round(value*10000)/10000;
function eligibleDiscountLines(draft:ReviewDraft){
 return draft.lines.filter(line=>receiptHandling(line)==='NORMAL'&&!isFreightName(line.product_name)&&(!line.row_key.startsWith('local-')||!!line.product_name.trim()||!!line.subtotal.trim()));
}
export function receiptDocumentDiscount(draft:ReviewDraft):DocumentDiscount|undefined{
 const discount=draft.entryMetadata?.discount;
 if(!discount)return;
 // Fixed allowances reduce the whole invoice, including freight. Preserve legacy percentage scope.
 const eligible=discount.kind==='AMOUNT'?draft.lines.filter(line=>receiptHandling(line)!=='CUSTODY_RELEASE'&&(!line.row_key.startsWith('local-')||line.product_name.trim()||line.subtotal.trim())):eligibleDiscountLines(draft);
 const values=eligible.map(line=>parseAccountInput(line.subtotal));
 const base=values.length&&values.every(value=>value!==null)?roundReceipt(values.reduce<number>((sum,value)=>sum+(value??0),0)):null;
 if(discount.kind==='AMOUNT'&&base!==null&&discount.value>base)throw Error('整單折讓不可超過貨單小計。');
 return {...discount,amount:discount.kind==='AMOUNT'?discount.value:roundReceipt((base??0)*discount.value/100)};
}
export function setReceiptDocumentDiscount(draft:ReviewDraft,kind:DocumentDiscount['kind'],input:string,keepPrintedTotal=false){
 const value=parseAccountInput(input)??0;
 if(value<0||kind==='PERCENT'&&value>100)throw Error('折扣請填正數，百分比最多 100。');
 const entryMetadata={...draft.entryMetadata};
 if(value)entryMetadata.discount={kind,value,amount:0};else delete entryMetadata.discount;
 const next={...draft,entryMetadata};
 receiptDocumentDiscount(next);
  if(keepPrintedTotal||!draft.total.trim())return next;
 const prior=receiptEntryAmounts(draft);
 return prior.total!==prior.suggested?next:{...next,total:''};
}
export function receiptEntryDraft(draft:ReviewDraft):ReviewDraft{
 const lines=draft.lines.filter(line=>line.row_key.startsWith('local-catalog-')?!!line.quantity.trim():!line.row_key.startsWith('local-')||[line.product_name,line.quantity,line.unit,line.specification,line.unit_price,line.subtotal,line.note,line.discountValue].some(value=>value?.trim())||receiptHandling(line)!=='NORMAL');
 return {...draft,lines};
}
export function reviewNet(draft:ReviewDraft):number|null{
 if(draft.entryMetadata?.equipment){const total=parseAccountInput(draft.total);return total===null?null:roundReceipt(total-(parseAccountInput(draft.tax)??0));}
 const values=draft.lines.map(line=>receiptHandling(line)==='CUSTODY_RELEASE'?0:parseAccountInput(line.subtotal));
 const adjustment=(parseAccountInput(draft.adjustment)??0)-(receiptDocumentDiscount(draft)?.amount??0);
 return !values.length||values.some(value=>value===null)?null:roundReceipt(values.reduce<number>((sum,value)=>sum+(value??0),0)+adjustment);
}
// Round once at document precision, including negative adjustments and half-dollar ties.
function wholeDollar(value:number){
 return Math.sign(value)*Math.floor(roundReceipt(Math.abs(value))+0.5);
}
export function reviewTotal(draft:ReviewDraft):number|null{const net=reviewNet(draft),tax=parseAccountInput(draft.tax);return net===null||tax===null?null:wholeDollar(net+tax);}
/** Receipt entry keeps optional tax unknown and rounds only the net document sum. */
export function receiptEntryAmounts(draft:ReviewDraft){
 const net=reviewNet(draft),tax=parseAccountInput(draft.tax),entered=parseAccountInput(draft.total);
 const suggested=net===null?null:wholeDollar(net+(tax??0));
 const total=entered??suggested;
 const difference=net===null||total===null?null:Math.round((total-net-(tax??0))*10000)/10000;
 const roundedNet=net!==null&&total!==null&&difference!==null&&difference!==0&&Math.abs(total-(suggested??0))<0.00001;
 return {total,suggested,difference,roundedNet,roundedTotal:receiptRoundingAdjustment(net,tax,total)!==null};
}
/** Recalculate a suggested sum while retaining a separately recorded document total. */
export function changeReviewTax(draft:ReviewDraft,tax:string,keepDocumentTotal=false):ReviewDraft{
 const next={...draft,tax};
 if(keepDocumentTotal&&draft.total.trim())return next;
 try{
  const previous=receiptEntryAmounts(draft);
  if(draft.total.trim()&&previous.total!==previous.suggested)return next;
  const total=receiptEntryAmounts(next).suggested;
  return total===null?next:{...next,total:String(total)};
 }catch{return next;}
}
// Keep the policy with the document. Only recalculate on edits, never on historical reads.
export function applyReceiptTax(draft:ReviewDraft,previous:ReviewDraft,keepTotal=false):ReviewDraft{
 const mode=draft.entryMetadata?.taxPolicy;
 if(draft.entryMetadata?.equipment||!mode||mode==='MANUAL'&&(previous.entryMetadata?.taxPolicy!=='MANUAL'||previous.tax!==draft.tax))return draft;
 let tax=mode==='MANUAL'?draft.tax:mode==='EXEMPT'?'0':'';
 try{
  const net=reviewNet(receiptEntryDraft(draft));
  if(mode==='INCLUDED5'&&net!==null)tax=String(wholeDollar(net*1.05)-wholeDollar(net));
  if(mode==='ADD5'&&net!==null)tax=String(Math.sign(net)*Math.round(Math.abs(net)/20));
 }catch{/* Incomplete inputs must not produce a saved zero tax. */}
 let total=draft.total;
 try{
  const prior=receiptEntryAmounts(receiptEntryDraft(previous));
  if(!total.trim()||(!keepTotal&&prior.total===prior.suggested)){
   const suggested=receiptEntryAmounts({...receiptEntryDraft(draft),tax,total:''}).suggested;
   total=suggested===null?'':String(suggested);
  }
 }catch{if(!keepTotal&&!previous.total.trim())total='';}
 return {...draft,tax,total};
}
export function changeReviewLine(draft:ReviewDraft,index:number,key:string,value:string):ReviewDraft{
 const result={...draft,lines:draft.lines.map((line,i)=>{if(i!==index)return line;const next={...(['product_name','unit','specification'].includes(key)?clearReceiptIngredient(line):line),[key]:value};if(key==='category')next.categorySource='manual';if(key==='product_name'&&value!==line.product_name&&line.categorySource==='item'){next.category='待分類';delete next.categorySource;}if(key==='handling'&&value!==receiptHandling(line)){next.custody_reminder_id='';next.custody_lot_id='';next.custody_event_id='';next.custody_remaining=value==='CUSTODY_RELEASE'?'':undefined;}if(key==='custody_reminder_id'&&value&&receiptHandling(line)==='CUSTODY_RELEASE'){next.custody_lot_id='';next.custody_event_id='';}if(key==='custody_lot_id'&&value)next.custody_reminder_id='';if(key==='handling'&&value==='CUSTODY_RELEASE'){next.discountValue='';next.discount=null;}if(key==='handling'&&value!=='CUSTODY_RELEASE'){delete next.releaseStart;delete next.releaseDate;delete next.releaseSupplier;}
 if(key==='quantity'&&next.releaseStart!=null){
  try{const count=parseAccountInput(value);next.custody_remaining=count==null||count>next.releaseStart?'':String(Math.round((next.releaseStart-count)*10000)/10000);}catch{next.custody_remaining='';}
 }
 if(key==='quantity'||key==='unit_price'||key==='discountValue'||key==='discountKind'){try{const q=parseAccountInput(next.quantity),price=parseAccountInput(next.unit_price);next.subtotal=next.discountValue?.trim()?String(discountAmounts(price,q,next.discountKind||'PERCENT',parseAccountInput(next.discountValue)).subtotal??''):q===null||price===null?'':String(Math.round(q*price*10000)/10000);}catch{next.subtotal='';}}return next;})};
 // Do not silently alter a vendor's printed total: the user sees the difference.
 return result;
}

export type ReviewCategoryContext={supplierCategory?:string;catalog?:IngredientMatching;original?:ReviewAccount};
/** Defaults affect only this draft. Saved rows, manual choices and all prices remain untouched. */
export function applyReviewCategoryDefaults(draft:ReviewDraft,context:ReviewCategoryContext={}):ReviewDraft{
 if(context.original&&(context.original.can_edit===false||context.original.record_state!=='LIVE'))return draft;
 const savedKeys=new Set(context.original&&(context.original.edit_revision>0||context.original.status==='CHECKED'||context.original.received_at)?context.original.lines.map(line=>line.row_key):[]);
 let changed=false;
 const lines=draft.lines.map(line=>{
  if(line.categorySource==='manual'||receiptHandling(line)!=='NORMAL'||isFreightName(line.product_name))return line;
  if(!line.categorySource&&hasReceiptItemCategory(line.category))return line;
  if(savedKeys.has(line.row_key)){
   // Preserve stored item overrides and document-specific choices. Re-evaluate inherited labels only.
   if(line.categorySource==='receipt'||line.categorySource==='item')return line;
   if(!line.categorySource&&context.original?.receipt_categories?.length&&!context.original.supplier_category_default)return line;
   if(!context.supplierCategory||!line.product_name.trim())return line;
  }
  const matched=context.catalog?matchReceiptIngredient(context.catalog,draft.supplier,{...line,ingredient_id:line.ingredient_id||undefined}):null;
  const itemCategory=knownReceiptItemCategory(matched?.category);
  if(!itemCategory&&hasReceiptItemCategory(line.category)&&(!line.categorySource||line.categorySource==='item'))return line;
  const inherited=context.original?.supplier_category_default||savedKeys.has(line.row_key)&&!context.original?.receipt_categories?.length;
  const fallback=receiptItemCategoryDefault(itemCategory,inherited&&context.supplierCategory?[]:draft.receiptCategories,context.supplierCategory);
  if(line.category===fallback.category&&line.categorySource===fallback.categorySource)return line;
  changed=true;const next={...line,category:fallback.category};
  if(fallback.categorySource)next.categorySource=fallback.categorySource;else delete next.categorySource;
  return next;
 });
 return changed?{...draft,lines}:draft;
}
export function receiptCustodyLabel(line:{handling?:string;custody_remaining?:number|string|null;unit:string}){
 if(receiptHandling(line)!=='CUSTODY_RELEASE')return '';
 if(line.custody_remaining==null||String(line.custody_remaining).trim()==='')return '寄庫';
 const remaining=Number(line.custody_remaining);
 return Number.isFinite(remaining)&&remaining>=0
  ?`寄庫剩餘 ${remaining.toLocaleString('zh-TW',{maximumFractionDigits:4})}${line.unit?' '+line.unit:''}`
  :'寄庫';
}
function receiptCustodyPayload(line:ReviewDraft['lines'][number]){
 if(receiptHandling(line)!=='CUSTODY_RELEASE')return {};
 if(line.releaseStart!=null){
  const count=parseAccountInput(line.quantity);
  if(count!=null&&count>line.releaseStart)throw Error('本次領回超過寄庫餘量，請核對數量。');
  if(line.custody_reminder_id&&!count)throw Error('請填寫寄庫領回數量。');
 }
 const input=line.custody_remaining?.trim()||'';
 if(!input&&(line.custody_reminder_id||line.custody_lot_id)&&line.custody_remaining===undefined)return {};
 const remaining=/^\d+(?:\.\d{1,4})?$/.test(input)?Number(input):null;
 if(input&&(remaining===null||remaining>=1e9))throw Error('寄庫餘量請填 0 以上的數字，最多四位小數。');
 return {custody_remaining:remaining};
}

export function reviewPayload(row:ReviewAccount,draft:ReviewDraft,checked:boolean){
 const equipment=draft.entryMetadata?.equipment;
 const lines=(equipment?[]:draft.lines).map(l=>({...receiptCustodyPayload(l),...(l.custody_reminder_id!==undefined?{custody_reminder_id:l.custody_reminder_id}:{}),row_key:l.row_key,product_name:l.product_name.trim(),specification:l.specification,unit:l.unit.trim(),quantity:parseAccountInput(l.quantity),unit_price:receiptHandling(l)==='CUSTODY_RELEASE'?null:parseAccountInput(l.unit_price),subtotal:receiptHandling(l)==='CUSTODY_RELEASE'?0:parseAccountInput(l.subtotal),category:l.category,note:l.note,...discountPayload(l),handling:receiptHandling(l),custody_lot_id:l.custody_lot_id||'',custody_event_id:l.custody_event_id||'',...(l.ingredient_match_pending?{ingredient_match_pending:true}:{}),...(l.ingredient_id!==undefined||l.create_ingredient?{ingredient_id:l.ingredient_id||null,create_ingredient:!!l.create_ingredient,supplier_item_name:l.supplier_item_name||l.product_name,supplier_item_unit:l.supplier_item_unit??l.unit,supplier_item_specification:l.supplier_item_specification??l.specification,ingredient_match_revision:l.ingredient_match_revision||0,...(l.remember_ingredient_alias!==undefined?{remember_ingredient_alias:l.remember_ingredient_alias}:{})}:{})}));
 const discount=equipment?undefined:receiptDocumentDiscount(draft);
 const adjustment=equipment?0:roundReceipt((parseAccountInput(draft.adjustment)??0)-(discount?.amount??0)),tax=parseAccountInput(draft.tax),total=checked?parseAccountInput(draft.total):receiptEntryAmounts(draft).total,net=reviewNet(draft);
 for(const l of lines){const prior=row.lines.find(p=>p.row_key===l.row_key);if(prior?.custody_posted&&(l.handling!=='CUSTODY_RELEASE'||l.custody_lot_id!==prior.custody_lot_id||l.quantity!==prior.quantity||l.unit!==prior.unit||draft.date!==accountDate(row.receipt_date)))throw Error('已登記的寄庫領回不可直接變更數量、單位、批次或日期。');}
 if(draft.date&&!accountDate(draft.date))throw Error('請填寫有效日期。');
 if(checked){
  const issues:string[]=[];
  if(row.pending)issues.push('貨單尚未完成建檔');
  if(!lines.length)issues.push('沒有品項明細');
  if(!draft.supplier.trim())issues.push('缺供應商');
  if(!draft.date)issues.push('缺到貨日期');
  lines.forEach((l,index)=>{const missing:string[]=[];if(!l.product_name)missing.push('品名');if(!l.unit)missing.push('單位');if(l.quantity===null||l.quantity<=0)missing.push('有效數量');if(l.handling!=='CUSTODY_RELEASE'){if(l.unit_price===null)missing.push('未稅單價');if(l.subtotal===null)missing.push('未稅金額');}if(missing.length)issues.push(`第 ${index+1} 列「${l.product_name||'未命名'}」缺${missing.join('、')}`);});
  if(tax===null)issues.push('缺稅額（確認無稅才填 0）');
  if(total===null)issues.push('缺原單含稅金額');
  if(net!==null&&tax!==null&&total!==null&&!receiptAmountsMatch(net,tax,total))issues.push(`未稅合計 ${net} ＋稅額 ${tax} 與原單含稅金額 ${total} 不一致（差額 ${Math.round((net+tax-total)*10000)/10000}）`);
  if(issues.length)throw Error(issues.join('；'));
 }

 const removed_row_keys=row.lines.filter(l=>!lines.some(n=>n.row_key===l.row_key)).map(l=>l.row_key);
 const structural=removed_row_keys.length>0||lines.some(l=>l.row_key.startsWith('local-'));
 const metadata={...(!equipment&&draft.entryMetadata?.nature?{nature:draft.entryMetadata.nature,skipPrice:draft.entryMetadata.nature==='贊助'||!!draft.entryMetadata.skipPrice}:{}),...(!equipment&&draft.entryMetadata?.taxPolicy?{taxPolicy:draft.entryMetadata.taxPolicy}:{}),...(equipment?{equipment}:{}),...(discount?{discount}:{})};
 return {...(draft.reserveMonth||row.reserve_month?{reserve_month:draft.reserveMonth||null}:{}),...(draft.entryMetadata!==undefined?{receipt_entry_metadata:metadata}:{}),...(draft.receiptCategories!==undefined?{receipt_categories:receiptCategories(draft.receiptCategories)}:{}),...(structural?{removed_row_keys}:{}),source_fingerprint:row.source_fingerprint,revision:row.revision,header:{supplier_name:draft.supplier.trim(),receipt_date:draft.date||null,document_number:draft.number.trim()},lines,adjustment,adjustment_note:draft.adjustmentNote,tax,total,note:draft.note,checked};
}
export function nextReviewId(rows:ReceiptAccount[],id:string){const index=rows.findIndex(r=>r.batch_id===id);return rows.slice(index+1).find(r=>r.record_state==='LIVE'&&r.can_edit&&r.status!=='CHECKED'&&!r.pending)?.batch_id??null;}
export type ReceiptPriceChange={name:string;unit:string;before:number;after:number};
export function receiptPriceChangePrompt(changes:ReceiptPriceChange[]){
 const price=(amount:number)=>amount.toLocaleString('zh-TW',{maximumFractionDigits:4});
 const lines=changes.map(({name,unit,before,after})=>`${name}：NT$ ${price(before)} → ${price(after)}／${unit}（${after>before?'漲價':'降價'}）`);
 return ['進貨價格有異動',...lines,'確認價格後繼續儲存？'].join('\n');
}
export function reviewError(e:unknown){const m=e&&typeof e==='object'&&'message' in e?String(e.message):String(e);if(/REQUEST_TIMEOUT|statement timeout|SAVE_NOT_CONFIRMED/i.test(m))return '尚未確認貨單是否儲存成功。輸入已保留，請再按一次儲存。';if(m==='RECEIPT_PRICE_CHANGE_CANCELLED')return '進價待確認，貨單輸入已保留。';if(/RECEIPT_STORE_LINKED_STOCK/.test(m))return '這張貨單已連動庫存或寄庫領回，需先更正相關紀錄，才能更改門市；本次變更尚未儲存。';if(/RECEIPT_DUPLICATE_LINKED/.test(m))return '這張貨單已有重複貨單關聯，請先在貨單管理核對關聯，再更改門市。';if(/ORIGINAL_UPLOAD_INCOMPLETE/.test(m))return '原單照片尚未上傳完整，請重新上傳原單再試。';if(/RECEIPT_REVIEWER_REQUIRED|RECEIPT_ACCESS_DENIED/.test(m))return '目前身分或門市無法編輯這張貨單，請確認登入身分與貨單歸屬。';if(/RECEIPT_EQUIPMENT_LOCKED/.test(m))return '這張貨單已有收貨或對帳紀錄，請保留原單據性質。';if(/RECEIPT_EQUIPMENT_DATA_REQUIRED/.test(m))return '請確認設備名稱、日期及金額。';if(/REQUEST_CONFLICT|IDEMPOTENCY_CONFLICT/.test(m))return '這次操作與先前的儲存資料不同，請重新讀取貨單後重試。';if(/RECEIPT_TARGET_DUPLICATE/.test(m))return '所選門市已有相同貨單，請先核對，避免重複建檔。';if(/RECEIPT_TARGET_FORBIDDEN/.test(m))return '沒有該門市的編輯權限，請重新選擇。';if(/REQUEST_TIMEOUT|statement timeout|57014/.test(m))return '儲存逾時，輸入仍保留；請按原按鈕重試，同一筆操作不會重複入庫。';if(/RECEIPT_PURCHASE_EVIDENCE_REVIEW/.test(m))return '仍有待核對品項，請重新讀取貨單後，逐筆加入明細或略過。';if(/RECEIPT_REVIEW_DATA_REQUIRED/.test(m))return '資料尚未填齊，請先儲存；核對品名、單位、數量與單價後再按完成。';if(/RECEIPT_REVIEW_REQUIRED/.test(m))return '請先查看貨單並按完成，再從首頁送對帳。';if(/RECEIPT_RECEIVED_LOCKED/.test(m))return '已收貨的品項、數量、單位與日期不可直接修改；仍可補價格及備註。';if(/RECEIPT_RECEIVE_REQUIRED/.test(m))return '請填供應商、日期、品名、單位與數量；價格可以後補。';if(/RECEIPT_PRODUCT_INACTIVE/.test(m))return '此品項已停用，請先確認要收貨的品項。';if(/SUPPLIER_NAME_REQUIRED/.test(m))return '請從快選選擇已建檔的供應商。';if(/REMINDER_INSUFFICIENT/.test(m))return '進貨數量超過寄庫剩餘量，請核對或改為一般進貨。';if(/REMINDER_MISMATCH/.test(m))return '寄庫的品項、供應商或單位不同，請重新選擇。';if(/INGREDIENT_MATCH_CONFLICT/.test(m))return '此供應商品名的對應已變更，請重新選擇食材後儲存。';if(/INGREDIENT_ALREADY_EXISTS/.test(m))return '已有同名食材，請從選單選取，避免重複建立。';if(/INGREDIENT_MATCH_INVALID/.test(m))return '對應食材已移除或資料不符，請重新選擇；也可清除對應後先儲存。';if(/REVISION_CONFLICT|RECEIPT_LINES_CHANGED/.test(m))return '貨單已由其他人或辨識程序更新。輸入仍保留，請先重新讀取比較，勿重複送出。';if(/PUBLISHED_RECEIPT_IMMUTABLE/.test(m))return '這張貨單已入庫，不能直接新增或刪除明細。';if(/RECEIPT_CUSTODY_LOCKED/.test(m))return '此列已關聯寄庫紀錄，不能直接刪除或變更數量、單位、日期及批次。';if(/INVALID_RECEIPT_CUSTODY_REMAINING/.test(m))return '寄庫餘量請填 0 以上的數字，最多四位小數。';if(/CUSTODY_/.test(m))return '請核對寄庫批次、剩餘數量及領貨日期；若已領貨，請關聯既有領貨紀錄。';if(/INVALID_RECEIPT_DISCOUNT/.test(m))return '折讓資料有誤，請核對原價、數量及折讓金額。';if(/INVALID_RECEIPT_AMOUNT/.test(m))return '金額格式有誤，請檢查數字。';if(/INVALID_RECEIPT_LINE/.test(m))return '請檢查數量、單價及金額的數字格式；未填資料可以後補。';if(/RECEIPT_ACCOUNT_INCOMPLETE/.test(m))return '資料未完整或金額不一致；請先儲存，保留待對帳。';if(/REQUIRED|FORBIDDEN|NOT_LIVE|READ_ONLY/.test(m))return '此身分或貨單狀態不能修改。';return '儲存未確認，輸入仍保留，請重試。';}

/** A display-only partial subtotal must never replace an unknown accounting total. */
export function enteredSubtotal(draft:ReviewDraft){
 let subtotal=0,known=0,missing=0;
 for(const line of draft.lines){try{const amount=receiptHandling(line)==='CUSTODY_RELEASE'?0:parseAccountInput(line.subtotal);if(amount===null){missing++;continue;}subtotal+=amount;known++;}catch{missing++;}}
 return {subtotal:known?wholeDollar(subtotal):null,missing};
}
// Keep accounting, catalog comparisons and receipt storage on a net basis.
// Convert only at the editor boundary, preserving in-progress decimal input.
type PriceKey='unit_price'|'subtotal'|'discountValue';
export function receiptGross(value:string){
 try{const n=parseAccountInput(value);return n===null?'':String(roundReceipt(n*1.05));}catch{return value;}
}
export function receiptExclusive(value:string){
 try{const n=parseAccountInput(value);return n===null?'':String(roundReceipt(n/1.05));}catch{return value;}
}
export function receiptPriceField(line:ReviewDraft['lines'][number],key:PriceKey,included:boolean){
 const value=line[key]||'';
 if(!included||key==='discountValue'&&line.discountKind!=='AMOUNT')return value;
 const typed=line.priceInput?.[key];
 return typed&&typed.net===value?typed.raw:receiptGross(value);
}
export function changeReceiptPriceField(draft:ReviewDraft,index:number,key:string,value:string){
 const old=draft.lines[index];
 const money=key==='unit_price'||key==='subtotal'||key==='discountValue'&&old.discountKind==='AMOUNT';
 if(draft.entryMetadata?.taxPolicy!=='INCLUDED5'){
  const next=changeReviewLine(draft,index,key,value);
  if(money){
   const line=next.lines[index];
   line.priceInput={...line.priceInput,[key]:{raw:value,net:value}};
  }
  return next;
 }
 const net=money?receiptExclusive(value):value;
 const next=changeReviewLine(draft,index,key,net);
 const line=next.lines[index];
 if(money)line.priceInput={...line.priceInput,[key]:{raw:value,net}};
 if(['unit_price','quantity','discountKind','discountValue'].includes(key)){
  const inputs={...line.priceInput};delete inputs.subtotal;
  if(key==='discountKind')delete inputs.discountValue;
  line.priceInput=inputs;
  if(!line.discountValue?.trim()&&receiptHandling(line)!=='CUSTODY_RELEASE'){
   try{
    const price=parseAccountInput(receiptPriceField(line,'unit_price',true)),qty=parseAccountInput(line.quantity);
    if(price!==null&&qty!==null){
     const raw=String(roundReceipt(price*qty));
     line.subtotal=receiptExclusive(raw);inputs.subtotal={raw,net:line.subtotal};
    }
   }catch{/* Invalid intermediate input stays visible for validation. */}
  }
 }
 return next;
}
export function chooseReceiptTaxPolicy(draft:ReviewDraft,taxPolicy:ReceiptTaxPolicy){
 let next={...draft,entryMetadata:{...draft.entryMetadata,taxPolicy}} as ReviewDraft;
 // Reinterpret prices just typed on this draft. Saved and catalog prices are already net.
 if(taxPolicy==='INCLUDED5'&&draft.entryMetadata?.taxPolicy!=='INCLUDED5'){
  draft.lines.forEach((line,index)=>{
   for(const key of ['unit_price','discountValue','subtotal'] as const){
    const input=line.priceInput?.[key];
    if(input&&input.raw===input.net&&input.net===line[key])next=changeReceiptPriceField(next,index,key,input.raw);
   }
  });
 }
 return next;
}
export function taxExclusivePrice(gross:string,rate:string){
 const price=parseAccountInput(gross),percent=parseAccountInput(rate);
 if(price===null||percent===null||price<0||percent<0||percent>100)throw Error('請填寫含稅單價及有效稅率。');
 return Math.round(price/(1+percent/100)*10000)/10000;
}

export function receiptMissingPrices(lines:{handling?:string;unit_price:unknown}[]){return lines.filter(l=>receiptHandling(l)!=='CUSTODY_RELEASE'&&(l.unit_price===null||l.unit_price===undefined||String(l.unit_price).trim()==='')).length;}
export function receiptReceiveError(draft:ReviewDraft){
 if(!draft.supplier.trim()||!draft.date||!draft.lines.length)return '確認收貨前請填供應商、到貨日期與品項；也可先儲存待補。';
 for(const [i,l] of draft.lines.entries()){const q=parseAccountInput(l.quantity);if(!l.product_name.trim()||!l.unit.trim()||q===null||q<=0)return `第 ${i+1} 項請填品名、單位與有效數量；單價可以後補。`;}
 return '';
}

/** Compare printed line amounts without replacing them or inventing missing values. */
export function receiptLineDifference(line:ReviewDraft['lines'][number]):number|null{
 if(receiptHandling(line)==='CUSTODY_RELEASE')return null;
 try{const q=parseAccountInput(line.quantity),price=parseAccountInput(line.unit_price),amount=parseAccountInput(line.subtotal);if(q===null||price===null||amount===null)return null;const expected=line.discountValue?.trim()?discountAmounts(price,q,line.discountKind||'PERCENT',parseAccountInput(line.discountValue)).subtotal:q*price;if(expected===null)return null;const difference=Math.round((amount-expected)*10000)/10000;return Math.abs(difference)>0.010001?difference:null;}catch{return null;}
}

/** Handoff does not post stock or interpret blank tax as zero. */
export const receiptFinanceSent=(row:ReviewAccount)=>!!row.finance_sent_at||!!row.reviewed||row.status==='CHECKED';
export function receiptFinanceReady(row:ReviewAccount){
 return row.can_edit&&row.record_state==='LIVE'&&!receiptFinanceSent(row)&&row.review_completed===true&&row.edit_revision>0&&!!row.supplier_name.trim()&&!!accountDate(row.receipt_date)&&row.lines.length>0&&row.lines.every(l=>!!l.product_name.trim()&&!!l.unit.trim()&&l.quantity!==null&&l.quantity>0&&(receiptHandling(l)==='CUSTODY_RELEASE'||l.unit_price!==null&&l.unit_price>=0&&l.subtotal!==null));
}

export function receiptCompletionError(draft:ReviewDraft){
 const equipment=draft.entryMetadata?.equipment;
 if(equipment){
  const amount=parseAccountInput(draft.total);
  if(!draft.supplier.trim()||!accountDate(draft.date)||!equipment.name.trim()||amount===null||amount<0)return '請填供應商、單據日期、設備名稱與金額後再完成。';
  return '';
 }
 if(!draft.supplier.trim()||!accountDate(draft.date)||!draft.lines.length)return '請填供應商、到貨日期與品項後再完成；也可先儲存。';
 for(const [i,l] of draft.lines.entries()){
  const q=parseAccountInput(l.quantity),price=parseAccountInput(l.unit_price),amount=parseAccountInput(l.subtotal);
  if(!l.product_name.trim()||!l.unit.trim()||q===null||q<=0)return `第 ${i+1} 項請填品名、單位與有效數量；也可先儲存。`;
  if(receiptHandling(l)!=='CUSTODY_RELEASE'&&(price===null||price<0||amount===null))return `第 ${i+1} 項單價或金額尚未填齊，可先儲存，核對後再按完成。`;
 }
 return '';
}

export type ReceiptSortField='date'|'supplier'|'name';
export type ReceiptSortDirection='asc'|'desc';
/** Sort whole documents; original invoice line order and source arrays are immutable. */
export function sortReceiptDocuments<T extends ReviewAccount>(rows:T[],field:ReceiptSortField,direction:ReceiptSortDirection):T[]{
 const compare=(a:string,b:string)=>a.localeCompare(b,'zh-Hant',{numeric:true,sensitivity:'base'});
 const value=(row:T)=>field==='date'?accountDate(row.receipt_date):field==='supplier'?row.supplier_name.trim():row.lines[0]?.product_name.trim()||'';
 return [...rows].sort((a,b)=>{
  const left=value(a),right=value(b);
  if(!left||!right){const missing=Number(!left)-Number(!right);if(missing)return missing;}
  return compare(left,right)*(direction==='asc'?1:-1)||compare(a.supplier_name,b.supplier_name)||accountDate(b.receipt_date).localeCompare(accountDate(a.receipt_date))||a.batch_id.localeCompare(b.batch_id);
 });
}

export function discountPayload(line:ReviewDraft['lines'][number]){
 if(receiptHandling(line)==='CUSTODY_RELEASE'||!line.discountValue?.trim())return {discount:null};
 const base_price=parseAccountInput(line.unit_price),value=parseAccountInput(line.discountValue),kind=line.discountKind||'PERCENT';
 const amounts=discountAmounts(base_price,parseAccountInput(line.quantity),kind,value);
 if(amounts.subtotal!==parseAccountInput(line.subtotal))throw Error('折讓金額與小計不一致，請重新輸入折讓。');
 return {...amounts,discount:{base_price,value:value!,kind}};
}
export function applyReceiptDiscount(draft:ReviewDraft,kind:'PERCENT'|'AMOUNT',value:string){
 // Validate before touching any row. Freight and prepaid custody stay unchanged.
 discountAmounts(null,null,kind,parseAccountInput(value));
 let next=draft;
 for(let i=0;i<draft.lines.length;i++)if(receiptHandling(draft.lines[i])==='NORMAL'&&!/運費|配送費|宅配費|運送費/.test(draft.lines[i].product_name)){
  next=changeReviewLine(next,i,'discountKind',kind);next=changeReviewLine(next,i,'discountValue',value);discountPayload(next.lines[i]);
 }
 return next;
}

/** Only untouched-looking OCR rows with no transaction values are offered for batch exclusion. */
export function canExcludeReceiptCatalogLine(line:ReviewDraft['lines'][number]){
 return /^line-/.test(line.row_key)&&!!line.product_name.trim()&&receiptHandling(line)==='NORMAL'
  &&![line.quantity,line.unit_price,line.subtotal,line.note,line.discountValue].some(value=>value?.trim())
  &&!line.discount&&!line.custody_posted&&!line.custody_reminder_id&&!line.custody_lot_id&&!line.custody_event_id
  &&!line.ingredient_id&&!line.create_ingredient;
}

type DiscountLine=ReviewDraft['lines'][number];
export function discountFreight(line:DiscountLine){
 return receiptHandling(line)==='FREIGHT'||isFreightName(line.product_name)||/運費|宅配費|配送費|運送費/.test(line.product_name);
}
export function discountDisplay(line:DiscountLine,included:boolean){
 const qty=Number(line.quantity);
 const amount=Number(receiptPriceField(line,'subtotal',included));
 if(!line.subtotal.trim()||!Number.isFinite(amount)||qty<=0||!Number.isFinite(qty))return null;
 const price=Number(receiptPriceField(line,'unit_price',included));
 const original=line.discountValue?.trim()?price*qty:amount;
 return Number.isFinite(original)?{original,amount,price:amount/qty}:null;
}
// Materialize the bulk choice in each line so every existing price consumer sees
// the same effective net price. Allocate cash by cumulative weight to avoid drift.
export function distributeReceiptDiscount(draft:ReviewDraft,kind:'PERCENT'|'AMOUNT',input:string,skipFreight:boolean,keepTotal=false){
 const value=parseAccountInput(input);
 if(value===null)throw Error("請輸入折扣。");discountAmounts(null,null,kind,value);
 const eligible=new Set(receiptEntryDraft(draft).lines);
 let base=0;
 const weights=draft.lines.map(line=>{
  if(!eligible.has(line)||receiptHandling(line)==='CUSTODY_RELEASE'||(skipFreight&&discountFreight(line)))return null;
  const price=parseAccountInput(line.unit_price),qty=parseAccountInput(line.quantity);
  if(price===null||price<0||!qty||qty<0)throw Error('請先填妥商品數量與原單價，再套用折扣。');
  const weight=roundReceipt(price*qty);
  base=roundReceipt(base+weight);
  return weight;
 });
 if(!base)throw Error('沒有可折扣的商品。');
 if(kind==='AMOUNT'&&value>base)throw Error('折抵金額不可超過適用品項小計。');
 const next=setReceiptDocumentDiscount(draft,kind,'',keepTotal);
 let running=0,allocated=0;
 const lines=draft.lines.map((line,i)=>{
  const weight=weights[i];
  if(weight===null)return line;
  running=roundReceipt(running+weight);
  const target=roundReceipt(value*running/base);
  const share=kind==='PERCENT'?value:roundReceipt(target-allocated);
  allocated=target;
  const updated=changeReviewLine({...draft,lines:[{...line,discountKind:kind}]},0,'discountValue',share?String(share):'').lines[0];
  const inputs={...line.priceInput};
  delete inputs.discountValue;
  delete inputs.subtotal;
  updated.priceInput=inputs;
  discountPayload(updated);
  return updated;
 });
 return {...next,lines};
}

// Candidates come from a fresh, store-scoped accounting read. A match requires a human decision.
export type DuplicateInput=Pick<ReturnType<typeof reviewPayload>,'header'|'total'>;
export function receiptDuplicateMatches(batch:string,input:DuplicateInput,rows:ReviewAccount[]){
 const key=(s?:string|null)=>(s||'').normalize('NFKC').replace(/\s+/g,'').toUpperCase();
 const supplier=key(input.header.supplier_name),number=key(input.header.document_number);
 const date=accountDate(input.header.receipt_date),amount=input.total;
 const seen=new Set([batch]);
 return rows.flatMap(other=>{
  if(!supplier||['未提供','供應商待補','待辨識','尚未識別供應商'].includes(supplier)||
     other.record_state!=='LIVE'||seen.has(other.batch_id)||supplier!==key(other.supplier_name))return [];
  const sameNumber=!!number&&!['無','-','N/A','未提供'].includes(number)&&number===key(other.document_number);
  const sameAmount=!!date&&date===accountDate(other.receipt_date)&&amount!==null&&amount>0&&
    other.total!=null&&Math.round(other.total*100)===Math.round(amount*100);
  if(!sameNumber&&!sameAmount)return [];
  seen.add(other.batch_id);
  return [{other,sameNumber}];
 }).sort((a,b)=>Number(b.sameNumber)-Number(a.sameNumber));
}
