import {measureUnit} from './measure-unit.ts';

export type PriceReview={reason:string;note:string;revision:number};
export type PurchasePoint={quantity?:number;amount?:number;token?:string;batch?:string;base?:number;reviews?:Record<string,PriceReview>;date:string;price:number;store:string;supplier:string;live:boolean};
type Item={pack_code?:string;pack_unit?:string;pack_name?:string;pack_count?:number;item_code?:string|null;item_name:string;display_name?:string|null;purchase_unit:string;specification:string;supplier_name:string;archived?:boolean;purchase_history?:PurchasePoint[]};
export type Period='month'|'3'|'6'|'custom';
export function priceRange(today:string,period:Exclude<Period,'custom'>){
 const [year,month,day]=today.split('-').map(Number);
 if(period==='month')return today.slice(0,8)+'01';
 const m=month-1-Number(period);
 return new Date(Date.UTC(year,m,Math.min(day,new Date(Date.UTC(year,m+1,0)).getUTCDate()))).toISOString().slice(0,10);
}
const key=(v:string)=>v.normalize('NFKC').toLowerCase().replace(/\s+/gu,'');
function compare(price:number,start:number){
 const delta=Math.round((price-start)*10000)/10000;
 return {delta,percent:delta/start*100,alert:Math.round(delta*10000)*10>Math.round(start*10000)};
}
function comparablePacks(items:Item[]){
 const groups=new Map<string,Item>();
 const result:Item[]=[];
 for(const item of items){
  const count=item.pack_count;
  if(!item.pack_code||!count||!item.pack_unit||item.archived){result.push(item);continue;}
  const id=JSON.stringify([item.pack_code,key(item.supplier_name),item.pack_unit]);
  let group=groups.get(id);
  if(!group){
   group={...item,item_code:item.pack_code,display_name:item.pack_name||item.item_name,purchase_unit:item.pack_unit,purchase_history:[]};
   groups.set(id,group);result.push(group);
  }
  group.item_name+=' '+item.item_code+' '+item.item_name;
  const each=(v:number)=>Number((v/count).toFixed(2));
  for(const p of item.purchase_history||[])group.purchase_history!.push({...p,price:each(p.price),base:p.base==null?undefined:each(p.base)});
 }
 return result;
}
export function catalogChanges(items:Item[],from:string,to:string,store:string,search:string,direction:string,sort:string,wine=false){
 if(!from||!to||from>to)return [];
 return comparablePacks(items).flatMap(item=>{
  if(item.archived||!item.item_code?.match(/^CP-\d+$/))return [];
  const groups=new Map<string,PurchasePoint[]>();
  for(const p of item.purchase_history||[]){
   if(!p.date||p.date>to||!(p.price>0)||!Number.isFinite(p.price)||store&&p.store!==store)continue;
   const vendor=key(p.supplier);
   const group=groups.get(vendor)||[];
   group.push(p);groups.set(vendor,group);
  }
  return [...groups.entries()].flatMap(([vendor,group])=>{
   const supplier=key(item.supplier_name)===vendor?item.supplier_name:group[0].supplier;
   if(!key([item.item_code,item.item_name,item.display_name,item.specification,supplier].join(' ')).includes(key(search)))return [];
   // The last price before the range represents opening cost, not a purchase in the range.
   group.sort((a,b)=>b.date.localeCompare(a.date));
   const points=group.filter(p=>p.date>=from);
   if(!points.length)return [];
   const anchor=group.find(p=>p.date<from);
   if(anchor)points.push(anchor);
   const latest=points[0],opening=points[points.length-1];
   const basis=(p:PurchasePoint)=>wine?p.base:p.price;
   const start=basis(opening),end=basis(latest);
   const changed=points.some(p=>p.price!==opening.price);
   const baseChanged=wine&&new Set(points.map(basis).filter(n=>n!=null)).size>1;
   if(!changed&&!baseChanged)return [];
   const missing=!start||!end;
   const result=missing?{delta:0,percent:0,alert:false}:compare(end,start);
   if(wine)result.alert=baseChanged;
   if(direction==='up'&&result.delta<=0||direction==='down'&&result.delta>=0||direction==='alert'&&!result.alert)return [];
   const history=points.map((p,i)=>({...p,opening:p===anchor,change:points[i+1]?compare(p.price,points[i+1].price):null}));
   return [{id:JSON.stringify([item.item_code,vendor,item.purchase_unit,item.specification]),name:item.display_name||item.item_name,code:item.item_code,
    unit:measureUnit(item.purchase_unit),spec:item.specification,supplier,latest,opening,history,missing,...result}];
  });
 }).sort((a,b)=>(sort==='date'?0:sort==='asc'?a.percent-b.percent:b.percent-a.percent)||b.latest.date.localeCompare(a.latest.date)||a.id.localeCompare(b.id));
}

export function reviewFor(opening:PurchasePoint,latest:PurchasePoint){
 const review=opening.token?latest.reviews?.[opening.token]:undefined;
 return {review,quiet:review?.reason==='前次優惠'&&latest.price>opening.price};
}
export function discountHint(a:PurchasePoint,b:PurchasePoint){
 if(a.base==null||b.base==null)return '部分原價未記錄，請核對原單。';
 if(a.base===b.base&&a.price<a.base&&b.price===b.base)return '兩筆原價相同，期初有折扣，本次按原價進貨。';
 if(a.base===b.base&&a.price!==b.price)return '兩筆原價相同，實際進價差異來自折扣。';
 return '';
}
