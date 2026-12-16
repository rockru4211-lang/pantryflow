'use client';
import WorkspaceEditDialog from './workspace-edit-dialog';
import './code-management.css';

import {useCallback, useEffect, useRef, useState, type ReactNode} from 'react';
import {ArrowLeft, Upload, X} from 'lucide-react';
import {readPurchaseCatalogCodes} from '@/lib/purchase-catalog-code-reader';
import {supabase} from '@/lib/supabase-browser';
import {appError, readWorkspace, writeOperation, type AppStore} from '@/lib/app-workspace';
import {emptyRecipe, linkRecipePreps, recipeDisplayName, recipeComponents, recipeIngredientOptions, retainRecipeComponentOrder, type RecipeCard, type RecipeDocument, type RecipeWorkspace} from '@/lib/recipe-cost';
import {recipeFillBlankPrices,recipeCommitPrices,recipeLocalDraftWorkspace,recipeEditorRecipeIds,recipeMergePickerWorkspace,type RecipePriceDraft} from '@/lib/recipe-price-draft';
import {RecipeDraftBook, importRecipeFiles} from '@/lib/recipe-drafts';
import {downloadDraftRecovery} from '@/lib/draft-download';
import RecipeEditor from './recipe-editor';

import RecipeModal from './recipe-modal';
import RecipeAttachModal from './recipe-attach-modal';
import {attachRecipeComponents,type RecipeAttachment} from '@/lib/recipe-attachment';
import RecipeCostReview from './recipe-cost-review';
import RecipeDirectory from './recipe-directory';
import RecipeDetail from './recipe-detail';
import {RecipeFlowEditor} from './field-recipes';
import {canData} from '@/lib/data-access';
import {recipeComponentEditPath} from '@/lib/recipe-component-edit';
import {recipeSeasons,recipeCategory,type RecipeLifecycle} from '@/lib/recipe-organization';
import './recipes.css';

const blankWorkspace:RecipeWorkspace={recipes:[],products:[],prices:[],purchaseCatalogCodes:{},can_price:false};
type Props={initialRecipeId?:string;initialSearch?:string;store:AppStore;userId:string;onBack:()=>void;onPrices?:()=>void;toolsActions?:ReactNode;toolsMoreActions?:ReactNode;draftContent?:ReactNode;registerPrepareTools?:(handler:(()=>Promise<boolean>)|null)=>void;registerLeave?:(handler:(()=>Promise<boolean>)|null)=>void};
type ParentRecipe={id:string;child:string;attachNew:boolean};


export default function RecipesWorkspace(props:Props){return <RecipeWorkspaceSession key={`${props.userId}:${props.store.id}`} {...props}/>;}

function RecipeWorkspaceSession({initialRecipeId,initialSearch,store,userId,toolsActions,toolsMoreActions,draftContent,registerLeave,registerPrepareTools}:Props){
 const [cloud,setCloud]=useState<RecipeWorkspace>(blankWorkspace),[loaded,setLoaded]=useState(false),[error,setError]=useState('');
 const [,render]=useState(0),[book,setBook]=useState<RecipeDraftBook|null>(null);
 const [filter,setFilter]=useState<'dish'|'changes'>('dish');
 const [directoryTab,setDirectoryTab]=useState<RecipeLifecycle|'all'|'draft'>('all');
 const [discarding,setDiscarding]=useState<RecipeCard|null>(null);
 const [parents,setParents]=useState<ParentRecipe[]>([]),[switching,setSwitching]=useState(false),[importing,setImporting]=useState(false);
 const transition=useRef(false),componentOpener=useRef<HTMLElement|null>(null),mounted=useRef(true);
 const [files,setFiles]=useState(()=>new Map<string,File>());
 const priceSavers=useRef(new Map<string,()=>Promise<boolean>>());
 const cloudRef=useRef(cloud);useEffect(()=>{cloudRef.current=cloud;},[cloud]);
 const [notice,setNotice]=useState('');
 const [viewing,setViewing]=useState(initialRecipeId||''),[focusComponent,setFocusComponent]=useState(''),[returnView,setReturnView]=useState('');
 const [attachParent,setAttachParent]=useState<string|null>(null);
 const [fillingPrices,setFillingPrices]=useState(false),[fillNotice,setFillNotice]=useState<{id:string;text:string}|null>(null);
 const draftKey=`recipe-draft:${userId}:${store.id}`;
 const readSequence=useRef(0),pricingFlight=useRef<Promise<Partial<RecipeWorkspace>>|null>(null);
 const [priceError,setPriceError]=useState('');
 const loadWorkspace=useCallback(async(target:RecipeDraftBook|null,refreshPrices=true)=>{
  const sequence=++readSequence.current;
  const saved=await readWorkspace<RecipeWorkspace>(store.id,'recipes.saved');
  if(!mounted.current||sequence!==readSequence.current)return saved;
  target?.refresh(saved);setCloud(previous=>({...previous,...saved,latest_costs:undefined,current_prices:undefined,prices:previous.prices,products:previous.products,ingredients:previous.ingredients,pricing_loaded:previous.pricing_loaded??false}));setLoaded(true);setError('');
  // Show saved costs immediately while the separate automatic trial refreshes.
  if(!refreshPrices)return {...cloudRef.current,...saved,prices:cloudRef.current.prices,products:cloudRef.current.products,ingredients:cloudRef.current.ingredients,pricing_loaded:cloudRef.current.pricing_loaded??false};
  // Price loading may fail independently. It never erases the saved recipe costs.
  if(!pricingFlight.current)pricingFlight.current=Promise.all([readWorkspace<Partial<RecipeWorkspace>>(store.id,'recipes.pricing'),readWorkspace<Partial<RecipeWorkspace>>(store.id,'recipes.catalog'),readPurchaseCatalogCodes(store.id).catch(()=>undefined)]).then(([prices,catalog,purchaseCatalogCodes])=>({...catalog,...prices,purchaseCatalogCodes:purchaseCatalogCodes??cloudRef.current.purchaseCatalogCodes??{}})).finally(()=>{pricingFlight.current=null;});
  try{
   const pricing=await pricingFlight.current,complete={...saved,...pricing,recipes:saved.recipes.map(card=>({...card,...pricing.latest_costs?.find(row=>row.id===card.id)}))};
   if(mounted.current&&sequence===readSequence.current){cloudRef.current=complete;setCloud(complete);setPriceError('');}
   return complete;
  }catch{
   if(mounted.current&&sequence===readSequence.current)setPriceError('最新價格尚未讀取，已保存成本仍保留，可稍後重試。');
   return saved;
  }
 },[store.id]);
 useEffect(()=>{
  mounted.current=true;
  if(store.role==='STAFF')return;
  let alive=true;
  void Promise.resolve().then(()=>{
  if(!alive)return;
  const next=new RecipeDraftBook(`${draftKey}:workspace-v2`,localStorage,async pending=>{
   const prices=(pending.extra?.prices||[]) as ReturnType<typeof recipeCommitPrices>;
   // Keep the original action/token when replaying a legacy pending request.
   const result=pending.extra?await writeOperation<{revision:number;cost:RecipeCard['cost'];accepted_lines:string[];ingredient_revisions:{id:string;revision:number}[]}>(store.id,'recipe.commit',{id:pending.id,revision:pending.revision,document:pending.document,prices:prices.map(price=>{const sent={...price};delete (sent as Partial<typeof sent>).draft_snapshot;return sent;})},pending.request,AbortSignal.timeout(12000)):
    {...await writeOperation<{revision:number;cost:RecipeCard['cost']}>(store.id,'recipe.save',{id:pending.id,revision:pending.revision,document:pending.document},pending.request,AbortSignal.timeout(12000)),accepted_lines:[],ingredient_revisions:[]};
   const savedCard:RecipeCard={recipe_code:cloudRef.current.recipes.find(card=>card.id===pending.id)?.recipe_code,id:pending.id,revision:result.revision,document:pending.document,cost:result.cost,cost_loaded:true,updated_at:new Date().toISOString()};
   cloudRef.current={...cloudRef.current,recipes:[savedCard,...cloudRef.current.recipes.filter(card=>card.id!==pending.id)]};
   setCloud(current=>({...current,recipes:[savedCard,...current.recipes.filter(card=>card.id!==pending.id)]}));
   const revisions=new Map(result.ingredient_revisions.map(row=>[row.id,row.revision]));
   cloudRef.current={...cloudRef.current,ingredients:cloudRef.current.ingredients?.map(row=>revisions.has(row.id)?{...row,revision:revisions.get(row.id)!}:row)};
   setCloud(current=>({...current,ingredients:current.ingredients?.map(row=>revisions.has(row.id)?{...row,revision:revisions.get(row.id)!}:row)}));
   const key=`${draftKey}:${pending.id}:prices`,remaining:Record<string,RecipePriceDraft>=JSON.parse(localStorage.getItem(key)||'{}');
   for(const price of prices)if(result.accepted_lines.includes(price.line_id)&&JSON.stringify(remaining[price.line_id])===price.draft_snapshot)delete remaining[price.line_id];
   if(Object.keys(remaining).length)localStorage.setItem(key,JSON.stringify(remaining));else localStorage.removeItem(key);
   window.dispatchEvent(new Event('recipe-prices-saved'));return result;
  },()=>{if(mounted.current)render(v=>v+1);},appError,(recipeId,document)=>({prices:recipeCommitPrices(document,cloudRef.current,JSON.parse(localStorage.getItem(`${draftKey}:${recipeId}:prices`)||'{}'))}));
  // Migrate the earlier single-recipe draft without deleting it until persistence succeeds.
  try{const raw=localStorage.getItem(draftKey);if(raw){const legacy=JSON.parse(raw);if(legacy.id&&legacy.document&&!next.drafts.has(legacy.id)){next.add(legacy.document,{id:legacy.id,revision:legacy.revision||0});const restored=next.drafts.get(legacy.id)!;restored.saved='';next.persist();}if(!next.storageError)localStorage.removeItem(draftKey);}}catch{setError('無法讀取上次的食譜草稿。');}
  setBook(next);
  void loadWorkspace(next).catch(e=>{if(mounted.current)setError(appError(e));});
  });
  return()=>{alive=false;mounted.current=false;};
 },[draftKey,store.id,store.role,loadWorkspace]);
 async function createRecipeIngredient(name:string,requestId:string){
  const {data,error}=await supabase.rpc('create_purchase_catalog_item' as never,{
   p_store_id:store.id,p_request_id:requestId,p_item:{item_name:name,category:'食材'},
  } as never).abortSignal(AbortSignal.timeout(15000));
  if(error)throw Error(error.message.includes('DUPLICATE_CATALOG_ITEM')?'已有相同的使用中品項，請選擇原 CP 品號。':appError(error));
  const code=(data as {item_name:string;item_code:string;source_row:number}[]|null)?.filter(row=>row.item_name===name).sort((a,b)=>b.source_row-a.source_row)[0]?.item_code;
  const refreshed=await loadWorkspace(book);
  const item=recipeIngredientOptions(refreshed).find(option=>option.ingredient_code===code);
  if(!item)throw Error('品項已建立，但品號尚未讀取，請重試。');
  return item;
 }
 const reload=useCallback(()=>loadWorkspace(book),[book,loadWorkspace]);
 const overlaid=book?.overlay(cloud)||cloud;
 const savedCards=new Map(cloud.recipes.map(card=>[card.id,card]));
 const workspace:RecipeWorkspace={...overlaid,recipes:overlaid.recipes.map(card=>{const saved=savedCards.get(card.id);return saved?{...card,approved_cost:{id:saved.approved_cost?.id||'',at:saved.updated_at,origin:'saved_version',document:saved.document,cost:saved.cost}}:card;})};
 const id=parents.at(-1)?.child||book?.active||'',draft=book?.drafts.get(id),doc=draft?.document;
 const editing=!!doc;
 const pickerFlight=useRef<Promise<Partial<RecipeWorkspace>>|null>(null);
 const loadPicker=useCallback(async()=>{
  if(!pickerFlight.current)pickerFlight.current=readWorkspace<Partial<RecipeWorkspace>>(store.id,'recipes.picker').finally(()=>{pickerFlight.current=null;});
  try{const catalog=await pickerFlight.current;if(!mounted.current)return;
   setCloud(current=>{const next=recipeMergePickerWorkspace(current,catalog);cloudRef.current=next;return next;});setPriceError('');
  }catch(e){if(mounted.current)setPriceError(appError(e));}
 },[store.id]);
 useEffect(()=>{
  if(editing&&loaded&&!cloud.pricing_loaded)void loadPicker();
 },[editing,loaded,cloud.pricing_loaded,loadPicker]);
 const registerPriceSave=(recipeId:string)=>(handler:(()=>Promise<boolean>)|null)=>{if(handler)priceSavers.current.set(recipeId,handler);else priceSavers.current.delete(recipeId);};
 const pendingPrices=useCallback((recipeId:string)=>{try{return Object.keys(JSON.parse(localStorage.getItem(`${draftKey}:${recipeId}:prices`)||'{}'));}catch{return ['unreadable'];}},[draftKey]);
 useEffect(()=>{
  registerLeave?.(async()=>{
   if(!book||transition.current||importing)return false;
   const prices=priceSavers.current.get(id);if(prices&&!await prices())return false;
   book.persist();return !book.storageError;
  });return()=>registerLeave?.(null);
 },[book,registerLeave,pendingPrices,importing,id]);
 useEffect(()=>{
  registerPrepareTools?.(async()=>{
   if(!book||transition.current||importing)return false;
   for(const save of priceSavers.current.values())if(!await save())return false;
   book.persist();return !book.storageError;
  });return()=>registerPrepareTools?.(null);
 },[book,registerPrepareTools,pendingPrices,importing,id]);
 useEffect(()=>{const warn=(e:BeforeUnloadEvent)=>{if(book&&([...book.drafts.keys()].some(key=>book.dirty(key)||pendingPrices(key).length)||importing))e.preventDefault();};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[book,pendingPrices,importing]);
 useEffect(()=>{if(!book)return;const refresh=()=>{if(!transition.current&&!book?.active)void reload().catch(()=>{});};window.addEventListener('focus',refresh);const timer=setInterval(refresh,30000);return()=>{window.removeEventListener('focus',refresh);clearInterval(timer);};},[book,reload]);
 function linkedDocument(document:RecipeDocument,recipeId:string){
  const linked=linkRecipePreps(document,workspace,[recipeId,...parents.map(p=>p.id)],pendingPrices(recipeId));
  return retainRecipeComponentOrder(linked,recipeId,workspace);
 }
 function open(document:RecipeDocument,card?:Pick<RecipeCard,'id'|'revision'>){
  if(!book)return;setReturnView(viewing);setFocusComponent('');setViewing('');const recipeId=book.add(document,card);const active=book.drafts.get(recipeId)!;
  book.edit(recipeId,linkedDocument(active.document,recipeId));setError('');setNotice('');
 }
 function change(patch:Partial<RecipeDocument>){if(book&&doc)book.edit(id,linkedDocument({...doc,...patch},id));}
 async function switchTab(next:string){
  if(!book||transition.current||parents.length)return;
  transition.current=true;setSwitching(true);
  try{
   // Incomplete prices stay in their recipe's local draft; they never block another tab.
   const prices=priceSavers.current.get(id);if(prices&&!await prices())return;
   book.persist();
   book.select(next);setError('');
  }finally{transition.current=false;setSwitching(false);}
 }
 async function returnToRecipe(){await switchTab('');if(!transition.current)setViewing(returnView);}
 async function editComponent(recipeId?:string,name=''){
  if(!book||transition.current||!doc)return;
  if(recipeId&&(recipeId===id||parents.some(p=>p.id===recipeId))){setError('此配件已在上層配方，無法重複引用。');return;}
  if(!parents.length)componentOpener.current=window.document.activeElement as HTMLElement|null;
  transition.current=true;setSwitching(true);
  try{
   const prices=priceSavers.current.get(id);if(prices&&!await prices())return;
   const card=recipeId?workspace.recipes.find(r=>r.id===recipeId):undefined;
   if(recipeId&&!card){setError('找不到這份配件，請重新同步後再試。');return;}
   const child=book.add(card?.document||{...emptyRecipe(),name,kind:'prep',yield:'',unit:'g'},card,false);
   if(!recipeId)book.edit(id,{...doc,component_order:[...new Set([...(doc.component_order||[]),child])]});
   setParents(previous=>[...previous,{id,child,attachNew:!recipeId}]);setError('');
   book.persist();
  }finally{transition.current=false;setSwitching(false);}
 }
 async function saveRecipeTree(recipeId:string){
  if(!book)return false;
  const visited=new Set<string>();
  const include=(key:string)=>{if(visited.has(key))return;visited.add(key);const card=workspace.recipes.find(row=>row.id===key);if(card&&!book.drafts.has(key))book.add(card.document,card,false);
   const document=book.drafts.get(key)?.document;
   for(const child of new Set([...(document?.lines.flatMap(line=>line.recipe_id?[line.recipe_id]:[])||[]),...(document?.component_order||[])]))include(child);
  };include(recipeId);return book.saveTree(recipeId,key=>pendingPrices(key).length>0);
 }
 async function returnFromComponent(){
  if(!book||!parents.length||!doc)return;
  const keep=priceSavers.current.get(id);if(keep&&!await keep())return;
  book.persist();if(book.storageError){setError(book.storageError);return;}
  const parent=parents[parents.length-1],prior=book.drafts.get(parent.id);
  if(prior){const lines=parent.attachNew&&!prior.document.lines.some(line=>line.recipe_id===id)?[...prior.document.lines,{id:crypto.randomUUID(),name:doc.name||'未命名配件',quantity:'',unit:doc.unit,recipe_id:id}]:prior.document.lines.map(line=>line.recipe_id===id?{...line,cost_revision:crypto.randomUUID()}:line);book.edit(parent.id,{...prior.document,lines});}
  setParents(current=>current.at(-1)?.child===id?current.slice(0,-1):current);
  setNotice('已返回主表，編輯內容保留在草稿；試算金額尚未儲存。');
 }
 async function finishComponent(){
  if(!book||transition.current||!parents.length||!doc)return;
  transition.current=true;setSwitching(true);
  try{
   const prices=priceSavers.current.get(id);if(prices&&!await prices())return;
   const untouched=draft?.revision===0&&!draft.pending&&!doc.name.trim()&&!doc.lines.length&&!doc.notes&&!doc.photo;
   if(!untouched&&!await saveRecipeTree(id)){setError(book.saveError||book.drafts.get(id)?.error||'尚未儲存，內容已保留在草稿。');return;}
   const parent=parents[parents.length-1];
   if(parent.attachNew&&!untouched&&!book.drafts.get(parent.id)?.document.lines.some(line=>line.recipe_id===id)){const prior=book.drafts.get(parent.id)!;book.edit(parent.id,{...prior.document,lines:[...prior.document.lines,{id:crypto.randomUUID(),name:doc.name,quantity:'',unit:doc.unit,recipe_id:id}]});}
   if(!parent.attachNew&&!untouched){const prior=book.drafts.get(parent.id)!;book.edit(parent.id,{...prior.document,lines:prior.document.lines.map(line=>line.recipe_id===id?{...line,cost_revision:crypto.randomUUID()}:line)});}
   if(untouched){book.drafts.delete(id);const prior=book.drafts.get(parent.id);if(prior)book.edit(parent.id,{...prior.document,component_order:prior.document.component_order?.filter(key=>key!==id)});book.persist();}
   setParents(previous=>previous.at(-1)?.child===id?previous.slice(0,-1):previous);setError('');void reload().catch(()=>{});
  }finally{transition.current=false;setSwitching(false);}
 }
 async function copy(){if(!book||!doc)return;book.persist();open({...doc,name:doc.name+'（副本）'});}
 async function upload(selected:File[]){
  if(!book||importing)return;setImporting(true);setError('');
  try{const {readRecipeFile}=await import('@/lib/recipe-import');const {readRecipeImage}=await import('@/lib/recipe-image-import');await importRecipeFiles(selected,book,workspace,file=>readRecipeFile(file,image=>readRecipeImage(image,store.id)),(key,file)=>setFiles(previous=>new Map(previous).set(key,file)));book.persist();}
  catch(e){setError(appError(e));}finally{setImporting(false);}
 }
 if(store.role==='STAFF')return <p role="alert">請使用主管或行政帳號建立食譜。</p>;
 const draftCards=editing?[]:workspace.recipes.filter(card=>book?.dirty(card.id)||pendingPrices(card.id).length||card.revision===0);
 function discardDraft(){
  if(!book||!discarding||transition.current||importing||store.access_mode==='VIEW'||!canData(store,'RECIPE',true))return;
  try{if(!book.drafts.has(discarding.id))book.add(discarding.document,discarding,false);book.discard(discarding.id,`${draftKey}:${discarding.id}:prices`);priceSavers.current.delete(discarding.id);setDiscarding(null);setError('');setNotice('草稿已刪除，已儲存的食譜與成本保留。');}catch(e){setError(e instanceof Error?e.message:appError(e));setDiscarding(null);}
 }
 const status=(recipeId:string)=>{
  if(book?.storageError)return '草稿尚未暫存，請保持此頁';
  const card=workspace.recipes.find(item=>item.id===recipeId);
  const related=[recipeId,...(card?recipeComponents(card,workspace).flatMap(item=>item.recipe?[item.recipe.id]:[]):[])];
  return related.some(key=>book?.busy(key))?'儲存中…':related.some(key=>book?.drafts.get(key)?.error)?`尚未同步：${related.map(key=>book?.drafts.get(key)?.error).find(Boolean)}`:related.some(key=>pendingPrices(key).length)?'草稿已保留':related.some(key=>book?.dirty(key))?'草稿尚未儲存':related.some(key=>{const saved=cloud.recipes.find(row=>row.id===key),preview=editorWorkspace.recipes.find(row=>row.id===key);return saved&&preview&&preview.cost.lines.some(line=>line.amount!==null&&saved.cost.lines.find(old=>old.id===line.id)?.amount==null);})?'試算金額尚未儲存':'已儲存';
 };
 const editorIds=editing?recipeEditorRecipeIds(workspace,book?.active||id,[id]):[];
 const localPrices:Record<string,Record<string,RecipePriceDraft>>={};
 for(const recipeId of editorIds)try{localPrices[recipeId]=JSON.parse(localStorage.getItem(`${draftKey}:${recipeId}:prices`)||'{}');}catch{/* The editor retains its existing draft. */}
 const editorWorkspace=recipeLocalDraftWorkspace(workspace,localPrices,editorIds);
 async function fillPrices(recipeId:string){
  if(!book||transition.current||!cloud.can_price)return;
  transition.current=true;setFillingPrices(true);setFillNotice(null);
  try{
   for(const save of priceSavers.current.values())if(!await save())return;
   const [pricing,catalog]=await Promise.all([readWorkspace<Partial<RecipeWorkspace>>(store.id,'recipes.pricing'),readWorkspace<Partial<RecipeWorkspace>>(store.id,'recipes.catalog')]);
   if(!mounted.current)return;
   const fresh={...cloudRef.current,...catalog,...pricing,recipes:cloudRef.current.recipes};
   const current=book.overlay(fresh);
   current.recipes=current.recipes.map(card=>{const saved=fresh.recipes.find(row=>row.id===card.id);return saved?{...card,approved_cost:{id:'',at:saved.updated_at,origin:'saved_version',document:saved.document,cost:saved.cost}}:card;});
   const existing:Record<string,Record<string,RecipePriceDraft>>={};
   for(const card of current.recipes)existing[card.id]=JSON.parse(localStorage.getItem(`${draftKey}:${card.id}:prices`)||'{}');
   const result=recipeFillBlankPrices(recipeId,current,existing);
   for(const [key,prices]of Object.entries(result.drafts)){
    const card=current.recipes.find(row=>row.id===key)!;
    if(!book.drafts.has(key))book.add(card.document,card,false);
    localStorage.setItem(`${draftKey}:${key}:prices`,JSON.stringify(prices));
   }
   cloudRef.current=fresh;setCloud(fresh);book.persist();
   window.dispatchEvent(new Event('recipe-prices-saved'));
   setFillNotice({id:recipeId,text:`已帶入 ${result.filled} 項，${result.missing} 項可手動補價`});
  }catch{setFillNotice({id:recipeId,text:'價格未能帶入，已填內容保留，可再次點選或手動補價。'});}
  finally{transition.current=false;if(mounted.current)setFillingPrices(false);}
 }
 async function applyAttachments(parentId:string,items:RecipeAttachment[]){
  if(!book||transition.current)throw Error('請等目前操作完成。');
  transition.current=true;setSwitching(true);
  try{
   for(const save of priceSavers.current.values())if(!await save())throw Error('裝置草稿尚未保留，請再試一次。');
   const current=book.overlay(cloudRef.current);
   const documents=attachRecipeComponents(parentId,items,current);
   book.applyDocuments(documents,current);
   for(const [key,document]of documents){
    const priceKey=`${draftKey}:${key}:prices`,prior:Record<string,RecipePriceDraft>=JSON.parse(localStorage.getItem(priceKey)||'{}');
    const retained=Object.fromEntries(Object.entries(prior).filter(([lineId])=>document.lines.some(line=>line.id===lineId&&!line.recipe_id)));
    localStorage.setItem(priceKey,JSON.stringify(retained));
   }
   window.dispatchEvent(new Event('recipe-prices-saved'));
   setParents([]);book.select(parentId);setError('');
   setNotice('配件已移入主食譜草稿；確認使用量後，按「儲存至食譜」。');
  }finally{transition.current=false;setSwitching(false);}
 }
 async function saveVisibleRecipe(){
  if(!book||!id||transition.current)return;
  transition.current=true;++readSequence.current;setSwitching(true);setError('');
  try{
   for(const keep of priceSavers.current.values())if(!await keep())return;
   if(!await saveRecipeTree(id)){setError(book.saveError||'尚未儲存，已填內容保留在草稿。');return;}
   const savedIds=new Set<string>();
   const collectSaved=(key:string)=>{if(savedIds.has(key))return;savedIds.add(key);const document=book.drafts.get(key)?.document;for(const child of new Set([...(document?.lines.flatMap(line=>line.recipe_id?[line.recipe_id]:[])||[]),...(document?.component_order||[])]))collectSaved(child);};
   collectSaved(id);
   for(const key of savedIds)if(!book.dirty(key)&&!pendingPrices(key).length)book.close(key);
   await loadWorkspace(book);book.select('');setViewing(id);setFilter('dish');setNotice(`已儲存至 ${store.name} 食譜列表；進價、單位與成本已保存。`);
  }catch(e){setError(appError(e));}finally{transition.current=false;setSwitching(false);}
 }
 function changeInlineComponent(recipeId:string,patch?:Partial<RecipeDocument>){
  if(!book||switching||importing||store.access_mode==='VIEW'||!canData(store,'RECIPE',true))return;
  const card=workspace.recipes.find(row=>row.id===recipeId);if(!card)return;
  if(!book.drafts.has(recipeId))book.add(card.document,card,false);
  if(patch){const current=book.drafts.get(recipeId)!;book.edit(recipeId,{...current.document,...patch});}
  const current=book.overlay(workspace);
  for(const [key,document]of recipeComponentEditPath(book.active,recipeId,current)){
   const saved=current.recipes.find(row=>row.id===key);if(!saved)continue;
   if(!book.drafts.has(key))book.add(saved.document,saved,false);
   book.edit(key,document);
  }
  render(value=>value+1);
 }
 const inlineComponent=(recipeId:string,path:string[]):ReactNode=>{
  const card=editorWorkspace.recipes.find(row=>row.id===recipeId);
  if(!card||path.includes(recipeId))return <p>無法展開重複引用的配件，原資料已保留。</p>;
  return <RecipeEditor onEditParent={changeInlineComponent} storeId={store.id} onCreateIngredient={createRecipeIngredient} parentRecipeId={path.at(-1)} key={recipeId} inlineComponent document={card.document} recipeId={recipeId} workspace={editorWorkspace} status={status(recipeId)} saving={switching} draftKey={`${draftKey}:${recipeId}:prices`} registerPriceSave={registerPriceSave(recipeId)} onChange={patch=>changeInlineComponent(recipeId,patch)} onPriceDraftChange={()=>changeInlineComponent(recipeId)} renderComponent={child=>inlineComponent(child,[...path,recipeId])} excludedRecipeIds={[...path,recipeId]} onBack={()=>{}} onCopy={()=>{}} onSave={()=>{}} onPrice={async()=>false} locked={switching||importing||fillingPrices} readOnly={store.access_mode==='VIEW'}/>;
 };
 const editor=(document:RecipeDocument,recipeId:string,embedded=false)=><RecipeEditor onEditParent={changeInlineComponent} storeId={store.id} onCreateIngredient={createRecipeIngredient} initialComponentId={!embedded?focusComponent:undefined} renderComponent={child=>inlineComponent(child,[recipeId])} organizationFields={!embedded&&store.role!=='STAFF'&&canData(store,'RECIPE',true)?<><label>分類<input aria-label="食譜分類" list="editor-recipe-categories" maxLength={100} value={document.category??document.source_category??''} placeholder="待分類" onChange={e=>change({category:e.target.value})}/><datalist id="editor-recipe-categories">{[...new Set(cloud.recipes.map(r=>recipeCategory(r.document)))].map(category=><option key={category} value={category}/>)}</datalist></label><label>適用季節<select aria-label="食譜季節" value={document.season||''} onChange={e=>change({season:e.target.value})}><option value="">未設定（可後補）</option>{recipeSeasons.map(value=><option key={value}>{value}</option>)}</select></label></>:undefined} fieldFlow={!embedded&&document.kind==='dish'&&cloud.recipes.some(r=>r.id===recipeId)?<RecipeFlowEditor key={recipeId} storeId={store.id} recipeId={recipeId} editable={!switching&&!importing&&store.role!=='STAFF'&&store.access_mode!=='VIEW'&&canData(store,'RECIPE',true)}/>:undefined} tools={!embedded?<>{importInput}{toolsActions}{toolsMoreActions}{document.kind==='prep'&&<button className="text-button" disabled={switching||importing||store.access_mode==='VIEW'} onClick={()=>setAttachParent('')}>移入主食譜</button>}</>:undefined} readOnly={store.access_mode==='VIEW'} key={recipeId} backLabel={returnView?"返回檢視":"返回列表"} draftKey={`${draftKey}:${recipeId}:prices`} registerPriceSave={registerPriceSave(recipeId)} document={document} recipeId={recipeId} workspace={editorWorkspace} status={status(recipeId)} saving={switching} onChange={change} onBack={()=>void (embedded?returnFromComponent():returnToRecipe())} onCopy={()=>void copy()} onSave={()=>void (embedded?finishComponent():saveVisibleRecipe())} onPrice={async()=>false} embedded={embedded} onAttachComponents={!embedded&&document.kind==='dish'?()=>setAttachParent(recipeId):undefined} onFillPrices={cloud.can_price?()=>void fillPrices(recipeId):undefined} fillingPrices={fillingPrices} fillNotice={fillNotice?.id===recipeId?fillNotice.text:''} locked={switching||importing||fillingPrices} onOpenPrep={componentId=>void editComponent(componentId)} onCreatePrep={name=>void editComponent(undefined,name)} excludedRecipeIds={parents.map(p=>p.id)}/>;
 const viewedCard=viewing?cloud.recipes.find(card=>card.id===viewing):undefined;
 const message=book?.storageError||error||draft?.error;
 function recoveryPrices(){const prices:Record<string,unknown>={};for(const card of workspace.recipes)try{prices[card.id]=JSON.parse(localStorage.getItem(`${draftKey}:${card.id}:prices`)||'{}');}catch{/* Preserve the workspace recovery even when a price draft is unreadable. */}return prices;}
 const errorPanel=message&&<div className="recipe-alert" role="alert"><span>{message}</span>{book?.storageError&&<button className="text-button" onClick={()=>{try{downloadDraftRecovery({key:book.key,workspace:book.snapshot(),storedPrices:recoveryPrices()});}catch{setError('救援檔下載失敗，請保持此頁並重試。');}}}>下載食譜草稿救援檔</button>}<button className="text-button" disabled={switching} onClick={()=>void (id?saveVisibleRecipe():reload()).catch(e=>setError(appError(e)))}>重試</button></div>;
 const importInput=<label className="recipe-secondary recipe-upload"><Upload size={18}/>{importing?'讀取中…':'匯入'}<input aria-label="匯入 Word、PDF 或圖片食譜" type="file" accept=".docx,.pdf,.jpg,.jpeg,.png,.webp" multiple disabled={importing||!loaded||switching||!!parents.length} onChange={e=>{const selected=Array.from(e.target.files||[]);if(selected.length)void upload(selected);e.target.value='';}}/></label>;
 const pendingImports=book?.imports.filter(item=>item.state!=='ready'||item.recipeIds.some(key=>book.dirty(key)||pendingPrices(key).length))||[];
 const importResults=!!book&&pendingImports.length>0&&<details className="recipe-import-results recipe-import-compact" open={importing||undefined}><summary>本次匯入：{pendingImports.filter(item=>item.state==='ready').length} 份已讀取{pendingImports.some(item=>item.state==='error')?` · ${pendingImports.filter(item=>item.state==='error').length} 份待重試`:''}<small>展開查看結果</small></summary>{pendingImports.map(item=><div className="recipe-import-result" key={item.id}><span><strong>{item.name}</strong><small>{item.state==='reading'?'正在讀取…':item.state==='error'?item.error:`${item.recipeIds.length} 個食譜／配件 · ${item.recipeIds.some(key=>book.dirty(key))?'草稿待同步':'已儲存'}`}</small></span><div>{item.state==='error'&&(files.has(item.id)?<button className="text-button" disabled={importing} onClick={()=>void upload([files.get(item.id)!])}>重試此檔</button>:<label className="text-button recipe-upload">重新選檔<input aria-label={`重新選取${item.name}`} type="file" accept=".docx,.pdf,.jpg,.jpeg,.png,.webp" disabled={importing} onChange={e=>{if(e.target.files?.[0]){book.removeImport(item.id);void upload([e.target.files[0]]);}e.target.value='';}}/></label>)}{item.state==='ready'&&<button className="text-button" disabled={importing||!!parents.length} onClick={()=>{const root=item.recipeIds.find(key=>book.drafts.get(key)?.document.kind==='dish')||item.recipeIds[0];void switchTab(root);}}>編輯</button>}<button className="recipe-icon-button" aria-label={`移除${item.name}匯入結果`} title="只移除結果列，保留已建立的食譜" disabled={importing} onClick={()=>book.removeImport(item.id)}><X size={14}/></button></div></div>)}</details>;
 return <div className="recipe-workspace">


  {discarding&&<RecipeModal title={`刪除「${recipeDisplayName(discarding.document)||'未命名食譜'}」草稿？`} onClose={()=>setDiscarding(null)}><p>{cloud.recipes.some(r=>r.id===discarding.id)?'只捨棄未儲存的修改，原食譜與已儲存成本保留。':'此草稿將移除；共用配件會保留。'}</p><div className="recipe-actions"><button className="recipe-secondary" onClick={()=>setDiscarding(null)}>取消</button><button className="recipe-secondary rd-danger" onClick={discardDraft}>刪除草稿</button></div></RecipeModal>}
  {attachParent!==null&&<RecipeAttachModal workspace={workspace} initialParent={attachParent} onClose={()=>setAttachParent(null)} onApply={applyAttachments}/>}
  {!doc&&<>{errorPanel}{importResults}</>}
  {doc&&<WorkspaceEditDialog title={doc.kind==='prep'?'編輯配件':'編輯食譜'} busy={switching||importing||fillingPrices||parents.length>0} onClose={()=>void returnToRecipe()} wide>{!parents.length&&errorPanel}{priceError&&<p role="status" className="recipe-muted">食材清單尚未讀取，已儲存成本保留。<button className="text-button" onClick={()=>void loadPicker()}>重新讀取食材</button></p>}
  {notice&&doc&&<p className="recipe-save-success" role="status">{notice}</p>}
  {importResults}

  {editor(book!.drafts.get(book!.active)!.document,book!.active)}{parents.length>0&&<RecipeModal title={doc.name||'新增配件'} busy={false} onClose={()=>void returnFromComponent()} returnFocus={componentOpener}>{errorPanel}{parents.length>1&&<small className="recipe-component-path">{parents.map(p=>book?.drafts.get(p.id)?.document.name).join(' ／ ')} ／ {doc.name||'新增配件'}</small>}{editor(doc,id,true)}</RecipeModal>}</WorkspaceEditDialog>}{!doc&&<>
   {filter!=='dish'&&<button className="recipe-back" onClick={()=>setFilter('dish')}><ArrowLeft size={18}/>返回食譜總表</button>}
   {notice&&<p className="recipe-save-success" role="status">✓ {notice}</p>}
   {filter==='dish'&&priceError&&<p role="status" className="recipe-muted">{priceError} <button className="text-button" onClick={()=>void loadWorkspace(book,true).catch(e=>setError(appError(e)))}>重新讀取價格</button></p>}
   {filter==='changes'&&<>
   {loaded&&<button className="recipe-secondary" onClick={()=>void loadWorkspace(book,true).catch(e=>setError(appError(e)))}>檢查價格異動</button>}
   {loaded&&cloud.pricing_loaded&&<RecipeCostReview store={store} workspace={cloud} beforeReview={async()=>true} reload={reload}/>}
   {priceError&&<p role="status" className="recipe-muted">{priceError} <button className="text-button" onClick={()=>void loadWorkspace(book,true).catch(e=>setError(appError(e)))}>重新讀取價格</button></p>}
   </>}
   {!loaded&&!error?<p role="status">正在讀取已保存成本…</p>:filter==='changes'?null:<RecipeDirectory initialStatus={directoryTab} onStatusChange={setDirectoryTab} initialSearch={initialSearch} store={store} drafts={draftCards} draftContent={draftContent} onDiscard={setDiscarding} recipes={cloud.recipes} workspace={cloud} onReview={()=>setFilter('changes')} headerActions={<><button className="recipe-secondary" onClick={()=>setFilter('changes')}>價格異動</button></>} loaded={loaded} reload={reload} beforeUpdate={ids=>!ids.some(key=>book?.dirty(key)||book?.busy(key)||pendingPrices(key).length)} onNew={(kind='dish')=>open({...emptyRecipe(),kind})} onView={recipe=>{setViewing(recipe.id);setNotice('');}} onOpen={recipe=>open(recipe.document,recipe)} actions={<>{importInput}{toolsActions}</>} moreActions={<>{toolsMoreActions}<button className="text-button" disabled={switching||importing||store.access_mode==='VIEW'} onClick={()=>setAttachParent('')}>加入配件</button></>}/>}
   {loaded&&viewing&&!viewedCard&&<p role="status" className="recipe-muted">這筆食譜目前無法查看。<button type="button" className="text-button" onClick={()=>setViewing('')}>關閉提示</button></p>}
   {viewedCard&&<RecipeDetail key={viewedCard.id} card={viewedCard} workspace={cloud} store={store} reload={reload} beforeUpdate={()=>!book?.dirty(viewedCard.id)&&!book?.busy(viewedCard.id)&&!pendingPrices(viewedCard.id).length} onBack={()=>{setViewing('');setNotice('');}} onEdit={componentId=>{open(viewedCard.document,viewedCard);setFocusComponent(componentId||'');}}/>}
  </>}
 </div>;
}
