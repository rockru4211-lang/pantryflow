import {parsePurchaseSpecification,usesPackageSpecification} from './purchase-specification.ts';
import type {InventoryValuationChoice} from './inventory-valuation.ts';
import type {WorkDateRange} from './work-date-selection.ts';
import {purchaseUnitPrice} from './cost-price.ts';
import {supplierNameKey} from './supplier-prices.ts';
export type SheetKind='receipt'|'inventory'|'transfer'|'waste';
export type SheetValues=Record<string,string>;
export type SheetRow={id:string;values:SheetValues;state?:string;locked?:boolean;fresh?:boolean;requestId?:string;inventoryValuation?:InventoryValuationChoice;meta?:unknown};
export function sortInventorySheetRows(rows:SheetRow[],saved:SheetRow[]){
 const savedNames=new Map(saved.map(row=>[row.id,row.values.name]));
 const compare=new Intl.Collator('zh-Hant',{numeric:true,sensitivity:'base'}).compare;
 return rows.map(row=>({row,key:supplierNameKey(row.values.supplier||''),name:savedNames.get(row.id)??row.values.name??''}))
  .sort((a,b)=>Number(!!b.row.fresh)-Number(!!a.row.fresh)
   ||Number(!a.key)-Number(!b.key)||compare(a.key,b.key)||(a.key<b.key?-1:a.key>b.key?1:0)||compare(a.name,b.name))
  .map(({row})=>row);
}
export function sheetRowInDateRange(row:SheetRow,range?:WorkDateRange){
 const reserve=(row.meta as {reserveMonth?:string}|undefined)?.reserveMonth;
 const date=reserve?reserve+"-01":row.values.date||(row.meta as {workDate?:string}|undefined)?.workDate;
 return !range||!date||date>=range.from&&date<=range.to;
}
export type SheetColumn={key:string;label:string;type?:'text'|'number'|'date';readonly?:boolean;importAliases?:string[];pricingBasis?:boolean;display?:(row:SheetRow)=>string;placeholder?:string;options?:string[];select?:boolean;required?:boolean;editable?:(row:SheetRow)=>boolean};
export function sheetNumber(value:string){if(!value.trim())return null;const n=Number(value.replaceAll(',',''));if(!Number.isFinite(n)||n<0||n>=1e9)throw Error('數量與單價須為 0 至十億之間的有效數字。');return n;}
export function sheetFingerprint(values:SheetValues,columns:SheetColumn[]){const keys=[...new Set([...columns.filter(c=>!c.readonly).map(c=>c.key),...('purchase_price' in values?['price','purchase_price','price_unit','purchase_specification','content_quantity','content_unit']:[])])];return JSON.stringify(keys.map(key=>[key,(values[key]||'').trim()]));}
export function sheetImports(records:Record<string,unknown>[],columns:SheetColumn[],existing:SheetRow[],defaults:SheetValues,newId:()=>string){
 const seen=new Set(existing.map(r=>sheetFingerprint(r.values,columns))),ids=new Set<string>();const rows:SheetRow[]=[];let skipped=0;
 for(const record of records){const identity=String(record['資料編號']||'').trim();const original=identity?existing.find(r=>r.id===identity):undefined;if(identity&&!original)throw Error('檔案包含目前月份或狀態以外的資料編號，請切換至原月份與狀態後再匯入。');if(original?.locked||original?.state==='REMOVED')throw Error('檔案包含已移除或封存資料，請先還原或移除該列。');
  const values={...defaults,...original?.values};for(const c of columns){if(c.readonly||original&&c.editable&&!c.editable(original))continue;const label=[c.label,...(c.importAliases||[])].find(label=>record[label]!==undefined);if(label!==undefined){let value=String(record[label]??'').trim();if(c.type==='number')value=value.replaceAll(',','');if(c.type==='date'&&/^\d{4}[/-]\d{1,2}[/-]\d{1,2}$/.test(value)){const [y,m,d]=value.split(/[/-]/);value=`${y}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`;}values[c.key]=value;}}
  if(columns.some(c=>c.pricingBasis)&&record['包裝規格']!==undefined)values.purchase_specification=String(record['包裝規格']??'').trim();
  if(columns.some(c=>c.key==='direction'))Object.assign(values,transferDirectionValues(values));
  if(columns.some(c=>c.key==='amount')&&(!original||values.quantity!==original.values.quantity||values.price!==original.values.price))values.amount=moneyAmount(values.quantity||'',values.price||'');
  if(!Object.values(record).some(v=>String(v??'').trim()))continue;if('purchase_price' in values)Object.assign(values,recalculateSheet(values));const fingerprint=sheetFingerprint(values,columns);if(seen.has(fingerprint)||identity&&ids.has(identity)){skipped++;continue;}seen.add(fingerprint);if(identity)ids.add(identity);const id=original?.id||newId();rows.push({...original,id,values,fresh:!original,requestId:newId()});
 }return {rows,skipped};
}

// Merge only fields actually changed by this editor; reject competing edits to the same field.
export function sheetMerge(base:SheetValues,proposed:SheetValues,current:SheetValues,keys:string[]){
 const merged={...current};for(const key of keys){const before=base[key]||'',after=proposed[key]||'',now=current[key]||'';if(after===before)continue;if(now!==before&&now!==after)throw Error('REVISION_CONFLICT');merged[key]=after;}return merged;
}

export {measureUnit,measureOptions} from './measure-unit.ts';
export const costingUnits=['公斤','台斤','台兩','克','公升','ml','瓶','罐','包','盒','袋','箱','桶','支','顆','個','隻','片','卷','份'];
export function moneyAmount(quantity:string,price:string){
 if(!quantity.trim()||!price.trim())return '';
 const n=Number(quantity)*Number(price);
 return Number.isFinite(n)&&n>=0?String(Math.round((n+Number.EPSILON)*100)/100):'';
}
/** A quotation has its own unit; transaction quantities never reinterpret that unit. */
export function recalculateSheet(values:SheetValues):SheetValues{
 if(values.purchase_specification!==undefined){const spec=usesPackageSpecification(values.price_unit||'')?parsePurchaseSpecification(values.purchase_specification):null;values={...values,content_quantity:spec?.quantity||'',content_unit:spec?.unit||''};}
 if(!('purchase_price' in values))return {...values,amount:moneyAmount(values.quantity||'',values.price||'')};
 const amount=values.purchase_price.trim()===''?null:Number(values.purchase_price);
 const price=amount===null?null:purchaseUnitPrice({amount,quantity:1,unit:values.price_unit||'',...(values.content_quantity?{content_quantity:Number(values.content_quantity),content_unit:values.content_unit}: {})},values.unit||'');
 return {...values,price:price===null?'':String(price),amount:price===null?'':moneyAmount(values.quantity||'',String(price)),price_source:price===null&&amount!==null?'待補規格／核對單位':values.price_source};
}
export function transferDirectionValues(values:SheetValues):SheetValues{
 if(values.direction==='一店→二店')return {...values,from:'BeApe',to:'Gras'};
 if(values.direction==='二店→一店')return {...values,from:'Gras',to:'BeApe'};
 return values;
}
export function changeSheetValues(values:SheetValues,key:string,value:string){
 let next=transferDirectionValues({...values,[key]:value});
 if(value!==values[key]&&['name','date','from','direction','price','purchase_price','price_unit','content_quantity','content_unit','purchase_specification'].includes(key)){next={...next,price_batch_id:'',note:(next.note||'').replace(/\n?〔進價來源：[^〕]*〕/g,'').trim(),price_source:'手動輸入'};}
 if('purchase_price' in values&&['name','date','from','direction'].includes(key)&&value!==values[key])next={...next,price:'',purchase_price:'',price_unit:'',purchase_specification:'',content_quantity:'',content_unit:'',amount:'',price_source:'待帶入確認進價'};
 if(key==='price_unit'&&!usesPackageSpecification(value))next={...next,purchase_specification:'',content_quantity:'',content_unit:''};
 if(key==='unit'&&!('purchase_price' in values))next={...next,purchase_price:values.price||'',price_unit:values.unit||''};
 if(['quantity','unit','price','purchase_price','price_unit','content_quantity','content_unit','purchase_specification','name','from','direction'].includes(key))next=recalculateSheet(next);
 return next;
}

/** Receipt prices are entered per the receipt's unit, without a separate costing basis. */
export function changeReceiptSheetValues(values:SheetValues,key:string,value:string):SheetValues{
 const next={...values,[key]:value};
 return ['quantity','price'].includes(key)&&value!==values[key]?{...next,amount:moneyAmount(next.quantity||'',next.price||'')}:next;
}

/** Page only the rendered rows; callers retain the complete collection for totals and actions. */
export function sheetPage<T>(rows:T[],requestedPage:number,pageSize:number){
 const size=Math.max(1,Math.floor(pageSize)||10),pages=Math.max(1,Math.ceil(rows.length/size));
 const page=Math.max(0,Math.min(Math.floor(requestedPage)||0,pages-1)),start=page*size;
 return {rows:rows.slice(start,start+size),page,pages,start:rows.length?start+1:0,end:Math.min(start+size,rows.length)};
}

export type ReceiptSheetSortKey='date'|'supplier'|'name';

type ReceiptSummaryGroup={
 key:string;rows:SheetRow[];quantity:number;amount:number;missingQuantity:number;missingAmount:number;
};
const receiptSummaryLabel=(value:string|undefined)=>(value||'').normalize('NFKC').trim();
function receiptSummaryNumber(value:string|undefined){
 const clean=value?.trim().replaceAll(',','');
 if(!clean)return null;
 const number=Number(clean);
 return Number.isFinite(number)?number:null;
}

/** Sum saved line subtotals, including any discount already recorded on the line. */
export function summarizeReceiptSheetRows(rows:SheetRow[],key:ReceiptSheetSortKey,direction:'asc'|'desc'){
 const entries=rows.map(row=>{
  const {supplier,name,specification,unit,handling}=row.values;
  const item=receiptSummaryLabel(name);
  const scope=JSON.stringify([receiptSummaryLabel(supplier),receiptSummaryLabel(specification),receiptSummaryLabel(unit),handling||'NORMAL']);
  const complete=!!(item&&supplier?.trim()&&unit?.trim()&&unit.trim()!=='待補單位');
  const ingredientId=(row.meta as {ingredientId?:string|null}|undefined)?.ingredientId;
  return {row,item,scope,complete,ingredientId,alias:JSON.stringify([scope,item])};
 });
 const confirmedAliases=new Map<string,Set<string>>();
 for(const {complete,alias,ingredientId} of entries){
  if(!complete||!ingredientId)continue;
  const ids=confirmedAliases.get(alias)||new Set<string>();
  ids.add(ingredientId);
  confirmedAliases.set(alias,ids);
 }

 const compare=new Intl.Collator('zh-Hant',{numeric:true,sensitivity:'base'}).compare;
 const compareValue=(left:string,right:string,order:'asc'|'desc')=>
  Number(!left)-Number(!right)||compare(left,right)*(order==='asc'?1:-1);
 const dateOf=(row:SheetRow)=>row.values.date||(row.meta as {workDate?:string}|undefined)?.workDate||'';
 entries.sort((a,b)=>compareValue(dateOf(a.row),dateOf(b.row),key==='date'?direction:'desc'));
 const groups=new Map<string,ReceiptSummaryGroup>();
 for(const {row,item,scope,complete,ingredientId,alias} of entries){
  const ids=confirmedAliases.get(alias);
  const id=ingredientId||(ids?.size===1?[...ids][0]:null);
  const groupKey=complete?JSON.stringify([scope,id?'ingredient':'name',id||item]):JSON.stringify(['row',row.id]);
  const group=groups.get(groupKey)||{key:groupKey,rows:[],quantity:0,amount:0,missingQuantity:0,missingAmount:0};
  const quantity=receiptSummaryNumber(row.values.quantity),amount=receiptSummaryNumber(row.values.amount);
  group.rows.push(row);
  group.quantity+=quantity??0;
  group.amount+=amount??0;
  group.missingQuantity+=Number(quantity===null);
  group.missingAmount+=Number(amount===null);
  groups.set(groupKey,group);
 }
 return [...groups.values()].sort((a,b)=>key==='date'
  ?compareValue(dateOf(a.rows[0]),dateOf(b.rows[0]),direction)
  :compareValue(a.rows[0].values[key]||'',b.rows[0].values[key]||'',direction));
}

/** Keep complete invoices together, using saved values so typing never moves a row. */
export function sortReceiptSheetRows(rows:SheetRow[],saved:SheetRow[],key:ReceiptSheetSortKey,direction:'asc'|'desc'){
 const groupKey=(r:SheetRow)=>(r.meta as {batch?:string}|undefined)?.batch||r.id;
 const anchors=new Map<string,SheetRow>();for(const row of saved)if(!anchors.has(groupKey(row)))anchors.set(groupKey(row),row);
 const groups=new Map<string,SheetRow[]>();for(const row of rows){const id=groupKey(row);const group=groups.get(id)||[];group.push(row);groups.set(id,group);}
 const value=([id,group]:[string,SheetRow[]])=>(anchors.get(id)||group[0]).values[key]?.trim()||'';
 return [...groups].sort((a,b)=>{
  const left=value(a),right=value(b);
  return Number(!left)-Number(!right)||left.localeCompare(right,'zh-Hant',{numeric:true,sensitivity:'base'})*(direction==='asc'?1:-1)||a[0].localeCompare(b[0]);
 }).flatMap(([,group])=>group);
}
