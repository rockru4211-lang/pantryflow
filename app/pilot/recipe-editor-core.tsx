'use client';
import type {PurchaseBaselineRow} from './purchase-baseline-table';
import {measureUnit} from '@/lib/measure-unit';
import './recipe-sizes.css';

import {useCallback, useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {ArrowLeft, BookOpen, Check, ChevronDown, ChevronRight, Copy, Plus, Search, X} from 'lucide-react';
import RecipeModal from './recipe-modal';
import {useRecipeCatalog} from './use-recipe-catalog';
import RecipeIngredientQuickPick from './recipe-ingredient-quick-pick';
import {isHistoricalUsageLabel,uniqueCatalogCodes} from '@/lib/catalog-quick-pick';
import {downloadDraftRecovery} from '@/lib/draft-download';
import {recipeCostSummary,recipeUsageSummary,recipeSizes,recipeSizeBase,recipeSizeView} from '@/lib/recipe-display';
import RecipeLossControl,{type RecipeLinePanel} from './recipe-loss-control';
import {recipeLossLabel} from '@/lib/recipe-loss';
import {linkRecipeComponentUsage} from '@/lib/recipe-attachment';
import {recipeUnitMoney,type RecipePriceInput} from './recipe-price-editor';
import RecipeInlinePrice,{recipeInputUnits} from './recipe-inline-price';
import {recipeCostChange,recipeLockedPriceWorkspace,recipeEditorDisplayCost,recipeInitialPriceDrafts,recipeEditorPreview,recipePriceDraft,type RecipePriceDraft} from '@/lib/recipe-price-draft';
export type {RecipePriceInput} from './recipe-price-editor';
import {recipeLineCode,recipeNotesView,recipeUpdateNotes,recipeSourceUrl, recipeCost, recipeComponents, recipeDisplayName, recipePortionCost, recipePrepOptions, recipeYieldHint, recipeNoteText, recipeUnit, recipeIngredientOptions, recipeIngredientNameKey, type RecipeDocument, type RecipeLine,type RecipeIngredientOption, recipePurchaseDisplay, type RecipeWorkspace} from '@/lib/recipe-cost';

export const recipeMoney = (value:number|null) => value === null ? '—' : `NT$ ${value.toLocaleString('zh-TW', {minimumFractionDigits:2, maximumFractionDigits:2})}`;
const units = recipeInputUnits;
type Props = {
 storeName?:string; storeId?:string; parentRecipeId?:string; document:RecipeDocument; recipeId:string; workspace:RecipeWorkspace; status:string; saving:boolean;
 onChange:(patch:Partial<RecipeDocument>)=>void;
 onBack:()=>void; backLabel?:string; onCopy:()=>void; onSave:()=>void;
 onCreateIngredient?:(name:string,requestId:string)=>Promise<RecipeIngredientOption>;
 onPrice:(data:RecipePriceInput)=>Promise<boolean>;
 tools?:ReactNode; organizationFields?:ReactNode; fieldFlow?:ReactNode;
 draftKey?:string; registerPriceSave?:(handler:(()=>Promise<boolean>)|null)=>void;
 onAttachComponents?:()=>void;onFillPrices?:()=>void;fillingPrices?:boolean;fillNotice?:string;
 onEditParent?:(id:string,patch:Partial<RecipeDocument>)=>void;
 initialComponentId?:string; inlineComponent?:boolean; renderComponent?:(id:string)=>ReactNode; onPriceDraftChange?:()=>void;
 embedded?:boolean; locked?:boolean;readOnly?:boolean; onOpenPrep?:(id:string)=>void; onCreatePrep?:(name:string)=>void; excludedRecipeIds?:string[];
};

export default function RecipeEditor({onEditParent,storeName,storeId,parentRecipeId,document:doc,recipeId,workspace,status,onChange,onBack,backLabel='食譜清單',onCopy,onSave,draftKey,registerPriceSave,initialComponentId,inlineComponent=false,renderComponent,onPriceDraftChange,embedded=false,locked=false,readOnly=false,onOpenPrep,onCreatePrep,excludedRecipeIds=[],onFillPrices,fillingPrices=false,fillNotice='',onAttachComponents,tools,organizationFields,fieldFlow,onCreateIngredient}:Props){
 const sharedCatalog=useRecipeCatalog(readOnly?undefined:storeId);
 const notesView=useMemo(()=>recipeNotesView(doc.notes),[doc.notes]);
 const [originalOpen,setOriginalOpen]=useState(false);
 const [methodEditing,setMethodEditing]=useState(false),[methodsOpen,setMethodsOpen]=useState(true);
 const sourceUrl=recipeSourceUrl(doc.source_url);
 const compact=!embedded&&!inlineComponent;
 const overview=!inlineComponent;
 const worksheet=true;
 const [basicsOpen,setBasicsOpen]=useState(()=>!doc.name);
 const [usageOpen,setUsageOpen]=useState(true);
 const [expandedPrep,setExpandedPrep]=useState<string|null>(initialComponentId||null);
 const [editingLine,setEditingLine]=useState<string|null>(null);
 const [search,setSearch]=useState(''),[kind,setKind]=useState<'all'|'products'|'prep'>('all'),[picking,setPicking]=useState(false);
 const [picked,setPicked]=useState<{name:string;unit:string;product_id?:string;recipe_id?:string;ingredient_id?:string}|null>(null),[pickedQuantity,setPickedQuantity]=useState('');
 const [photoError,setPhotoError]=useState('');
 const [lineAction,setLineAction]=useState<{id:string;view:RecipeLinePanel}|null>(null);
 const [initialPrices]=useState(()=>{
  let raw:string|null=null;
  try{raw=draftKey?localStorage.getItem(draftKey):null;
   const value=JSON.parse(raw||'{}');if(!value||typeof value!=='object'||Array.isArray(value))throw Error('DRAFT_INVALID');
   return {stored:draftKey?{key:draftKey,raw,invalid:false}:null,drafts:recipeInitialPriceDrafts(doc,workspace,value),failed:false};
  }catch{return {stored:draftKey?{key:draftKey,raw,invalid:true}:null,drafts:recipeInitialPriceDrafts(doc,workspace),failed:true};}
 });
 const priceStorage=useRef(initialPrices.stored);
 const priceStorageFailed=useRef(initialPrices.failed);
 const [priceStorageError,setPriceStorageError]=useState(initialPrices.failed?'無法保留裝置草稿，請保持此頁並下載救援檔。':'');
 const [priceDrafts,setPriceDrafts]=useState<Record<string,RecipePriceDraft>>(initialPrices.drafts);
 const priceDraftRef=useRef(priceDrafts);
 const priceBusy=locked;const [priceErrors,setPriceErrors]=useState<Record<string,string>>({});
 const [sizeId,setSizeId]=useState('');
 const lockedPrices=recipeLockedPriceWorkspace(doc,workspace,recipeId);
 const previewWorkspace=recipeEditorPreview(doc,lockedPrices,priceDrafts);
 const savedCard=workspace.recipes.find(card=>card.id===recipeId),movement=savedCard?recipeCostChange(savedCard,workspace):null;
 const stashPrices=useCallback((next:Record<string,RecipePriceDraft>)=>{
  priceDraftRef.current=next;setPriceDrafts(next);
  if(draftKey)try{
   if(!priceStorage.current||priceStorage.current.key!==draftKey)priceStorage.current={key:draftKey,raw:localStorage.getItem(draftKey),invalid:priceStorageFailed.current};
   const previous=priceStorage.current;if(previous.invalid)throw Error('DRAFT_INVALID');
   if(localStorage.getItem(draftKey)!==previous.raw)throw Error('DRAFT_CHANGED');
   const encoded=Object.keys(next).length?JSON.stringify(next):null;
   if(encoded===null)localStorage.removeItem(draftKey);else localStorage.setItem(draftKey,encoded);
   if(localStorage.getItem(draftKey)!==encoded)throw Error('DRAFT_UNAVAILABLE');
   previous.raw=encoded;priceStorageFailed.current=false;setPriceStorageError('');
  }catch(e){priceStorageFailed.current=true;setPriceStorageError(e instanceof Error&&e.message==='DRAFT_CHANGED'?'另一個分頁已更新價格草稿；請保持此頁並下載救援檔。':'無法保留裝置草稿，請保持此頁並下載救援檔。');return false;}
  return true;
 },[draftKey]);
 const deferPrices=useCallback(async()=>stashPrices(priceDraftRef.current),[stashPrices]);
 useEffect(()=>{const saved=()=>{
  if(priceStorageFailed.current)return;
  try{const raw=draftKey?localStorage.getItem(draftKey):null,prices=JSON.parse(raw||'{}');
   if(!prices||typeof prices!=='object'||Array.isArray(prices))return;
   if(draftKey)priceStorage.current={key:draftKey,raw,invalid:false};setPriceDrafts(prices);priceDraftRef.current=prices;
  }catch{/* Keep the last draft if storage is unavailable. */}
 };window.addEventListener('recipe-prices-saved',saved);return()=>window.removeEventListener('recipe-prices-saved',saved);},[draftKey]);
 useEffect(()=>{stashPrices(priceDraftRef.current);},[stashPrices]);
 useEffect(()=>{registerPriceSave?.(deferPrices);return()=>registerPriceSave?.(null);},[registerPriceSave,deferPrices]);
 useEffect(()=>{const warn=(e:BeforeUnloadEvent)=>{if(Object.keys(priceDraftRef.current).length)e.preventDefault();};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[]);
 function editPrice(line:RecipeLine,draft:RecipePriceDraft){setPriceErrors({});if(!stashPrices({...priceDraftRef.current,[line.id]:draft}))return false;onPriceDraftChange?.();return true;}
 async function afterPrices(action:()=>void){if(await deferPrices())action();}

 const root=useRef<HTMLDivElement>(null),searchInput=useRef<HTMLInputElement>(null),focusLine=useRef<string|null>(null);
 useEffect(()=>{if(initialComponentId)root.current?.querySelector('.recipe-component-tabs')?.scrollIntoView({block:'nearest'});},[initialComponentId]);
 const removed=useRef<{line:RecipeLine;index:number;price?:RecipePriceDraft}|null>(null),[canUndo,setCanUndo]=useState(false);
 const rawCost=recipeEditorDisplayCost(doc,lockedPrices,priceDrafts,recipeId);
 const sizeView=recipeSizeView(doc,rawCost,sizeId),displayDoc=sizeView.document,cost=sizeView.cost;
 // Show the normalized unit price even before a recipe usage amount is filled.
 const unitCosts=recipeCost({...displayDoc,lines:displayDoc.lines.map(line=>({...line,quantity:'1'}))},previewWorkspace,[recipeId]);
 const editedRoot={id:recipeId,document:displayDoc,revision:0,updated_at:'',cost};
 const componentWorkspace={...previewWorkspace,recipes:workspace.recipes.some(r=>r.id===recipeId)?workspace.recipes.map(r=>r.id===recipeId?editedRoot:r):[...workspace.recipes,editedRoot]};
 const components=worksheet?recipeComponents(editedRoot,componentWorkspace):[];
 const selectedComponent=components.find(component=>component.id===expandedPrep)||(storeId?undefined:components[0]);
 const [removal,setRemoval]=useState<{componentId:string;parentId:string}|null>(null);
 const removalParents=new Map<string,RecipeDocument>();
 if(selectedComponent){
  for(const {parent} of selectedComponent.uses){
   removalParents.set(parent.id,parent.id===recipeId?doc:parent.document);
  }
  if(!removalParents.size)removalParents.set(recipeId,doc);
 }
 const removalParent=removal&&removal.componentId===selectedComponent?.id?removalParents.get(removal.parentId):undefined;
 function detachComponent(){
  if(!removal||!removalParent||locked||readOnly)return;
  const {componentId,parentId}=removal;
  const patch:Partial<RecipeDocument>={
   lines:removalParent.lines.filter(line=>line.recipe_id!==componentId),
   component_order:removalParent.component_order?.filter(id=>id!==componentId),
   excluded_component_ids:[...new Set([...(removalParent.excluded_component_ids||[]),componentId])],
  };
  if(parentId===recipeId)onChange(patch);
  else if(onEditParent){
   // Remove the saved tab too. Other live references still appear through traversal.
   onChange({
    component_order:doc.component_order?.filter(id=>id!==componentId),
    excluded_component_ids:[...new Set([...(doc.excluded_component_ids||[]),componentId])],
   });
   onEditParent(parentId,patch);
  }
  setRemoval(null);
  setExpandedPrep(null);
 }
 const summary=recipeCostSummary(displayDoc,cost);
 const yieldQty=Number(doc.yield),perUnit=summary.unitAmount;
 const portion=recipePortionCost(displayDoc,cost);
 const yieldHint=recipeYieldHint(doc);
 const showYieldHint=yieldHint&&(yieldQty<=0||recipeUnit(doc.unit)!==recipeUnit(yieldHint.unit));
 const yieldHintControl=showYieldHint&&<div className="recipe-yield-hint"><small>原食譜記載：製成{yieldHint.name} {yieldHint.quantity}{yieldHint.unit}</small><button type="button" className="text-button" onClick={()=>onChange({yield:yieldHint.quantity,unit:yieldHint.unit})}>採用 {yieldHint.quantity}{yieldHint.unit}</button></div>;
 const term=recipeIngredientNameKey(search);
 const {ingredients:catalogIngredients,products:catalogProducts,prices:catalogPrices,price_references:catalogReferences,price_candidates:catalogCandidates}=workspace;
 const ingredients=useMemo(()=>uniqueCatalogCodes(recipeIngredientOptions({purchaseCatalogCodes:workspace.purchaseCatalogCodes,ingredients:catalogIngredients,products:catalogProducts,prices:catalogPrices,price_references:catalogReferences,price_candidates:catalogCandidates,recipes:[],can_price:false}).filter(item=>!isHistoricalUsageLabel(item.name)),item=>item.ingredient_code),[workspace.purchaseCatalogCodes,catalogIngredients,catalogProducts,catalogPrices,catalogReferences,catalogCandidates]);

 const products=picking&&!storeId?ingredients.filter(p=>/^CP-\d+$/.test(p.ingredient_code||'')&&`${p.ingredient_code||''} ${p.name} ${(p.aliases||[]).join(' ')} ${p.specification||''} ${p.price?.supplier_name||p.price?.source_ref?.supplier_name||''}`.normalize('NFKC').toLowerCase().includes(term)):[];
 const preps=picking?workspace.recipes.filter(r=>r.id!==recipeId&&!excludedRecipeIds.includes(r.id)&&r.document.kind==='prep'&&r.document.name.toLowerCase().includes(term)):[];
 useEffect(()=>{if(!focusLine.current)return;const target=root.current?.querySelector<HTMLInputElement>(`[data-quantity-id="${focusLine.current}"]`);target?.focus();target?.select();focusLine.current=null;},[doc.lines]);
 useEffect(()=>{if(picking)searchInput.current?.focus({preventScroll:true});},[picking]);
 function updateLine(id:string,patch:Partial<RecipeLine>){
  const {quantity,unit,...shared}=patch;
  const sized=id===sizeView.base?.id&&sizeView.size;
  onChange({...(sized?{size_base_line_id:id}:{}),lines:doc.lines.map(line=>{
   if(sized&&line.id===sized.id)return {...line,...(quantity!==undefined?{quantity}:{}),...(unit!==undefined?{unit}:{})};
   if(line.id!==id)return line;
   return {...line,...(sized?shared:patch)};
  })});
 }
 function catalogBinding(item:RecipeIngredientOption){
  if(!item.ingredient_id||!item.ingredient_code||!/^CP-\d+$/.test(item.ingredient_code))return undefined;
  return {ingredient_id:item.ingredient_id,code:item.ingredient_code};
 }
 const [entryKey,setEntryKey]=useState(0);
 const entryRef=useRef<HTMLDivElement>(null);
 const prepChoices=useMemo(()=>recipePrepOptions({id:'',name:'',quantity:'',unit:''},workspace,[recipeId,...excludedRecipeIds])
  .map(card=>({
   id:card.id,name:card.document.name,code:card.recipe_code||'—',unit:card.document.unit,
   rate:card.cost?.total!=null&&Number(card.document.yield)>0?card.cost.total/Number(card.document.yield):null,
  })),[workspace,recipeId,excludedRecipeIds]);
 function applyCatalogPrice(line:RecipeLine,row?:PurchaseBaselineRow){
  if(workspace.can_price&&row?.listed_price!=null&&row.purchase_unit){
   editPrice(line,{...recipePriceDraft(line,lockedPrices),amount:String(row.listed_price),rawAmount:null,
    unit:row.purchase_unit,content:row.cost_amount?String(row.cost_amount):'',contentUnit:row.cost_unit||line.unit,
    referenceId:undefined,source:'食材價格表',lookupSource:'食材價格表',supplierName:row.supplier_name,
    date:row.listed_purchase_date||new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei'}).format(new Date())});
  }
 }
 function placeEntry(item:RecipeIngredientOption,row?:PurchaseBaselineRow){
  const existing=doc.lines.find(line=>item.ingredient_id&&line.ingredient_id===item.ingredient_id);
  if(existing){
   const binding=catalogBinding(item);
   if(binding&&existing.catalog_binding?.code!==binding.code)updateLine(existing.id,{catalog_binding:binding});
   root.current?.querySelector<HTMLInputElement>(`[data-quantity-id="${existing.id}"]`)?.focus();
   return;
  }
  const line:RecipeLine={id:crypto.randomUUID(),name:item.name,unit:recipeUnit(row?.cost_unit||item.unit)||'g',
   catalog_binding:catalogBinding(item),ingredient_id:item.ingredient_id,product_id:item.product_id,quantity:''};
  focusLine.current=line.id;
  onChange({lines:[...doc.lines,line]});
  applyCatalogPrice(line,row);
  setShowEntry(false);setEntryKey(key=>key+1);
 }
 function placePrep(id:string){
  const prep=prepChoices.find(item=>item.id===id);
  if(!prep)return;
  const existing=doc.lines.find(line=>line.recipe_id===id);
  if(existing)root.current?.querySelector<HTMLInputElement>(`[data-quantity-id="${existing.id}"]`)?.focus();
  else add(prep.name,prep.unit,undefined,id);
  setExpandedPrep(id);
  setShowEntry(false);setEntryKey(key=>key+1);
 }
 function chooseIngredient(line:RecipeLine,item:RecipeIngredientOption,row?:PurchaseBaselineRow){
  const catalog_binding=catalogBinding(item);
  if(line.ingredient_id===item.ingredient_id&&line.product_id===item.product_id&&line.name===item.name){
   if(catalog_binding&&line.catalog_binding?.code!==catalog_binding.code)updateLine(line.id,{catalog_binding});
   return;
  }
  const changes={catalog_binding,name:item.name,ingredient_id:item.ingredient_id,product_id:item.product_id};
  updateLine(line.id,changes);
  if(workspace.can_price&&row?.listed_price!=null&&row.purchase_unit){
   applyCatalogPrice({...line,...changes},row);
   return;
  }
  const drafts={...priceDraftRef.current};delete drafts[line.id];stashPrices(drafts);setPriceErrors({});onPriceDraftChange?.();
 }
 function mapIngredient(line:RecipeLine,product_id?:string){
  updateLine(line.id,{product_id,ingredient_id:undefined,catalog_binding:undefined});
  const hasQuote=workspace.prices.some(p=>p.key===(product_id?`p:${product_id}`:`n:${line.name.trim().toLowerCase()}`));
  // First-time mapping may retain an unsaved manual quote when no catalog quote exists.
  if(!line.product_id&&product_id&&!hasQuote&&priceDraftRef.current[line.id])return;
  const drafts={...priceDraftRef.current};delete drafts[line.id];stashPrices(drafts);setPriceErrors({});onPriceDraftChange?.();
 }
 function add(name:string,unit:string,product_id?:string,recipe_id?:string,ingredient_id?:string,quantity=''){
  const existing=doc.lines.find(l=>ingredient_id?l.ingredient_id===ingredient_id&&l.unit===unit:product_id?l.product_id===product_id:recipe_id?l.recipe_id===recipe_id:!l.product_id&&!l.recipe_id&&l.name===name&&l.unit===unit);
  const id=existing?.id||crypto.randomUUID();focusLine.current=id;
  onChange({lines:existing?[...doc.lines]:[...doc.lines,{id,name,unit:unit||'g',quantity,product_id,recipe_id,ingredient_id}]});
  setPicking(false);setSearch('');setPicked(null);setPickedQuantity('');
 }
 function remove(line:RecipeLine,index:number){removed.current={line,index,price:priceDraftRef.current[line.id]};const drafts={...priceDraftRef.current};delete drafts[line.id];stashPrices(drafts);setCanUndo(true);onChange({lines:doc.lines.filter(l=>l.id!==line.id)});}
 function undo(){if(!removed.current)return;const lines=[...doc.lines];lines.splice(Math.min(removed.current.index,lines.length),0,removed.current.line);onChange({lines});if(removed.current.price)stashPrices({...priceDraftRef.current,[removed.current.line.id]:removed.current.price});removed.current=null;setCanUndo(false);}
 function selectKind(kind:RecipeDocument['kind']){if(doc.kind===kind)return;onChange({kind,...(doc.lines.length===0&&doc.yield==='1'&&doc.unit==='份'&&kind==='prep'?{yield:'',unit:'g'}:{})});}
 function beginPicking(nextKind:'all'|'products'|'prep'='all'){setPicked(null);setPickedQuantity('');setKind(nextKind);setPicking(true);searchInput.current?.focus();if(!worksheet)searchInput.current?.scrollIntoView({block:'nearest',behavior:'smooth'});}
 function openLine(line:RecipeLine){setEditingLine(line.id);}
 function linkPrep(line:RecipeLine,recipe_id:string){
  if(!recipePrepOptions(line,workspace,[recipeId,...excludedRecipeIds]).some(r=>r.id===recipe_id))return;
  const linked=linkRecipeComponentUsage(doc,line.id,recipe_id);
  const next=Object.fromEntries(Object.entries(priceDraftRef.current).filter(([key])=>linked.lines.some(row=>row.id===key&&!row.recipe_id)));
  const prep=workspace.recipes.find(card=>card.id===recipe_id);
  if(prep)linked.lines=linked.lines.map(item=>item.id===line.id?{...item,name:prep.document.name}:item);
  if(!stashPrices(next))return;setPriceErrors({});onChange(linked);setEditingLine(null);
 }

 const renderLossLabel=(line:RecipeLine,scope='row')=>{const label=recipeLossLabel(line);return label?<button type="button" className="recipe-loss-summary" disabled={locked} aria-label={`${line.name}修改耗損`} onClick={()=>setLineAction({id:`${scope}:${line.id}`,view:'loss'})}>{label}</button>:null;};
 const renderActions=(line:RecipeLine,index:number,scope='row')=>{
  const view=lineAction?.id===`${scope}:${line.id}`?lineAction.view:null;
  return <RecipeLossControl key={`${line.id}:${view||'closed'}`} line={line} notes={doc.notes} disabled={locked} view={view} onViewChange={next=>setLineAction(next?{id:`${scope}:${line.id}`,view:next}:null)} onChange={patch=>updateLine(line.id,patch)} onChoosePrep={()=>openLine(line)} onRemove={sizeView.base?.id===line.id?undefined:()=>{remove(line,doc.lines.findIndex(row=>row.id===line.id));setEditingLine(null);}}/>;
 };
 const [priceLine,setPriceLine]=useState<string|null>(null);
 const [showEntry,setShowEntry]=useState(false);
 const renderLine=(line:RecipeLine,index:number)=>{
  const result=cost.lines.find(row=>row.id===line.id)!;
  const draft=priceDrafts[line.id]||recipePriceDraft(line,lockedPrices,doc.notes);
  const ingredient=line.ingredient_id?workspace.ingredients?.find(item=>item.id===line.ingredient_id):undefined;
  const product=line.product_id?workspace.products.find(item=>item.id===line.product_id):undefined;
  const sourcePrice=result.price;
  const purchase=sourcePrice?.purchase?recipePurchaseDisplay(sourcePrice.purchase):null;
  const supplierName=sourcePrice?.supplier_name||sourcePrice?.source_ref?.supplier_name;
  const supplierProduct=sourcePrice?.source_ref?.name||ingredient?.name||product?.name;
  const purchaseSpec=sourcePrice?.source_ref?.specification||product?.specification||(purchase?`${purchase.content_quantity?`${purchase.content_quantity} ${purchase.content_unit}／`:''}${purchase.unit}`:'');
  const supplierContext=[supplierName,supplierProduct,purchaseSpec].filter(Boolean).join(' · ');
  const code=recipeLineCode(line,workspace);
  const rate=result.amount!==null&&Number(line.quantity)>0?result.amount/Number(line.quantity):unitCosts.lines.find(row=>row.id===line.id)?.amount;
  const unitText=rate==null?'—':'$'+rate.toLocaleString('zh-TW',{minimumFractionDigits:4,maximumFractionDigits:4});
  const displayedPrice=draft.amount.trim()&&Number.isFinite(Number(draft.amount))?Number(draft.amount):null;
  return <article className={`recipe-row${result.reason?' recipe-row-pending':''}`} key={line.id} data-line-id={line.id}>
   <div className="recipe-row-main recipe-row-with-code">
    <span className="recipe-material-code" aria-label={`${line.name}品號`}>{code==='待對應'?'—':code}</span>
    <div className="recipe-row-name">{line.recipe_id?<button type="button" className="recipe-name-button" aria-label={`查看${line.name}組成`} onClick={()=>{setExpandedPrep(line.recipe_id!);root.current?.querySelector('.recipe-component-tabs')?.scrollIntoView({block:'nearest',behavior:'smooth'});}}>{line.name}<span className="recipe-tag">配件</span><ChevronDown size={16}/></button>:<RecipeIngredientQuickPick catalog={sharedCatalog} storeId={storeId} label={`第${index+1}項食材名稱`} name={workspace.purchaseCatalogCodes?.[code]?.name||ingredients.find(item=>item.ingredient_id&&item.ingredient_id===line.ingredient_id)?.name||line.name} options={ingredients} disabled={locked||readOnly} preparations={storeId?prepChoices.filter(prep=>!doc.lines.some(other=>other.recipe_id===prep.id)):[]}
     choosePrep={id=>{linkPrep(line,id);setExpandedPrep(id);}}
     choose={(item,row)=>chooseIngredient(line,item,row)} create={workspace.can_price?onCreateIngredient:undefined}/>}{!storeId&&!line.recipe_id&&supplierContext&&<small className="recipe-supplier-context">{supplierContext}</small>}{!worksheet&&recipeNoteText(line,doc.notes)&&<small className="recipe-source-micro">{recipeNoteText(line,doc.notes)}</small>}</div>
    <div className="recipe-quantity"><input data-quantity-id={line.id} aria-label={`${line.name}用量`} type="number" inputMode="decimal" min="0" value={line.quantity} placeholder="用量" onChange={e=>updateLine(line.id,{quantity:e.target.value})}/><select aria-label={`${line.name}單位`} value={measureUnit(line.unit)} onChange={e=>updateLine(line.id,{unit:e.target.value})}>{[...new Set([measureUnit(line.unit),...units])].map(u=><option key={u} value={u}>{u||'請選單位'}</option>)}</select>{renderLossLabel(line,'detail')}</div>
    {storeId?<div className="recipe-unit-price">
     {workspace.can_price&&!line.recipe_id?<button className="text-button" type="button"
      aria-label={`${line.name}單位成本與進價`} aria-expanded={priceLine===line.id}
      onClick={()=>setPriceLine(priceLine===line.id?null:line.id)}>{unitText}</button>:unitText}
    </div>:(workspace.can_price&&!line.recipe_id?<RecipeInlinePrice line={line} sourceText={doc.notes} draft={draft} workspace={lockedPrices} pending={!!priceDrafts[line.id]} error={priceErrors[line.id]} disabled={locked} onDiscard={()=>{const next={...priceDraftRef.current};delete next[line.id];stashPrices(next);setPriceErrors({});onPriceDraftChange?.();}} onChange={next=>editPrice(line,next)} onMap={product_id=>mapIngredient(line,product_id)}/>:<div className="recipe-unit-price"><span className="recipe-mobile-label">食材單價</span><span>{line.recipe_id?(result.amount!==null&&Number(line.quantity)>0?`${(result.amount/Number(line.quantity)).toLocaleString('zh-TW',{maximumFractionDigits:4})} 元／${measureUnit(line.unit)}`:'依配件配方'):displayedPrice===null?'—':`${displayedPrice.toLocaleString('zh-TW',{maximumFractionDigits:6})} 元／${draft.unit}`}</span></div>)}
    <div className="recipe-row-cost" aria-live="polite"><span className="recipe-mobile-label">使用成本</span><strong>{result.amount===null?'—':recipeMoney(result.amount)}</strong>{result.amount===null&&result.reason&&<small>{result.reason}</small>}</div>
    {renderActions(line,index,'detail')}
   </div>
   {storeId&&!line.recipe_id&&workspace.can_price&&(priceLine===line.id||priceErrors[line.id])&&
    <div className="recipe-price-breakdown">
     <div><strong>進價與換算</strong>{supplierContext&&<small>{supplierContext}</small>}</div>
     <RecipeInlinePrice line={line} sourceText={doc.notes} draft={draft} workspace={lockedPrices} pending={!!priceDrafts[line.id]} error={priceErrors[line.id]} disabled={locked} onDiscard={()=>{const next={...priceDraftRef.current};delete next[line.id];stashPrices(next);setPriceErrors({});onPriceDraftChange?.();}} onChange={next=>editPrice(line,next)} onMap={product_id=>mapIngredient(line,product_id)}/>
     <button type="button" className="recipe-secondary" onClick={()=>setPriceLine(null)}>收合</button>
    </div>}
  </article>;
 };
 const renderPrepDetails=(line:RecipeLine,amount:number|null)=>{
  const child=workspace.recipes.find(card=>card.id===line.recipe_id);
  if(!child)return <section className="recipe-inline-component" id={`recipe-component-${line.id}`}><p>找不到此配件，已保存的使用成本仍保留。</p><button type="button" className="text-button" onClick={()=>openLine(line)}>選擇配件來源</button></section>;
  const childCost=recipeEditorDisplayCost(child.document,workspace,{},child.id),quantity=Number(child.document.yield);
  const rate=childCost.total!==null&&quantity>0?childCost.total/quantity:null;
  return <section className="recipe-inline-component" id={`recipe-component-${line.id}`} aria-label={`${line.name}配件內容`}>
   <header><strong>{recipeDisplayName(child.document)} <small className="recipe-code-slot">配件編號 {child.recipe_code||'—'}</small> <span className="recipe-tag">配件食譜</span></strong><div>{onOpenPrep&&<button type="button" className="text-button" onClick={()=>void afterPrices(()=>onOpenPrep(child.id))}>開啟配件食譜 <ChevronRight size={15}/></button>}<button type="button" className="text-button" aria-label={`收合${line.name}配件內容`} onClick={()=>setExpandedPrep(null)}>收合 <ChevronDown size={15}/></button></div></header>
   <div className="recipe-inline-component-summary"><span>製成量 <strong>{child.document.yield||'待填'} {child.document.unit}</strong></span><span>整批成本 <strong>{recipeMoney(childCost.total)}</strong></span><span>每 {child.document.unit} <strong>{rate===null?'—':recipeUnitMoney(rate)}</strong></span></div>
   <table><thead><tr><th className="recipe-code-slot">編號</th><th>內容食材</th><th>配方用量</th><th>成本</th></tr></thead><tbody>{child.document.lines.map((item,index)=><tr key={item.id}><td className="recipe-code-slot">{recipeLineCode(item,workspace)}</td><th>{(!item.recipe_id&&workspace.purchaseCatalogCodes?.[recipeLineCode(item,workspace)]?.name)||item.name}{item.recipe_id&&<span className="recipe-tag">配件</span>}{recipeNoteText(item,child.document.notes)&&<small>{recipeNoteText(item,child.document.notes)}</small>}</th><td>{item.quantity||'—'} {item.unit}</td><td>{recipeMoney(childCost.lines[index]?.amount??null)}</td></tr>)}</tbody></table>
   {recipeSourceUrl(child.document.source_url)&&<a className="recipe-source-link" href={recipeSourceUrl(child.document.source_url)!} target="_blank" rel="noopener noreferrer">↗ 查看原始試算表</a>}{recipeNotesView(child.document.notes).text&&<details className="recipe-inline-component-notes"><summary>做法與備註 <ChevronDown size={14}/></summary><p>{recipeNotesView(child.document.notes).text}</p></details>}{recipeNotesView(child.document.notes).imported&&<details className="recipe-inline-component-notes"><summary>查看匯入原文</summary><pre className="recipe-original-text">{recipeNotesView(child.document.notes).original}</pre></details>}
   <small className="recipe-inline-component-usage">本菜使用 {line.quantity||'—'} {measureUnit(line.unit)}，計入成本 {recipeMoney(amount)}。依本菜已儲存成本或目前編輯試算。</small>
  </section>;
 };
 function choosePick(name:string,unit:string,product_id?:string,recipe_id?:string,ingredient_id?:string){if(!worksheet){add(name,unit,product_id,recipe_id,ingredient_id);return;}setPicked({name,unit:unit||'g',product_id,recipe_id,ingredient_id});setPickedQuantity('');}
 const pickedCost=picked?recipeCost({...doc,lines:[{...picked,id:'preview',quantity:pickedQuantity}]},previewWorkspace,[recipeId]).lines[0]?.amount??null:null;
 const ingredientPicker=<div className="recipe-picker" onKeyDown={e=>{if(e.key==='Escape')setPicking(false);}}>
     <label className="recipe-search"><Search size={19}/><input ref={searchInput} aria-label="搜尋食材或備料" placeholder="搜尋食材或備料，直接加入" value={search} onFocus={()=>setPicking(true)} onChange={e=>{setSearch(e.target.value);setPicking(true);}}/>{picking&&<button className="recipe-icon-button" aria-label="收起食材搜尋" onClick={()=>setPicking(false)}><X size={18}/></button>}</label>
     {picking&&<div className="recipe-picker-results"><div className="recipe-picker-tabs">{([['all','全部'],['products','食材'],['prep','配件']] as const).map(([value,label])=><button key={value} aria-pressed={kind===value} onClick={()=>setKind(value)}>{label}</button>)}</div>
      <div className="recipe-match-list">
       {kind!=='prep'&&products.slice(0,15).map(item=><button key={item.key} type="button" aria-label={`加入${item.name}`} onClick={()=>choosePick(item.name,recipeUnit(item.unit),item.product_id,undefined,item.ingredient_id)}><span><strong>{item.name}</strong><small>品號 {item.ingredient_code} · {item.price?`${recipeMoney(item.price.cost_price??item.price.price)}／${item.price.unit}`:'待進價'}</small></span><Plus size={19}/></button>)}
       {kind!=='prep'&&storeId&&<RecipeIngredientQuickPick catalog={sharedCatalog} storeId={storeId} label="搜尋食材" name="" searchTerm={search}
        options={ingredients} disabled={locked||readOnly} create={workspace.can_price?onCreateIngredient:undefined}
        choose={item=>{
         choosePick(item.name,recipeUnit(item.unit),item.product_id,undefined,item.ingredient_id);
        }}/>}
       {kind!=='products'&&preps.slice(0,15).map(r=><button key={r.id} onClick={()=>choosePick(r.document.name,r.document.unit,undefined,r.id)}><span><strong><span className="recipe-picker-code">{r.recipe_code||'—'}</span>{r.document.name}<em>配件</em></strong><small>製成 {r.document.yield||'待填'} {r.document.unit}</small></span><Plus size={19}/></button>)}
      </div>
      {onCreatePrep&&kind!=='products'&&<button className="recipe-add-new" onClick={()=>void afterPrices(()=>{setPicking(false);onCreatePrep(search.trim());})}><Plus size={17}/>建立新配件{term?`「${search.trim()}」`:''}</button>}
      {!term&&<small className="recipe-picker-hint">輸入名稱可搜尋更多食材；選取後直接填用量。</small>}
     </div>}
    </div>;
 const renderUsageLine=(line:RecipeLine,index:number)=>{
     if(!compact)return renderLine(line,index);
     const result=cost.lines.find(row=>row.id===line.id)!,unitPrice=unitCosts.lines.find(row=>row.id===line.id)?.amount??null;
     const quote=priceDrafts[line.id]||recipePriceDraft(line,lockedPrices,doc.notes);
     const quoteAmount=quote.amount.trim()?Number(quote.rawAmount??quote.amount):null;
     const prepOpen=expandedPrep===line.id;
     const name=(!line.recipe_id&&workspace.purchaseCatalogCodes?.[recipeLineCode(line,workspace)]?.name)||line.name;
     return <article className="recipe-compact-row" key={line.id} data-line-id={line.id}>
      <span className="recipe-code-slot" aria-label={`${line.name}編號`}>{recipeLineCode(line,workspace)}</span><div className="recipe-name-with-loss"><button className="recipe-name-button" aria-label={line.recipe_id?`${prepOpen?'收合':'展開'}${name}配件`:`編輯${name||'未命名品項'}`} aria-expanded={line.recipe_id?prepOpen:undefined} aria-controls={line.recipe_id?`recipe-component-${line.id}`:undefined} onClick={()=>line.recipe_id?setExpandedPrep(prepOpen?null:line.id):openLine(line)}><span>{name||'填寫品項'}{line.recipe_id&&<span className="recipe-tag">配件</span>}{!overview&&recipeNoteText(line,doc.notes)&&<small className="recipe-source-micro">{recipeNoteText(line,doc.notes)}</small>}</span>{line.recipe_id?(prepOpen?<ChevronDown size={15}/>:<ChevronRight size={15}/>):<ChevronRight size={15}/>}</button></div>
      <div className="recipe-quantity"><input data-quantity-id={line.id} aria-label={`${line.name}用量`} type="number" inputMode="decimal" min="0" value={line.quantity} placeholder="用量" onChange={e=>updateLine(line.id,{quantity:e.target.value})}/><select aria-label={`${line.name}單位`} value={measureUnit(line.unit)} onChange={e=>updateLine(line.id,{unit:e.target.value})}>{[...new Set([measureUnit(line.unit),...units])].map(u=><option key={u} value={u}>{u||'單位'}</option>)}</select>{renderLossLabel(line)}</div>
      <button className="recipe-compact-price" aria-label={`編輯${name}單價`} onClick={()=>openLine(line)}>{(overview||line.recipe_id)?(unitPrice===null?'—':unitPrice.toLocaleString('zh-TW',{maximumFractionDigits:4})):quoteAmount===null?'—':`NT$ ${quoteAmount.toLocaleString('zh-TW',{maximumFractionDigits:4})}／${quote.unit}`}<small>{(overview||line.recipe_id)?`元／${measureUnit(line.unit)}`:quote.content?`每 ${quote.unit} ${quote.content} ${quote.contentUnit}`:recipeUnit(quote.unit)===recipeUnit(line.unit)?'依使用量計價':'換算可後補'}</small></button>
      <div className="recipe-compact-cost" aria-live="polite"><strong>{result.amount===null?'—':result.amount.toLocaleString('zh-TW',{minimumFractionDigits:2,maximumFractionDigits:2})}</strong>{result.amount!==null&&!priceDrafts[line.id]&&workspace.recipes.find(r=>r.id===recipeId)?.cost?.lines.some(l=>l.id===line.id&&l.amount!==null)&&<small>沿用已存成本</small>}</div>
      {renderActions(line,index)}
      {!overview&&line.recipe_id&&prepOpen&&renderPrepDetails(line,result.amount)}
     </article>;
 };
 const yieldField=<label>{doc.kind==='prep'?'這批製成':overview?'製成量':'這份配方可做'}<div className="recipe-quantity"><input aria-label="製成量" type="number" inputMode="decimal" min="0" value={doc.yield} placeholder="製成數量" onChange={e=>onChange({yield:e.target.value})}/><select aria-label="製成單位" value={doc.unit} onChange={e=>onChange({unit:e.target.value})}>{[...new Set([doc.unit,...units])].map(u=><option key={u} value={u}>{u||'單位'}</option>)}</select></div></label>;
 const basicFields=<>
     <div className="recipe-basic-fields"><label>配方名稱<input placeholder="例如：大蒜美乃滋" value={overview?recipeDisplayName(doc):doc.name} maxLength={160} onChange={e=>onChange({name:e.target.value})}/></label>{doc.kind!=='prep'&&yieldField}{organizationFields}</div>
     <label className="recipe-source-field">原始食譜表連結 <small>選填</small><input aria-label="原始食譜表連結" type="url" inputMode="url" placeholder="貼上 Google 試算表或其他原始表格網址" maxLength={2048} value={doc.source_url||''} onChange={e=>onChange({source_url:e.target.value})}/>{doc.source_url?.trim()&&!sourceUrl?<small role="status">請貼上完整的 http:// 或 https:// 網址；可先儲存，稍後補齊。</small>:null}</label>
     {!embedded&&<details className="recipe-advanced-settings"><summary>其他設定</summary><div className="recipe-type-switch" aria-label="配方類型"><button aria-pressed={doc.kind==='dish'} onClick={()=>selectKind('dish')}>主食譜</button><button aria-pressed={doc.kind==='prep'} onClick={()=>selectKind('prep')}>配件</button></div>{doc.source_name&&<p className="recipe-source">匯入：{doc.source_name} · 請核對名稱、用量與製成量</p>}</details>}
 </>;
 return <div className={`recipe-editor recipe-flow-editor recipe-direct-editor${storeId?' recipe-sheet':''}${compact?' recipe-compact-editor':''}${embedded?' recipe-embedded-editor':''}${worksheet?' recipe-dish-editor':''}${inlineComponent?' recipe-tab-editor':''}`} ref={root}>
  {!inlineComponent&&<header className="recipe-editor-header">{!embedded&&<button className="recipe-back" disabled={locked} onClick={()=>void afterPrices(onBack)}><ArrowLeft size={18}/>{storeId?<span className="sr-only">{backLabel}</span>:backLabel}</button>}{storeId&&<>
    <h1>{recipeDisplayName(doc)||(doc.kind==='prep'?'新增配件':'新增食譜')}</h1>
    <span className="recipe-tag">{doc.kind==='prep'?'配件':'主食譜'}</span>
    <span className="recipe-branch">{storeName}</span>
    <div className="recipe-sheet-total">{sizeView.size?sizeView.size.label+' 單份成本':'總成本'}{summary.partial?'（部分）':''} <strong>{recipeMoney(summary.amount)}</strong></div>
   </>}<span className="recipe-save-state" role="status">{priceStorageError?'價格草稿尚未暫存':priceBusy?'儲存中…':status.includes('尚未暫存')?status:Object.keys(priceDrafts).length?'草稿已保留':status||'草稿已保留'}</span>
   <details className="recipe-editor-tools"><summary aria-label="更多食譜操作">⋯</summary><div>{storeId&&<button type="button" className="text-button" onClick={event=>{event.currentTarget.closest('details')?.removeAttribute('open');setBasicsOpen(true);}}>食譜設定</button>}{notesView.imported&&<button type="button" className="text-button" onClick={e=>{e.currentTarget.closest('details')?.removeAttribute('open');setOriginalOpen(true);}}>查看匯入原文</button>}{!embedded&&<button className="text-button" onClick={()=>void afterPrices(onCopy)} disabled={locked||readOnly}><Copy size={16}/>複製食譜</button>}{onFillPrices&&<button type="button" className="text-button" disabled={locked||readOnly} onClick={()=>void afterPrices(onFillPrices)}>{fillingPrices?'帶入中…':'補齊空白價格'}</button>}{onAttachComponents&&<button type="button" className="text-button" disabled={locked||readOnly} onClick={()=>void afterPrices(onAttachComponents)}>整理配件歸屬</button>}{tools}</div></details>
   {storeId&&<button type="button" className="shell-primary" disabled={locked||readOnly} onClick={()=>void afterPrices(onSave)}><Check size={18}/>{locked?'儲存中…':embedded?'儲存並帶回主表':'儲存'}</button>}
  </header>}
  {fillNotice&&<p className="recipe-fill-notice" role="status">{fillNotice}</p>}
  <fieldset className="recipe-edit-fields" disabled={locked||readOnly}><div className="recipe-editor-layout"><main className="recipe-main-column">
   {!inlineComponent&&<section className="recipe-panel recipe-basics" aria-label="配方資料">
    <div className="recipe-title-kind"><span className={`recipe-tag recipe-kind-${doc.kind}`}>{doc.kind==='prep'?'配件':'主食譜'}</span>{!embedded&&<h1>{overview?(recipeDisplayName(doc)||'新增食譜'):recipeDisplayName(doc)||(doc.kind==='prep'?'新增配件':'新增主食譜')}</h1>}{overview&&<button type="button" className="text-button" aria-label="食譜設定" onClick={()=>setBasicsOpen(true)}>食譜設定 <ChevronRight size={16}/></button>}{overview&&<div className="recipe-heading-cost"><small>{sizeView.size?`${sizeView.size.label} 單份成本${summary.partial?'（部分）':''}`:summary.partial?'總成本（部分）':'總成本'}</small><strong>{recipeMoney(summary.amount)}</strong></div>}</div>
    {embedded&&sourceUrl&&<a className="recipe-source-link" href={sourceUrl} target="_blank" rel="noopener noreferrer">↗ 查看原始試算表</a>}
    {movement&&<small className="recipe-price-change-note">價格異動 · {movement.count} 項 · {movement.percent===null?'待確認':`${movement.percent>=0?'+':''}${movement.percent.toFixed(1)}%`} · 原成本保留，請至成本異動提醒查看</small>}
    {!embedded&&<div className="recipe-recipe-meta"><span>{doc.category||doc.source_category||'待分類'}</span><span>{doc.kind==='prep'?'配件編號':'主食譜編號'} {savedCard?.recipe_code||'—'}</span><span>製成量 {doc.yield||'待填'} {doc.unit}</span>{sourceUrl&&<a href={sourceUrl} target="_blank" rel="noopener noreferrer">查看原始試算表 ↗</a>}</div>}

    {!overview?<details className="recipe-basic-settings" open={basicsOpen} onToggle={e=>setBasicsOpen(e.currentTarget.open)}><summary>{embedded?'修改配件名稱':'基本資料'}</summary>{basicFields}</details>:basicsOpen&&<RecipeModal title="食譜設定" className="recipe-settings-dialog" busy={locked} onClose={()=>setBasicsOpen(false)}><fieldset className="recipe-edit-fields recipe-settings-fields" disabled={locked||readOnly}>{basicFields}</fieldset><footer className="recipe-modal-footer"><button type="button" className="shell-primary" onClick={()=>setBasicsOpen(false)}>完成設定</button></footer></RecipeModal>}
{embedded&&<small className="recipe-code-slot">配件編號 {workspace.recipes.find(r=>r.id===recipeId)?.recipe_code||'—'}</small>}{embedded&&yieldHintControl}
   </section>}
   {inlineComponent&&<header className="recipe-component-heading"><h3>{recipeDisplayName(doc)} <span className="recipe-tag">配件</span></h3><button type="button" className="recipe-secondary" onClick={()=>setBasicsOpen(true)}>編輯配件資料</button></header>}
   {(inlineComponent||doc.kind==='prep')&&<div className="recipe-tab-summary">{yieldField}<span>{summary.partial?'已計入成本':'整批成本'} <strong>{recipeMoney(summary.amount)}</strong>{perUnit!==null&&<small>每 {doc.unit} {recipeUnitMoney(perUnit)}</small>}</span>{inlineComponent&&(()=>{const parent=workspace.recipes.find(row=>row.id===parentRecipeId),usage=parent?recipeUsageSummary(parent,recipeId):null;return <><span>本菜用量 <strong>{usage?.lines.length?usage.lines.map(line=>`${line.quantity||'待填'} ${line.unit}`).join(' ＋ '):'未設定'}</strong></span><span>使用成本 <strong>{usage?.lines.length?recipeMoney(usage.amount):'未計入'}</strong></span></>;})()}</div>}
   {inlineComponent&&basicsOpen&&<RecipeModal title="配件資料" busy={locked} onClose={()=>setBasicsOpen(false)}><fieldset className="recipe-edit-fields recipe-settings-fields" disabled={locked||readOnly}>{basicFields}</fieldset><footer className="recipe-modal-footer"><button type="button" className="shell-primary" onClick={()=>setBasicsOpen(false)}>完成設定</button></footer></RecipeModal>}
   {doc.kind==='prep'&&!inlineComponent&&!embedded&&<details className="recipe-portion recipe-flow-portion"><summary>取用試算</summary><label>每次取用<div className="recipe-quantity"><input aria-label="每次取用量" type="number" min="0" value={doc.portion_quantity||''} onChange={e=>onChange({portion_quantity:e.target.value})}/><input aria-label="取用單位" list={`recipe-units-${recipeId}`} value={doc.portion_unit||doc.unit} onChange={e=>onChange({portion_unit:e.target.value})}/></div></label><strong>{recipeMoney(portion)}</strong></details>}
   {sizeView.size&&<section className="recipe-panel recipe-size-picker" aria-label="牛排尺寸"><strong>選擇 OZ 尺寸</strong><div className="recipe-size-buttons">{sizeView.sizes.map(size=><button type="button" key={size.id} aria-pressed={size.id===sizeView.size?.id} onClick={()=>{setSizeId(size.id);setEditingLine(null);setLineAction(null);}}>{size.label}</button>)}</div><small>{sizeView.size.range&&`${sizeView.size.range} · `}計價重量 {sizeView.size.line.quantity||'待填'} {sizeView.size.line.unit} · 醬汁與配件共用</small><details open={!sizeView.base}><summary>肉品價格來源{sizeView.base?` · ${sizeView.base.name}`:''}</summary><label>肉品<select aria-label="尺寸共用肉品" value={recipeSizeBase(doc)?.id||''} onChange={e=>onChange({size_base_line_id:e.target.value})}><option value="" disabled>請選擇食材</option>{doc.lines.filter(line=>!recipeSizes(doc).some(size=>size.id===line.id)&&!line.recipe_id&&recipeUnit(line.unit)==='g').map(line=><option key={line.id} value={line.id}>{line.name}</option>)}</select></label></details></section>}
   <section className="recipe-panel recipe-ingredients" id={`recipe-usage-${recipeId}`} aria-label="食材與用量">
    <div className="recipe-section-heading"><h2>{doc.kind==='prep'?'配件配方':'主配方'} <span className="recipe-count">{displayDoc.lines.length} 項</span></h2>{overview?<button type="button" className="text-button" aria-label={usageOpen?'收合出餐用料':'展開出餐用料'} aria-expanded={usageOpen} onClick={()=>setUsageOpen(v=>!v)}>{usageOpen?'收合':'展開'} <ChevronDown size={16}/></button>:<button type="button" className="recipe-secondary" onClick={()=>beginPicking('all')}><Plus size={17}/>加入用料</button>}</div>
    <div hidden={overview&&!usageOpen}>
    {!worksheet&&ingredientPicker}
    {!worksheet&&doc.lines.length>0&&<div className={compact?'recipe-compact-head':'recipe-table-head'} aria-hidden="true">{compact?<><span className="recipe-code-slot">編號</span><span>品項</span><span>使用量</span><span>{overview?'單位成本':'進價／配件單價'}</span><span>使用成本</span><span/></>:<><span>品項</span><span>食譜使用量</span><span>進價與包裝</span><span>使用成本</span><span/></>}</div>}
    <div className="recipe-formula-scroll">{worksheet&&<div className="recipe-inline-head recipe-head-with-code" aria-hidden="true"><span>品號</span><span>食材／配件</span><span className="recipe-amount-heading">用量 <span>單位</span></span><span>{storeId?'單位成本':'進價'}</span><span>使用成本</span><span/></div>}<div className="recipe-rows">{displayDoc.lines.map((line,index)=>worksheet?renderLine(line,index):renderUsageLine(line,index))}</div></div>
    {storeId&&!readOnly&&<div className="recipe-formula-scroll" ref={entryRef}>
     <div hidden={!showEntry&&doc.lines.length>0}><div className="recipe-row-main recipe-row-with-code">
      <span className="recipe-material-code">—</span>
      <div className="recipe-row-name">
       <RecipeIngredientQuickPick catalog={sharedCatalog} key={entryKey} label="輸入食材或配件關鍵字" name="" storeId={storeId}
        options={ingredients} preparations={prepChoices} choosePrep={placePrep} choose={placeEntry} disabled={locked}
        createPrep={onCreatePrep?name=>void afterPrices(()=>onCreatePrep(name)):undefined}
        create={workspace.can_price?onCreateIngredient:undefined}/>
      </div>
     </div></div>
     <button type="button" className="recipe-secondary recipe-next-entry" disabled={locked}
      onClick={()=>{setShowEntry(true);requestAnimationFrame(()=>entryRef.current?.querySelector('input')?.focus());}}><Plus size={17}/>輸入下一項</button>
    </div>}
    {!storeId&&!doc.lines.length&&<div className="recipe-empty"><BookOpen size={28}/><p>先加入第一項食材</p></div>}
    {compact&&!overview&&<small>點單價補充價格與換算，缺少資料仍可儲存。</small>}
    {canUndo&&<div className="recipe-undo" role="status">已移除此項食材<button className="text-button" onClick={undo}>復原</button></div>}
    {worksheet&&!storeId&&<div className="recipe-add-buttons"><button type="button" className="recipe-secondary recipe-add-usage" onClick={()=>beginPicking('products')}><Plus size={17}/>加入食材</button><button type="button" className="recipe-secondary recipe-add-usage" onClick={()=>beginPicking('prep')}><Plus size={17}/>加入配件</button></div>}
    </div>
   </section>
   {worksheet&&components.length>0&&<section className="recipe-panel recipe-component-tabs" aria-label="配件組成">
    <div className="recipe-section-heading"><h2>配件組成</h2><small>隨主食譜一起儲存</small></div>
    <div className="recipe-component-tablist" role="tablist" aria-label="選擇配件">{components.map(component=>{
     const usage=recipeUsageSummary(editedRoot,component.id);
     const active=selectedComponent?.id===component.id;
     return <button type="button" key={component.id} role="tab" aria-label={component.name} id={`component-tab-${recipeId}-${component.id}`} aria-controls={`component-panel-${recipeId}`} aria-selected={active} onClick={()=>setExpandedPrep(active?null:component.id)}>
      <small>{component.recipe?.recipe_code||'—'}</small><span>{component.name}</span>
      <small>{usage.lines.length?`本菜用量 ${usage.lines.map(line=>[line.quantity||'—',measureUnit(line.unit)].join(' ')).join(' ＋ ')}`:component.uses.length?'計入上層配件':'未設定使用量'}</small>
      <small>使用成本 {recipeMoney(usage.amount)}</small><span>{active?'收合':'展開'} <ChevronDown size={15}/></span>
     </button>;
    })}</div>
    {selectedComponent&&<div role="tabpanel" id={`component-panel-${recipeId}`} aria-labelledby={`component-tab-${recipeId}-${selectedComponent.id}`}>
     {!readOnly&&Array.from(removalParents,([parentId,parent])=>{
      const baseUsed=parent.lines.some(line=>line.recipe_id===selectedComponent.id&&line.id===parent.size_base_line_id);
      return <button type="button" key={parentId} className="recipe-secondary rd-danger"
       disabled={locked||baseUsed||(parentId!==recipeId&&!onEditParent)}
       onClick={()=>setRemoval({componentId:selectedComponent.id,parentId})}>
       {baseUsed?'請先變更份量基準':parentId===recipeId?'從本食譜移除配件':`從「${parent.name}」移除配件`}
      </button>;
     })}
     {removalParent&&removal&&<RecipeModal title={`移除「${selectedComponent.name}」？`} onClose={()=>setRemoval(null)}>
      <p>將從「{removalParent.name}」移除此配件及其用量。配件原始配方會保留。</p>
      {removal.parentId!==recipeId&&<p>儲存後，其他使用「{removalParent.name}」的食譜也會受影響。</p>}
      <footer className="recipe-modal-footer">
       <button type="button" className="recipe-secondary" onClick={()=>setRemoval(null)}>取消</button>
       <button type="button" className="shell-primary" disabled={locked||readOnly} onClick={detachComponent}>確認移除</button>
      </footer>
     </RecipeModal>}
     {selectedComponent.recipe?(renderComponent?renderComponent(selectedComponent.id):<p>配件組成：{selectedComponent.recipe.document.lines.map(line=>line.name).join('、')}</p>):<p>找不到此配件，已保存成本保留。<button type="button" className="text-button" onClick={()=>{const usage=doc.lines.find(line=>line.recipe_id===selectedComponent.id);if(usage)openLine(usage);}}>選擇配件來源</button></p>}
     {!doc.lines.some(line=>line.recipe_id===selectedComponent.id)&&selectedComponent.recipe&&<button type="button" className="recipe-secondary" onClick={()=>add(selectedComponent.recipe!.document.name,selectedComponent.recipe!.document.unit,undefined,selectedComponent.id)}>加入主配方並設定用量</button>}
    </div>}
   </section>}

   {(notesView.text||methodEditing)?<section className="recipe-panel recipe-visible-methods" aria-label="食譜做法"><header><h3>做法</h3><div>{sourceUrl&&inlineComponent&&<a href={sourceUrl} target="_blank" rel="noopener noreferrer">查看原始食譜 ↗</a>}<button type="button" className="recipe-secondary" disabled={locked||readOnly} onClick={()=>{setMethodEditing(value=>!value);setMethodsOpen(true);}}>{methodEditing?'完成做法編輯':'編輯做法'}</button>{!methodEditing&&<button type="button" className="text-button" aria-expanded={methodsOpen} onClick={()=>setMethodsOpen(value=>!value)}>{methodsOpen?'收合做法':'展開做法'}</button>}</div></header>{methodEditing?<label>做法與重點備註<textarea aria-label="做法與重點備註" rows={5} value={notesView.text} onChange={e=>onChange({notes:recipeUpdateNotes(doc.notes,e.target.value)})}/></label>:methodsOpen&&<p>{notesView.text}</p>}</section>:!readOnly&&<button type="button" className="recipe-secondary recipe-add-method" disabled={locked} onClick={()=>setMethodEditing(true)}>＋ 新增做法</button>}
  </main>{!inlineComponent&&<aside className="recipe-cost-column" aria-label="配方照片">
   <details className="recipe-panel recipe-notes"><summary><span>配方照片 <small>選填</small></span><ChevronDown size={18}/></summary><label>配方照片<input type="file" accept="image/*" onChange={e=>{const file=e.target.files?.[0];if(!file)return;if(file.size>1000000){setPhotoError('請選擇 1MB 以下的照片。');return;}const reader=new FileReader();reader.onload=()=>{onChange({photo:String(reader.result)});setPhotoError('');};reader.readAsDataURL(file);}}/></label>{photoError&&<p role="alert">{photoError}</p>}{doc.photo&&<><img className="recipe-photo" src={doc.photo} alt="配方照片"/><button className="text-button" onClick={()=>onChange({photo:undefined})}>移除照片</button></>}</details>
  </aside>}</div>
  <datalist id={`recipe-units-${recipeId}`}>{units.map(unit=><option key={unit} value={unit}/>)}</datalist>
  {priceStorageError&&<p className="recipe-inline-error" role="alert">{priceStorageError}<button type="button" className="text-button" onClick={()=>{try{downloadDraftRecovery({recipeId,document:doc,priceDrafts:priceDraftRef.current});}catch{setPriceStorageError('救援檔下載失敗，請保持此頁並重試。');}}}>下載目前食譜與價格救援檔</button></p>}
  {priceErrors._save&&<p className="recipe-inline-error" role="alert">{priceErrors._save}</p>}
  </fieldset>{fieldFlow}{!storeId&&!inlineComponent&&<><footer className="recipe-footer"><div>{storeId&&<strong>{summary.partial?'已計入成本':'總成本'} {recipeMoney(summary.amount)} </strong>}<small role="status" aria-live="polite">{priceStorageError?'價格草稿尚未暫存':status.includes('尚未暫存')||status.startsWith('尚未同步')?status:priceBusy?'儲存中…':Object.keys(priceDrafts).length?'草稿已保留':status}</small></div><button className="recipe-secondary" onClick={()=>void afterPrices(onBack)}>{embedded?'返回主食譜':backLabel}</button><button className="shell-primary" disabled={locked||readOnly} onClick={()=>void afterPrices(onSave)}><Check size={18}/>{fillingPrices?'帶入中…':locked?'儲存中…':embedded?'儲存並帶回主表':'儲存全部'}</button></footer></>}
  {worksheet&&picking&&<RecipeModal title={kind==='prep'?'加入配件':'加入食材'} onClose={()=>setPicking(false)}>{ingredientPicker}{picked&&<section className="recipe-picker-selection"><h3>{picked.name}</h3><div className="recipe-picker-usage"><label>本食譜使用量<input aria-label="新增使用量" type="number" min="0" inputMode="decimal" value={pickedQuantity} onChange={e=>setPickedQuantity(e.target.value)}/></label><label>單位<select aria-label="新增使用單位" value={picked.unit} onChange={e=>setPicked({...picked,unit:e.target.value})}>{[...new Set([picked.unit,...units])].map(u=><option key={u}>{u}</option>)}</select></label><div><small>本項成本</small><strong>{recipeMoney(pickedCost)}</strong></div></div>{picked.recipe_id&&(()=>{const child=workspace.recipes.find(r=>r.id===picked.recipe_id);return child&&<details><summary>預覽配件配方</summary>{child.document.lines.map(l=><p key={l.id}>{l.name}　{l.quantity} {l.unit}</p>)}</details>;})()}<footer className="recipe-modal-footer"><button className="recipe-secondary" onClick={()=>setPicking(false)}>取消</button><button className="shell-primary" disabled={locked||readOnly} onClick={()=>add(picked.name,picked.unit,picked.product_id,picked.recipe_id,picked.ingredient_id,pickedQuantity)}>{picked.recipe_id?'加入配件':doc.kind==='prep'?'加入配方':'加入主配方'}</button></footer></section>}</RecipeModal>}
  {originalOpen&&<RecipeModal title="匯入原文" onClose={()=>setOriginalOpen(false)}><pre className="recipe-original-text">{notesView.original}</pre></RecipeModal>}
  {editingLine&&doc.lines.some(l=>l.id===editingLine)&&<RecipeModal title="編輯品項" busy={false} onClose={()=>void afterPrices(()=>setEditingLine(null))}>
   {(()=>{const line=doc.lines.find(l=>l.id===editingLine)!;const options=recipePrepOptions(line,workspace,[recipeId,...excludedRecipeIds]);const current=workspace.recipes.find(r=>r.id===line.recipe_id);return (options.length>0||current)&&<section className="recipe-prep-source">
    <label>使用配件成本<select aria-label={`${line.name}配件成本來源`} value={line.recipe_id||''} disabled={locked} onChange={e=>linkPrep(line,e.target.value)}><option value="" disabled>選擇配件配方</option>{options.map(r=><option value={r.id} key={r.id}>{r.document.name}{doc.lines.some(other=>other.id!==line.id&&other.recipe_id===r.id)?'（已列入，選取後合併）':''} · 製成 {r.document.yield||'待填'} {r.document.unit}{recipeUnit(r.document.unit)!==recipeUnit(line.unit)?' · 需確認換算':''} · {r.updated_at?.slice(0,10)||''}</option>)}</select></label>
    <small>{current?`成本來自「${current.document.name}」：整批成本 ÷ ${current.document.yield||'待填'} ${current.document.unit}，依本表使用量計算。`:'保留本行名稱與用量；若此配件已另列一行，會合併為本行，成本只算一次。'}</small>
    {current&&onOpenPrep&&<button type="button" className="text-button" onClick={()=>void afterPrices(()=>{setEditingLine(null);onOpenPrep(current.id);})}>查看配件配方</button>}
   </section>;})()}
   <div className="recipe-ingredient-modal-body">{renderLine(displayDoc.lines.find(l=>l.id===editingLine)!,displayDoc.lines.findIndex(l=>l.id===editingLine))}</div>
   <footer className="recipe-modal-footer"><button className="shell-primary" disabled={locked} onClick={()=>void afterPrices(()=>setEditingLine(null))}>完成編輯</button></footer>
  </RecipeModal>}
 </div>;
}
