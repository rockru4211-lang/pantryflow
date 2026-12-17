'use client';

import {CatalogDialog,CatalogMenu,type Selection} from './catalog-actions';
import {aliases,titleOf} from './catalog-actions';
import type {PurchaseBaselineRow as Row} from './purchase-baseline-table';
import {supabase} from '@/lib/supabase-browser';
import {useEffect,useRef,useState} from 'react';
import {recipeIngredientNameKey,type RecipeIngredientOption} from '@/lib/recipe-cost';
import './recipe-ingredient-quick-pick.css';

export default function RecipeIngredientQuickPick({preparations=[],choosePrep,createPrep,searchTerm,storeId,label,name,code,options,disabled,choose,create}:{
 searchTerm?:string;storeId?:string;label:string;name:string;code?:string;options:RecipeIngredientOption[];disabled?:boolean;
 preparations?:{id:string;name:string;code:string;unit:string;rate:number|null}[];
 choosePrep?:(id:string)=>void;
 createPrep?:(name:string)=>void;
 choose:(option:RecipeIngredientOption,row?:Row)=>void;
 create?:(name:string,requestId:string)=>Promise<RecipeIngredientOption>;
}){
 const [inputQuery,setQuery]=useState<string|null>(null);
 const inPicker=searchTerm!==undefined;
 const query=searchTerm??inputQuery;
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const request=useRef<{name:string;id:string}|null>(null);
 const term=recipeIngredientNameKey(query||'');
 const [catalog,setCatalog]=useState<{storeId:string;rows:Row[]}>();
 const [catalogError,setCatalogError]=useState(false);
 const [retry,setRetry]=useState(0);
 const [selection,setSelection]=useState<Selection>();
 const opened=query!==null;
 const activeCatalog=catalog?.storeId===storeId?catalog:undefined;
 const rows=activeCatalog?.rows??[];
 useEffect(()=>{
  if(!storeId||!opened||activeCatalog)return;
  const controller=new AbortController();
  void supabase.rpc('get_purchase_catalog_baseline' as never,{p_store_id:storeId} as never)
   .abortSignal(AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])).then(({data,error})=>{
    if(controller.signal.aborted)return;
    if(error||!Array.isArray(data)){setCatalogError(true);return;}
    setCatalog({storeId,rows:data as Row[]});
   },()=>{if(!controller.signal.aborted)setCatalogError(true);});
  return ()=>controller.abort();
 },[storeId,opened,activeCatalog,retry]);
 const optionByCode=new Map(options.map(item=>[item.ingredient_code,item]));
 const rowByCode=new Map<string,Row>();
 const choices:RecipeIngredientOption[]=!storeId?options.filter(item=>/^CP-\d+$/.test(item.ingredient_code||'')):rows.flatMap(row=>{
  const code=row.pack_code||row.item_code;
  if(row.pack_parent&&row.pack_parent!==row.source_row)return [];
  const packs=row.pack_code?rows.filter(x=>!x.archived&&x.pack_code===code):[];
  const best=packs.filter(x=>x.listed_price!=null&&x.pack_count).sort((a,b)=>(b.listed_purchase_date||'').localeCompare(a.listed_purchase_date||''))[0];
  if(best?.pack_count&&best.pack_unit&&best.listed_price!=null){
   row={...row,purchase_unit:best.pack_unit,listed_price:best.listed_price/best.pack_count,
    cost_amount:best.cost_amount?best.cost_amount/best.pack_count:null,cost_unit:best.cost_unit,unit_cost:best.unit_cost};
  }
  if(row.archived||!code||!/^CP-\d+$/.test(code)||rowByCode.has(code))return [];
  rowByCode.set(code,row);
  const linked=optionByCode.get(code);
  return [{
   ...linked,key:linked?.ingredient_id?linked.key:`catalog:${row.source_row}`,
   name:row.pack_name||titleOf(row),ingredient_code:code,unit:row.purchase_unit||linked?.unit||'',
   pending:row.listed_price==null,
   aliases:[row.item_name,...packs.flatMap(p=>[p.item_code||"",p.item_name]),row.store_alias||'',row.specification,...aliases(row),...(linked?.aliases||[])],
  }];
 });
 const results=choices.filter(item=>[item.name,item.ingredient_code||'',...(item.aliases||[])].some(value=>recipeIngredientNameKey(value).includes(term))).slice(0,20);
 const matches=preparations.filter(prep=>recipeIngredientNameKey(prep.name+' '+prep.code).includes(term)).slice(0,15);
 const canCreate=!!create&&(!storeId||!!activeCatalog)&&!!term&&results.length===0;
 const mapped=(item:RecipeIngredientOption)=>rowByCode.get(item.ingredient_code||'');
 function select(option:RecipeIngredientOption){choose(option,mapped(option));setQuery(null);setError('');}
 async function pick(option:RecipeIngredientOption){
  if(busy||disabled)return;
  if(!option.key.startsWith('catalog:')){select(option);return;}
  const row=mapped(option);
  if(!storeId||!row)return;
  setBusy(true);setError('');
  try{
   const {data,error}=await supabase.rpc('select_recipe_catalog_item' as never,{
    p_store_id:storeId,p_source_row:row.source_row,
   } as never).abortSignal(AbortSignal.timeout(15000));
   if(error||typeof data!=='string')throw Error('無法連結這個 CP 品項，請重新同步後再試。');
   select({...option,key:`i:${data}`,ingredient_id:data});
  }catch(e){setError(e instanceof Error?e.message:'品項連結未完成，請重試。');}
  finally{setBusy(false);}
 }
 async function add(){
  const next=query?.trim();
  if(!create||!next||busy)return;
  if(request.current?.name!==next)request.current={name:next,id:crypto.randomUUID()};
  setBusy(true);setError('');
  try{
   const item=await create(next,request.current.id);
   if(!/^CP-\d+$/.test(item.ingredient_code||''))throw Error('正在重新讀取 CP 品號，請從清單選取。');
   select(item);
  }
  catch(e){
   setError(e instanceof Error?e.message:'新增未確認，請重試。');
   setCatalogError(false);
   setCatalog(undefined);
   setRetry(value=>value+1);
  }
  finally{setBusy(false);}
 }
 return <div className="recipe-ingredient-quick-pick" onBlur={event=>{if(!busy&&!event.currentTarget.contains(event.relatedTarget))setQuery(null);}}>
  {!inPicker&&<input aria-label={label} placeholder="輸入食材或配件關鍵字" value={query??name} maxLength={160} disabled={disabled||busy}
   onFocus={()=>setQuery(name)} onChange={event=>{setQuery(event.target.value);setError('');}}
   onKeyDown={event=>{if(event.nativeEvent.isComposing)return;if(event.key==='Escape'){event.stopPropagation();setQuery(null);}if(event.key==='Enter'&&results.length===1&&!matches.length){event.preventDefault();void pick(results[0]);}}}/>}
  {code&&<small>品號 {code}</small>}
  {query!==null&&<div className={inPicker?"recipe-match-list":"recipe-ingredient-quick-options"}>
   {matches.map(prep=><div key={prep.id} className="catalog-option">
    <button type="button" disabled={busy||disabled} onClick={()=>{choosePrep?.(prep.id);setQuery(null);}}>
     <strong>{prep.name} <span className="recipe-tag">配件</span></strong>
     <small>{prep.code} · {prep.rate===null?'待補成本':`NT$ ${prep.rate.toLocaleString('zh-TW',{maximumFractionDigits:4})}／${prep.unit}`}</small>
    </button>
   </div>)}
   {results.map(item=>{
    const row=mapped(item);
    const amount=row?row.listed_price:item.price?.cost_price??item.price?.price;
    const unit=row?row.purchase_unit:item.price?.unit;
    return <div className="catalog-option" key={item.key}>
     <button type="button" aria-label={`加入${item.name}`} disabled={disabled||busy} onClick={()=>void pick(item)}>
      <strong>{item.name} <span className="recipe-tag">食材</span></strong><small>品號 {item.ingredient_code}{amount==null?' · 待進價':` · NT$ ${amount.toLocaleString('zh-TW',{maximumFractionDigits:6})}${unit?`／${unit}`:''}`}</small>
     </button>
     {!inPicker&&row?.can_manage&&!disabled&&<CatalogMenu row={row} open={setSelection}/>}
    </div>;
   })}
   {canCreate&&<button type="button" disabled={busy} onClick={()=>void add()}>{busy?'建立中…':`＋ 新增「${query.trim()}」`}</button>}
   {createPrep&&term&&!matches.length&&<button type="button" disabled={busy||disabled} onClick={()=>{createPrep(query.trim());setQuery(null);}}>＋ 建立配件「{query.trim()}」</button>}
   {storeId&&!activeCatalog&&(catalogError?
    <button type="button" onClick={()=>{setCatalogError(false);setRetry(value=>value+1);}}>價格表讀取失敗，重新載入</button>:
    <small role="status">正在讀取食材價格表…</small>)}
   {(!storeId||activeCatalog)&&!matches.length&&!results.length&&!canCreate&&<small>找不到有品號的品項</small>}
   {error&&<small role="alert">{error}</small>}
  </div>}
  {selection&&storeId&&<CatalogDialog selection={selection} rows={rows} storeId={storeId} close={()=>setSelection(undefined)} updated={next=>setCatalog({storeId,rows:next})}/>}
 </div>;
}
