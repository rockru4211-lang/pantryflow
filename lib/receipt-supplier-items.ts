import {validSavedDiscount} from './receipt-discount.ts';
import {catalogOriginalPrice} from './catalog-original-price.ts';
export {catalogOriginalPrice};
import {measureUnit} from './measure-unit.ts';
import type {ReviewAccount,ReviewDraft} from './receipt-review.ts';
import {bindingFor,chooseReceiptIngredient,clearReceiptIngredient,ingredientLabel,matchReceiptIngredient,receiptIngredientOptions,similarReceiptItemName,type IngredientMatching} from './receipt-ingredient-matching.ts';
import {recipeFactor,recipeUnit} from './recipe-model.ts';
import {parsePurchaseSpecification} from './purchase-specification.ts';
import {applyReviewCategoryDefaults,changeReviewLine,isFreightName,type ReviewCategoryContext} from './receipt-review.ts';
import {hasReceiptItemCategory,knownReceiptItemCategory} from './receipt-categories.ts';
import {supplierCategory} from './supplier-categories.ts';
export {measureUnit};
export type SupplierItem={name:string;unit:string;specification:string;price:number|null;date:string;supplier?:string;category?:string;confirmed?:true};
/** Saved history only; never mix removed records or raw, unreviewed OCR. */
export function supplierItems(rows:ReviewAccount[],supplier:string,currentBatch:string,original=false):SupplierItem[]{
 const items=new Map<string,SupplierItem>();
 for(const row of [...rows].filter(r=>!r.receipt_entry_metadata?.skipPrice&&r.batch_id!==currentBatch&&r.record_state==='LIVE'&&(!supplier.trim()||r.supplier_name.trim()===supplier.trim())&&(r.edit_revision>0||r.status==='CHECKED')).sort((a,b)=>(b.receipt_date||'').localeCompare(a.receipt_date||''))){
  const confirmed=!row.pending&&!row.source_changed&&!row.amount_conflict&&row.status!=='RECHECK'&&(row.review_completed||row.reviewed||row.status==='CHECKED');
  for(const line of row.lines){if(!line.product_name.trim()||!line.unit.trim()||line.handling&&line.handling!=='NORMAL')continue;
   const key=JSON.stringify([row.supplier_name.trim(),line.product_name.trim(),measureUnit(line.unit),line.specification||'']);
   const previous=items.get(key);
   if(previous){if(confirmed)previous.confirmed=true;continue;}
   items.set(key,{name:line.product_name.trim(),unit:measureUnit(line.unit),specification:line.specification||'',price:original&&validSavedDiscount(line)?line.discount!.base_price:line.unit_price,date:row.receipt_date||'',supplier:row.supplier_name,category:line.category,...(confirmed?{confirmed:true as const}:{})});
  }
 }
 return [...items.values()];
}
export function applySupplierItem(draft:ReviewDraft,index:number,item:SupplierItem,context:ReviewCategoryContext={}){
 if(!draft.lines[index])return draft;
 let next=changeReviewLine(draft,index,'product_name',item.name);
 next=changeReviewLine(next,index,'unit',item.unit);
 next=changeReviewLine(next,index,'specification',item.specification);
 if(!draft.lines[index].unit_price.trim()&&item.price!==null&&Number.isFinite(item.price)&&item.price>=0&&(!draft.lines[index].handling||draft.lines[index].handling==='NORMAL'))next=changeReviewLine(next,index,'unit_price',String(item.price));
 const category=knownReceiptItemCategory(item.category),line=next.lines[index];
 if(line.categorySource!=='manual'&&category&&(!hasReceiptItemCategory(line.category)||!!line.categorySource))next={...next,lines:next.lines.map((value,i)=>i===index?{...value,category,categorySource:'item'}:value)};
 // Only the chosen row is new input; selecting history must not reclassify other saved rows.
 const classified=applyReviewCategoryDefaults({...next,lines:[next.lines[index]]},{...context,original:undefined});
 return classified.lines[0]===next.lines[index]?next:{...next,lines:next.lines.map((value,i)=>i===index?classified.lines[0]:value)};
}

export function matchSupplierItems(items:SupplierItem[],query:string,limit=8):SupplierItem[]{
 const words=query.normalize("NFKC").toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
 return items.filter(item=>words.every(word=>`${item.name} ${item.specification} ${item.supplier||""}`.normalize("NFKC").toLocaleLowerCase().includes(word))).slice(0,limit);
}

export type ReceiptSupplierChoice={receipt_tax_policy?:import('./receipt-review.ts').ReceiptTaxPolicy|null;id:string;name:string;aliases?:string[];is_active?:boolean;is_removed?:boolean;supplier_category?:string};
const keywordKey=(value:string)=>value.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g,'');
export type SharedReceiptProduct={
 id:string;name:string;product_code:string|null;base_unit:string|null;specification:string|null;supplierConfirmed?:boolean;sameItemSuggestion?:boolean;
};
type ReceiptProductDetails=Pick<ReviewDraft['lines'][number],'unit'|'specification'>;
type SharedReceiptSearch={catalog?:IngredientMatching;supplier?:string;history?:SupplierItem[]};

function specificationKey(value:string){
 const spec=parsePurchaseSpecification(value);
 return spec?`${Number(spec.quantity)*recipeFactor(spec.unit)}:${recipeUnit(spec.unit)}`:keywordKey(value);
}

function receiptProductIdentity(name:string,unit:string,specification:string){
 return JSON.stringify([keywordKey(name),recipeUnit(unit),specificationKey(specification)]);
}
function supplierProductIdentity(name:string,unit:string,specification:string){
 return `${recipeFactor(unit)}:${receiptProductIdentity(name,unit,specification)}`;
}
export function sameReceiptProduct(item:SupplierItem,product:SharedReceiptProduct){
 return supplierProductIdentity(product.name,product.base_unit||'',product.specification||'')===supplierProductIdentity(item.name,item.unit,item.specification);
}

export function unambiguousReceiptProducts(products:SharedReceiptProduct[]){
 const eligible=products.filter(product=>product.name.trim()&&product.name.trim()!=='未命名品項'&&!isFreightName(product.name)&&product.base_unit?.trim());
 const counts=new Map<string,number>();
 for(const product of eligible){
  const key=receiptProductIdentity(product.name,product.base_unit||'',product.specification||'');
  counts.set(key,(counts.get(key)||0)+1);
 }
 return eligible.filter(product=>counts.get(receiptProductIdentity(product.name,product.base_unit||'',product.specification||''))===1);
}

function compatibleReceiptProduct(line:ReceiptProductDetails,product:SharedReceiptProduct){
 return !!product.base_unit?.trim()
  &&(!line.unit.trim()||recipeUnit(line.unit)===recipeUnit(product.base_unit))
  &&(!line.specification.trim()||specificationKey(line.specification)===specificationKey(product.specification||''));
}

export function matchSharedReceiptProducts(products:SharedReceiptProduct[],query:string,line:ReceiptProductDetails,limit=8,context:SharedReceiptSearch={}){
 const key=keywordKey(query);
 if(!key)return [];
 const byName=new Map<string,SharedReceiptProduct[]>();
 for(const product of products){const name=keywordKey(product.name);const group=byName.get(name)||[];group.push(product);byName.set(name,group);}
 const aliases=new Map<string,string[]>();
 const supplierKey=keywordKey(context.supplier||'');
 const history=(context.history||[]).filter(item=>supplierKey&&item.confirmed&&keywordKey(item.supplier||'')===supplierKey);
 const confirmed=new Set(history.map(item=>supplierProductIdentity(item.name,item.unit,item.specification)));
 const supplierBindings=new Map<string,IngredientMatching['bindings']>();
 for(const binding of context.catalog?.bindings||[]){
  if(!supplierKey||binding.stopped||keywordKey(binding.supplier)!==supplierKey)continue;
  const list=supplierBindings.get(binding.ingredient_id)||[];list.push(binding);supplierBindings.set(binding.ingredient_id,list);
 }
 if(context.catalog)for(const ingredient of receiptIngredientOptions(context.catalog)){
  const purchase=ingredient.purchase;
  const matches=(byName.get(keywordKey(ingredientLabel(ingredient.name)))||[]).filter(product=>compatibleReceiptProduct({
   unit:purchase?.unit||ingredient.unit,specification:purchase?.content_quantity?`${purchase.content_quantity}${purchase.content_unit||''}`:'',
  },product));
  if(matches.length!==1)continue;
  const product=matches[0];
  const identity=supplierProductIdentity(product.name,product.base_unit||'',product.specification||'');
  const bindings=(supplierBindings.get(ingredient.id)||[]).filter(binding=>supplierProductIdentity(product.name,binding.unit,binding.specification)===identity);
  aliases.set(product.id,[...(aliases.get(product.id)||[]),...ingredient.aliases,...ingredient.recipe_aliases||[],...bindings.map(binding=>binding.name)]);
  if(bindings.length)confirmed.add(identity);
 }
 return products.flatMap(product=>{
  if(!compatibleReceiptProduct(line,product))return [];
  const otherNames=aliases.get(product.id)||[];
  const names=[product.name,product.product_code||'',...otherNames].map(keywordKey);
  const exact=names.includes(key);
  const supplierConfirmed=confirmed.has(supplierProductIdentity(product.name,product.base_unit||'',product.specification||''));
  const similar=!exact&&supplierConfirmed&&(!line.unit.trim()||recipeFactor(line.unit)===recipeFactor(product.base_unit||''))
   &&[product.name,...otherNames].some(name=>similarReceiptItemName(name,query));
  if(!exact&&!similar&&!names.some(value=>value.includes(key))&&!keywordKey(product.specification||'').includes(key))return [];
  return [{product:{...product,supplierConfirmed,...(similar?{sameItemSuggestion:true}:{})},exact}];
 }).sort((a,b)=>Number(b.product.supplierConfirmed)-Number(a.product.supplierConfirmed)||Number(b.exact)-Number(a.exact)).slice(0,limit).map(({product})=>product);
}

export function keepReceiptProductName(draft:ReviewDraft,index:number,original?:string){
 return {...draft,lines:draft.lines.map((line,i)=>i===index?clearReceiptIngredient({...line,product_name:original||line.product_name}):line)};
}

export function applySharedReceiptProduct(draft:ReviewDraft,index:number,product:SharedReceiptProduct,context:ReviewCategoryContext={}){
 const current=draft.lines[index];
 if(!current||current.handling&&current.handling!=='NORMAL'||!compatibleReceiptProduct(current,product))return draft;
 const unit=current.unit.trim()?current.unit:product.base_unit||'';
 const specification=product.specification||current.specification;
 if(current.product_name===product.name&&current.unit===unit&&current.specification===specification)return draft;
 let next={...clearReceiptIngredient(current),product_name:product.name,unit,specification};
 if(next.categorySource==='item'&&current.product_name!==product.name){
  next.category='待分類';
  delete next.categorySource;
 }
 // Keep original receipt wording, including a manually entered name explicitly confirmed as a match.
 const source=context.original?.lines.find(line=>line.row_key===current.row_key);
 const sourceName=source?.supplier_item_name||source?.source_product||(product.sameItemSuggestion?(current.supplier_item_name||current.product_name):'');
 if(context.catalog&&sourceName&&draft.supplier.trim()){
  const ingredient=matchReceiptIngredient(context.catalog,'',{...next,ingredient_id:undefined});
  if(ingredient&&keywordKey(ingredientLabel(ingredient.name))===keywordKey(product.name)){
   const alias={...next,supplier_item_name:sourceName,supplier_item_unit:source?.supplier_item_unit??source?.unit??unit,
    supplier_item_specification:source?.supplier_item_specification??source?.specification??specification};
   const previous=bindingFor(context.catalog,draft.supplier,alias);
   if(!previous||!previous.stopped&&previous.ingredient_id===ingredient.id){
    next={...chooseReceiptIngredient(alias,ingredient,context.catalog,draft.supplier),product_name:product.name,unit,specification};
   }
  }
 }
 const classified=applyReviewCategoryDefaults({...draft,lines:[next]},{...context,original:undefined});
 return {...draft,lines:draft.lines.map((value,i)=>i===index?classified.lines[0]:value)};
}

export function matchReceiptSuppliers(rows:ReceiptSupplierChoice[],query:string){
 const key=keywordKey(query);
 const matches=rows.filter(row=>row.is_active!==false&&!row.is_removed&&[row.name,...row.aliases||[]].some(name=>keywordKey(name).includes(key)));
 const exact=exactReceiptSupplier(matches,query);
 return (exact?[exact,...matches.filter(row=>row.id!==exact.id)]:matches).slice(0,8);
}
export function receiptItemQuery(value:string){return value==='未命名品項'?'':value;}
export function itemsForSupplier(items:SupplierItem[],supplier:string){
 const key=keywordKey(supplier);if(!key)return items;
 const exact=items.filter(item=>keywordKey(item.supplier||'')===key);
 return exact.length?exact:items.filter(item=>keywordKey(item.supplier||'').includes(key));
}

export function exactReceiptSupplier(rows:ReceiptSupplierChoice[],name:string){
 const key=keywordKey(name);return key?rows.find(row=>[row.name,...row.aliases||[]].some(n=>keywordKey(n)===key)):undefined;
}

/** A supplier fragment is a search query, not authorization to use another supplier's defaults. */
export function supplierReceiptCategory(rows:ReceiptSupplierChoice[],name:string){
 const supplier=exactReceiptSupplier(rows,name);
 return supplier&&supplier.is_active!==false&&!supplier.is_removed?supplierCategory(supplier.supplier_category):'';
}

/** Keep an existing document's saved labels when the supplier identity is unchanged. */
export function supplierReceiptCategories(original:ReviewAccount,suppliers:ReceiptSupplierChoice[],name:string,category:string){
 const saved=original.receipt_categories||[];
 const supplier=exactReceiptSupplier(suppliers,name);
 const sameSupplier=keywordKey(original.supplier_name)===keywordKey(name)
  ||!!supplier&&exactReceiptSupplier(suppliers,original.supplier_name)?.id===supplier.id;
 if(sameSupplier&&saved.length&&(!original.supplier_category_default||!category))return saved;
 if(original.received_at&&!sameSupplier)return saved;
 return category?[category]:[];
}

/** Saved unit choices include freight units and exclude raw OCR/test/removed records. */
export function receiptSavedUnits(rows:ReviewAccount[]){
 return [...new Set(rows.filter(r=>r.record_state==='LIVE'&&(r.edit_revision>0||r.status==='CHECKED')).flatMap(r=>r.lines.map(l=>measureUnit(l.unit))).filter(Boolean))];
}

import type {CustodyReminder} from './custody-reminders';
export type ReleaseOption={name:string;unit:string;specification:string;remaining:number;date?:string;id?:string};
export function receiptReleaseOptions(rows:ReviewAccount[],live:CustodyReminder[],vendors:string[],query:string,batch:string,date:string){
 const key=(v:string)=>v.normalize('NFKC').replace(/\s/g,'').toLowerCase();
 const names=new Set(vendors.filter(Boolean).map(key)),q=key(query);
 if(!q||!names.size)return [];
 const result:ReleaseOption[]=[];
 for(const r of live){
  if(r.kind!=='supplier'||!names.has(key(r.supplier))||!(r.remaining>0))continue;
  if([r.name,r.count_name,r.code,...r.names||[]].some(n=>n&&key(n).includes(q)))
   result.push({name:r.name,unit:r.unit,specification:'',remaining:Number(r.remaining),id:r.id});
 }
 const seen=new Set<string>();
 for(const row of rows.filter(r=>r.record_state==='LIVE'&&r.batch_id!==batch&&names.has(key(r.supplier_name))&&r.receipt_date&&(!date||r.receipt_date<=date)&&(r.edit_revision>0||r.status==='CHECKED')&&!r.source_changed)
  .sort((a,b)=>b.receipt_date!.localeCompare(a.receipt_date!)||(b.edited_at||'').localeCompare(a.edited_at||''))){
  for(const l of [...row.lines].reverse()){
   if(l.handling!=='CUSTODY_RELEASE'||!l.unit||!key(l.product_name).includes(q))continue;
   const k=JSON.stringify([l.product_name,measureUnit(l.unit),l.specification||''].map(key));
   if(seen.has(k))continue;
   seen.add(k);
   if(l.custody_reminder_id||l.custody_lot_id||!l.custody_remaining||l.custody_remaining<=0)continue;
   result.push({name:l.product_name,unit:l.unit,specification:l.specification||'',remaining:Number(l.custody_remaining),date:row.receipt_date!});
  }
 }
 return result.sort((a,b)=>Number(!!a.id)-Number(!!b.id)).slice(0,8);
}
export function releaseDraftLine(line:ReviewDraft['lines'][number],option:ReleaseOption){
 return {...clearReceiptIngredient(line),product_name:option.name,unit:option.unit,specification:option.specification,
  quantity:'',unit_price:'',subtotal:'',discount:null,discountValue:'',handling:'CUSTODY_RELEASE' as const,
  custody_reminder_id:option.id||'',custody_remaining:'',releaseStart:option.remaining,releaseDate:option.date,product_id:null,product_code:null};
}

// Resolve only blank lines selected from the early code-only result.
type PricedChoice=Parameters<typeof catalogOriginalPrice>[0]&{source_row:number;item_code?:string|null;purchase_unit:string;specification:string;archived?:boolean};
export function resolvePendingQuotes(draft:ReviewDraft,rows:PricedChoice[]){
 if(!draft.lines.some(l=>l.pendingQuote))return draft;
 const choices=new Map(rows.map(r=>[r.source_row,r]));
 const lines=draft.lines.map(line=>{
  const request=line.pendingQuote;
  if(!request)return line;
  const item=choices.get(request.row);
  const updated={...line};delete updated.pendingQuote;
  if(!item||item.archived||item.item_code!==line.ingredient_code||request.supplier!==draft.supplier||
     item.purchase_unit!==line.unit||item.specification!==line.specification||line.unit_price.trim()||
     line.subtotal.trim()||line.handling&&line.handling!=='NORMAL'||draft.entryMetadata?.nature==='贊助')return updated;
  const price=catalogOriginalPrice(item);
  return price==null?updated:changeReviewLine({...draft,lines:[updated]},0,'unit_price',String(price)).lines[0];
 });
 return {...draft,lines};
}
