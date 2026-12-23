'use client';
import CatalogCountSettings,{type CountRule} from './catalog-count-settings';
import PackDialog from './pack-dialog';
import {catalogOriginalPrice} from '@/lib/catalog-original-price';
import {measureUnit} from '@/lib/measure-unit';

import {CatalogDialog,type Selection} from './catalog-actions';
import {Fragment,useState} from 'react';
import './purchase-baseline-table.css';
import RecipeRowMenu from './recipe-row-menu';
import RecipeModal from './recipe-modal';

export type PurchaseBaselineRow={
 pricePending?:boolean;
 count_rule?:CountRule;
 pack_code?:string;pack_count?:number;pack_unit?:string;pack_parent?:number;pack_name?:string;
 purchase_history?:import('@/lib/catalog-price-history').PurchasePoint[];
 cost_amount?:number|null;cost_unit?:string|null;unit_cost?:number|null;
 store_alias?:string;glass_ml?:number|null;gift_ml?:number|null;
 catalog_aliases?:{name:string;display?:string;code?:string;legacy?:string;supplier?:string}[];
 source_row:number;
 item_code?:string|null;
 legacy_item_code?:string|null;
 display_name?:string|null;
 can_manage?:boolean;
 archived?:boolean;
 substitute_row?:number|null;
 revision?:number;
 supplier_name:string;
 item_name:string;
 category:'食材'|'耗材'|'酒水';
 specification:string;
 purchase_unit:string;
 listed_price:number|null;
 listed_purchase_date:string|null;
};

const money=new Intl.NumberFormat('zh-TW',{style:'currency',currency:'TWD',minimumFractionDigits:0,maximumFractionDigits:4});

export type BaselineAction='edit'|'substitute'|'archive'|'restore';
type SaveItem=(row:PurchaseBaselineRow,action:BaselineAction,values?:Record<string,string|number|null>)=>Promise<void>;
const itemName=(row:PurchaseBaselineRow)=>row.display_name||row.item_name;
const categories=['食材','耗材','酒水'] as const;
const emptyNewItem={item_name:'',category:'食材' as PurchaseBaselineRow['category'],supplier_name:'',specification:'',purchase_unit:''};
export type NewPurchaseCatalogItem=typeof emptyNewItem;

export default function PurchaseBaselineTable({rows,onSupply,stopped,storeId,onCatalog,archived=false,save,saveUnits,create,storeName }:{onSupply?:(key:number)=>void;stopped?:Map<number,string>;storeId?:string;onCatalog?:(rows:PurchaseBaselineRow[])=>void;create?:(item:NewPurchaseCatalogItem,requestId:string)=>Promise<void>;storeName?:string;saveUnits?:(changes:unknown[])=>Promise<void>;rows:PurchaseBaselineRow[];archived?:boolean;save:SaveItem}){
 const [countFilter,filterCount]=useState('');
 const [settingCount,setCount]=useState(false);
 const [packing,setPacking]=useState<PurchaseBaselineRow>();
 const [supplier,setSupplier]=useState('');
 const [newItem,setNewItem]=useState<NewPurchaseCatalogItem|null>(null);
 const [createRequest,setCreateRequest]=useState('');
 const [createError,setCreateError]=useState('');
 function updateNewItem(item:NewPurchaseCatalogItem){
  setNewItem(item);setCreateRequest(crypto.randomUUID());setCreateError('');
 }
 async function submitNewItem(){
  if(!create||!newItem||busy)return;
  setBusy(true);setCreateError('');
  try{
   await create(newItem,createRequest);
   setNewItem(null);setSearch(newItem.item_name.trim());setSupplier('');setCategory('');filterPending(false);toggle({});
   setNotice('已新增品項並產生品號。');
  }catch(error){setCreateError(error instanceof Error?error.message:'新增未確認，請重試。');}
  finally{setBusy(false);}
 }
 const [editor,setEditor]=useState<{row:PurchaseBaselineRow;action:BaselineAction}|null>(null);
 const [draft,setDraft]=useState({store_alias:'',wine:'no',display_name:'',category:'食材',specification:'',purchase_unit:''});
 const [replacement,setReplacement]=useState('');
 const [replacementQuery,setReplacementQuery]=useState('');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [onlyStopped,filterStopped]=useState(false);
 const [pending,filterPending]=useState(false);
 const [unitEdit,editUnits]=useState(false);
 const [changes,change]=useState<Record<number,{id:number;revision:number;amount:string;unit:string}>>({});
 const [message,report]=useState('');
 async function submitUnits(){
  const list=Object.values(changes);
  if(!saveUnits||!list.length)return;
  if(list.some(x=>!(Number(x.amount)>0)||!x.unit.trim())){report('請填入正數及最小單位');return;}
  setBusy(true);
  try{await saveUnits(list);change({});editUnits(false);report('已儲存 '+list.length+' 筆換算');}
  catch{report('未確認儲存，請重新整理後核對品項與權限。');}finally{setBusy(false);}
 }
 const [fold,toggle]=useState<Record<string,boolean>>({});
 const [selection,setSelection]=useState<Selection>();
 const visible=rows.filter(row=>!!row.archived===archived);
 const manageable=visible.some(row=>row.can_manage);
 const columnCount=(archived?4:6)+(manageable?1:0);
 function open(row:PurchaseBaselineRow,action:BaselineAction){
  setDraft({store_alias:row.store_alias||'',wine:row.glass_ml?'yes':'no',display_name:itemName(row),category:row.category,specification:row.specification,purchase_unit:row.purchase_unit});
  setReplacement(row.substitute_row?.toString()||'');setReplacementQuery('');
  setError('');setNotice('');setEditor({row,action});
 }
 async function submit(){
  if(!editor||busy)return;
  setBusy(true);setError('');
  const {row,action}=editor;
  try{
   await save(row,action,action==='edit'?{...draft,shared_title:1}:action==='substitute'?{substitute_row:replacement?Number(replacement):null}:undefined);
   setNotice(action==='archive'?'已移至歷史。':action==='restore'?'已恢復使用。':'已儲存。');setEditor(null);
  }catch(e){setError(e instanceof Error?e.message:'儲存失敗，請重試。');}
  finally{setBusy(false);}
 }
 const [category,setCategory]=useState('');
 const [search,setSearch]=useState('');
 const normalize=(text:string)=>text.normalize('NFKC').replace(/\s+/gu,'').toLowerCase();
 const query=normalize(search);
 const newName=normalize(newItem?.item_name||'');
 const similarItems=newName?rows.filter(row=>normalize(row.item_name)===newName||normalize(itemName(row))===newName):[];
 const suppliers=[...new Set(visible.map(row=>row.supplier_name))];
 const groups=new Map<string,PurchaseBaselineRow[]>();
 for(const row of visible){
  if(countFilter&&row.count_rule?.included!==(countFilter==='yes'))continue;
  if((onlyStopped&&!stopped?.has(row.source_row))||(pending&&row.cost_amount)||(supplier&&row.supplier_name!==supplier)||(category&&row.category!==category)||
   (query&&!normalize([itemName(row),stopped?.get(row.source_row),row.store_alias,row.item_name,row.specification,row.item_code,row.pack_code,row.pack_name,...(row.catalog_aliases||[]).flatMap(a=>[a.name,a.display,a.code])].join(' ')).includes(query)))continue;
  const group=groups.get(row.supplier_name)||[];
  group.push(row);
  groups.set(row.supplier_name,group);
 }
 const [exporting,setExporting]=useState(false);
 const exportRows=Array.from(groups.values()).flat();
 async function exportDetails(){
  if(exporting||!exportRows.length||Object.keys(changes).length)return;
  setExporting(true);
  try{
   const x=await import('xlsx');
   const status=archived?'歷史':'使用中';
   const records=exportRows.map(r=>{
    const cost=r.listed_price!=null&&r.cost_amount&&r.cost_amount>0?r.listed_price/r.cost_amount:null;
    return {
     物料編號:r.pack_code||r.item_code||'',供應商:r.supplier_name,貨單品名:r.item_name,顯示品名:itemName(r),
     [storeName?storeName+' 門市別名':'門市別名']:r.store_alias||'',分類:r.category,規格:r.specification,
     進貨單位:measureUnit(r.purchase_unit),原單價:catalogOriginalPrice(r),最新進價:r.listed_price,進貨日期:r.listed_purchase_date||'',
     每進貨單位換算量:r.cost_amount??null,最小單位:r.cost_unit||'',最小單價:cost,
     換算狀態:!r.purchase_unit?'待補進貨單位':!r.cost_amount?'待換算':cost===null?'待補進價':'已換算',
     '單杯量（ml）':r.glass_ml??null,單杯成本:cost!=null&&r.glass_ml?cost*r.glass_ml:null,
     '贈飲量（ml）':r.gift_ml??null,贈飲成本:cost!=null&&r.gift_ml?cost*r.gift_ml:null,
     狀態:status,供應異動:stopped?.get(r.source_row)||'',替代品編號:rows.find(v=>v.source_row===r.substitute_row)?.item_code||''
    };
   });
   const sheet=x.utils.json_to_sheet(records);
   sheet['!cols']=[15,24,48,42,26,12,25,12,15,16,22,13,18,19,17,16,17,16,12,16,18].map(wch=>({wch}));
   sheet['!autofilter']={ref:sheet['!ref']!};
   const book=x.utils.book_new();
   x.utils.book_append_sheet(book,sheet,'食材價格明細');
   const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date());
   x.writeFile(book,[storeName,'食材價格表',status,date].filter(Boolean).join('_')+'.xlsx',{compression:true});
   report('已產生 '+records.length+' 筆 Excel 明細');
  }catch{report('匯出失敗，請重新嘗試。');}finally{setExporting(false);}
 }
 const replacementOptions=editor?rows.filter(row=>!row.archived&&row.source_row!==editor.row.source_row&&
  (String(row.source_row)===replacement||normalize([itemName(row),row.supplier_name,row.item_code,...(row.catalog_aliases||[]).flatMap(a=>[a.name,a.display,a.code])].join(' ')).includes(normalize(replacementQuery)))):[];
 return <section className="ingredient-price-sheet purchase-baseline" aria-label={archived?"移至歷史的共用品項":"使用中共用品項"}>
  <div className="purchase-baseline-filters">
   <input type="search" aria-label="搜尋共用品名、品號或規格" placeholder="搜尋品名、品號或規格" value={search} onChange={event=>setSearch(event.target.value)}/>
   <select aria-label="供應商" value={supplier} onChange={event=>setSupplier(event.target.value)}>
    <option value="">全部供應商</option>{suppliers.map(name=><option key={name}>{name}</option>)}
   </select>
   <select aria-label="品項分類" value={category} onChange={event=>setCategory(event.target.value)}>
    <option value="">全部分類</option>{categories.map(name=><option key={name}>{name}</option>)}
   </select>
   {!archived&&visible.some(r=>r.count_rule)&&<>
    <select aria-label="盤點篩選" value={countFilter} onChange={e=>filterCount(e.target.value)}>
     <option value="">全部盤點狀態</option><option value="yes">列入盤點</option><option value="no">不列入盤點</option>
    </select>
    {manageable&&storeId&&onCatalog&&<button type="button" disabled={unitEdit||!exportRows.some(r=>r.count_rule&&r.can_manage)} onClick={()=>setCount(true)}>盤點設定</button>}
   </>}
   {(onlyStopped||visible.some(r=>stopped?.has(r.source_row)))&&<button type="button" className="pending-filter" aria-pressed={onlyStopped} onClick={()=>filterStopped(!onlyStopped)}>已停供 {visible.filter(r=>stopped?.has(r.source_row)).length}</button>}
   {!archived&&<button className="pending-filter" aria-pressed={pending} onClick={()=>filterPending(!pending)}>待換算 {visible.filter(r=>!r.cost_amount).length}</button>}
   {!archived&&<button type="button" className="catalog-export" title="依目前篩選匯出 Excel，包含已收合的供應商" disabled={exporting||!exportRows.length||!!Object.keys(changes).length} onClick={()=>void exportDetails()}>{exporting?'匯出中…':'匯出明細（'+exportRows.length+'）'}</button>}
   {Object.keys(changes).length>0&&<small>請先儲存或取消換算編輯再匯出</small>}
   {manageable&&saveUnits&&(unitEdit?<><button disabled={busy||!Object.keys(changes).length} onClick={()=>void submitUnits()}>儲存換算（{Object.keys(changes).length}）</button><button disabled={busy} onClick={()=>{change({});editUnits(false);report('')}}>取消</button></>:<button onClick={()=>{editUnits(true);report('')}}>批次編輯</button>)}
   {create&&!archived&&<button type="button" disabled={busy||unitEdit} onClick={()=>{setNotice('');updateNewItem({...emptyNewItem,supplier_name:supplier,category:categories.find(value=>value===category)||'食材'});}}>＋ 新增品項</button>}
   <span role="status">{message}</span>
  </div>
  <div className="price-sheet-scroll"><table className="purchase-baseline-grid">
   <colgroup>{["code","name","price",...(archived?["minimum"]:["conversion","minimum","date"]),...(manageable?["actions"]:[])].map(column=><col key={column} className={column}/>)}</colgroup>
   <thead><tr>{['品號','貨單品名',...(archived?['最後原單價','最小單價']:['最新原單價','單位換算','最小單價','進貨日期']),...(manageable?['操作']:[])].map(label=><th key={label}>{label}</th>)}</tr></thead>
   <tbody>{[...groups].map(([name,items])=><Fragment key={name}>
    <tr><th scope="rowgroup" colSpan={columnCount}><button aria-expanded={!fold[name]} onClick={()=>toggle(old=>({...old,[name]:!old[name]}))}>{fold[name]?"›":"⌄"}　{name}</button></th></tr>
    {!fold[name]&&items.map(row=>{
     const d=changes[row.source_row]??{id:row.source_row,revision:row.revision??0,amount:String(row.cost_amount??''),unit:row.cost_unit??''};
     const patch=(v:Partial<typeof d>)=>change(old=>({...old,[row.source_row]:{...d,...v}}));
     const originalPrice=catalogOriginalPrice(row);
     const cost=row.listed_price!=null&&Number(d.amount)>0&&d.unit.trim()?row.listed_price/Number(d.amount):null;
     const substitute=rows.find(candidate=>candidate.source_row===row.substitute_row);
     return <tr key={row.source_row} className="ingredient-baseline-row">
     <td className="purchase-baseline-code">{onSupply&&!row.can_manage?<button type="button" className="text-button" onClick={()=>onSupply(row.source_row)}>{row.pack_code||row.item_code}</button>:row.pack_code||row.item_code||<small>待對應</small>}</td><td><b>{itemName(row)}</b>{row.pack_count&&<small className="purchase-baseline-detail">每包裝 {row.pack_count} {row.pack_unit}{row.listed_price!=null?' · 每'+row.pack_unit+' NT$ '+(row.listed_price/row.pack_count).toFixed(2):''}{row.pack_code!==row.item_code?' · 原 '+row.item_code:''}</small>}{row.category==='酒水'&&row.store_alias&&row.store_alias!==row.item_name&&<small className="purchase-baseline-detail">門市別名 · {row.store_alias}</small>}<small className="purchase-baseline-detail">{[row.category,row.specification].filter(Boolean).join(' · ')}</small>
      {row.count_rule&&!row.count_rule.included&&<small className="purchase-baseline-detail">不列入盤點{row.count_rule.local_value!=null?' · '+storeName:''}</small>}
      {row.display_name&&row.display_name!==row.item_name&&<small className="purchase-baseline-detail">原貨單品名 {row.item_name}</small>}
      {stopped?.has(row.source_row)&&<small className="purchase-baseline-detail text-red-700">{stopped.get(row.source_row)}</small>}
      {substitute&&<small className="purchase-baseline-detail">替代品 {itemName(substitute)} · {substitute.supplier_name}{substitute.archived?'（已移至歷史）':''}</small>}
     </td>
     <td className="purchase-baseline-price">{originalPrice===null?'待補':money.format(originalPrice)}<small>／{measureUnit(row.purchase_unit)||'待補'}</small>{row.listed_price!=null&&originalPrice!==row.listed_price&&<small>折後 {money.format(row.listed_price)}</small>}</td>
   {!archived&&<td>{unitEdit&&!row.glass_ml&&row.can_manage&&row.purchase_unit?<div style={{display:'flex',alignItems:'center',gap:4}}>1{measureUnit(row.purchase_unit)}＝<input disabled={busy} aria-label={itemName(row)+'換算量'} style={{width:82}} type="number" step="any" value={d.amount} onChange={e=>patch({amount:e.target.value})}/><input disabled={busy} aria-label={itemName(row)+'最小單位'} style={{width:58}} maxLength={12} placeholder="g" value={d.unit} onChange={e=>patch({unit:e.target.value})}/></div>:row.cost_amount?'1 '+row.purchase_unit+'＝'+row.cost_amount+' '+row.cost_unit:<strong className="unit-needed">{row.purchase_unit?'待換算':'先補進貨單位'}</strong>}{row.glass_ml&&<small className="purchase-baseline-detail">單杯 {row.glass_ml} ml · 贈飲 {row.gift_ml} ml</small>}</td>}
     <td>{cost===null?'—':'$'+cost.toLocaleString('zh-TW',{maximumFractionDigits:archived?4:8})+'/'+d.unit}
      {archived&&row.cost_amount&&<small className="purchase-baseline-detail">1 {measureUnit(row.purchase_unit)}＝{row.cost_amount} {row.cost_unit}</small>}
      {!archived&&row.glass_ml&&row.gift_ml&&cost!==null&&<small className="purchase-baseline-detail">單杯 {money.format(cost*row.glass_ml)}<br/>贈飲 {money.format(cost*row.gift_ml)}</small>}</td>
     {!archived&&<td>{row.listed_purchase_date||'—'}</td>}
     {manageable&&<td>{row.can_manage&&<RecipeRowMenu label={`${itemName(row)} 的操作`}>
      {onSupply&&<button type="button" disabled={unitEdit} onClick={()=>onSupply(row.source_row)}>{archived?'查看供應異動':stopped?.has(row.source_row)?'恢復供應／備註':'停供／供應狀態'}</button>}
      {archived?<button type="button" onClick={()=>open(row,'restore')}>恢復使用</button>:<>
       <button type="button" onClick={()=>open(row,'edit')}>編輯品項</button>
       {storeId&&onCatalog&&row.pack_parent!==row.source_row&&<button type="button" disabled={unitEdit} onClick={()=>setPacking(row)}>{row.pack_parent?'解除包裝合併':'合併包裝'}</button>}
       {storeId&&onCatalog&&!row.pack_code&&<button type="button" disabled={unitEdit} onClick={()=>setSelection({row,action:'merge'})}>合併品項</button>}
       <button type="button" onClick={()=>open(row,'substitute')}>設定替代品</button>
       <button disabled={!!row.pack_code} type="button" className="text-red-700" onClick={()=>open(row,'archive')}>移至歷史</button>
       {storeId&&onCatalog&&<button type="button" className="text-red-700" disabled={unitEdit||!!row.pack_code} onClick={()=>setSelection({row,action:'delete'})}>刪除品項</button>}
      </>}
     </RecipeRowMenu>}</td>}
    </tr>;})}
   </Fragment>)}{!groups.size&&<tr><td colSpan={columnCount}>沒有符合的品項。</td></tr>}</tbody>
  </table></div>
  {notice&&<p role="status">{notice}</p>}
  {newItem&&<RecipeModal title="新增品項" className="ingredient-compact-modal" busy={busy} onClose={()=>setNewItem(null)}>
   <form className="purchase-baseline-editor" onSubmit={event=>{event.preventDefault();void submitNewItem();}}>
    <label>貨單品名<input required maxLength={200} data-initial-focus disabled={busy} value={newItem.item_name} onChange={event=>updateNewItem({...newItem,item_name:event.target.value})}/></label>
    <label>分類<select disabled={busy} value={newItem.category} onChange={event=>updateNewItem({...newItem,category:event.target.value as NewPurchaseCatalogItem['category']})}>{categories.map(value=><option key={value}>{value}</option>)}</select></label>
    <label>供應商（選填）<input maxLength={200} list="new-price-suppliers" disabled={busy} value={newItem.supplier_name} onChange={event=>updateNewItem({...newItem,supplier_name:event.target.value})}/></label>
    <datalist id="new-price-suppliers">{suppliers.map(name=><option key={name} value={name}/>)}</datalist>
    <label>規格（選填）<input maxLength={500} disabled={busy} value={newItem.specification} onChange={event=>updateNewItem({...newItem,specification:event.target.value})}/></label>
    <label>進貨單位（選填）<input maxLength={80} disabled={busy} value={newItem.purchase_unit} onChange={event=>updateNewItem({...newItem,purchase_unit:event.target.value})}/></label>
    {similarItems.length>0&&<div role="status"><strong>已有同名品項，請核對規格</strong><ul>{similarItems.map(row=><li key={row.source_row}>{[row.item_code,row.item_name,row.specification,measureUnit(row.purchase_unit),row.archived?'歷史紀錄':'使用中'].filter(Boolean).join(' · ')}</li>)}</ul></div>}
    <small>品號由系統產生，兩店共用。未有進貨價時顯示待補。</small>
    {createError&&<p role="alert">{createError}</p>}
    <footer className="ingredient-compact-footer"><button type="button" disabled={busy} onClick={()=>setNewItem(null)}>取消</button><button type="submit" className="price-add" disabled={busy||!newItem.item_name.trim()}>{busy?'儲存中…':'新增品項'}</button></footer>
   </form>
  </RecipeModal>}
  {editor&&<RecipeModal title={{edit:'編輯品項',substitute:'設定替代品',archive:'移至歷史',restore:'恢復使用'}[editor.action]} className="ingredient-compact-modal" busy={busy} onClose={()=>setEditor(null)}>
   <form className="purchase-baseline-editor" onSubmit={event=>{event.preventDefault();void submit();}}>
    <strong>{itemName(editor.row)} · {editor.row.supplier_name}</strong>
    {editor.action==='edit'&&<>
     <label>正式品名（兩店共用）<input required maxLength={300} data-initial-focus value={draft.display_name} onChange={event=>setDraft({...draft,display_name:event.target.value})}/></label>
     <small>舊名仍可搜尋，歷史貨單保留原文。</small>
     {draft.category==='酒水'&&<>

      <label>本店別名<input maxLength={120} placeholder="選填，可用別名搜尋" value={draft.store_alias} onChange={e=>setDraft({...draft,store_alias:e.target.value})}/></label>
      <label>出杯方式<select value={draft.purchase_unit==='瓶'?draft.wine:'no'} disabled={draft.purchase_unit!=='瓶'} onChange={e=>setDraft({...draft,wine:e.target.value})}><option value="no">一般酒水</option><option value="yes">紅白酒 · 每瓶 720 ml／單杯 120 ml／贈飲 100 ml</option></select></label>
      {draft.purchase_unit!=='瓶'&&<small>以瓶進貨時可設定紅白酒出杯方式。</small>}
     </>}
     <label>分類<select value={draft.category} onChange={event=>setDraft({...draft,category:event.target.value})}>{categories.map(category=><option key={category}>{category}</option>)}</select></label>
     <label>規格<input maxLength={500} value={draft.specification} onChange={event=>setDraft({...draft,specification:event.target.value})}/></label>
     <label>進貨單位<input maxLength={80} value={draft.purchase_unit} onChange={event=>setDraft({...draft,purchase_unit:event.target.value})}/></label>
    </>}
    {editor.action==='substitute'&&<>
     <label>搜尋替代品<input type="search" data-initial-focus value={replacementQuery} onChange={event=>setReplacementQuery(event.target.value)}/></label>
     <label>替代品<select value={replacement} onChange={event=>setReplacement(event.target.value)}>
      <option value="">無替代品</option>{replacementOptions.map(row=><option key={row.source_row} value={row.source_row}>{[itemName(row),row.supplier_name,row.specification,measureUnit(row.purchase_unit),row.item_code].filter(Boolean).join(' · ')}</option>)}
     </select></label>
    </>}
    {editor.action==='archive'&&<p>此品項會從兩店共用的「使用中」移至「歷史紀錄」，可隨時恢復。</p>}
    {error&&<p role="alert">{error}</p>}
    <footer className="ingredient-compact-footer"><button type="button" disabled={busy} onClick={()=>setEditor(null)}>取消</button>
     <button type="submit" disabled={busy}>{busy?'儲存中…':editor.action==='archive'?'確認移至歷史':editor.action==='restore'?'確認恢復':'儲存'}</button></footer>
   </form>
  </RecipeModal>}
  {settingCount&&storeId&&onCatalog&&<CatalogCountSettings key={storeId} rows={exportRows} storeId={storeId} storeName={storeName||'本店'} close={()=>setCount(false)} update={rules=>{
   const index=new Map(rules.map(r=>[r.src,r]));
   onCatalog(rows.map(row=>({...row,count_rule:index.get(row.source_row)})));setCount(false);report('盤點設定已儲存');
  }}/>}
  {packing&&storeId&&onCatalog&&<PackDialog row={packing} rows={rows} storeId={storeId} close={()=>setPacking(undefined)} updated={onCatalog}/>}
  {selection&&storeId&&onCatalog&&<CatalogDialog selection={selection} rows={rows} storeId={storeId} close={()=>setSelection(undefined)} updated={onCatalog}/>}
 </section>;
}
