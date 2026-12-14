'use client';

import {useRef,useState} from 'react';
import {recipeIngredientNameKey,type RecipeIngredientOption} from '@/lib/recipe-cost';
import './recipe-ingredient-quick-pick.css';

export default function RecipeIngredientQuickPick({label,name,code,options,disabled,choose,create}:{
 label:string;name:string;code?:string;options:RecipeIngredientOption[];disabled?:boolean;
 choose:(option:RecipeIngredientOption)=>void;
 create?:(name:string,requestId:string)=>Promise<RecipeIngredientOption>;
}){
 const [query,setQuery]=useState<string|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const request=useRef<{name:string;id:string}|null>(null);
 const term=recipeIngredientNameKey(query||'');
 const results=query===null?[]:options.filter(item=>[item.name,item.ingredient_code||'',...(item.aliases||[])].some(value=>recipeIngredientNameKey(value).includes(term))).slice(0,20);
 const canCreate=!!create&&!!term&&!options.some(item=>[item.name,...(item.aliases||[])].some(value=>recipeIngredientNameKey(value)===term));
 function select(option:RecipeIngredientOption){choose(option);setQuery(null);setError('');}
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
   onKeyDown={event=>{if(event.nativeEvent.isComposing)return;if(event.key==='Escape'){event.stopPropagation();setQuery(null);}if(event.key==='Enter'&&results.length===1){event.preventDefault();select(results[0]);}}}/>
  {code&&<small>品號 {code}</small>}
  {query!==null&&<div className="recipe-ingredient-quick-options">
   {results.map(item=><button type="button" key={item.key} onClick={()=>select(item)}><strong>{item.name}</strong><small>品號 {item.ingredient_code}{item.price? ` · NT$ ${(item.price.cost_price??item.price.price).toLocaleString('zh-TW',{maximumFractionDigits:6})}／${item.price.unit}`:' · 待進價'}</small></button>)}
   {canCreate&&<button type="button" disabled={busy} onClick={()=>void add()}>{busy?'建立中…':`＋ 新增「${query.trim()}」`}</button>}
   {!results.length&&!canCreate&&<small>找不到有品號的品項</small>}
   {error&&<small role="alert">{error}</small>}
  </div>}
 </div>;
}
