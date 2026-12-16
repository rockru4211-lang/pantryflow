import {measureUnit} from './measure-unit.ts';
import type {PurchasePoint} from './catalog-price-history.ts';

export const modes=['一般食材','蔬果時價','酒水'] as const;
export type PriceMode=typeof modes[number];
export type Preference={mode:PriceMode|null;revision:number};
export type Preferences={produce?:string[];counts?:Record<string,{mode:'納入盤點'|'排除盤點'|null;revision:number}>;wine?:string[];items:Record<string,Preference>;suppliers:Record<string,Preference>};
export type MarketItem={item_code?:string|null;item_name:string;display_name?:string|null;archived?:boolean;supplier_name:string;specification:string;purchase_unit:string;category?:string;purchase_history?:PurchasePoint[]};
export const normal=(v:string)=>v.normalize('NFKC').toLowerCase().replace(/\s+/gu,'');
export function modeFor(item:MarketItem,settings:Preferences){
 return settings.items[item.item_code||'']?.mode??settings.suppliers[item.supplier_name]?.mode??(settings.produce?.includes(item.supplier_name)||item.category==='蔬果類'?'蔬果時價':item.category==='酒水'||settings.wine?.includes(item.supplier_name)?'酒水':'一般食材');
}
const day=86400000;
const shift=(iso:string,n:number)=>new Date(Date.parse(iso)+n*day).toISOString().slice(0,10);
export function monday(iso:string){return shift(iso,-((new Date(iso).getUTCDay()+6)%7));}
export function average(points:PurchasePoint[]){
 let amount=0,qty=0;
 for(const p of points){
  if(!p.quantity||p.quantity<=0||!Number.isFinite(p.quantity))continue;
  amount+=p.amount!=null&&p.amount>0?p.amount:p.price*p.quantity;
  qty+=p.quantity;
 }
 return qty>0?amount/qty:null;
}
export function marketRows(items:MarketItem[],today:string,weeks:number,store:string,search:string,sort:string){
 const start=shift(monday(today),-7*(weeks-1)),month=today.slice(0,7)+'-01';
 return items.flatMap(item=>{
  if(item.archived||!item.item_code?.match(/^CP-\d+$/))return [];
  const groups=new Map<string,PurchasePoint[]>();
  for(const p of item.purchase_history||[]){
   if(!p.date||p.date>today||(p.date<start&&p.date<month)||!(p.price>0)||store&&p.store!==store)continue;
   const key=normal(p.supplier),g=groups.get(key)||[];
   g.push(p);groups.set(key,g);
  }
  return [...groups.entries()].flatMap(([vendor,points])=>{
   const supplier=normal(item.supplier_name)===vendor?item.supplier_name:points[0].supplier;
   if(!normal([item.item_code,item.item_name,item.display_name,item.specification,supplier].join(' ')).includes(normal(search)))return [];
   const history=points.filter(p=>p.date>=start).sort((a,b)=>b.date.localeCompare(a.date));
   if(!history.length)return [];
   const series=Array.from({length:weeks},(_,i)=>{
    const date=shift(start,7*i);
    return {date,value:average(history.filter(p=>monday(p.date)===date))};
   });
   const current=series[weeks-1].value,previous=series[weeks-2].value;
   const delta=current!=null&&previous!=null?current-previous:null;
   const percent=delta!=null&&previous?Math.round(delta/previous*1e8)/1e6:null;
   const prices=points.filter(p=>p.date>=month).sort((a,b)=>a.price-b.price);
   return [{id:JSON.stringify([item.item_code,vendor,item.purchase_unit,item.specification]),code:item.item_code,
    name:item.display_name||item.item_name,supplier,unit:measureUnit(item.purchase_unit),spec:item.specification,
    history,series,current,previous,delta,percent,alert:percent!=null&&percent>30,mean:average(history),
    low:prices[0],high:prices.at(-1),missing:history.some(p=>!p.quantity)}];
  });
 }).sort((a,b)=>(sort==='date'?0:a.percent==null?Number(b.percent!=null):b.percent==null?-1:(sort==='asc'?1:-1)*(a.percent-b.percent))
  ||b.history[0].date.localeCompare(a.history[0].date)||a.id.localeCompare(b.id));
}
