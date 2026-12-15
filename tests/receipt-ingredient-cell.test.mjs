import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {runInNewContext} from 'node:vm';import React from 'react';import ts from 'typescript';import * as model from '../lib/receipt-ingredient-matching.ts';import * as quick from '../lib/catalog-quick-pick.ts';
const source=readFileSync(new URL('../app/pilot/receipt-ingredient-cell.tsx',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replace('export default function','function');
const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText;
const nodes=n=>Array.isArray(n)?n.flatMap(nodes):n&&typeof n==='object'?[n,...nodes(n.props?.children)]:[];const text=n=>Array.isArray(n)?n.map(text).join(''):n&&typeof n==='object'?text(n.props?.children):String(n??'');
function harness(details=false){let cursor=0;const hooks=[],changed=[];const ingredient={id:'one',name:'無鹽奶油',ingredient_code:'F000001',catalog_code:'CP-0001',unit:'包',category:'食材',aliases:['無鹽牛油','奶油塊']};const scope={React,...model,...quick,document:{body:{}},createPortal:n=>n,useId:()=> 'picker',useRef:()=>({current:null}),useEffect(){},useState:v=>{const i=cursor++;if(!(i in hooks))hooks[i]=v;return [hooks[i],n=>hooks[i]=n];}};runInNewContext(code,scope);const props={details,line:{product_name:details?'牛油A':'奶油',unit:'包',quantity:'2',unit_price:'160',subtotal:'320',category:'食材',specification:'',note:''},supplier:'大永',catalog:{ingredients:[ingredient],bindings:[]},editable:true,disabled:false,onChange:n=>changed.push(n)};const render=()=>{cursor=0;return scope.ReceiptIngredientCell(props);};return {render,props,changed,find:label=>nodes(render()).find(n=>n.type==='button'&&text(n)===label)};}
test('inline matching opens a floating picker, selects an ingredient and keeps invoice amount',()=>{const h=harness();assert(!text(h.render()).includes('奶油塊'));h.find('需選擇').props.onClick();let popup=nodes(h.render()).find(n=>n.props?.role==='dialog');assert.equal(popup.props.style.position,'fixed');h.find('無鹽奶油品號 CP-0001 · 包').props.onClick();assert.equal(h.changed[0].ingredient_id,'one');assert.equal(h.changed[0].subtotal,'320');assert(!nodes(h.render()).some(n=>n.props?.role==='dialog'));});
test('new ingredients are staged and disabled rows cannot open a picker',()=>{const h=harness();h.find('需選擇').props.onClick();h.find('＋ 新增「奶油」').props.onClick();assert.equal(h.changed[0].create_ingredient,true);h.props.disabled=true;assert.equal(h.find('需選擇').props.disabled,true);});

test('a same-name legacy entry does not block creating a CP item',()=>{
 const h=harness();
 h.props.line.ingredient_match_pending=true;
 h.props.line.product_name='無鹽奶油';
 h.props.catalog.ingredients[0].catalog_code=undefined;
 h.find('需選擇').props.onClick();
 assert.doesNotMatch(text(h.render()),/F000001/);
 h.find('＋ 新增「無鹽奶油」').props.onClick();
 assert.equal(h.changed[0].create_ingredient,true);
 assert.equal(h.changed[0].subtotal,'320');
});

test('an existing CP match prevents creating another item with the same name',()=>{
 const h=harness();
 h.props.line.ingredient_match_pending=true;
 h.props.line.product_name='無鹽奶油';
 h.find('需選擇').props.onClick();
 assert.ok(h.find('無鹽奶油品號 CP-0001 · 包'));
 assert.equal(h.find('＋ 新增「無鹽奶油」'),undefined);
});
