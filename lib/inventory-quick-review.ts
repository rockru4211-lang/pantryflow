import {currentItem,findInventoryItems,linkPrice,type InventoryLinks,type InventoryItem} from './inventory-links.ts';
import type {CountIngredientName} from './ingredient-usage-names.ts';
import type {CatalogStatus} from './inventory-import-status.ts';

export type Entry=CatalogStatus & {name:string;unit:string;zone:string;supplier:string|null;specification:string|null};
export type ReviewList={catalog:Entry[];names:CountIngredientName[]};
const key=(v?:string|null)=>(v||'').normalize('NFKC').toLowerCase().replace(/\s+/g,'');

// Derive completion from the store's full catalog and acknowledged links only.
// Monthly quantities, user searches, selection and pagination never close a store.
export function pendingProducts(list:ReviewList,data:InventoryLinks){
 const excluded=new Set(data.excluded);
 const sources=new Set(data.items.filter(currentItem).map(i=>i.source_row));
 const names=new Map(list.names.map(n=>[n.product_id,n]));
 const pending=new Map<string,Entry>();
 for(const row of list.catalog){
  const id=row.product_id,n=names.get(id);
  if(!id||row.is_removed||row.product_is_active===false||row.is_configured===false||
     excluded.has(id)||n?.excluded||sources.has(data.links[id]?.source)||
     (n?.catalog_name&&/^CP-\d+$/.test(n.code)))continue;
  const previous=pending.get(id);
  if(previous){
   if(row.zone&&!previous.zone.split('、').includes(row.zone))previous.zone=[previous.zone,row.zone].filter(Boolean).join('、');
  }else pending.set(id,{...row,zone:row.zone||''});
 }
 return Array.from(pending.values());
}
export function compatible(row:Entry,item:InventoryItem){
 return linkPrice({...item,listed_price:1},row.unit)!==null;
}
export function reviewOptions(data:InventoryLinks){
 return findInventoryItems(data,'','','','','');
}
export function suggest(row:Entry,options:ReturnType<typeof reviewOptions>,data:InventoryLinks){
 const name=key(row.name),spec=key(row.specification);
 const peers=new Set(data.peers.filter(p=>key(p.name)===name&&key(p.spec)===spec).map(p=>p.source));
 const exact:InventoryItem[]=[],peer:InventoryItem[]=[],similar:InventoryItem[]=[];
 for(const {item:i} of options){
  const match=name&&[i.item_name,i.display_name,i.pack_name].some(s=>key(s)===name);
  if(match&&key(i.specification)===spec&&key(i.supplier_name)===key(row.supplier)&&
     key(row.unit)===key(i.purchase_unit)&&compatible(row,i))exact.push(i);
  if(peers.has(i.source_row))peer.push(i);
  if(match||(name.length>=2&&[i.item_name,i.display_name,i.store_alias,i.pack_name,...(i.catalog_aliases||[]).map(a=>a.name)].some(s=>key(s).includes(name))))similar.push(i);
 }
 const choices=exact.length?exact:peer.length?peer:similar;
 const item=choices.length===1?choices[0]:undefined;
 const duplicate=choices.length>1;
 const status=duplicate?'多筆候選':!item?'尚未配對':!compatible(row,item)?'單位異常':
  exact.length&&(!peer.length||(peer.length===1&&peer[0]===item))?'完全符合':peer.length&&!exact.length?'另一店已配對':'名稱相似';
 return {row,item,status};
}
