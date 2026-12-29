import * as measure from '../lib/measure-unit.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {randomUUID} from 'node:crypto';
import ts from 'typescript';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import * as quick from '../lib/catalog-quick-pick.ts';
import * as costing from '../lib/recipe-cost.ts';
import * as attachment from '../lib/recipe-attachment.ts';
import * as loss from '../lib/recipe-loss.ts';
import * as display from '../lib/recipe-display.ts';
const compile=source=>ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React}}).outputText;
const icons=Object.fromEntries(['ArrowLeft','BookOpen','Check','ChevronDown','ChevronRight','Copy','Plus','Search','Trash2','X'].map(name=>[name,()=>null]));
function harness(storage=new Map(),initialProps={}){
 const hooks=[];let cursor=0,tree;
 const react={...React,useMemo(fn,deps){const index=cursor++,old=hooks[index];if(!old||deps.some((value,i)=>!Object.is(value,old.deps[i])))hooks[index]={value:fn(),deps};return hooks[index].value;},useState(initial){const index=cursor++;hooks[index]??={value:typeof initial==='function'?initial():initial};return[hooks[index].value,value=>{hooks[index].value=typeof value==='function'?value(hooks[index].value):value;}];},useRef(value){const index=cursor++;hooks[index]??={value:{current:value}};return hooks[index].value;},useEffect(){cursor++;},useCallback(fn){cursor++;return fn;}};
 const props={document:{...costing.emptyRecipe(),name:'炒洋蔥',kind:'prep',yield:'675',unit:'g',portion_quantity:'30',lines:[{id:'a',name:'洋蔥',product_id:'p',quantity:'1000',unit:'g'}]},recipeId:'r',workspace:{recipes:[],products:[{id:'p',ingredient_code:'CP-0001',name:'洋蔥',unit:'kg'},{id:'q',ingredient_code:'CP-0002',name:'海鹽',unit:'g'}],prices:[{key:'p:p',unit:'g',price:.07,source:'已核對進貨',effective_date:'2026-09-29'}],can_price:false},status:'已儲存',saving:false,onChange:patch=>{props.document={...props.document,...patch};},onBack(){},onCopy(){},onSave(){},onPrice:async()=>true};
 Object.assign(props,initialProps);
 const rescues=[];
 const pricingScope={exports:{},require:()=>costing};runInNewContext(compile(readFileSync(new URL('../lib/recipe-price-draft.ts',import.meta.url),'utf8')),pricingScope);
 const modules={'./use-recipe-catalog':{useRecipeCatalog:()=>({})},'@/lib/catalog-quick-pick':quick,'./recipe-ingredient-quick-pick':{default:props=>React.createElement('input',{'aria-label':props.label,value:props.name,readOnly:true})},'@/lib/draft-download':{downloadDraftRecovery:value=>rescues.push(value)},'@/lib/recipe-display':display,'react':react,'lucide-react':icons,'@/lib/recipe-cost':costing,'@/lib/recipe-loss':loss,'./recipe-loss-control':{default:()=>null},'@/lib/recipe-attachment':attachment,'@/lib/recipe-price-draft':pricingScope.exports,'./recipe-inline-price':{recipeInputUnits:['g','公斤','台斤','ml','L','顆','片','份','包','桶','瓶','盒','卷'],default:props=>React.createElement('input',{'aria-label':props.line.name+'成本單價'})},'./recipe-modal':{default:props=>React.createElement('dialog',{'aria-label':props.title,open:true},props.children)},'./recipe-price-lookup':{default:()=>null},'./recipe-price-editor':{default:()=>null,recipeUnitMoney:value=>`NT$ ${value.toFixed(4)}`}};
 const load=path=>{const scope={React,exports:{},localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)},crypto:{randomUUID},require:name=>name==='@/lib/measure-unit'?measure:modules[name],requestAnimationFrame:()=>{}};runInNewContext(compile(readFileSync(new URL(path,import.meta.url),'utf8')),scope);return scope.exports;};
 modules['./recipe-editor-core']=load('../app/pilot/recipe-editor-core.tsx');const editor=load('../app/pilot/recipe-editor.tsx');
 const render=()=>{cursor=0;const wrapper=editor.default(props);tree=wrapper.type(wrapper.props);return tree;};
 function nodes(predicate){const found=[];function visit(n){if(Array.isArray(n))return n.forEach(visit);if(!React.isValidElement(n))return;if(predicate(n))found.push(n);visit(n.props.children);}visit(tree);return found;}
 function text(n){if(Array.isArray(n))return n.map(text).join('');if(n===null||n===undefined||typeof n==='boolean')return'';return React.isValidElement(n)?text(n.props.children):String(n);}
 function button(name){const found=nodes(n=>n.type==='button'&&(n.props['aria-label']===name||text(n)===name));assert.equal(found.length,1,`One ${name} button`);return found[0];}
 function input(name){const found=nodes(n=>n.type==='input'&&n.props['aria-label']===name);assert.equal(found.length,1);return found[0];}
 render();return{rescues,props,render,nodes,input,button,picker:label=>nodes(n=>n.props.label===label&&n.props.choose)[0].props,click(name){button(name).props.onClick();render();},fill(name,value){const picker=nodes(n=>n.props.label===name&&n.props.choose)[0]?.props;if(picker){const options=picker.options.filter(item=>[item.name,...(item.aliases||[])].includes(value));if(options.length===1)picker.choose(options[0]);}else input(name).props.onChange({target:{value}});render();},html(){return renderToStaticMarkup(tree);}};
}
test('recipe editor presents name, editable quantities and live costing together',()=>{const h=harness();assert.match(h.html(),/炒洋蔥/);assert.doesNotMatch(h.html(),/<dialog/);assert.match(h.html(),/洋蔥用量/);assert.match(h.html(),/NT\$ 70.00/);assert.doesNotMatch(h.html(),/建立配方步驟|查看成本/);h.fill('洋蔥用量','2000');assert.match(h.html(),/NT\$ 140.00/);assert.equal(h.props.document.lines[0].quantity,'2000');h.fill('每次取用量','60');assert.ok(Math.abs(costing.recipePortionCost(h.props.document,costing.recipeCost(h.props.document,h.props.workspace))-140*60/675)<1e-9);});
test('switching recipe type never overwrites a filled yield or units',()=>{const h=harness();h.click('食譜設定');h.click('配件');assert.equal(h.props.document.yield,'675');h.click('主食譜');assert.equal(h.props.document.yield,'675');assert.equal(h.props.document.unit,'g');});
test('removed ingredient can be restored in its original position',()=>{const h=harness();h.nodes(n=>n.props.line?.id==='a'&&n.props.onRemove)[0].props.onRemove();h.render();assert.equal(h.props.document.lines.length,0);h.click('復原');assert.equal(h.props.document.lines[0].quantity,'1000');assert.equal(h.props.document.lines[0].product_id,'p');});
test('search addition keeps verified product identity and avoids duplicate rows',()=>{const h=harness();const add=()=>{h.click('加入食材');h.fill('搜尋食材或備料','海鹽');h.click('加入海鹽');h.click('加入配方');};add();assert.equal(h.props.document.lines[1].product_id,'q');assert.equal(h.props.document.lines[1].quantity,'');add();assert.equal(h.props.document.lines.length,2);assert.match(h.html(),/已計入成本/);});
test('only authorized price editors receive price controls',()=>{const h=harness();assert.doesNotMatch(h.html(),/洋蔥成本單價/);h.props.workspace.can_price=true;h.render();assert.match(h.html(),/洋蔥成本單價/);});
test('portion conversions require known costs, compatible units and valid finished yields',()=>{const d={...costing.emptyRecipe(),kind:'prep',yield:'1',unit:'公斤',portion_quantity:'30',portion_unit:'g'},cost={total:100};assert.equal(costing.recipePortionCost(d,cost),3);assert.equal(costing.recipePortionCost({...d,portion_unit:'ml'},cost),null);assert.equal(costing.recipePortionCost({...d,yield:''},cost),null);assert.equal(costing.recipePortionCost({...d,portion_quantity:'0'},cost),null);assert.equal(costing.recipePortionCost(d,{total:null}),null);});
test('purchase price remains visible before usage without a normalized-rate column',()=>{const h=harness();h.props.embedded=true;h.render();h.fill('洋蔥用量','');assert.doesNotMatch(h.html(),/洋蔥換算單價/);assert.match(h.html(),/0\.07 元／g/);assert.match(h.html(),/—/);h.fill('洋蔥用量','40');assert.match(h.html(),/NT\$ 2.80/);assert.equal(h.props.document.lines[0].unit,'g');});
test('direct ingredient selection brings its price while preserving recipe usage',()=>{const h=harness();h.props.embedded=true;h.render();h.props.workspace.prices.push({key:'p:q',unit:'g',price:.065,source:'已核對進貨',effective_date:'2026-09-30'});h.fill('第1項食材名稱','海鹽');assert.equal(h.props.document.lines[0].product_id,'q');assert.equal(h.props.document.lines[0].quantity,'1000');assert.equal(h.props.document.lines[0].unit,'g');assert.match(h.html(),/0\.065 元／g/);assert.match(h.html(),/NT\$ 65.00/);h.fill('第1項食材名稱','未建檔食材');assert.equal(h.props.document.lines[0].product_id,'q');});
test('duplicate catalog names are never silently mapped to an arbitrary product',()=>{const h=harness();h.props.embedded=true;h.render();h.props.workspace.products=[...h.props.workspace.products,{id:'q2',ingredient_code:'F000004',name:'海鹽',unit:'g'}];h.render();h.fill('第1項食材名稱','海鹽');assert.equal(h.props.document.lines[0].product_id,'p');assert.equal(h.props.document.lines[0].quantity,'1000');});
test('component usage remains in the main formula and its tab renders below without a dialog',()=>{
 const h=harness();const child={id:'child',document:{...costing.emptyRecipe(),name:'黑胡椒醬',kind:'prep',yield:'100',unit:'g',lines:[{id:'raw',name:'洋蔥',product_id:'p',quantity:'1000',unit:'g'}]}};
 h.props.document={...costing.emptyRecipe(),name:'主菜',lines:[{id:'use',name:'黑胡椒醬',recipe_id:'child',quantity:'10',unit:'g'}]};h.props.workspace.recipes=[child];
 h.props.renderComponent=id=>React.createElement('div',{'data-component':id},'整批組成');h.render();const before=JSON.stringify(h.props.document);
 assert.match(h.html(),/data-line-id="use"/);assert.match(h.html(),/黑胡椒醬用量/);assert.match(h.html(),/data-component="child"/);assert.doesNotMatch(h.html(),/<dialog/);
 h.click('查看黑胡椒醬組成');assert.equal(JSON.stringify(h.props.document),before);assert.equal(h.nodes(n=>n.props.role==='tab'&&n.props['aria-selected']).length,1);
});
test('dish ingredient prices edit in the same row and preserve usage',()=>{const h=harness();h.props.document.kind='dish';h.props.workspace.can_price=true;h.render();assert.match(h.html(),/洋蔥成本單價/);assert.doesNotMatch(h.html(),/<dialog/);h.fill('第1項食材名稱','海鹽');assert.equal(h.props.document.lines[0].quantity,'1000');});
test('component editor supports portion yield and never rewrites ingredient quantities',()=>{const h=harness();h.props.embedded=true;h.render();h.fill('製成量','10');const select=h.nodes(n=>n.type==='select'&&n.props['aria-label']==='製成單位')[0];select.props.onChange({target:{value:'份'}});h.render();assert.equal(h.props.document.unit,'份');assert.equal(h.props.document.lines[0].quantity,'1000');assert.equal(h.props.document.lines[0].unit,'g');assert.match(h.html(),/NT\$ 7.0000/);assert.match(h.html(),/儲存並帶回主表/);assert.doesNotMatch(h.html(),/每次取用量/);});
test('standalone prep uses the shared inline table and visible finished yield',()=>{const h=harness();h.props.workspace.can_price=true;h.props.document.source_name='迷你羅曼凱薩沙拉';h.render();assert.match(h.html(),/recipe-flow-editor/);assert.match(h.html(),/洋蔥成本單價/);assert.doesNotMatch(h.html(),/<dialog/);assert.equal(h.input('製成量').props.value,'675');h.fill('製成量','1150');assert.equal(h.props.document.lines[0].quantity,'1000');assert.equal(h.props.document.lines[0].unit,'g');assert.match(h.html(),/NT\$ 0.0609/);assert.equal(h.props.document.portion_quantity,'30');});
test('an existing line can choose a prep source while preserving usage and notes',()=>{const h=harness();h.props.document.lines[0].note='保留原做法';h.props.workspace.recipes=[{id:'prep',updated_at:'2026-09-30',document:{...costing.emptyRecipe(),name:'炒洋蔥',kind:'prep',yield:'675',unit:'g',lines:[{id:'x',name:'洋蔥',quantity:'1000',unit:'g',product_id:'p'}]}}];h.nodes(n=>n.props.onChoosePrep&&n.props.line?.id==='a')[0].props.onChoosePrep();h.render();const select=h.nodes(n=>n.type==='select'&&n.props['aria-label']==='洋蔥配件成本來源')[0];assert.ok(select);select.props.onChange({target:{value:'prep'}});h.render();assert.equal(h.props.document.lines[0].recipe_id,'prep');assert.equal(h.props.document.lines[0].product_id,undefined);assert.equal(h.props.document.lines[0].quantity,'1000');assert.equal(h.props.document.lines[0].unit,'g');assert.equal(h.props.document.lines[0].note,'保留原做法');assert.doesNotMatch(h.html(),/<dialog/);});
test('explicit output suggestion requires a click and preserves ingredient quantities',()=>{const h=harness();h.props.document.unit='份';h.props.document.yield='1';h.props.document.notes='製成培根碎 40g 培根油 27g';h.props.embedded=true;h.render();assert.match(h.html(),/採用 40g/);assert.equal(h.props.document.yield,'1');assert.equal(h.props.document.unit,'份');h.click('採用 40g');assert.equal(h.props.document.yield,'40');assert.equal(h.props.document.unit,'g');assert.equal(h.props.document.lines[0].quantity,'1000');assert.equal(h.props.document.lines[0].unit,'g');assert.doesNotMatch(h.html(),/採用 40g/);});
test('unreferenced source components remain tabs without adding usage or costs',()=>{
 const h=harness(),prep=(id,name)=>({id,document:{...costing.emptyRecipe(),name,kind:'prep',source_name:'沙拉',yield:'100',unit:'g',lines:[]}});
 h.props.document={...costing.emptyRecipe(),name:'沙拉',source_name:'沙拉',source_section_order:['醬底','醬汁','麵包'],lines:[{id:'use',name:'醬汁',quantity:'7',unit:'g',recipe_id:'sauce'}]};h.props.workspace.recipes=[prep('bread','麵包'),prep('sauce','醬汁'),prep('base','醬底')];h.render();
 const before=JSON.stringify(h.props.document),total=costing.recipeCost(h.props.document,h.props.workspace).total;
 assert.deepEqual(h.nodes(n=>n.props.role==='tab').map(n=>n.props['aria-label']),['醬底','醬汁','麵包']);h.click('麵包');
 assert.equal(JSON.stringify(h.props.document),before);assert.equal(costing.recipeCost(h.props.document,h.props.workspace).total,total);assert.ok(h.button('加入主配方並設定用量'));
});
test('changing a usage unit preserves the entered quantity',()=>{const h=harness();h.props.embedded=true;h.render();const select=h.nodes(n=>n.type==='select'&&String(n.props['aria-label']).startsWith('洋蔥')&&n.props.value==='克')[0];assert.ok(select);select.props.onChange({target:{value:'卷'}});h.render();assert.equal(h.props.document.lines[0].quantity,'1000');assert.equal(h.props.document.lines[0].unit,'卷');h.fill('洋蔥用量','2');assert.equal(h.props.document.lines[0].quantity,'2');});
test('changing ingredient identity clears transferred price snapshots rather than reusing another item cost',()=>{const h=harness();h.props.embedded=true;h.props.document.lines[0].transfer_prices=[];h.props.document.lines[0].transfer_price_at='2026-10-02T01:00:00Z';h.render();h.fill('第1項食材名稱','海鹽');assert.equal(h.props.document.lines[0].transfer_prices,undefined);assert.equal(h.props.document.lines[0].transfer_price_at,undefined);});

const priceDraft={amount:'80',rawAmount:null,unit:'公斤',content:'',contentUnit:'g',source:'手動補價',date:'2026-10-05'};
const settle=()=>new Promise(resolve=>setImmediate(resolve));
for(const scenario of ['incomplete','complete'])test(`price ${scenario} draft is retained for one atomic recipe save`,async()=>{
 const storage=new Map(),h=harness(storage);let saved=0,calls=0;
 h.props.draftKey='price-draft';h.props.workspace.can_price=true;h.props.embedded=true;h.props.onSave=()=>saved++;h.props.onPrice=async()=>{calls++;return false;};h.render();
 const draft={...priceDraft,...(scenario==='incomplete'?{amount:''}:{})};
 h.nodes(n=>n.props.line?.id==='a'&&n.props.workspace)[0].props.onChange(draft);h.render();h.click('儲存並帶回主表');await settle();h.render();
 assert.equal(saved,1);assert.equal(calls,0);assert.deepEqual(JSON.parse(storage.get('price-draft')).a,draft);assert.doesNotMatch(h.html(),/待補成本/);
});
test('failed device persistence keeps price editor open',async()=>{
 const storage={get:()=>null,set:()=>{throw Error('quota');},delete:()=>{throw Error('quota');}},h=harness(storage);let saved=false;
 h.props.draftKey='draft';h.props.workspace.can_price=true;h.props.embedded=true;h.props.onSave=()=>saved=true;h.render();h.nodes(n=>n.props.line?.id==='a'&&n.props.workspace)[0].props.onChange({...priceDraft,date:''});h.render();h.click('儲存並帶回主表');await settle();h.render();assert.equal(saved,false);assert.match(h.html(),/無法保留裝置草稿/);
});
test('closing an ingredient dialog keeps the price draft without a background price request',async()=>{
 const storage=new Map(),h=harness(storage);let calls=0;h.props.draftKey='draft';h.props.workspace.can_price=true;h.props.onPrice=async()=>{calls++;return false;};h.render();h.nodes(n=>n.props.onChoosePrep&&n.props.line?.id==='a')[0].props.onChoosePrep();h.render();h.nodes(n=>n.props.line?.id==='a'&&n.props.workspace)[0].props.onChange(priceDraft);h.render();h.click('完成編輯');await settle();h.render();assert.doesNotMatch(h.html(),/<dialog/);assert.equal(calls,0);assert.equal(JSON.parse(storage.get('draft')).a.amount,'80');
});

test('32 per 1kg bag and 400g usage show purchased price and 12.80 cost',()=>{
 const h=harness();h.props.document.lines=[{id:'flour',name:'麵粉',quantity:'400',unit:'g'}];
 h.props.workspace.prices=[{key:'n:麵粉',name:'麵粉',unit:'g',price:.032,purchase:{amount:32,quantity:1,unit:'包',content_quantity:1000,content_unit:'g',conversion_basis:'package'},source:'請購表',effective_date:'2026-10-06'}];
 h.render();assert.match(h.html(),/32 元／包/);assert.match(h.html(),/12.80/);assert.doesNotMatch(h.html(),/0\.032/);
 h.props.embedded=true;h.render();assert.match(h.html(),/32 元／包/);assert.match(h.html(),/NT\$ 12.80/);assert.doesNotMatch(h.html(),/換算單價|0\.032/);
});
test('partial cost displays a dash without a blocking missing-cost badge',()=>{
 const h=harness();h.props.workspace.prices=[];h.render();assert.match(h.html(),/—/);assert.doesNotMatch(h.html(),/待補成本|待補齊/);
});
test('return stays enabled during a save and preserves all typed price data',async()=>{
 const storage=new Map(),h=harness(storage);let returned=0;
 h.props.draftKey='draft';h.props.embedded=true;h.props.workspace.can_price=true;h.props.onBack=()=>returned++;h.render();
 h.nodes(n=>n.props.line?.id==='a'&&n.props.workspace)[0].props.onChange(priceDraft);h.props.locked=true;h.render();
 const back=h.button('返回主食譜');assert.notEqual(back.props.disabled,true);
 const field=h.nodes(n=>n.type==='fieldset')[0];const has=(n,target)=>n===target||Array.isArray(n)&&n.some(x=>has(x,target))||!!n?.props&&has(n.props.children,target);
 assert.equal(has(field,back),false);h.click('返回主食譜');await settle();assert.equal(returned,1);assert.equal(JSON.parse(storage.get('draft')).a.amount,'80');
});
test('save timeout reason stays visible in the footer even with pending price drafts',()=>{
 const h=harness(new Map());h.props.embedded=true;h.props.workspace.can_price=true;h.render();h.nodes(n=>n.props.line?.id==='a'&&n.props.workspace)[0].props.onChange(priceDraft);h.props.status='尚未同步：儲存逾時，輸入內容已保留';h.render();
 const footer=h.nodes(n=>n.type==='footer'&&n.props.className==='recipe-footer')[0];assert.match(renderToStaticMarkup(footer),/儲存逾時/);
});

test('compact and embedded editors share actions and only configured loss shows beside quantity',()=>{
 for(const embedded of [false,true]){
  const h=harness();h.props.embedded=embedded;h.render();assert.equal(h.nodes(n=>n.props.onRemove&&n.props.line?.id==='a').length,1);
  assert.equal(h.nodes(n=>n.props.className==='recipe-loss-summary').length,0);
  const actions=h.nodes(n=>n.props.onRemove&&n.props.line?.id==='a')[0];
  actions.props.onChange({...loss.recipeLossPatch('weight','','1000','750','g','g'),note:'去皮切絲'});h.render();
  assert.equal(h.nodes(n=>n.props.onRemove&&n.props.line?.id==='a')[0].props.line.note,'去皮切絲');assert.doesNotMatch(h.html(),/去皮切絲/);assert.equal(h.nodes(n=>n.props.className==='recipe-loss-summary').length,1);
  h.click('洋蔥修改耗損');assert.equal(h.nodes(n=>n.props.onRemove&&n.props.line?.id==='a')[0].props.view,'loss');
 }
});

 test('inline viewing preserves a locked parent cost despite newer component prices',()=>{const h=harness();const child={id:'child',document:{...costing.emptyRecipe(),name:'醬汁',kind:'prep',yield:'100',unit:'g',lines:[{id:'raw',name:'洋蔥',quantity:'1000',unit:'g',product_id:'p'}]}};h.props.document={...costing.emptyRecipe(),name:'主菜',lines:[{id:'use',name:'醬汁',quantity:'10',unit:'g',recipe_id:'child'}]};const saved={total:3,subtotal:3,missing:0,lines:[{id:'use',amount:3,reason:null,price:null}]};h.props.workspace.recipes=[child,{id:'r',document:structuredClone(h.props.document),cost:saved}];h.render();h.click('查看醬汁組成');assert.match(h.html(),/NT\$ 3.00/);assert.equal(h.props.workspace.recipes[1].cost.total,3);h.fill('醬汁用量','20');assert.match(h.html(),/NT\$ 6.00/);assert.equal(h.props.workspace.recipes[1].cost.total,3);});
 test('missing component has a recoverable source picker and no empty component card',()=>{const h=harness();h.props.document={...costing.emptyRecipe(),name:'主菜',lines:[{id:'missing',name:'醬汁',recipe_id:'missing',quantity:'10',unit:'g'}]};h.render();assert.doesNotMatch(h.html(),/recipe-components-panel/);h.click('查看醬汁組成');assert.match(h.html(),/找不到此配件/);h.click('選擇配件來源');assert.match(h.html(),/<dialog/);});

test('source reference preserves sheet tabs, notes and costs and rejects unsafe link protocols',()=>{
 const h=harness(),before=JSON.stringify(h.props.document.lines);
 h.props.document.notes='原始製作說明';h.render();h.click('食譜設定');
 const url='https://docs.google.com/spreadsheets/d/example/edit#gid=123';
 h.fill('原始食譜表連結',url);
 const links=h.nodes(n=>n.type==='a'&&n.props.href===url);
 assert.equal(links.length,1);assert.equal(links[0].props.target,'_blank');assert.equal(links[0].props.rel,'noopener noreferrer');
 assert.equal(h.props.document.notes,'原始製作說明');assert.equal(JSON.stringify(h.props.document.lines),before);assert.match(h.html(),/NT\$ 70.00/);
 for(const invalid of ['javascript:alert(1)','data:text/html,test','file:///tmp/test','https://user:password@example.com','未完成網址']){h.fill('原始食譜表連結',invalid);assert.equal(h.nodes(n=>n.type==='a').length,0);assert.match(h.html(),/可先儲存/);}
 h.fill('原始食譜表連結','');assert.equal(h.props.document.source_url,'');assert.equal(h.nodes(n=>n.type==='a').length,0);
});

test('dish groups preserve original line indexes, locked costs and undo order',()=>{
 const h=harness();
 h.props.document={...costing.emptyRecipe(),name:'主菜',lines:[{id:'sauce',name:'醬汁',quantity:'10',unit:'g',recipe_id:'child'},{id:'meat',name:'肉',quantity:'100',unit:'g'},{id:'garnish',name:'配菜',quantity:'1',unit:'份',recipe_id:'other'}]};
 h.props.workspace.recipes=[{id:'r',document:structuredClone(h.props.document),cost:{total:35,subtotal:35,missing:0,lines:[{id:'sauce',amount:3,reason:null,price:null},{id:'meat',amount:30,reason:null,price:null},{id:'garnish',amount:2,reason:null,price:null}]}}];
 h.render();const sections=h.nodes(n=>n.type==='section');
 const formula=sections.find(n=>n.props['aria-label']==='食材與用量'),components=sections.find(n=>n.props['aria-label']==='配件組成');
 assert.match(renderToStaticMarkup(formula),/data-line-id="meat"/);assert.match(renderToStaticMarkup(formula),/data-line-id="sauce"/);
 assert.match(renderToStaticMarkup(components),/role="tablist"/);assert.match(renderToStaticMarkup(formula),/3.00/);assert.match(renderToStaticMarkup(formula),/醬汁用量/);
 h.fill('肉用量','200');assert.match(h.html(),/NT\$ 65.00/);
 h.nodes(n=>n.props.line?.id==='sauce'&&n.props.onRemove)[0].props.onRemove();h.render();h.click('復原');assert.equal(h.props.document.lines[0].id,'sauce');assert.equal(h.props.document.lines[1].quantity,'200');
});
test('existing dish opens directly to formula and has one visible settings entry',()=>{
 const h=harness();h.props.document.kind='dish';h.render();const before=JSON.stringify(h.props.document);
 assert.doesNotMatch(h.html(),/配方名稱|原始食譜表連結/);assert.match(h.html(),/出餐用料/);h.click('食譜設定');
 assert.match(h.html(),/配方名稱|原始食譜表連結/);h.fill('製成量','2');h.click('完成設定');assert.doesNotMatch(h.html(),/<dialog/);
 assert.equal(h.props.document.yield,'2');assert.equal(h.props.document.lines[0].quantity,'1000');assert.notEqual(JSON.stringify(h.props.document),before);
});

test('concise notes preserve imported source and price basis through edit, clear and reopen',()=>{
 const original='來源：食譜成本總表\r\n原表每份成本（未稅）：402.48103\r\n原始內容：\r\nB10：洋蔥 | F10：1000 | H10：0.07\r\n';
 const h=harness();h.props.document.notes=original;h.render();h.click('＋ 新增做法');
 assert.equal(h.nodes(n=>n.type==='textarea'&&n.props['aria-label']==='做法與重點備註')[0].props.value,'');
 const before=costing.recipeCost(h.props.document,h.props.workspace);
 h.nodes(n=>n.type==='textarea'&&n.props['aria-label']==='做法與重點備註')[0].props.onChange({target:{value:'出餐前加熱'}});h.render();
 assert.equal(costing.recipeNotesView(h.props.document.notes).original,original);
 assert.equal(costing.recipeNotesView(h.props.document.notes).text,'出餐前加熱');
 assert.deepEqual(costing.recipeCost(h.props.document,h.props.workspace),before);
 h.nodes(n=>n.type==='textarea'&&n.props['aria-label']==='做法與重點備註')[0].props.onChange({target:{value:''}});h.render();assert.equal(h.props.document.notes,original);
 assert.equal(costing.recipeNotesView('A5：先煎肉，再加鹽').text,'A5：先煎肉，再加鹽');
});
test('code slots use the matched canonical ingredient and never infer from a similar name',()=>{
 const row={id:'i',ingredient_code:'I0001',name:'洋蔥',unit:'g',aliases:[],cost_price:1,review_status:'confirmed',revision:1,selected_reference:null};
 const workspace={ingredients:[row,{...row,id:'old',ingredient_code:'OLD',canonical_ingredient_id:'i'}]};
 assert.equal(costing.recipeLineCode({ingredient_id:'old'},workspace),'I0001');
 assert.equal(costing.recipeLineCode({name:'洋蔥'},workspace),'—');
 assert.equal(costing.recipeLineCode({ingredient_id:'i',recipe_id:'prep'},workspace),'—');
});

test('component tabs show one editor at a time and preserve parent changes across switches',()=>{
 const h=harness(),prep=(id,name)=>({id,document:{...costing.emptyRecipe(),name,kind:'prep',yield:'100',unit:'g',lines:[]}});
 h.props.document={...costing.emptyRecipe(),name:'主菜',lines:[{id:'use',name:'醬汁',recipe_id:'child',quantity:'10',unit:'g'},{id:'other',name:'配菜',recipe_id:'other',quantity:'20',unit:'g'}]};h.props.workspace.recipes=[prep('child','醬汁'),prep('other','配菜')];h.props.renderComponent=id=>React.createElement('div',{'data-component':id});h.render();
 h.fill('醬汁用量','30');h.click('配菜');assert.equal(h.nodes(n=>n.props['data-component']).length,1);assert.match(h.html(),/data-component="other"/);h.click('醬汁');assert.equal(h.input('醬汁用量').props.value,'30');assert.doesNotMatch(h.html(),/<dialog/);assert.ok(h.button('儲存全部'));
});
test('inline component editor exposes all ingredient and price fields with no separate save',()=>{
 const storage=new Map(),h=harness(storage);h.props.inlineComponent=true;h.props.workspace.can_price=true;h.props.draftKey='child-prices';let changed=0;h.props.onPriceDraftChange=()=>changed++;h.render();
 assert.match(h.html(),/洋蔥成本單價/);assert.match(h.html(),/洋蔥用量/);assert.doesNotMatch(h.html(),/<dialog|class="recipe-footer"|recipe-editor-header/);h.fill('製成量','500');assert.equal(h.props.document.lines[0].quantity,'1000');
 h.nodes(n=>n.props.line?.id==='a'&&n.props.workspace)[0].props.onChange(priceDraft);h.render();assert.equal(changed,1);assert.equal(JSON.parse(storage.get('child-prices')).a.amount,'80');
});

test('dish ingredient picker previews usage before adding and leaves saved prices unchanged',()=>{
 const h=harness();h.props.document.kind='dish';h.props.workspace.prices.push({key:'p:q',unit:'g',price:2,source:'請購表',effective_date:'2026-10-18'});h.render();
 const quotes=JSON.stringify(h.props.workspace.prices);h.click('加入食材');h.fill('搜尋食材或備料','海鹽');h.click('加入海鹽');assert.equal(h.props.document.lines.length,1);
 h.fill('新增使用量','30');assert.match(h.html(),/NT\$ 60.00/);h.click('加入主配方');assert.equal(h.props.document.lines.length,2);assert.equal(h.props.document.lines[1].quantity,'30');assert.equal(h.props.document.lines[1].product_id,'q');assert.equal(JSON.stringify(h.props.workspace.prices),quotes);assert.doesNotMatch(h.html(),/<dialog/);
});

test('silently dropped price draft is visible, retained in memory and cannot trigger save',async()=>{
 const h=harness({get:()=>null,set:()=>{},delete:()=>{}});let saved=false;
 h.props.draftKey='draft';h.props.workspace.can_price=true;h.props.embedded=true;h.props.onSave=()=>saved=true;h.render();
 h.nodes(n=>n.props.line?.id==='a'&&n.props.workspace)[0].props.onChange(priceDraft);h.render();h.click('儲存並帶回主表');await settle();h.render();
 assert.equal(saved,false);assert.match(h.html(),/價格草稿尚未暫存/);assert.match(h.html(),/下載目前食譜與價格救援檔/);
 assert.equal(h.nodes(n=>n.props.line?.id==='a'&&n.props.workspace)[0].props.draft.amount,'80');
});
test('newer price draft from another tab is preserved when this tab edits again',async()=>{
 const st=new Map(),h=harness(st);h.props.draftKey='draft';h.props.workspace.can_price=true;h.props.embedded=true;h.render();
 const change=d=>{h.nodes(n=>n.props.line?.id==='a'&&n.props.workspace)[0].props.onChange(d);h.render();};change(priceDraft);
 const newer=JSON.stringify({a:{...priceDraft,amount:'100'}});st.set('draft',newer);change({...priceDraft,amount:'90'});
 assert.equal(st.get('draft'),newer);assert.match(h.html(),/另一個分頁已更新價格草稿/);assert.equal(h.nodes(n=>n.props.line?.id==='a'&&n.props.workspace)[0].props.draft.amount,'90');
});

test('corrupt stored prices remain intact and rescue download contains current unsaved prices',async()=>{
 const st=new Map([['draft','{broken']]),h=harness(st,{draftKey:'draft',embedded:true});h.props.workspace.can_price=true;h.render();
 h.nodes(n=>n.props.line?.id==='a'&&n.props.workspace)[0].props.onChange(priceDraft);h.render();
 assert.equal(st.get('draft'),'{broken');assert.match(h.html(),/無法保留裝置草稿/);
 h.click('下載目前食譜與價格救援檔');assert.equal(h.rescues[0].priceDrafts.a.amount,'80');assert.equal(h.rescues[0].document.lines[0].quantity,'1000');
});

test('recipe alias search selects the coded purchase name and price',()=>{
 const h=harness();
 h.props.workspace.ingredients=[{id:'oregano',ingredient_code:'CP-0128',name:'俄力岡葉',unit:'g',aliases:[],recipe_aliases:['乾奧勒岡葉'],cost_price:1.8,review_status:'confirmed'}];
 h.props.workspace.prices.push({key:'i:oregano',unit:'g',price:1.8,source:'食材價格表'});
 h.render();h.click('加入食材');h.fill('搜尋食材或備料','乾奧勒岡葉');
 assert.match(h.html(),/<strong>俄力岡葉<\/strong><small>品號 CP-0128/);
 h.click('加入俄力岡葉');h.click('加入配方');
 assert.equal(h.props.document.lines[1].name,'俄力岡葉');
 assert.equal(h.props.document.lines[1].ingredient_id,'oregano');
 h.props.embedded=true;h.render();
 h.fill('第1項食材名稱','乾奧勒岡葉');
 assert.equal(h.props.document.lines[0].name,'俄力岡葉');
 assert.equal(h.props.document.lines[0].ingredient_id,'oregano');
 assert.equal(costing.recipeCost(h.props.document,h.props.workspace).lines[0].amount,1800);
});


test('total stays full-recipe for multiple yields and component tabs use locked parent usage',()=>{
 const h=harness();
 const child={id:'child',recipe_code:'P000007',revision:1,updated_at:'',document:{...costing.emptyRecipe(),name:'醬汁',kind:'prep',yield:'100',unit:'g',lines:[{id:'salt',name:'海鹽',product_id:'q',quantity:'100',unit:'g'}]},cost:{total:900,subtotal:900,missing:0,lines:[{id:'salt',amount:900,reason:null,price:null}]}};
 const doc={...costing.emptyRecipe(),name:'主菜',yield:'2',unit:'份',lines:[{id:'use',name:'醬汁',recipe_id:'child',quantity:'10',unit:'g'}]};
 const saved={total:12,subtotal:12,missing:0,lines:[{id:'use',amount:12,reason:null,price:null}]};
 const parent={id:'r',recipe_code:'R000002',revision:1,updated_at:'',document:doc,cost:saved,approved_cost:{id:'locked',document:doc,cost:saved,at:'',origin:'saved'}};
 h.props.document=doc;h.props.workspace.recipes=[parent,child];h.render();
 const before=JSON.stringify(h.props.workspace.recipes);
 assert.match(h.html(),/recipe-heading-cost"><small>總成本<\/small><strong>NT\$ 12.00/);
 assert.match(h.html(),/P000007<\/small>.*本菜用量 10 克.*使用成本 NT\$ 12.00/);
 assert.doesNotMatch(h.html(),/class="recipe-footer"[\s\S]*NT\$/);
 h.click('醬汁');assert.equal(JSON.stringify(h.props.workspace.recipes),before);
});

test('linked ingredient displays its purchase name and supplier context',()=>{
 const h=harness();
 h.props.document.lines=[{id:'herb',name:'俄力岡葉',ingredient_id:'oregano',quantity:'10',unit:'g'}];
 h.props.workspace.ingredients=[{id:'oregano',ingredient_code:'CP-0003',name:'俄力岡葉',unit:'g',aliases:[],recipe_aliases:['乾奧勒岡葉'],supplier_name:'香料商',cost_price:1.8,review_status:'confirmed'}];
 h.props.workspace.prices=[{key:'i:oregano',name:'俄力岡葉',unit:'g',price:1.8,source:'食材價格表',supplier_name:'香料商',source_ref:{specification:'100g／瓶'}}];
 h.render();const before=JSON.stringify(h.props.document);
 assert.equal(h.picker('第1項食材名稱').name,'俄力岡葉');
 assert.match(h.html(),/recipe-supplier-context">香料商 · 俄力岡葉 · 100g／瓶/);
 assert.equal(JSON.stringify(h.props.document),before);
 h.click('加入食材');assert.ok(h.button('加入俄力岡葉'));
});


test('steak size switching edits only that size weight, shares meat price and preserves every source row',()=>{
 const h=harness(),doc={...costing.emptyRecipe(),kind:'dish',name:'小牛排',yield:'1',unit:'份',lines:[{id:'meat',name:'小牛肋排',product_id:'p',quantity:'499',unit:'g'},{id:'sauce',name:'海鹽',product_id:'q',quantity:'10',unit:'g'},{id:'25',name:'25oz=709-737g',quantity:'737',unit:'g'},{id:'24',name:'24oz=681-708g',quantity:'708',unit:'g'}]};
 h.props.document=doc;h.props.workspace.prices=[{key:'p:p',unit:'g',price:1.6},{key:'p:q',unit:'g',price:1}];h.render();
 assert.equal(h.input('小牛肋排用量').props.value,'737');assert.match(h.html(),/25 OZ 單份成本/);assert.match(h.html(),/1,189.20/);assert.doesNotMatch(h.html(),/data-line-id="25"|data-line-id="24"/);
 h.click('24 OZ');assert.equal(h.input('小牛肋排用量').props.value,'708');assert.match(h.html(),/1,142.80/);
 h.fill('小牛肋排用量','700');assert.equal(h.props.document.lines.find(l=>l.id==='24').quantity,'700');assert.equal(h.props.document.lines.find(l=>l.id==='25').quantity,'737');assert.equal(h.props.document.lines.find(l=>l.id==='meat').quantity,'499');assert.equal(h.props.document.lines.length,4);
 h.click('25 OZ');assert.equal(h.input('小牛肋排用量').props.value,'737');h.click('24 OZ');assert.equal(h.input('小牛肋排用量').props.value,'700');
 assert.equal(h.nodes(n=>n.props.line?.id==='meat'&&n.props.onRemove).length,0);
});

test('editing the shared steak price changes all sizes without writing a size-specific price',()=>{
 const h=harness();h.props.document={...costing.emptyRecipe(),kind:'dish',name:'小牛排',lines:[{id:'meat',name:'小牛肋排',product_id:'p',quantity:'500',unit:'g'},{id:'25',name:'25 OZ',quantity:'737',unit:'g'},{id:'24',name:'24 OZ',quantity:'708',unit:'g'}]};h.props.workspace.prices=[{key:'p:p',unit:'g',price:1.6}];h.props.workspace.can_price=true;h.render();
 h.nodes(n=>n.props.line?.id==='meat'&&n.props.workspace)[0].props.onChange({...priceDraft,amount:'2',unit:'g'});h.render();assert.match(h.html(),/1,474.00/);
 h.click('24 OZ');assert.match(h.html(),/1,416.00/);assert.equal(h.nodes(n=>n.props.line?.id==='24'&&n.props.workspace).length,0);assert.equal(h.props.document.lines[0].quantity,'500');
});

test('methods are directly readable, editable and collapsible without an empty methods card',()=>{
 const h=harness();assert.doesNotMatch(h.html(),/aria-label="食譜做法"/);h.props.document.notes='先煎肉。\n再加入醬汁。';h.render();
 assert.match(h.html(),/aria-label="食譜做法"/);assert.match(h.html(),/先煎肉/);assert.equal(h.nodes(n=>n.type==='textarea'&&n.props['aria-label']==='做法與重點備註').length,0);
 h.click('收合做法');assert.doesNotMatch(h.html(),/先煎肉/);h.click('展開做法');h.click('編輯做法');
 assert.equal(h.nodes(n=>n.type==='textarea'&&n.props['aria-label']==='做法與重點備註')[0].props.value,'先煎肉。\n再加入醬汁。');
 h.click('完成做法編輯');assert.match(h.html(),/先煎肉/);
});
test('inline component clearly shows its identity, batch and parent usage without hiding settings',()=>{
 const h=harness();h.props.inlineComponent=true;h.props.parentRecipeId='parent';
 h.props.workspace.recipes=[{id:'parent',document:{...costing.emptyRecipe(),lines:[{id:'use',name:'炒洋蔥',recipe_id:'r',quantity:'25',unit:'g'}]},cost:{lines:[{id:'use',amount:5}],total:5,subtotal:5,missing:0}}];h.render();
 assert.match(h.html(),/recipe-component-heading/);assert.match(h.html(),/本菜用量/);assert.match(h.html(),/25 g/);assert.match(h.html(),/NT\$ 5.00/);h.click('編輯配件資料');assert.match(h.html(),/配方名稱/);
});
test('the inline picker reuses coded options and leaves the saved line unchanged until selection',()=>{
 const h=harness();const first=h.picker('第1項食材名稱').options;
 h.fill('洋蔥用量','1200');
 assert.equal(h.picker('第1項食材名稱').options,first);
 h.fill('第1項食材名稱','未建檔食材');
 assert.equal(h.props.document.lines[0].product_id,'p');
 assert.equal(h.props.document.lines[0].quantity,'1200');
});

test('ingredient search omits legacy material codes even when names match',()=>{
 const h=harness();
 h.props.workspace.products.push({id:'old',ingredient_code:'F006195',name:'海鹽',unit:'g'});
 h.render();
 h.click('加入食材');
 h.fill('搜尋食材或備料','海鹽');
 assert.doesNotMatch(h.html(),/F006195/);
 assert.ok(h.button('加入海鹽'));
});

test('store worksheet adds a CP quote inline and allows undo after row deletion',()=>{
 const h=harness(new Map(),{storeId:'store'});
 h.props.workspace.can_price=true;h.render();
 const originalLine=JSON.stringify(h.props.document.lines[0]);
 const picker=h.picker('輸入食材或配件關鍵字');
 picker.choose({name:'海鹽',ingredient_id:'salt',ingredient_code:'CP-0060',unit:'公斤'},
  {listed_price:80,purchase_unit:'公斤',cost_amount:1000,cost_unit:'g',listed_purchase_date:'2026-12-01'});
 h.render();
 assert.match(h.html(),/CP-0060/);
 h.fill('海鹽用量','17');
 assert.equal(JSON.stringify(h.props.document.lines[0]),originalLine);
 assert.match(h.html(),/NT\$ 1.36/);
 h.nodes(n=>n.props.line?.ingredient_id==='salt'&&n.props.onRemove)[0].props.onRemove();h.render();
 assert.equal(h.props.document.lines.length,1);
 h.click('復原');
 assert.equal(h.props.document.lines[1].ingredient_id,'salt');
});

test('reopening main and prep drafts restores the selected CP without a catalog response',()=>{
 for(const kind of ['dish','prep']){
  const h=harness(new Map(),{storeId:'store'});
  h.props.document.kind=kind;
  h.render();
  const option={ingredient_id:'lemon',ingredient_code:'CP-0188',name:'檸檬汁',unit:'g'};
  h.picker('輸入食材或配件關鍵字').choose(option);
  const reopen=()=>harness(new Map(),{storeId:'store',document:JSON.parse(JSON.stringify(h.props.document))});
  const restored=reopen();
  assert.match(restored.html(),/CP-0188/);
  restored.picker('第2項食材名稱').choose({...option,ingredient_id:'salt',ingredient_code:'CP-0060',name:'海鹽'});
  const changed=harness(new Map(),{storeId:'store',document:JSON.parse(JSON.stringify(restored.props.document))});
  assert.match(changed.html(),/CP-0060/);
  assert.doesNotMatch(changed.html(),/CP-0188/);
 }
});
