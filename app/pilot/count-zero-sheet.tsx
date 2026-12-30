"use client";
import {useEffect,useRef} from "react";
import "./count-zero-sheet.css";

export default function CountZeroSheet({name,unit,busy,onChoose,onDismiss}:{
  name:string;unit:string;busy:boolean;
  onChoose:(choice:"keep"|"remove")=>void;onDismiss:()=>void;
}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const sheet=ref.current!;
    sheet.showModal();
    return ()=>sheet.close();
  },[]);
  return <dialog className="count-zero-sheet" ref={ref} aria-labelledby="zero-question" aria-describedby="zero-product"
    onCancel={event=>{event.preventDefault();if(!busy)onDismiss();}}>
    <div id="zero-product">{name} ・ 0 {unit}</div>
    <h2 id="zero-question">下次盤點是否保留此品項？</h2>
    <div className="count-zero-actions">
      <button type="button" disabled={busy} onClick={()=>onChoose("remove")}>移除品項</button>
      <button type="button" autoFocus disabled={busy} onClick={()=>onChoose("keep")}>保留</button>
    </div>
  </dialog>;
}
