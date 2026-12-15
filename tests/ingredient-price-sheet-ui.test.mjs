import * as measure from '../lib/measure-unit.ts';
import test from 'node:test';
import {createRequire} from 'node:module';
import * as XLSX from 'xlsx';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import React from 'react';
import ts from 'typescript';
import * as model from '../lib/ingredient-price-sheet.ts';
import * as sourceAge from '../lib/ingredient-source-age.ts';
import * as catalog from '../lib/ingredient-catalog.ts';
import * as codes from '../lib/ingredient-code.ts';
import * as stockDisplay from '../lib/backoffice-stock-display.ts';
import {drinkPosFormats} from '../lib/pos-cost.ts';
import {recipeUnit} from '../lib/recipe-model.ts';
import {SUPPLIER_CATEGORIES} from '../lib/supplier-categories.ts';
const source=readFileSync(new URL('../app/pilot/ingredient-price-sheet.tsx',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replace('export default function','function');
const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText;
const supplySource=readFileSync(new URL('../app/pilot/ingredient-hub-records.tsx',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replaceAll('export function','function');
const supplyCode=ts.transpileModule(supplySource,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText;
const row={id:'m',name:'奶油',source:'請購表：2026/09食材',effective_date:'2026-09-10',unit:'g',cost_price:.28,review_status:'confirmed',revision:1,aliases:[{id:'a',name:'奶油塊'},{id:'b',name:'無鹽牛油'}],supplier_key:'id:s',supplier_id:'s',supplier_name:'甲商',sources:[]};
function harness(extra={},supply=false,spreadsheet=XLSX){const hooks=[],calls=[],storage=new Map();let i=0;const scope={...measure,...sourceAge,ReviewedIngredientQueue:"ReviewedIngredientQueue",SUPPLIER_CATEGORIES,useMemo:fn=>fn(),WorkDayPicker:"WorkDayPicker",WorkspaceEditDialog:"WorkspaceEditDialog",require:id=>id==='xlsx'?spreadsheet:createRequire(import.meta.url)(id),React,Error,Fragment:React.Fragment,...model,...catalog,...codes,...stockDisplay,drinkPosFormats,recipeUnit,usePosCostMappings:()=>({rows:[],ready:true}),DrinkPosFields:'DrinkPosFields',PosMappingEditor:'PosMappingEditor',RecipeRowMenu:({children})=>children,RecipeModal:({children})=>children,crypto,setTimeout:()=>0,clearTimeout,localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},window:{confirm:()=>true,addEventListener(){},removeEventListener(){}},useState:v=>{const n=i++;if(!(n in hooks))hooks[n]=typeof v==='function'?v():v;return [hooks[n],v=>hooks[n]=typeof v==='function'?v(hooks[n]):v];},useRef:v=>{const n=i++;return hooks[n]||(hooks[n]={current:v});},useEffect:()=>{}};runInNewContext(supply?supplyCode:code,scope);const props={members:[row],code:"CP-0001",supplier:"甲商",label:row.name,onClose(){},data:{...model.emptyPriceSheet,ingredients:[row],suppliers:[{id:'s',name:'甲商'}],can_price:true,...extra},loaded:true,failed:false,canExport:true,draftKey:'test',save:async(...args)=>{calls.push(args);}};const render=()=>{i=0;return supply?scope.SupplyRecords(props):scope.IngredientPriceSheet(props);};return {render,calls,props};}
function all(node,predicate){if(!node)return [];if(Array.isArray(node))return node.flatMap(v=>all(v,predicate));if(typeof node!=='object')return [];return [...(predicate(node)?[node]:[]),...all(node.props?.children,predicate)];}
const text=n=>Array.isArray(n)?n.map(text).join(''):typeof n==='object'&&n?text(n.props?.children):String(n??'');
async function flush(){for(let i=0;i<100;i++)await Promise.resolve();}
const button=(tree,label)=>all(tree,n=>n.type==='button'&&text(n)===label)[0];
test('price edit opens the single item dialog and preserves blank price',async()=>{const h=harness();button(h.render(),'編輯食材').props.onClick();let tree=h.render();assert.equal(all(tree,n=>n.props?.className==='ingredient-single-edit-modal').length,1);all(tree,n=>n.props?.['aria-label']==='確認價格')[0].props.onChange({target:{value:''}});await button(h.render(),'儲存修改').props.onClick();await flush();assert.equal(h.calls.length,1);assert.equal(h.calls[0][0],'save');assert.equal(h.calls[0][1].cost_price,null);assert.equal(h.calls[0][1].supplier_id,'s');});
test('supplier stop sends scope and replacement only after confirmation',async()=>{const h=harness({},true);button(h.render(),'停供').props.onClick();await flush();assert.equal(h.calls.length,0);const input=all(h.render(),n=>n.type==='input'&&n.props.maxLength===1000)[0];input.props.onChange({target:{value:'替代奶油／乙商'}});await button(h.render(),'儲存紀錄').props.onClick();await flush();assert.equal(h.calls[0][0],'stop');assert.equal(h.calls[0][1].supplier_key,'id:s');assert.equal(h.calls[0][1].reason,'停止供貨');assert.equal(h.calls[0][1].replacement,'替代奶油／乙商');});
test('item supply action shows original reason and requires restore explanation',async()=>{const h=harness({supply_states:[{ingredient_id:'m',supplier_key:'id:s',supplier_name:'甲商',stopped:true,reason:'品質不佳',disposition:'不建議再採購',note:'退貨兩次',replacement:'候選品',revision:1,updated_at:'2026-10-08'}]},true);assert(text(h.render()).includes('品質不佳'));button(h.render(),'恢復').props.onClick();assert.equal(button(h.render(),'儲存紀錄').props.disabled,true);assert.equal(h.calls.length,0);all(h.render(),n=>n.type==='textarea')[0].props.onChange({target:{value:'重新試用合格'}});await button(h.render(),'儲存紀錄').props.onClick();await flush();assert.equal(h.calls[0][0],'restore');assert.equal(h.calls[0][1].note,'重新試用合格');assert.equal(h.calls[0][1].replacement,'候選品');});

test('partial save retry does not resend successful rows and retains request identity',async()=>{const h=harness({ingredients:[row,{...row,id:'n',name:'麵粉'}]});const requests=[];let fail=true;h.props.save=async(a,d,id)=>{requests.push({a,d,id});if(d.id==='n'&&fail)throw Error('network');};button(h.render(),'編輯全部').props.onClick();for(let i=0;i<2;i++)all(h.render(),n=>n.props?.['aria-label']==='確認價格')[i].props.onChange({target:{value:'0.5'}});await button(h.render(),'儲存修改').props.onClick();await flush();assert.equal(requests.length,2);fail=false;await button(h.render(),'儲存修改').props.onClick();await flush();assert.equal(requests.length,3);assert.equal(requests[2].d.id,'n');assert.equal(requests[2].id,requests[1].id);});
function file(rows){const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet(rows),'價格');const bytes=XLSX.write(book,{type:'buffer',bookType:'xlsx'});return {arrayBuffer:async()=>bytes};}
test('multi-file first import stages rows, duplicate files do not create duplicate drafts, explicit save writes',async()=>{const h=harness({ingredients:[]});let tree=h.render();const upload=all(tree,n=>n.type==='input'&&n.props.type==='file')[0];const f=file([{食材:'測試麵粉',單位:'公斤',價格:32}]);await upload.props.onChange({target:{files:[f,f]}});await flush();assert.equal(h.calls.length,0);await button(h.render(),'儲存修改').props.onClick();await flush();assert.equal(h.calls.length,1);assert.equal(h.calls[0][1].name,'測試麵粉');});
test('removed-file reimport cannot resurrect a removed item',async()=>{const h=harness({supply_states:[{ingredient_id:'m',supplier_key:'*',stopped:true}]});const upload=all(h.render(),n=>n.type==='input'&&n.props.type==='file')[0];await upload.props.onChange({target:{files:[file([{識別碼:'m',食材:'奶油',單位:'g',價格:.28}])]}});await flush();assert.equal(h.calls.length,0);assert(text(h.render()).includes('匯入不會自動恢復'));});

test('single specification input saves a package and replaces the two content controls',async()=>{
 const h=harness();button(h.render(),'編輯食材').props.onClick();
 const input=label=>all(h.render(),n=>n.props?.['aria-label']===label)[0];
 assert.equal(input('規格').props.disabled,true);
 input('進貨單位').props.onChange({target:{value:'包'}});
 input('規格').props.onChange({target:{value:'2公斤'}});
 input('確認價格').props.onChange({target:{value:'1900'}});
 assert.equal(input('每包內容量'),undefined);assert.equal(input('內容單位'),undefined);
 await button(h.render(),'儲存修改').props.onClick();await flush();
 assert.equal(h.calls[0][1].cost_price,.95);assert.equal(h.calls[0][1].purchase.content_quantity,2);
});


 test('compact price table opens one modal with grouped history without writes',()=>{
 const h=harness({ingredients:[row,{...row,id:'older',name:'奶油 · 原表計價基準：300 元／1000 g',source:'歷史食譜：舊菜單',source_kind:'history',effective_date:null}]});
 assert.deepEqual(all(h.render(),n=>n.type==='th').map(text),['','編碼','品項','進貨單位','最近進價','供應商','最近進貨日','操作']);assert(!text(h.render()).includes('請購表：2026/09食材'));
 assert.equal(all(h.render(),n=>n.type==='button'&&text(n)==='明細').length,1);
 button(h.render(),'明細').props.onClick({currentTarget:{closest:()=>null}});
 assert(text(h.render()).includes('標準價'));assert(text(h.render()).includes('同名原始紀錄（2）'));
 assert.equal(all(h.render(),n=>n.props?.className==='ingredient-inline-details').length,0);assert.equal(all(h.render(),n=>n.props?.title==='食材明細').length,1);
 assert.equal(all(h.render(),n=>n.props?.role==='dialog').length,0);assert.equal(h.calls.length,0);
 button(h.render(),'關閉').props.onClick();assert(!text(h.render()).includes('同名原始紀錄'));
 });
 test('history tabs and alias search preserve the selected scope',()=>{
 const h=harness({sheet_classifications:{old:{archived:true,reason:'已停用',revision:1}},ingredients:[row,{...row,id:'old',name:'舊食材',source:'歷史食譜：舊菜單',source_kind:'history',sources:[],effective_date:null,aliases:[{id:'old-alias',name:'舊別名'}]}]});
 assert(!text(h.render()).includes('舊食材'));assert.equal(all(h.render(),n=>n.type==='nav').length,1);
 button(h.render(),'歷史食材').props.onClick();assert(text(h.render()).includes('舊食材'));
 button(h.render(),'全部').props.onClick();
 all(h.render(),n=>n.props?.['aria-label']==='搜尋編碼、食材、別名、供應商')[0].props.onChange({target:{value:'舊別名'}});
 assert(text(h.render()).includes('舊食材'));assert.equal(h.calls.length,0);
 });

 test('opening edit all and saving unchanged rows does not rewrite saved prices',async()=>{
 const h=harness();button(h.render(),'編輯全部').props.onClick();await button(h.render(),'儲存修改').props.onClick();await flush();assert.equal(h.calls.length,0);
 });

test('an unsuccessful initial read does not report zero ingredients',()=>{
 const h=harness({ingredients:[]});h.props.loaded=false;h.props.failed=true;
 assert(!text(h.render()).includes('待確認 0'));assert(!text(h.render()).includes('0 項 · 每頁'));
});

test('category and supplier filters combine with search and selection limits editing',()=>{
 const h=harness({ingredients:[{...row,category:'調料'},{...row,id:'n',name:'高麗菜',category:'食材',supplier_name:'乙商',supplier_id:null,supplier_key:''}]});
 const control=label=>all(h.render(),n=>n.props?.['aria-label']===label)[0];
 control('篩選分類').props.onChange({target:{value:'食材'}});
 assert(text(h.render()).includes('高麗菜'));assert(!text(h.render()).includes('奶油'));
 control('篩選供應商').props.onChange({target:{value:'id:s'}});assert(text(h.render()).includes('沒有符合的食材'));
 control('篩選分類').props.onChange({target:{value:''}});control('篩選供應商').props.onChange({target:{value:''}});
 control('選取 奶油').props.onChange({target:{checked:true}});button(h.render(),'編輯所選').props.onClick();
 assert.equal(all(h.render(),n=>n.props?.['aria-label']==='食材名稱').length,1);
});
test('the supplier filter lists a directory name once across standards and receipts',()=>{
 const supplier='雄泉鮮食';
 const standard={...row,supplier_name:supplier,supplier_id:null,supplier_key:''};
 const receipt={id:'receipt',name:'青花菜',supplier_name:supplier,receipt_supplier:supplier,receipt_price:80,receipt_unit:'包',effective_date:'2026-11-12'};
 const second={...row,id:'n',name:'青花菜',supplier_name:'',supplier_id:null,supplier_key:'',sources:[receipt]};
 const h=harness({ingredients:[standard,second],suppliers:[{id:'real-supplier',name:supplier,active:true}]});
 const filter=()=>all(h.render(),n=>n.props?.['aria-label']==='篩選供應商')[0];
 assert.deepEqual(all(filter(),n=>n.type==='option').map(text),['全部供應商',supplier]);
 filter().props.onChange({target:{value:all(filter(),n=>n.type==='option')[1].props.value}});
 assert.match(text(h.render()),/奶油/);
 assert.match(text(h.render()),/青花菜.*NT\$ 80／包/);
});
test('missing price and legacy manual date stay blank while a genuine zero remains visible',()=>{
 const h=harness({ingredients:[{...row,id:'blank',name:'缺價品',cost_price:null,manual:true},{...row,id:'zero',name:'零價品',cost_price:0,price_date:'2026-09-20'}]});
 const rows=all(h.render(),n=>n.type==='tr');
 const blank=rows.find(n=>text(n).includes('缺價品')),zero=rows.find(n=>text(n).includes('零價品'));
 const price=all(blank,n=>n.type==='td'&&n.props.className?.includes('ingredient-latest-price'))[0];
 assert.equal(text(price.props.children[0]),'—');assert(!text(price).includes('2026/09/10'));
 assert(text(zero).includes('NT$ 0／g'));assert(text(zero).includes('2026/09/20'));assert(!text(blank).includes('未計價'));
});
test('category edit persists and survives switching to historical scope',async()=>{
 const h=harness();button(h.render(),'編輯全部').props.onClick();
 all(h.render(),n=>n.props?.['aria-label']==='食材分類')[0].props.onChange({target:{value:'調料'}});
 button(h.render(),'歷史食材').props.onClick();await button(h.render(),'儲存修改').props.onClick();await flush();
 assert.equal(h.calls.length,1);assert.equal(h.calls[0][1].category,'調料');assert.equal(h.calls[0][1].cost_price,undefined);assert.equal(h.calls[0][1].preserve_price,true);
});

test('item classification shortcut saves only category and keeps the price snapshot intact',async()=>{
 const h=harness();
 button(h.render(),'明細').props.onClick({currentTarget:{closest:()=>null}});
 const control=()=>all(h.render(),n=>n.props?.['aria-label']==='奶油的品項分類')[0];
 assert(control());assert.equal(control().props.value,'待分類');
 assert.equal(all(h.render(),n=>n.props?.['aria-label']==='確認價格').length,0);
 control().props.onChange({target:{value:'酒水'}});await flush();
 assert.equal(h.calls.length,1);assert.equal(h.calls[0][0],'category');
 assert.deepEqual(JSON.parse(JSON.stringify(h.calls[0][1])),{id:'m',revision:1,category:'酒水'});
 assert.equal(h.props.data.ingredients[0].cost_price,.28);
 assert(text(h.render()).includes('已儲存品項分類'));
});

test('failed classification save retains selection and retries the same request',async()=>{
 const h=harness();let fail=true;
 h.props.save=async(...args)=>{h.calls.push(args);if(fail)throw Error('暫時離線');};
 button(h.render(),'明細').props.onClick({currentTarget:{closest:()=>null}});
 all(h.render(),n=>n.props?.['aria-label']==='奶油的品項分類')[0].props.onChange({target:{value:'耗材'}});await flush();
 assert.equal(all(h.render(),n=>n.props?.['aria-label']==='奶油的品項分類')[0].props.value,'耗材');
 assert(text(h.render()).includes('暫時離線'));fail=false;
 await button(h.render(),'重試儲存分類').props.onClick();await flush();
 assert.equal(h.calls.length,2);assert.equal(h.calls[1][2],h.calls[0][2]);
 assert.deepEqual(JSON.parse(JSON.stringify(h.calls[1][1])),{id:'m',revision:1,category:'耗材'});
});

test('classification shortcut is unavailable to read-only users and disabled during table edits',()=>{
 const readonly=harness({can_price:false});button(readonly.render(),'明細').props.onClick({currentTarget:{closest:()=>null}});
 assert.equal(all(readonly.render(),n=>n.props?.['aria-label']==='奶油的品項分類').length,0);
 const h=harness({ingredients:[row,{...row,id:'n',name:'麵粉'}]});
 button(h.render(),'明細').props.onClick({currentTarget:{closest:()=>null}});button(h.render(),'新增食材').props.onClick();
 assert.equal(all(h.render(),n=>n.props?.className==='ingredient-compact-modal').length,0);
 assert.equal(h.calls.length,0);
});
test('import stages valid categories and rejects invalid classifications without writing',async()=>{
 const h=harness({ingredients:[]});
 const upload=()=>all(h.render(),n=>n.type==='input'&&n.props.type==='file')[0];
 await upload().props.onChange({target:{files:[file([{食材:'測試酒',單位:'瓶',價格:100,分類:'錯誤'}])]}});await flush();assert.equal(h.calls.length,0);assert(text(h.render()).includes('分類請使用'));
 await upload().props.onChange({target:{files:[file([{食材:'測試酒',單位:'瓶',價格:100,分類:'酒水'}])]}});await flush();
 await button(h.render(),'儲存修改').props.onClick();await flush();assert.equal(h.calls[0][1].category,'酒水');
});

test('row actions add an alias in a single input and search by the saved alias',async()=>{
 const packaged={...row,ingredient_code:'F000123',purchase:{amount:308,quantity:1,unit:'罐',content_quantity:110,content_unit:'g'}};
 const h=harness({ingredients:[packaged]});
 h.props.saveRecipeAlias=async(id,value,previous,request)=>{
  h.calls.push({id,value,previous,request});
  h.props.data={...h.props.data,ingredients:[{...packaged,recipe_aliases:[value]}]};
 };
 button(h.render(),'加入食譜別名').props.onClick({currentTarget:{closest:()=>null}});
 const form=all(h.render(),n=>n.type==='form')[0];
 const alias=all(form,n=>n.type==='input')[0];
 assert.equal(all(form,n=>n.type==='input').length,1);
 assert.match(text(form),/奶油110克／罐 · F000123/);
 assert.equal(alias.props.value,'');
 alias.props.onChange({target:{value:'法式無鹽奶油'}});
 all(h.render(),n=>n.type==='form')[0].props.onSubmit({preventDefault(){}});
 await flush();
 assert.equal(h.calls[0].id,row.id);
 assert.equal(h.calls[0].value,'法式無鹽奶油');
 assert.equal(all(h.render(),n=>n.type==='form').length,0);
 const search=all(h.render(),n=>n.props?.['aria-label']==='搜尋編碼、食材、別名、供應商')[0];
 search.props.onChange({target:{value:'法式無鹽奶油'}});
 assert(text(h.render()).includes('NT$ 308'));
 assert(button(h.render(),'編輯別名 · 法式無鹽奶油'));
 button(h.render(),'明細').props.onClick({currentTarget:{closest:()=>null}});
 assert(text(h.render()).includes('食譜名稱：法式無鹽奶油'));
 assert(!text(h.render()).includes('食譜別名：法式無鹽奶油'));
});

test('purchasing name remains primary with compact recipe name editing and no price mutation',async()=>{
 const ingredient={...row,name:'供應商無鹽奶油 450g',recipe_aliases:['奶油','無鹽奶油']};
 const h=harness({ingredients:[ingredient]});
 h.props.saveRecipeAlias=async(...args)=>h.calls.push(args);
 let tree=h.render();
 assert.equal(text(all(tree,n=>n.props?.className==='ingredient-primary-name')[0]),ingredient.name);
 assert.match(text(tree),/食譜名稱：奶油、無鹽奶油/);
 const opener=all(tree,n=>n.props?.['aria-label']===`編輯 ${ingredient.name} 的食譜名稱`)[0];
 opener.props.onClick({currentTarget:{focus(){}}});
 let form=all(h.render(),n=>n.type==='form')[0];
 assert.equal(all(form,n=>n.type==='input')[0].props.value,'奶油');
 all(form,n=>n.type==='input')[0].props.onChange({target:{value:'廚房奶油'}});
 all(h.render(),n=>n.type==='form')[0].props.onSubmit({preventDefault(){}});
 await flush();
 assert.deepEqual(h.calls[0].slice(0,3),[row.id,'廚房奶油','奶油']);
 assert.equal(h.calls.length,1);
 assert.equal(ingredient.cost_price,row.cost_price);
 assert.deepEqual(ingredient.recipe_aliases,['奶油','無鹽奶油']);
});
test('compact recipe name edit is not shown to read-only users',()=>{
 const h=harness({can_price:false});h.props.saveRecipeAlias=async()=>{};
 assert.equal(all(h.render(),n=>String(n.props?.['aria-label']||'').startsWith('編輯 奶油 的食譜名稱')).length,0);
});

test('expanded ingredient details show extra history, not duplicate basic or empty fields',()=>{
 const h=harness();button(h.render(),'明細').props.onClick({currentTarget:{closest:()=>null}});
 const detail=all(h.render(),n=>n.props?.className==='ingredient-compact-modal')[0];
 assert(!/食材編碼：|正式品名：|包裝規格：|舊碼：無|其他名稱：—|編輯資料/.test(text(detail)));
 assert(text(detail).includes('標準價'));
 assert.equal(all(h.render(),n=>n.type==='button'&&text(n)==='編輯食材').length,2);
 assert.equal(h.calls.length,0);
});

test('different latest and standard package sizes stay explicit without changing saved prices',()=>{
 const standard={amount:100,quantity:1,unit:'包',content_quantity:450,content_unit:'g'};
 const latest={amount:180,quantity:1,unit:'包',content_quantity:1000,content_unit:'g'};
 const h=harness({ingredients:[{...row,purchase:standard,sources:[{id:'receipt',receipt_price:180,receipt_unit:'包',receipt_purchase:latest,effective_date:'2026-11-11',receipt_supplier:'甲商'}]}]});
 button(h.render(),'明細').props.onClick({currentTarget:{closest:()=>null}});
 const detail=all(h.render(),n=>n.props?.className==='ingredient-compact-modal')[0];
 const standardLine=all(detail,n=>n.type==='p'&&text(n).startsWith('標準價'))[0];
 assert.match(text(standardLine),/NT\$ 100／包/);assert.match(text(standardLine),/450克／包/);
 assert.match(text(detail),/NT\$ 180／包/);assert.equal(h.calls.length,0);
});

test('reference price rows expose their direct expansion control without writes',()=>{
 const h=harness();
 const expand=all(h.render(),n=>n.props?.['aria-label']==='查看 奶油 的價格紀錄')[0];
 assert(expand);expand.props.onClick({currentTarget:{closest:()=>null}});
 assert(text(h.render()).includes('進貨紀錄'));assert(text(h.render()).includes('供應商'));
 assert.equal(h.calls.length,0);
 button(h.render(),'關閉').props.onClick();
 assert(!text(h.render()).includes('尚無已核對進貨紀錄'));assert.equal(h.calls.length,0);
});

test('authoritative automatic quote displays receipt price without replacing the baseline editor',()=>{
 const h=harness({ingredients:[{...row,current_quote:{price:.4,unit:'g',source:'已確認建檔進貨',date:'2026-10-01'}}]});
 assert(text(h.render()).includes('NT$ 0.4／g'));assert(text(h.render()).includes('已確認建檔進貨'));
 button(h.render(),'編輯食材').props.onClick();
 assert.equal(all(h.render(),n=>n.props?.['aria-label']==='確認價格')[0].props.value,'0.28');
});

test('locking a displayed receipt uses the original purchase unit and reuses a failed request',async()=>{
 const purchase={amount:480,quantity:1,unit:'包',content_quantity:1000,content_unit:'g'};
 const h=harness({ingredients:[{...row,current_quote:{price:null,basis:'receipt',purchase,supplier_name:'甲商'}}]});
 let fail=true;
 h.props.save=async(...args)=>{h.calls.push(args);if(fail)throw Error('暫時離線');};
 assert.match(text(h.render()),/NT\$ 480／包/);
 button(h.render(),'明細').props.onClick({currentTarget:{closest:()=>null}});
 button(h.render(),'鎖定目前進價').props.onClick();await flush();
 fail=false;
 button(h.render(),'鎖定目前進價').props.onClick();await flush();
 assert.equal(h.calls.length,2);
 assert.equal(h.calls[0][2],h.calls[1][2]);
 assert.equal(h.calls[1][1].change_reason,'鎖定進價');
 assert.equal(h.calls[1][1].purchase.amount,480);
 assert.equal(h.calls[1][1].purchase.unit,'包');
});

test('a new invoice is the displayed price and the previous lock stays visible in settings',()=>{
 const locked={amount:480,quantity:1,unit:'包',content_quantity:1000,content_unit:'g'};
 const receipt={id:'new',effective_date:'2026-11-13',receipt_price:520,receipt_unit:'包',receipt_purchase:{...locked,amount:520},supplier_name:'甲商'};
 const h=harness({ingredients:[{...row,current_quote:{price:.48,basis:'locked',purchase:locked,date:'2026-11-12'},sources:[receipt]}]});
 assert.match(text(h.render()),/NT\$ 520／包/);
 assert(!text(h.render()).includes('NT$ 480'));
 button(h.render(),'明細').props.onClick({currentTarget:{closest:()=>null}});
 assert.match(text(h.render()),/最新進價NT\$ 520／包/);
 assert.match(text(h.render()),/鎖定進價.*NT\$ 480／包/);
 assert.match(text(h.render()),/新貨單 NT\$ 520／包/);
 const offers=all(h.render(),n=>n.props?.['aria-label']==='供應商進價')[0];
 assert(button(offers,'確認採用'));
 assert.equal(h.calls.length,0);
});
test('unresolved current quote never falls back to baseline or shows zero',()=>{
 const h=harness({ingredients:[{...row,current_quote:{price:null,unit:'g',reason:'同日進價衝突'}}]});
 assert(text(h.render()).includes('同日進價衝突'));assert(!text(h.render()).includes('NT$ 0.28'));assert(!text(h.render()).includes('NT$ 0／'));
});

test('supplier comparison uses the newest eligible receipt per supplier and adopts its raw pack',async()=>{
 const current={amount:280,quantity:1,unit:'盒',content_quantity:1000,content_unit:'g'};
 const alternate={...current,amount:220,content_quantity:800};
 const make=(id,supplier,when,purchase,name)=>({id,name,effective_date:when,receipt_price:purchase.amount,receipt_unit:'盒',receipt_purchase:purchase,receipt_supplier:supplier,supplier_name:supplier,supplier_key:''});
 const h=harness({
  suppliers:[{id:'s',name:'甲商',active:true},{id:'t',name:'乙商',active:true}],
  ingredients:[{...row,canonical_code:'F001163',current_quote:{price:.28,basis:'locked',purchase:current,supplier_name:'甲商'},sources:[
   make('old','乙商','2026-11-08',{...alternate,amount:230},'舊貨單品名'),
   make('a','甲商','2026-11-11',current,'甲商白蝦'),
   make('b','乙商','2026-11-12',alternate,'乙商白蝦'),
  ]}],
 });
 button(h.render(),'明細').props.onClick({currentTarget:{closest:()=>null}});
 const table=all(h.render(),n=>n.props?.['aria-label']==='供應商進價')[0];
 assert.match(text(table),/乙商.*800克.*NT\$ 220／盒/);
 assert.match(text(table),/甲商目前採用/);
 assert(!text(table).includes('舊貨單品名'));
 button(table,'確認採用').props.onClick();await flush();
 const [action,payload]=h.calls[0];
 assert.equal(action,'save');
 assert.equal(payload.id,'m');
 assert.equal(payload.name,'乙商白蝦');
 assert.equal(payload.supplier_id,'t');
 assert.equal(payload.supplier_receipt_id,'b');
 assert.equal(payload.purchase.content_quantity,800);
 assert.equal(payload.purchase.amount,220);
});

test('compact modal uses current quote, preserves baseline, and closes before editor',()=>{
 const h=harness({ingredients:[{...row,current_quote:{price:.4,unit:'g',source:'已確認建檔進貨',date:'2026-11-12',purchase:{amount:400,quantity:1,unit:'包',content_quantity:1000,content_unit:'g'}}}]});
 button(h.render(),'明細').props.onClick({currentTarget:{closest:()=>null}});
 let detail=all(h.render(),n=>n.props?.className==='ingredient-compact-modal')[0];
 assert.match(text(detail),/NT\$ 400／包/);assert.match(text(detail),/1000克／包/);assert.match(text(detail),/標準價.*NT\$ 0.28/);
 button(detail,'編輯食材').props.onClick();assert.equal(all(h.render(),n=>n.props?.className==='ingredient-compact-modal').length,0);assert.equal(all(h.render(),n=>n.props?.['aria-label']==='確認價格')[0].props.value,'0.28');assert.equal(h.calls.length,0);
});
test('compact modal retains missing quote and read-only permissions',()=>{
 const h=harness({can_price:false,ingredients:[{...row,current_quote:{price:null,unit:'g',reason:'同日進價衝突'}}]});
 button(h.render(),'明細').props.onClick({currentTarget:{closest:()=>null}});const detail=all(h.render(),n=>n.props?.className==='ingredient-compact-modal')[0];
 const price=all(detail,n=>n.props?.className==='ingredient-compact-price')[0];assert.match(text(price),/待補價格.*同日進價衝突/);assert(!text(price).includes('NT$'));assert.equal(button(detail,'編輯食材'),undefined);assert.equal(all(detail,n=>n.type==='select').length,0);assert.equal(h.calls.length,0);
});

test('single edit hides unrelated table and price source is read-only',async()=>{
 const h=harness({ingredients:[{...row,current_quote:{price:.5,unit:'g',source:'已確認建檔進貨',purchase:{amount:500,quantity:1,unit:'包',content_quantity:1000,content_unit:'g'}}},{...row,id:'other',name:'另一項食材'}]});
 button(all(h.render(),n=>n.type==='tr'&&text(n).includes('奶油'))[0],'編輯食材').props.onClick();const tree=all(h.render(),n=>n.props?.className==='ingredient-single-edit-modal')[0];
 assert.equal(all(tree,n=>n.type==='table').length,0);assert(!text(tree).includes('另一項食材'));
 const price=all(tree,n=>n.props?.['aria-label']==='原始進價唯讀')[0];assert.match(text(price),/NT\$ 500／包/);assert.equal(all(price,n=>n.type==='input').length,0);
 assert.equal(all(tree,n=>n.type==='details')[0].props.open,undefined);
 all(tree,n=>n.props?.['aria-label']==='食材名稱')[0].props.onChange({target:{value:'供應商品名修正'}});
 button(h.render(),'儲存修改').props.onClick();await flush();
 assert.equal(h.calls[0][1].cost_price,undefined);assert.equal(h.calls[0][1].purchase,undefined);assert.equal(h.calls[0][1].preserve_price,true);assert.equal(h.calls[0][1].name,'供應商品名修正');
});
test('single alias save preserves other aliases and avoids a price write',async()=>{
 const h=harness({ingredients:[{...row,recipe_aliases:['奶油','牛油']}]});const aliases=[];h.props.saveRecipeAlias=async(...args)=>aliases.push(args);
 button(h.render(),'編輯食材').props.onClick();all(h.render(),n=>n.props?.['aria-label']==='食譜名稱')[0].props.onChange({target:{value:'廚房奶油'}});
 button(h.render(),'儲存修改').props.onClick();await flush();assert.equal(h.calls.length,0);assert.equal(aliases.length,1);assert.deepEqual(aliases[0].slice(0,3),['m','廚房奶油','奶油']);
});
test('single edit alias failure retries only alias and blocks duplicate metadata writes',async()=>{
 const h=harness({ingredients:[{...row,recipe_aliases:['奶油']}]});const aliases=[];let fail=true;h.props.saveRecipeAlias=async(...args)=>{aliases.push(args);if(fail)throw Error('別名暫時無法保存');};
 button(h.render(),'編輯食材').props.onClick();
 all(h.render(),n=>n.props?.['aria-label']==='食材名稱')[0].props.onChange({target:{value:'無鹽奶油'}});
 all(h.render(),n=>n.props?.['aria-label']==='食譜名稱')[0].props.onChange({target:{value:'廚房奶油'}});
 const save=button(h.render(),'儲存修改');save.props.onClick();save.props.onClick();await flush();assert.equal(h.calls.length,1);assert.equal(aliases.length,1);
 assert.match(text(h.render()),/基本資料已儲存/);assert.equal(all(h.render(),n=>n.props?.['aria-label']==='食材名稱')[0].props.disabled,true);
 fail=false;button(h.render(),'儲存修改').props.onClick();await flush();assert.equal(h.calls.length,1);assert.equal(aliases.length,2);assert.equal(aliases[0][3],aliases[1][3]);
});
test('single unchanged save and cancel never write',async()=>{
 const h=harness();button(h.render(),'編輯食材').props.onClick();button(h.render(),'儲存修改').props.onClick();await flush();assert.equal(h.calls.length,0);
 button(h.render(),'編輯食材').props.onClick();button(h.render(),'取消').props.onClick();await flush();assert.equal(h.calls.length,0);assert.equal(all(h.render(),n=>n.props?.className==='ingredient-single-edit-modal').length,0);
});
test('batch entry stays a worksheet even when only one item is selected',()=>{
 const h=harness();button(h.render(),'編輯全部').props.onClick();
 assert.equal(all(h.render(),n=>n.type==='WorkspaceEditDialog').length,1);
 assert.equal(all(h.render(),n=>n.props?.className==='ingredient-single-edit-modal').length,0);
});
test('missing automatic quote cannot expose a stale converted amount in single edit',()=>{
 const h=harness({ingredients:[{...row,current_quote:{price:null,unit:'g',reason:'同日進價衝突',purchase:{amount:500,quantity:1,unit:'包',content_quantity:1000,content_unit:'g'}}}]});
 button(h.render(),'編輯食材').props.onClick();const source=all(h.render(),n=>n.props?.['aria-label']==='原始進價唯讀')[0];
 assert.match(text(source),/待補價格.*同日進價衝突/);assert(!text(source).includes('換算單價'));assert(!text(source).includes('NT$'));
});

test('reviewed duplicates use the opened ingredient code and require selection',async()=>{
 const main={...row,name:'白蝦 31/40',unit:'盒',ingredient_code:'F002001'};
 const other={...main,id:'n',name:'乙商白蝦 31/40',ingredient_code:'F002002'};
 const h=harness({ingredients:[main,other]});
 const mainRow=all(h.render(),n=>n.type==='tr'&&text(n).includes('F002001'))[0];
 button(mainRow,'明細').props.onClick({currentTarget:{closest:()=>null}});
 const panel=()=>all(h.render(),n=>n.type==='details'&&text(n).includes('合併同規格品項'))[0];
 all(panel(),n=>n.type==='input')[0].props.onChange({target:{value:'F002002'}});
 assert.equal(button(panel(),'合併並保留 F002001'),undefined);
 all(panel(),n=>n.type==='select')[0].props.onChange({target:{value:'n'}});
 assert.equal(h.calls.length,0);
 button(panel(),'合併並保留 F002001').props.onClick();await flush();
 assert.equal(h.calls[0][0],'merge_duplicate');
 assert.deepEqual(JSON.parse(JSON.stringify(h.calls[0][1])),{id:'n',revision:1,target_id:'m',target_revision:1});
});

test('backoffice removes a selected group atomically and finds the kept receipt name by an old code',async()=>{
 const purchase={amount:250,quantity:1,unit:'罐',content_quantity:750,content_unit:'ml'};
 const receipt=(id,name,amount,date)=>({id,name,supplier_key:'id:s',supplier_name:'甲商',
  receipt_supplier:'甲商',receipt_price:amount,receipt_unit:'罐',receipt_purchase:{...purchase,amount},effective_date:date});
 const keep={...row,name:'工作室蘭姆酒',unit:'罐',ingredient_code:'F000201',aliases:[],purchase,count_name:'內場蘭姆酒',
  sources:[receipt('prior','工作室蘭姆酒 750cc',250,'2026-11-10')]};
 const alternative={...keep,id:'other',name:'蘭姆酒 750ml',ingredient_code:'SEQ-FIXTURE',canonical_code:'F000202',
  sources:[receipt('latest','蘭姆酒 750ml',260,'2026-11-11')]};
 const child={...keep,id:'child',name:'原蘭姆酒',ingredient_code:'F000203',canonical_ingredient_id:'other',sources:[]};
 const h=harness({ingredients:[keep,alternative,child]});
 h.props.backoffice=true;
 const select=all(h.render(),n=>n.type==='input'&&n.props['aria-label']==='選取本頁食材')[0];
 select.props.onChange({target:{checked:true}});
 button(h.render(),'合併同品項').props.onClick();
 assert.equal(all(h.render(),n=>n.type==='input'&&n.props.type==='radio'&&n.props.checked)[0].props.value,'other');
 const option=all(h.render(),n=>n.type==='input'&&n.props.type==='radio'&&n.props.value==='m')[0];
 option.props.onChange();
 const form=()=>all(h.render(),n=>n.type==='form'&&text(n).includes('選擇要保留的貨單品名'))[0];
 const save=h.props.save;
 h.props.save=async(...args)=>{await save(...args);throw Error('測試逾時');};
 form().props.onSubmit({preventDefault(){}});await flush();
 assert.match(text(form()),/測試逾時/);
 h.props.save=save;
 form().props.onSubmit({preventDefault(){}});await flush();
 assert.equal(h.calls[1][0],'remove_duplicates');
 assert.deepEqual({...h.calls[1][1],rows:undefined},{
  id:'m',revision:1,rows:undefined,receipt_name:'工作室蘭姆酒 750cc',supplier_key:'id:s',
 });
 assert.deepEqual(JSON.parse(JSON.stringify(h.calls[1][1].rows)).map(x=>x.id).sort(),['child','other']);
 assert.equal(h.calls[0][2],h.calls[1][2]);
 h.props.data.ingredients=[
  {...keep,sheet_receipt_label:{name:'工作室蘭姆酒 750cc',supplier_key:'id:s'}},
  {...alternative,original_display_code:'F000202',canonical_code:'F000201',canonical_ingredient_id:'m'},
  {...child,canonical_code:'F000201',canonical_ingredient_id:'m'},
 ];
 const search=all(h.render(),n=>n.type==='input'&&n.props.type==='search')[0];
 search.props.onChange({target:{value:'F000202'}});
 const matches=all(h.render(),n=>n.type==='tr'&&text(n).includes('F000201'));
 assert.equal(matches.length,1);
 assert.match(text(matches[0]),/工作室蘭姆酒 750cc.*NT\$ 260/);
 assert.match(text(matches[0]),/門市別名　內場蘭姆酒/);
 assert.doesNotMatch(text(matches[0]),/貨單別名|其他名稱　|蘭姆酒 750ml/);
 search.props.onChange({target:{value:'蘭姆酒 750ml'}});
 assert.equal(all(h.render(),n=>n.props?.className==='ingredient-baseline-row').length,1);
 assert.equal(text(all(h.render(),n=>n.props?.className==='ingredient-primary-name')[0]),'工作室蘭姆酒 750cc');
 h.props.data.ingredients=h.props.data.ingredients.map(item=>({...item,count_name:''}));
 const [withoutStoreAlias]=all(h.render(),n=>n.props?.className==='ingredient-baseline-row');
 assert.doesNotMatch(text(withoutStoreAlias),/門市別名|貨單別名|其他名稱　/);
});

test('supplier browsing and cross-supplier lookup show original receipt prices under the shared code',()=>{
 const receipt=(id,supplierId,name,supplier,amount,date)=>({id,name,supplier_key:'id:'+supplierId,
  supplier_name:supplier,receipt_supplier:supplier,receipt_price:amount,receipt_unit:'公斤',effective_date:date});
 const h=harness({
  suppliers:[{id:'s',name:'甲商',active:true},{id:'t',name:'乙商',active:true}],
  ingredients:[{...row,id:'root',name:'白蝦',unit:'公斤',canonical_code:'F0102',
   current_quote:{price:330,basis:'locked',supplier_name:'甲商',purchase:{amount:330,quantity:1,unit:'公斤'}},
   sources:[receipt('old','s','白蝦舊貨單','甲商',310,'2026-11-01'),
    receipt('latest','s','白蝦','甲商',360,'2026-11-13')]},
   {...row,id:'linked',canonical_ingredient_id:'root',name:'冷凍蝦',sources:[receipt('new','t','冷凍蝦','乙商',390,'2026-11-12')]}],
 });
 h.props.supplierProfiles=[{id:'s',name:'甲商',supplier_category:'食材'},{id:'t',name:'乙商',aliases:['乙商舊名'],supplier_category:'酒水'}];
 const select=label=>all(h.render(),n=>n.props?.['aria-label']===label)[0];
 const results=()=>all(h.render(),n=>n.props?.className==='price-directory-results')[0];
 button(h.render(),'食材').props.onClick();
 assert(!all(select('篩選供應商'),n=>n.type==='option').some(option=>text(option)==='乙商'));
 select('篩選供應商').props.onChange({target:{value:'id:s'}});
 assert.match(text(results()),/F0102.*NT\$ 360／公斤.*2026\/11\/13/);
 assert.doesNotMatch(text(results()),/NT\$ (310|330|390)/);
 select('搜尋編碼、食材、別名、供應商').props.onChange({target:{value:'F0102'}});
 assert.match(text(results()),/NT\$ 360.*NT\$ 390/);
 select('搜尋編碼、食材、別名、供應商').props.onChange({target:{value:'乙商舊名'}});
 assert.match(text(results()),/NT\$ 390/);
 assert.doesNotMatch(text(results()),/NT\$ 360/);
 assert.equal(h.calls.length,0);
});

test('a stopped supplier is absent from the comparison and never donates its locked cost to a different supplier',()=>{
 const h=harness({suppliers:[{id:'s',name:'甲商'},{id:'t',name:'乙商'}],
  supply_states:[{ingredient_id:'m',supplier_key:'id:s',supplier_name:'甲商',stopped:true}],
  ingredients:[{...row,current_quote:{basis:'locked',supplier_name:'甲商',purchase:{amount:300,quantity:1,unit:'公斤'}},
   sources:[{id:'a',name:'奶油',supplier_key:'id:s',receipt_supplier:'甲商',receipt_price:360,receipt_unit:'公斤',effective_date:'2026-11-13'},
    {id:'b',name:'奶油',supplier_key:'id:t',supplier_name:'乙商'}]}],
 });
 const get=label=>all(h.render(),n=>n.props?.['aria-label']===label)[0];
 get('搜尋編碼、食材、別名、供應商').props.onChange({target:{value:'奶油'}});
 assert(!all(get('篩選供應商'),n=>n.type==='option').some(option=>text(option)==='甲商'));
 const result=all(h.render(),n=>n.props?.className==='price-directory-results')[0];
 assert.match(text(result),/乙商/);
 assert.doesNotMatch(text(result),/NT\$ (300|360)/);
});

test('backoffice opens and saves the supplier record selected under a shared code',async()=>{
 const a={...row,id:'main',name:'測試酒',unit:'瓶',ingredient_code:'F000101',purchase:{amount:90,quantity:1,unit:'瓶'},
  current_quote:{basis:'locked',supplier_name:'甲商',purchase:{amount:90,quantity:1,unit:'瓶'}}};
 const b={...a,id:'alternate',name:'乙商測試酒',canonical_ingredient_id:'main',canonical_code:'F000101',
  supplier_id:'t',supplier_key:'id:t',supplier_name:'乙商',purchase:{amount:110,quantity:1,unit:'瓶'},
  sources:[{id:'b-receipt',name:'乙商測試酒',receipt_supplier:'乙商',receipt_price:120,receipt_unit:'瓶',effective_date:'2026-11-14'}]};
 const h=harness({suppliers:[{id:'s',name:'甲商'},{id:'t',name:'乙商'}],ingredients:[a,b]});
 h.props.backoffice=true;
 const field=(tree,label)=>all(tree,n=>n.props?.['aria-label']===label)[0];
 field(h.render(),'篩選供應商').props.onChange({target:{value:'id:t'}});
 button(h.render(),'編輯食材').props.onClick();
 const modal=()=>all(h.render(),n=>n.props?.className==='ingredient-single-edit-modal')[0];
 assert.equal(field(modal(),'供應商').props.value,'t');
 assert.equal(field(modal(),'確認價格').props.value,'110');
 const original=field(modal(),'原始進價唯讀');
 assert.match(text(original),/NT\$ 120／瓶乙商/);
 assert.doesNotMatch(text(original),/甲商|NT\$ 90/);
 field(modal(),'食材名稱').props.onChange({target:{value:'乙商原貨單酒名'}});
 button(modal(),'儲存修改').props.onClick();await flush();
 assert.equal(h.calls.length,1);
 assert.equal(h.calls[0][1].id,'alternate');
 assert.equal(h.calls[0][1].supplier_id,'t');
 assert.equal(h.calls[0][1].preserve_price,true);
});

test('a supplier with only its own receipt opens supplier details under the shared item',()=>{
 const h=harness({suppliers:[{id:'s',name:'甲商'},{id:'t',name:'乙商'}],ingredients:[{...row,
  sources:[{id:'b-receipt',name:'乙商奶油原單',receipt_supplier:'乙商',receipt_price:120,receipt_unit:'盒',effective_date:'2026-11-14'}],
 }]});
 h.props.backoffice=true;
 all(h.render(),n=>n.props?.['aria-label']==='篩選供應商')[0].props.onChange({target:{value:'id:t'}});
 assert.equal(button(h.render(),'編輯食材'),undefined);
 button(h.render(),'供應資料').props.onClick({currentTarget:{closest:()=>null}});
 const detail=all(h.render(),n=>n.props?.title==='供應資料')[0];
 assert.match(text(detail),/乙商奶油原單.*乙商.*NT\$ 120／盒/);
 assert.doesNotMatch(text(detail),/甲商/);
 assert.equal(button(detail,'編輯共用品項'),undefined);
 assert.equal(h.calls.length,0);
});

test('F006159 is listed only under its receipt supplier in common, all, search and supplier filtering',()=>{
 const name='紐西蘭一級菲力';
 const purchase={amount:904.76,quantity:1,unit:'公斤'};
 const ingredient={...row,name,unit:'公斤',canonical_code:'F006159',supplier_name:'裕台冷凍食品',purchase,
  sources:[
   {id:'receipt',name,supplier_key:'id:s',receipt_supplier:'裕台冷凍食品',receipt_price:904.76,receipt_unit:'公斤',receipt_purchase:purchase,effective_date:'2026-10-08'},
   {id:'request',name,supplier_key:'id:t',supplier_name:'大永',source:'請購表：2025/05食材',source_kind:'purchase',
    review_status:'confirmed',price:.8,unit:'g',effective_date:'2025-05-15',purchase:{amount:800,quantity:1,unit:'公斤'}},
  ],
 };
 for(const backoffice of [true,false]){
  const h=harness({suppliers:[{id:'s',name:'裕台冷凍食品'},{id:'t',name:'大永'}],ingredients:[ingredient]});
  h.props.backoffice=backoffice;
  const rows=()=>all(h.render(),n=>n.props?.className==='ingredient-baseline-row');
  const search=()=>all(h.render(),n=>n.props?.['aria-label']==='搜尋編碼、食材、別名、供應商')[0];
  const picker=()=>all(h.render(),n=>n.props?.['aria-label']==='篩選供應商')[0];
  for(const tab of ['常用食材','全部']){
   button(h.render(),tab).props.onClick();
   for(const term of ['F006159',name]){
    search().props.onChange({target:{value:term}});
    assert.equal(rows().length,1);
    assert.match(text(rows()),/NT\$ 904\.76/);
    assert.doesNotMatch(text(rows()),/NT\$ 800/);
   }
   assert.doesNotMatch(text(picker()),/大永/);
   search().props.onChange({target:{value:'大永'}});
   assert.equal(rows().length,0);
   search().props.onChange({target:{value:''}});
   picker().props.onChange({target:{value:'id:s'}});
   assert.equal(rows().length,1);
  }
  assert.equal(h.calls.length,0);
 }
});

test('back-office prices use four columns with supplier invoice names, count aliases and original units',()=>{
 const wine={
  ...row,id:'wine',name:'紅酒基準名稱',ingredient_code:'A-010',category:'食材',count_name:'',
  sources:[
   {id:'r1',name:'甲牌紅酒 4L',receipt_supplier:'甲商',receipt_price:800,receipt_unit:'桶',effective_date:'2026-10-09',source_ref:{specification:'4 L'}},
   {id:'r2',name:'乙牌紅酒 5L',receipt_supplier:'乙商',receipt_price:990,receipt_unit:'桶',effective_date:'2026-10-10',source_ref:{specification:'5 L'}},
  ],
 };
 const h=harness({ingredients:[wine],suppliers:[{id:'s',name:'甲商'},{id:'other',name:'乙商'}]});
 h.props.backoffice=true;
 h.props.countDisplay=new Map([['A-010',{alias:'內場紅酒',zones:['食材']}]]);
 const control=label=>all(h.render(),n=>n.props?.['aria-label']===label)[0];
 const rows=()=>all(h.render(),n=>n.props?.className==='ingredient-baseline-row');
 assert.deepEqual(all(all(h.render(),n=>n.type==='thead')[0],n=>n.type==='th').map(text),['品號','品名','單價／單位','操作']);
 const purchases=rows().map(r=>{
  const [, name, price]=all(r,n=>n.type==='td');
  return [text(all(price,n=>n.type==='strong')[0]),text(name)];
 });
 assert.deepEqual(purchases.map(([price])=>price).sort(),['NT$ 800／桶','NT$ 990／桶']);
 assert(purchases.some(([,name])=>name.includes('4 L')));
 assert(purchases.some(([,name])=>name.includes('5 L')));
 assert.equal(all(rows(),n=>n.props?.className==='ingredient-expand').length,0);
 assert.match(text(h.render()),/酒水・料理用/);
 assert.match(text(rows()),/甲牌紅酒 4L.*門市別名　內場紅酒/);
 control('篩選供應商').props.onChange({target:{value:'id:s'}});
 const search=control('搜尋編碼、食材、別名、供應商');
 for(const query of ['A-010','內場紅酒','甲牌紅酒']){
  search.props.onChange({target:{value:query}});
  assert.equal(rows().length,1);
  assert.match(text(rows()),/甲牌紅酒/);
 }
 search.props.onChange({target:{value:'乙牌紅酒'}});
 assert.equal(rows().length,0);
 assert.equal(h.calls.length,0);
});

test('selected ingredients archive and restore with their own revisions while price data stays intact',async()=>{
 const h=harness();
 const get=label=>all(h.render(),n=>n.props?.['aria-label']===label)[0];
 get('選取 奶油').props.onChange({target:{checked:true}});
 button(h.render(),'移至歷史食材').props.onClick();
 get('歸類原因').props.onChange({target:{value:'已換品'}});
 const submit=()=>all(h.render(),n=>n.type==='form'&&n.props.className==='ingredient-classification-form')[0].props.onSubmit({preventDefault(){}});
 assert.equal(h.calls.length,0);
 submit();await flush();
 assert.equal(h.calls[0][0],'sheet_classify');
 assert.deepEqual(JSON.parse(JSON.stringify(h.calls[0][1])),{rows:[{id:'m',revision:1,sheet_revision:0}],archived:true,reason:'已換品'});
 h.props.data.sheet_classifications={m:{archived:true,reason:'已換品',revision:1}};
 assert.equal(all(h.render(),n=>n.props?.className==='ingredient-baseline-row').length,0);
 button(h.render(),'歷史食材').props.onClick();
 assert.match(text(h.render()),/奶油.*已換品/);
 button(h.render(),'恢復常用').props.onClick();
 submit();await flush();
 assert.deepEqual(JSON.parse(JSON.stringify(h.calls[1][1])),{rows:[{id:'m',revision:1,sheet_revision:1}],archived:false,reason:''});
 assert.equal(h.props.data.ingredients[0].cost_price,.28);
});

test('unmatched source text stays in pending review and a supplier assignment does not adopt its price',async()=>{
 const garlic={...row,id:'garlic',ingredient_code:'F001702',name:'蒜仁',aliases:[],supplier_name:'雄泉鮮食',
  purchase:{amount:86,quantity:1,unit:'斤'},
  sources:[{id:'old-recipe',name:'蒜仁',source:'歷史食譜：商午-獵人雞',source_kind:'history',supplier_name:'1斤115',review_status:'pending',unit:'g',price:.19}]};
 const h=harness({ingredients:[garlic],suppliers:[{id:'s',name:'雄泉鮮食',active:true}]});
 h.props.backoffice=true;
 assert.doesNotMatch(text(h.render()),/1斤115/);
 assert.match(text(h.render()),/雄泉鮮食.*F001702.*蒜仁.*NT\$ 86/);
 button(h.render(),'待確認').props.onClick();
 assert.match(text(h.render()),/F001702.*蒜仁.*1斤115/);
 button(h.render(),'核對').props.onClick();
 assert.equal(button(h.render(),'確認歸屬').props.disabled,true);
 all(h.render(),n=>n.props?.['aria-label']==='選擇供應商')[0].props.onChange({target:{value:'s'}});
 all(h.render(),n=>n.type==='form'&&n.props.className==='ingredient-classification-form')[0].props.onSubmit({preventDefault(){}});
 await flush();
 assert.equal(h.calls[0][0],'sheet_assign_source');
 assert.deepEqual(JSON.parse(JSON.stringify(h.calls[0][1])),{id:'garlic',revision:1,source_id:'old-recipe',supplier_id:'s'});
 h.props.data.sheet_source_suppliers={'garlic:old-recipe':'s'};
 assert.doesNotMatch(text(h.render()),/1斤115/);
 button(h.render(),'常用食材').props.onClick();
 assert.match(text(h.render()),/雄泉鮮食.*NT\$ 86/);
 assert.equal(garlic.sources[0].price,.19);
});


test('recipe-only clove remains visible with its unit price when supplier is unknown',()=>{
 const clove={...row,id:'clove',name:'丁香',source:'歷史食譜：豬肉凍派',source_kind:'history',
  supplier_name:'',supplier_key:'',supplier_id:null,cost_price:.9,purchase:{amount:180,quantity:200,unit:'g'},
  current_quote:{price:null},sources:[]};
 const h=harness({ingredients:[clove]});h.props.backoffice=true;
 assert.match(text(h.render()),/丁香.*0.9／g.*食譜參考價/);
 button(h.render(),'歷史食材').props.onClick();
 assert.equal(all(h.render(),n=>n.props?.className==='ingredient-baseline-row').length,0);
 assert.equal(h.calls.length,0);
});

test('same supplier squid shows a single row with two original prices and both IDs available for review',()=>{
 const ingredients=['隻','斤'].map((unit,i)=>({...row,id:'sq'+i,ingredient_code:'F00'+i,name:'透抽',unit,aliases:[],
  purchase:{amount:i?220:794.2,quantity:1,unit}}));
 const h=harness({ingredients});h.props.backoffice=true;
 const rows=()=>all(h.render(),n=>n.props?.className==='ingredient-baseline-row');
 assert.equal(rows().length,1);
 assert.match(text(rows()),/794.2／隻/);assert.match(text(rows()),/220／斤/);
 button(h.render(),'核對品項').props.onClick();
 assert.equal(rows().length,2);assert.equal(h.calls.length,0);
});

test('inactive suppliers only appear in history and all, including catalog and directory statuses',()=>{
 const ingredients=[row,{...row,id:'old',name:'蝸牛',supplier_id:'sn',supplier_key:'id:sn',supplier_name:'小品蝸牛'}];
 for(const source of ['catalog','profile']){
  const h=harness({ingredients,suppliers:[{id:'s',name:'甲商',active:true},{id:'sn',name:'小品蝸牛',active:source==='profile'}]});
  if(source==='profile')h.props.supplierProfiles=[{id:'sn',name:'小品蝸牛',is_active:false}];
  h.props.backoffice=true;
  assert.doesNotMatch(text(h.render()),/小品蝸牛/);
  button(h.render(),'歷史食材').props.onClick();assert.match(text(h.render()),/小品蝸牛/);
  button(h.render(),'常用食材').props.onClick();assert.doesNotMatch(text(h.render()),/小品蝸牛/);
 }
});

test('package evidence groups the same pastry without mixing vacuum bag sizes or suppliers',()=>{
 const names=['BRIDOR 冷凍酥片 300g','Bridor冷凍起酥片 300g/36p','Bridor冷凍起酥片 10.8kg','真空袋 145×165 mm','真空袋 170×270 mm'];
 const ingredients=names.map((name,i)=>({...row,id:'p'+i,name,unit:'箱',aliases:[],category:i>2?'耗材':'食材'}));
 ingredients.push({...ingredients[0],id:'other',supplier_id:'o',supplier_key:'id:o',supplier_name:'乙商'});
 const h=harness({ingredients,suppliers:[{id:'s',name:'甲商'},{id:'o',name:'乙商'}]});h.props.backoffice=true;
 const rows=all(h.render(),n=>n.props?.className==='ingredient-baseline-row');
 assert.equal(rows.length,4);assert.match(text(rows),/3 筆待核對/);
 assert.equal(rows.filter(r=>text(r).includes('耗材')).length,2);
});

test('one existing code shows only the latest receipt for each original unit',()=>{
 const receipt=(id,date,unit,amount)=>({id,name:'透抽',receipt_supplier:'甲商',supplier_key:'id:s',
  effective_date:date,receipt_price:amount,receipt_unit:unit});
 const h=harness({ingredients:[{...row,name:'透抽',sources:[
  receipt('a','2026-10-01','斤',210),receipt('b','2026-10-05','隻',794.2),receipt('c','2026-10-08','斤',220),
 ]}]});h.props.backoffice=true;
 const rows=all(h.render(),n=>n.props?.className==='ingredient-baseline-row');
 assert.equal(rows.length,1);assert.match(text(rows),/794.2／隻/);assert.match(text(rows),/220／斤/);assert.doesNotMatch(text(rows),/210／斤/);
});

test('latest supplier invoice quote wins in the list, details and per-unit prices even when a different supplier has a newer price',()=>{
 const receipt=(id,unit,amount,date)=>({id,name:'透抽',supplier_key:'id:s',receipt_supplier:'甲商',effective_date:date,receipt_unit:unit,receipt_price:amount});
 const ingredients=[{...row,name:'透抽',unit:'斤',sources:[receipt('older','斤',210,'2026-10-08'),receipt('each','隻',794.2,'2026-10-09')],
  current_quote:{basis:'receipt',supplier_name:'甲商',date:'2026-11-01',purchase:{amount:220,quantity:1,unit:'斤'}}},
  {...row,id:'other',name:'透抽',unit:'斤',canonical_ingredient_id:'m',supplier_id:'t',supplier_key:'id:t',supplier_name:'乙商',sources:[],
   current_quote:{basis:'receipt',supplier_name:'乙商',date:'2026-11-10',purchase:{amount:240,quantity:1,unit:'斤'}}}];
 const h=harness({ingredients,suppliers:[{id:'s',name:'甲商'},{id:'t',name:'乙商'}]});h.props.backoffice=true;
 all(h.render(),n=>n.props?.['aria-label']==='篩選供應商')[0].props.onChange({target:{value:'id:s'}});
 const rows=all(h.render(),n=>n.props?.className==='ingredient-baseline-row');
 assert.equal(rows.length,1);assert.match(text(rows),/220／斤/);assert.match(text(rows),/794.2／隻/);assert.doesNotMatch(text(rows),/210／斤|240／斤/);
 button(h.render(),'明細').props.onClick({currentTarget:{closest:()=>null}});
 const detail=all(h.render(),n=>n.props?.className==='ingredient-compact-modal')[0];
 assert.match(text(detail),/供應商價格NT\$ 220／斤/);
});

test('Excel exports the dated invoice amount and original unit shown for each supplier unit',async()=>{
 let workbook;
 const spreadsheet={...XLSX,writeFile:book=>{workbook=book;}};
 const receipts=[
  {id:'old',effective_date:'2026-10-01',receipt_price:180,receipt_unit:'斤'},
  {id:'each',effective_date:'2026-10-14',receipt_price:794.2,receipt_unit:'隻'},
  {id:'new',effective_date:'2026-11-01',receipt_price:220,receipt_unit:'斤'},
 ].map(s=>({...s,name:'透抽',supplier_key:'id:s',receipt_supplier:'甲商'}));
 const h=harness({ingredients:[{...row,name:'透抽',sources:receipts}]},false,spreadsheet);
 h.props.backoffice=true;
 button(h.render(),'匯出').props.onClick();await flush();
 const exported=XLSX.utils.sheet_to_json(workbook.Sheets['食材價格']);
 assert.deepEqual(exported.map(r=>[r['供應商'],r['價格'],r['單位'],r['價格日期']]),
  [['甲商',220,'斤','2026-11-01'],['甲商',794.2,'隻','2026-10-14']]);
});

test('deleting a mistaken item writes directly, retries the same request and leaves it restorable',async()=>{
 const h=harness();
 h.props.backoffice=true;
 let fail=true;
 h.props.save=async(action,payload,request)=>{
  h.calls.push({action,payload,request});
  if(fail)throw Error('暫時離線');
  h.props.data={...h.props.data,supply_states:[{...payload,ingredient_id:payload.id,supplier_name:'整項食材',stopped:true,revision:1}]};
 };
 const remove=()=>button(h.render(),'刪除誤建項');
 assert(remove());
 const click=remove().props.onClick;
 click();
 click();
 await flush();
 assert.equal(h.calls.length,1);
 assert.equal(h.calls[0].action,'stop');
 assert.deepEqual(JSON.parse(JSON.stringify(h.calls[0].payload)),{
  id:'m',revision:1,supplier_key:'*',supply_revision:0,reason:'誤建品項',disposition:'暫停使用',
 });
 assert.match(text(h.render()),/暫時離線/);
 assert.doesNotMatch(text(h.render()),/停用原因|日後採購建議|補充實際情況/);
 fail=false;
 remove().props.onClick();
 await flush();
 assert.equal(h.calls[1].request,h.calls[0].request);
 assert.equal(remove(),undefined);
 assert.match(text(h.render()),/已刪除誤建品項/);
 button(h.render(),'已停用紀錄').props.onClick();
 assert(button(h.render(),'恢復'));
});

test('deleting a mistaken supplier row preserves other suppliers on the same ingredient code',async()=>{
 const other={...row,id:'other',canonical_ingredient_id:row.id,supplier_key:'id:t',supplier_id:'t',supplier_name:'乙商'};
 const h=harness({suppliers:[{id:'s',name:'甲商'},{id:'t',name:'乙商'}],ingredients:[row,other]});
 h.props.backoffice=true;
 h.props.save=async(action,payload,request)=>{
  h.calls.push({action,payload,request});
  h.props.data={...h.props.data,supply_states:[{...payload,ingredient_id:payload.id,supplier_name:'甲商',stopped:true,revision:1}]};
 };
 const removes=()=>all(h.render(),n=>n.type==='button'&&text(n)==='刪除誤建項');
 assert.equal(removes().length,2);
 const supplier=()=>all(h.render(),n=>n.props?.['aria-label']==='篩選供應商')[0];
 supplier().props.onChange({target:{value:'id:s'}});
 removes()[0].props.onClick();
 await flush();
 assert.deepEqual([h.calls[0].payload.id,h.calls[0].payload.supplier_key],['m','id:s']);
 supplier().props.onChange({target:{value:''}});
 assert.equal(removes().length,1);
 assert.match(text(h.render()),/乙商/);
});

test('CP supply history is scoped by identity and never guesses between similar items',()=>{
 const item={source_row:1,item_code:'CP-0001',legacy_item_code:'F000001',item_name:'奶油',supplier_name:'甲商',specification:'',purchase_unit:'台斤'};
 const data={...model.emptyPriceSheet,ingredients:[{...row,canonical_code:item.legacy_item_code}],supply_states:[{ingredient_id:'m',supplier_key:'id:s',supplier_name:'甲商',stopped:true}]};
 const index=model.catalogSupplyIndex([item],data);
 assert.equal(index.display.get('m'),'CP-0001');
 assert.equal(index.stopped.get(1),'甲商 停供');
 assert.equal(model.catalogSupplyIndex([item,{...item,source_row:2,item_code:'CP-0002'}],data).rows.size,0);
 const source={receipt_supplier:'甲商',supplier_key:'id:s',name:'奶油',receipt_unit:'斤'};
 data.ingredients=[{...row,sources:[source]}];
 assert.equal(model.catalogSupplyIndex([item],data).rows.get(1)[0].id,'m');
 assert.equal(model.catalogSupplyIndex([{...item,purchase_unit:'公斤'}],data).rows.size,0);
 data.ingredients.push({...row,id:'other',sources:[source]});
 assert.equal(model.catalogSupplyIndex([item],data).rows.size,0);
});
test('whole-store stop requires choosing that scope explicitly and displays only CP',async()=>{
 const h=harness({},true);
 h.props.members=[{...row,ingredient_code:'F000001'}];
 assert.ok(text(h.render()).includes('CP-0001'));assert.ok(!text(h.render()).includes('F000001'));
 const selector=all(h.render(),n=>n.props?.['aria-label']==='異動範圍')[0];
 assert.equal(selector.props.value,'m:id:s');
 selector.props.onChange({target:{value:'m:*'}});
 button(h.render(),'停用本店整項').props.onClick();
 assert.equal(h.calls.length,0);
 await button(h.render(),'儲存紀錄').props.onClick();await flush();
 assert.equal(h.calls[0][1].supplier_key,'*');
});
