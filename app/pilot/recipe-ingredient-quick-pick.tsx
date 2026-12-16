'use client';

import {CatalogDialog,CatalogMenu,type Selection} from './catalog-actions';
import {aliases,titleOf} from './catalog-actions';
import type {PurchaseBaselineRow as Row} from './purchase-baseline-table';
import {supabase} from '@/lib/supabase-browser';
import {useEffect,useRef,useState} from 'react';
import {recipeIngredientNameKey,type RecipeIngredientOption} from '@/lib/recipe-cost';
import './recipe-ingredient-quick-pick.css';

export default function RecipeIngredientQuickPick({storeId,label,name,code,options,disabled,choose,create}:{
 storeId?:string;label:string;name:string;code?:string;options:RecipeIngredientOption[];disabled?:boolean;
 choose:(option:RecipeIngredientOption)=>void;
 create?:(name:string,requestId:string)=>Promise<RecipeIngredientOption>;
}){
 const [query,setQuery]=useState<string|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const request=useRef<{name:string;id:string}|null>(null);
 const term=recipeIngredientNameKey(query||'');
 const [catalog,setCatalog]=useState<Row[]>([]);
 const [catalogReady,setCatalogReady]=useState(false);
 const [selection,setSelection]=useState<Selection>();
 const opened=query!==null;
 useEffect(()=>{
  if(!storeId||!opened)return;
  const controller=new AbortController();
  void supabase.rpc('get_purchase_catalog_baseline' as never,{p_store_id:storeId} as never).abortSignal(controller.signal).then(({data})=>{
   if(!controller.signal.aborted&&Array.isArray(data)){setCatalog(data as Row[]);setCatalogReady(true);}
  });
  return ()=>controller.abort();
 },[storeId,opened]);
 const mapped=(option:RecipeIngredientOption)=>catalog.find(row=>option.ingredient_code&&[row.item_code,row.legacy_item_code].includes(option.ingredient_code));
 const linkedChoices=query===null?[]:options.flatMap(item=>{
  const row=mapped(item);
  if(row?.archived||!row&&catalog.some(r=>item.ingredient_code&&aliases(r).includes(item.ingredient_code)))return [];
  const officialCode=row?.item_code||item.ingredient_code;
  if(storeId&&!/^CP-\d+$/.test(officialCode||''))return [];
  return row?[{...item,name:titleOf(row),aliases:[...(item.aliases||[]),...aliases(row),item.name],ingredient_code:officialCode}]:[item];
 });
 const choices:RecipeIngredientOption[]=[...linkedChoices,...(query===null?[]:catalog.flatMap(row=>{
  if(row.archived||!/^CP-\d+$/.test(row.item_code||'')||linkedChoices.some(item=>item.ingredient_code===row.item_code))return [];
  return [{key:`catalog:${row.source_row}`,name:titleOf(row),ingredient_code:row.item_code||undefined,unit:row.purchase_unit,pending:true,aliases:aliases(row)}];
 }))];
 const results=choices.filter(item=>[item.name,item.ingredient_code||'',...(item.aliases||[])].some(value=>recipeIngredientNameKey(value).includes(term))).slice(0,20);
 const canCreate=!!create&&(!storeId||catalogReady)&&!!term&&!choices.some(item=>[item.name,...(item.aliases||[])].some(value=>recipeIngredientNameKey(value)===term));
 function select(option:RecipeIngredientOption){choose(option);setQuery(null);setError('');}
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
  try{select(await create(next,request.current.id));}
  catch(e){setError(e instanceof Error?e.message:'新增未確認，請重試。');}
  finally{setBusy(false);}
 }
 return <div className="recipe-ingredient-quick-pick" onBlur={event=>{if(!busy&&!event.currentTarget.contains(event.relatedTarget))setQuery(null);}}>
  <input aria-label={label} value={query??name} maxLength={160} disabled={disabled||busy}
   onFocus={()=>setQuery(name)} onChange={event=>{setQuery(event.target.value);setError('');}}
   onKeyDown={event=>{if(event.nativeEvent.isComposing)return;if(event.key==='Escape'){event.stopPropagation();setQuery(null);}if(event.key==='Enter'&&results.length===1){event.preventDefault();void pick(results[0]);}}}/>
  {code&&<small>品號 {code}</small>}
  {query!==null&&<div className="recipe-ingredient-quick-options">
   {results.map(item=>{const row=mapped(item);return <div className="catalog-option" key={item.key}><button type="button" key={item.key} disabled={busy} onClick={()=>void pick(item)}><strong>{item.name}</strong><small>品號 {item.ingredient_code}{item.price? ` · NT$ ${(item.price.cost_price??item.price.price).toLocaleString('zh-TW',{maximumFractionDigits:6})}／${item.price.unit}`:' · 待進價'}</small></button>{row?.can_manage&&!disabled&&<CatalogMenu row={row} open={setSelection}/>}</div>})}
   {canCreate&&<button type="button" disabled={busy} onClick={()=>void add()}>{busy?'建立中…':`＋ 新增「${query.trim()}」`}</button>}
   {!results.length&&!canCreate&&<small>找不到有品號的品項</small>}
   {error&&<small role="alert">{error}</small>}
  </div>}
  {selection&&storeId&&<CatalogDialog selection={selection} rows={catalog} storeId={storeId} close={()=>setSelection(undefined)} updated={setCatalog}/>}
 </div>;
}
