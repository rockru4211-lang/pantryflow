"use client";
import "./count-result-summary.css";
import {ChevronDown,ChevronRight} from "lucide-react";
import {useEffect,useState} from "react";
import {supabase} from "@/lib/supabase-browser";
import {downloadCountFile} from "@/lib/count-file";
import type {CountResult} from "@/lib/count-flow";

type Item=Pick<CountResult,"product_id"|"zone_id"|"zone"|"name"|"unit"|"supplier"> & {quantity?:number};
type DetailRow=CountResult & {edit_revision?:number};
type Draft={id:string;product:string;zone:string;revision:number;originalQuantity:number|undefined;originalUnit:string;quantity:string;unit:string};
const commonUnits=["克","公斤","毫升","公升","個","支","隻","片","顆","包","袋","盒","瓶","罐","箱","份"];
type Result={rows:DetailRow[];missing:Item[];fresh:string[];waiting:{product:string;zone:string}[];removed:string[];editable:boolean};
type Action="read"|"waiting"|"remove";
async function request(session:string,action:Action,item?:Item){
 const {data,error}=await supabase.rpc("beape_count_result" as never,{p_session:session,p_action:action,p_product:item?.product_id??null,p_zone:item?.zone_id??null} as never);
 if(error)throw error;
 return data as unknown as Result;
}
export default function CountResultSummary({sessionId,storeName,onChanged,review,showDetails=false}:{sessionId:string;storeName:string;onChanged:()=>void;review:React.ReactNode;showDetails?:boolean}){
 const [data,setData]=useState<Result>(),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false),[reload,setReload]=useState(0);
 const [open,setOpen]=useState(showDetails?"盤點明細":""),[confirm,setConfirm]=useState<Item>();
 useEffect(()=>{let live=true;request(sessionId,"read").then(result=>{if(live){setData(result);setNotice("");}}).catch(()=>{if(live)setNotice("盤點結果讀取失敗");});return()=>{live=false;};},[sessionId,reload]);
 const [drafts,setDrafts]=useState<Record<string,Draft>|null>(null);
 function beginEdit(label:string,rows:Item[]){
  setNotice("");setOpen(label);
  setDrafts(Object.fromEntries(rows.map(row=>{
   const entry=row as Partial<DetailRow>;
   return [row.zone_id+row.product_id,{id:entry.id??"",product:row.product_id,zone:row.zone_id,
    revision:entry.edit_revision??0,originalQuantity:row.quantity,originalUnit:row.unit,
    quantity:row.quantity==null?"":String(row.quantity),unit:row.unit}];
  })));
 }
 function changeDraft(id:string,patch:Partial<Pick<Draft,"quantity"|"unit">>){
  setDrafts(current=>current?{...current,[id]:{...current[id],...patch}}:null);
 }
 async function saveDetails(){
  if(!drafts||busy)return;
  const changes=[];
  for(const row of Object.values(drafts)){
   if(row.originalQuantity==null&&!row.quantity.trim()&&row.unit===row.originalUnit)continue;
   const quantity=Number(row.quantity);
   if(!row.quantity.trim()||!Number.isFinite(quantity)||quantity<0){
    setNotice("請填寫大於或等於 0 的數量。");return;
   }
   if(quantity!==row.originalQuantity||row.unit!==row.originalUnit)
    changes.push({id:row.id||null,product:row.product,zone:row.zone,revision:row.revision,quantity,unit:row.unit});
  }
  if(!changes.length){setDrafts(null);setNotice("");return;}
  setBusy(true);setNotice("");
  try{
   const {data:updated,error}=await supabase.rpc("edit_beape_count_details" as never,{p_session:sessionId,p_changes:changes} as never);
   if(error)throw error;
   setData(updated as unknown as Result);setDrafts(null);setNotice("盤點明細已儲存。");onChanged();
  }catch(error){
   setNotice(/COUNT_EDIT_CHANGED|COUNT_RESULT_LOCKED/.test(String((error as Error).message))?"盤點紀錄已變更，請取消編輯並重新讀取。":"儲存未確認，請重新讀取盤點明細。");
  }finally{setBusy(false);}
 }
 async function apply(action:Action,item:Item){
  setConfirm(undefined);setBusy(true);setNotice("");
  try{setData(await request(sessionId,action,item));onChanged();}
  catch(error){const message=String((error as Error).message);
   setNotice(/COUNT_HAS_STOCK/.test(message)?"此品項仍有庫存或後續盤點數量，請先核對。":/COUNT_STOCK|COUNT_HAS_FOLLOW_UP|COUNT_LATER|COUNT_RESULT_LOCKED/.test(message)?"這張盤點已有後續作業，請重新讀取並核對。":"未能儲存，請重新讀取後再試。");}
  finally{setBusy(false);}
 }
 const feedback=notice&&<p role="status">{notice} <button className="text-button" disabled={busy} onClick={()=>{setDrafts(null);setReload(v=>v+1);}}>重新讀取</button></p>;
 if(!data)return feedback||<p role="status">正在讀取盤點結果…</p>;
 const all=[...data.missing,...data.rows];
 const missing=new Set(data.missing.map(i=>i.product_id));
 const countedStock=data.rows.filter(item=>item.quantity>0);
 const positive=new Set(countedStock.map(item=>item.product_id));
 const zero=data.rows.filter(i=>i.quantity===0&&!positive.has(i.product_id)&&!missing.has(i.product_id));
 const fresh=new Set(data.fresh),newItems=all.filter(i=>fresh.has(i.product_id));
 const groups=[
  {label:"未盤",value:missing.size+" 項",items:data.missing},
  {label:"庫存為 0",value:new Set(zero.map(i=>i.product_id)).size+" 項",items:zero},
  {label:"新進品項",value:!fresh.size?"本次無新品":"已盤 "+[...fresh].filter(id=>!missing.has(id)).length+"／"+fresh.size+" 項",items:newItems},
  {label:"盤點明細",value:"",items:countedStock},
 ];
 return <section className="count-result-list">{groups.map(({label,value,items},index)=><div key={label}>
  <div className="result-tools"><button disabled={drafts!==null} className="result-heading" aria-expanded={open===label} onClick={()=>setOpen(open===label?"":label)}><strong>{label}</strong><span>{value}{open===label?<ChevronDown size={17} aria-hidden/>:<ChevronRight size={17} aria-hidden/>}</span></button>
   {index!==2&&data.editable&&items.length>0&&(!drafts||open===label)&&<div className="result-edit-tools print-hidden">
    {drafts?<><button type="button" disabled={busy} onClick={()=>{setDrafts(null);setNotice("");}}>取消</button><button type="button" disabled={busy} className="result-save" onClick={()=>void saveDetails()}>{busy?"儲存中":"儲存"}</button></>:<button type="button" disabled={busy} onClick={()=>beginEdit(label,items)}>編輯</button>}
   </div>}
  </div>
  {open===label&&<div>{items.length===0&&<p className="shell-note">沒有符合的品項</p>}{items.map(item=>{
   const source=[item.zone,item.supplier?.trim()||"未設定供應商"].filter(Boolean).join(" · ");
   if(label==="盤點明細"||drafts){
    const id=item.zone_id+item.product_id;
    const draft=drafts?.[id];
    return <article className="result-item result-stock-row" key={item.zone_id+item.product_id}>
     <strong>{item.name}</strong>{draft?<div className="result-edit-fields">
      <input placeholder="未盤" type="number" min="0" step="any" inputMode="decimal" aria-label={item.name+" 實盤數量"} value={draft.quantity} disabled={busy} onChange={e=>changeDraft(id,{quantity:e.target.value})}/>
      <select aria-label={item.name+" 盤點單位"} value={draft.unit} disabled={busy} onChange={e=>changeDraft(id,{unit:e.target.value})}>
       {[...new Set([draft.originalUnit,...commonUnits,...data.rows.map(row=>row.unit)])].map(unit=><option key={unit}>{unit}</option>)}
      </select></div>:<span>{item.quantity} {item.unit}</span>}
     <small>{source}{index<2&&draft&&Number(draft.quantity)>0?" · 儲存後移至盤點明細":""}</small>
    </article>;
   }
   const removed=data.removed.includes(item.product_id),waiting=!(Number(item.quantity)>0)&&data.waiting.some(w=>w.product===item.product_id&&w.zone===item.zone_id);
   return <article className="result-item" key={item.zone_id+item.product_id}><strong>{item.name}</strong><small>{source} · {item.quantity==null?"未盤":item.quantity+" "+item.unit}{removed?" · 已從本店盤點表移除":waiting?" · 待進貨":""}</small>
   {index<2&&(item.quantity==null||item.quantity===0)&&data.editable&&!removed&&<div><button className="result-remove" disabled={busy||positive.has(item.product_id)} onClick={()=>setConfirm(item)}>刪除</button> <button disabled={busy||waiting} onClick={()=>void apply("waiting",item)}>{waiting?"待進貨":"用完待進貨"}</button></div>}</article>;
  })}{index===3&&!drafts&&<div className="shell-button-stack print-hidden">{(["xlsx","csv"] as const).map(format=><button key={format} className="shell-secondary" onClick={()=>void downloadCountFile(sessionId,data.rows,false,format,data.missing).catch(()=>setNotice("匯出失敗，請重試。"))}>匯出 {format.toUpperCase()}</button>)}<button className="shell-secondary" onClick={()=>window.print()}>列印／另存 PDF</button></div>}</div>}</div>)}{feedback}{review}
  {confirm&&<div className="result-scrim"><section role="alertdialog" aria-modal="true" aria-label="刪除盤點品項" className="result-dialog"><h2>刪除盤點品項？</h2><p>從 {storeName} 的盤點表移除「{confirm.name}」？</p><small>本次盤點紀錄會保留。</small><div><button className="shell-secondary" autoFocus onClick={()=>setConfirm(undefined)}>取消</button><button className="shell-primary" onClick={()=>void apply("remove",confirm)}>刪除</button></div></section></div>}
 </section>;
}
