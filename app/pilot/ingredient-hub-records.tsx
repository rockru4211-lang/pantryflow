'use client';
import {useState} from 'react';
import {priceSearch,supplyScopes,type PriceSheetData,type PriceIngredient,type SupplyState,ingredientPurchaseChanges,ingredientPackageLabel} from '@/lib/ingredient-price-sheet';
type Props={data:PriceSheetData;save:(action:string,payload:Record<string,unknown>,request:string)=>Promise<void>;disabled?:boolean;members:PriceIngredient[];code:string;label:string;supplier:string;onClose:()=>void};
import RecipeModal from './recipe-modal';
const money=(n:number|null|undefined)=>n==null?'未留存':`$${n.toLocaleString('zh-TW',{maximumFractionDigits:4})}`;
export function SupplyRecords({data,save,disabled,members,code,label,supplier,onClose}:Props){
 const [scope,selectScope]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [edit,setEdit]=useState<{row:PriceIngredient;key:string;name:string;state?:SupplyState;action:string;reason:string;disposition:string;note:string;replacement:string;request:string}|null>(null);
 const relationships=supplyScopes(members,data,supplier);
 const identity=(x:typeof relationships[number])=>x.row.id+':'+x.key;
 const preferred=relationships.filter(v=>v.key!=='*'&&v.name.normalize('NFKC').trim()===supplier.normalize('NFKC').trim());
 const x=scope?relationships.find(v=>identity(v)===scope):preferred.length===1?preferred[0]:undefined;
 const events=x?data.supply_events.filter(e=>e.ingredient_id===x.row.id&&e.supplier_key===x.key):[];
 function begin(x:typeof relationships[number],action:string){setError('');setEdit({...x,action,reason:x.state?.reason||'停止供貨',disposition:x.state?.disposition||'可重新詢價',note:action==='restore'?'':x.state?.note||'',replacement:x.state?.replacement||'',request:crypto.randomUUID()});}
 async function submit(){if(!edit||busy||disabled||!data.can_price||edit.action==='restore'&&!edit.note.trim())return;setBusy(true);setError('');try{await save(edit.action,{id:edit.row.id,revision:edit.row.revision,supplier_key:edit.key,supply_revision:edit.state?.revision||0,reason:edit.reason,disposition:edit.disposition,note:edit.note,replacement:edit.replacement},edit.request);setEdit(null);onClose();}catch(e){setError(e instanceof Error?e.message:'儲存失敗，請重試。');}finally{setBusy(false);}}
 return <RecipeModal title="供應狀態與替代品" className="ingredient-compact-modal" busy={busy} onClose={onClose}>
 <div className="purchase-baseline-editor">
 <strong>{code} · {label}</strong>
 {!relationships.length?<p role="status">本店尚無可唯一對應的供貨資料，已保留原紀錄。</p>:<>
 <label>異動範圍<select aria-label="異動範圍" disabled={!!edit||busy} value={x?identity(x):''} onChange={e=>selectScope(e.target.value)}>
 {!x&&<option value="">請選擇供應商或本店整項食材</option>}
 {relationships.map(v=><option key={identity(v)} value={identity(v)}>{v.name}{v.state?.stopped?'（已停用）':''}</option>)}</select></label>
 {x&&!edit&&<>
 {x.key!=='*'&&relationships.some(s=>s.key==='*'&&s.state?.stopped)&&<p role="status">本店整項已停用，請切換至「本店整項食材」查看。</p>}
 <strong>{x.state?.stopped?(x.key==='*'?'本店已停用':'已停供'):'使用中'}</strong>
 {x.state&&<><p>{[x.state.reason,x.state.disposition,x.state.note].filter(Boolean).join(' · ')}</p>
 {x.state.replacement&&<p>替代品／供應商　{x.state.replacement}</p>}</>}
 {data.can_price&&<div className="supply-actions"><button disabled={disabled||busy} onClick={()=>begin(x,x.state?.stopped?'restore':'stop')}>{x.state?.stopped?'恢復':x.key==='*'?'停用本店整項':'停供'}</button>
 {x.state&&<button disabled={disabled||busy} onClick={()=>begin(x,'supply_note')}>編輯備註與替代品</button>}</div>}
 <details><summary>異動紀錄（{events.length}）</summary>
 {events.map(e=><p key={e.id}>{new Date(e.created_at).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})} · {e.action==='stop'?'停用':e.action==='restore'?'恢復':'補充'} · {e.reason} · {e.note}{e.replacement&&` · 替代品 ${e.replacement}`} · {e.actor_name||'使用者'}</p>)}</details>
 </>}
 </>}
 {edit&&<><strong>{edit.action==='stop'?(edit.key==='*'?'本店所有供應商都將停用':'登記停供'):edit.action==='restore'?'恢復供應':'編輯備註與替代品'} · {edit.name}</strong>
 {edit.action==='stop'&&<><label>原因<select value={edit.reason} onChange={e=>setEdit({...edit,reason:e.target.value,request:crypto.randomUUID()})}>{['停止供貨','價格偏高','品質不佳','規格不符','交貨不穩','菜單停用','其他'].map(r=><option key={r}>{r}</option>)}</select></label><label>後續採購<select value={edit.disposition} onChange={e=>setEdit({...edit,disposition:e.target.value,request:crypto.randomUUID()})}>{['可重新詢價','不建議再採購','暫停使用'].map(r=><option key={r}>{r}</option>)}</select></label></>}<label>{edit.action==='restore'?'恢復原因（必填）':'備註（可後補）'}<textarea maxLength={3000} value={edit.note} onChange={e=>setEdit({...edit,note:e.target.value,request:crypto.randomUUID()})}/></label><label>替代品／供應商（可後補）<input maxLength={1000} placeholder="例如：同規格橄欖油／新供應商／詢價資訊" value={edit.replacement} onChange={e=>setEdit({...edit,replacement:e.target.value,request:crypto.randomUUID()})}/></label>{error&&<p role="alert">{error}</p>}<button disabled={busy} onClick={()=>{setEdit(null);setError('');}}>取消</button><button disabled={disabled||busy||(edit.action==='restore'&&!edit.note.trim())} onClick={()=>void submit()}>{busy?'儲存中…':'儲存紀錄'}</button></>}
 </div></RecipeModal>;
}
export function PriceChanges({data,codes}:{data:PriceSheetData;codes?:Map<string,string>}){
 const [search,setSearch]=useState(''),[direction,setDirection]=useState('all');
 const query=search.trim().normalize('NFKC').toLowerCase();
 const rows=ingredientPurchaseChanges(data).filter(({row,latest,previous})=>
  (codes?.get(row.id)?.toLowerCase().includes(query)||priceSearch(row,query)||latest.supplier.normalize('NFKC').toLowerCase().includes(query))
  &&(direction==='all'||(direction==='up')===(latest.purchase.amount>previous.purchase.amount)));
 return <section className="ingredient-records"><h2>價格漲跌</h2>
  <p>比較同供應商、同品號和規格的最近兩次進貨原價。</p>
  <div className="code-toolbar">
   <input aria-label="搜尋價格漲跌" placeholder="搜尋食材、編碼或供應商" value={search} onChange={e=>setSearch(e.target.value)}/>
   <select aria-label="漲跌方向" value={direction} onChange={e=>setDirection(e.target.value)}>
    <option value="all">全部異動</option><option value="up">漲價</option><option value="down">降價</option>
   </select>
  </div>
  <div className="code-table-wrap"><table>
   <thead><tr><th>食材</th><th>供應商</th><th>前次進價</th><th>最新進價</th><th>漲跌幅</th></tr></thead>
   <tbody>{rows.map(({key,row,latest,previous,percent})=><tr key={key}>
    <td>{row.name}<small>{codes?.get(row.id)||'待對應'}</small></td><td>{latest.supplier}</td>
    <td>{money(previous.purchase.amount)}／{previous.purchase.unit}<small>{previous.date}</small></td>
    <td>{money(latest.purchase.amount)}／{latest.purchase.unit}<small>{latest.date} · {latest.specification||ingredientPackageLabel(latest.purchase)}</small></td>
    <td>{percent===null?'前次進價為零':`${percent>0?'+':''}${percent.toFixed(1)}%`}</td>
   </tr>)}</tbody>
  </table></div>{!rows.length&&<p>尚無符合條件的進貨價異動。</p>}
 </section>;
}
