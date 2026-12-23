import {inventoryCountUnit} from './inventory-valuation.ts';
import {moneyAmount,type SheetValues} from './operations-sheet.ts';
import {measureUnit} from './measure-unit.ts';
export type InventoryItem={
 count_rule?:{included:boolean};
 pack_code?:string;pack_count?:number;pack_unit?:string;pack_parent?:number;pack_name?:string;
 display_name?:string|null;source_row:number;item_code:string;item_name:string;supplier_name:string;specification:string;
 purchase_unit:string;listed_price:number|null;listed_purchase_date?:string|null;archived?:boolean;legacy_item_code?:string;store_alias?:string;
 catalog_aliases?:{name:string}[];cost_amount?:number|null;cost_unit?:string|null;
};
export type InventoryLinks={
 excluded?:string[];
 editable:boolean;items:InventoryItem[];links:Record<string,{source:number;revision:number}>;
 peers:{name:string;spec:string|null;source:number}[];
};
const key=(s?:string|null)=>(s||'').normalize('NFKC').toLowerCase().replace(/\s+/g,'');
export const currentItem=(i:InventoryItem)=>!i.archived&&/^CP-\d+$/.test(i.item_code);
export function newestInventoryPack(packs:InventoryItem[]){
 return packs.slice().sort((a,b)=>Number(b.listed_price!=null)-Number(a.listed_price!=null)||
   (b.listed_purchase_date||'').localeCompare(a.listed_purchase_date||'')||Number(b.source_row===b.pack_parent)-Number(a.source_row===a.pack_parent))[0];
}
export function findInventoryItems(data:InventoryLinks,query:string,name:string,spec:string,supplier:string,legacy:string){
 const peer=new Set(data.peers.filter(p=>key(p.name)===key(name)&&key(p.spec)===key(spec)).map(p=>p.source));
 const words=query.trim().toLowerCase().normalize('NFKC').split(/\s+/);
 const groups=new Map<string,InventoryItem[]>();
 for(const i of data.items.filter(i=>currentItem(i)&&i.count_rule?.included!==false)){
  if(i.pack_code)groups.set(i.pack_code,[...(groups.get(i.pack_code)||[]),i]);
 }
 return data.items.filter(i=>currentItem(i)&&i.count_rule?.included!==false).filter(i=>!i.pack_code||groups.get(i.pack_code)?.[0]===i).map(first=>{
  const packs=first.pack_code?groups.get(first.pack_code)!:[first];
  const item=newestInventoryPack(packs);
  const text=key([...packs.flatMap(p=>[p.item_code,p.display_name,p.item_name,p.store_alias]),item.pack_code,item.pack_name,item.item_code,item.item_name,item.store_alias,item.supplier_name,item.specification,...(item.catalog_aliases||[]).map(a=>a.name)].join(' '));
  const recommended=packs.some(p=>peer.has(p.source_row));
  const score=Number(recommended)*8+Number(!!legacy&&legacy===item.legacy_item_code)*4+
    Number(key(item.item_name)===key(name))*2+Number(key(item.supplier_name)===key(supplier));
  return {item,recommended,score,text};
 }).filter(x=>words.every(w=>x.text.includes(w))).sort((a,b)=>b.score-a.score);
}
export function linkPrice(i:InventoryItem,unit:string){
 if(i.listed_price==null||!Number.isFinite(i.listed_price)||i.listed_price<0||!i.purchase_unit?.trim()||!unit?.trim())return null;
 const u=measureUnit(unit),base=measureUnit(i.purchase_unit);
 if(u===base)return i.listed_price;
 if(i.pack_count&&i.pack_count>0&&u===i.pack_unit)return i.listed_price/i.pack_count;
 if(measureUnit(inventoryCountUnit(unit))===base&&!/\d/.test(unit))return i.listed_price;
 if(i.cost_amount!=null&&(!Number.isFinite(i.cost_amount)||i.cost_amount<=0))return null;
 const factors:Record<string,[string,number]>={'公斤':['g',1000],'台斤':['g',600],'克':['g',1],'公升':['ml',1000],ml:['ml',1]};
 const from=measureUnit(i.cost_amount&&i.cost_unit?i.cost_unit:base);
 const a=factors[from],b=factors[u];
 const amount=i.listed_price/(i.cost_amount&&i.cost_unit?i.cost_amount:1);
 if(from===u)return amount;
 return a&&b&&a[0]===b[0]?amount*b[1]/a[1]:null;
}

// Keep an already loaded quote only when the same catalog pack is still active.
export function mergeInventoryPrices(index:InventoryItem[],priced:InventoryItem[]=[]){
 const byId=new Map(priced.map(item=>[item.source_row,item]));
 return index.map(item=>{
  const old=byId.get(item.source_row);
  if(!old||old.archived||old.item_code!==item.item_code||old.specification!==item.specification||
    old.purchase_unit!==item.purchase_unit||old.supplier_name!==item.supplier_name)return item;
  return {...old,...item,listed_price:old.listed_price,store_alias:item.store_alias||old.store_alias};
 });
}

// Derive the fallback from the persisted link. Never modify the saved snapshot
// used for optimistic concurrency or promote a derived price to a manual one.
export function linkedCost(values:SheetValues,item:InventoryItem,locked:boolean):SheetValues{
 if(locked||!currentItem(item)||values.price?.trim()||!values.quantity?.trim()||item.listed_price==null)return values;
 const price=linkPrice(item,values.unit);
 const date=item.listed_purchase_date||'';
 const origin={price_source:['食材價格表',item.pack_code||item.item_code,date].filter(Boolean).join(' · '),price_batch_id:'',
  original_purchase:'NT$ '+item.listed_price+'／'+(item.purchase_unit||'待補單位'),catalog_date:date,catalog_basis:item.pack_code||item.item_code};
 if(price===null||!Number.isFinite(price))return {...values,...origin,price_pending:'conversion',amount:''};
 const raw=String(price);
 return {...values,...origin,price_pending:'',price:raw,purchase_price:raw,price_unit:values.unit,
  purchase_specification:'',content_quantity:'',content_unit:'',amount:moneyAmount(values.quantity,raw)};
}
