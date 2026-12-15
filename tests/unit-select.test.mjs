import * as measure from '../lib/measure-unit.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import React from 'react';
import ts from 'typescript';
const source=readFileSync(new URL('../app/pilot/unit-select.tsx',import.meta.url),'utf8');
const code=ts.transpileModule(source.slice(source.indexOf('export default function')).replace('export default ',''),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText;
function harness(){const states=[];let cursor=0;const added=[];const props={value:'包',units:['包','公斤'],onChange:v=>props.value=v,onUnitAdded:v=>added.push(v)};
 const scope={...measure,React,useState:v=>{const i=cursor++;if(!(i in states))states[i]=v;return [states[i],n=>states[i]=typeof n==='function'?n(states[i]):n];}};runInNewContext(code,scope);
 const render=()=>{cursor=0;return scope.UnitSelect(props);};const nodes=n=>Array.isArray(n)?n.flatMap(nodes):n&&typeof n==='object'?[n,...nodes(n.props?.children)]:[];
 return {added,props,find:type=>nodes(render()).find(n=>n.type===type),options:()=>nodes(render()).filter(n=>n.type==='option').map(n=>n.props.children)};
}
test('custom unit becomes selected dropdown option on blur and survives choosing an existing unit',()=>{
 const h=harness();h.find('select').props.onChange({target:{value:'__other'}});h.find('input').props.onChange({target:{value:' 趟 '}});h.find('input').props.onBlur();
 assert.equal(h.find('input'),undefined);assert.equal(h.find('select').props.value,'趟');assert.ok(h.options().includes('趟'));assert.deepEqual(h.added,['趟']);
 h.find('select').props.onChange({target:{value:'包'}});assert.ok(h.options().includes('趟'));
});
test('Enter commits a custom unit without submitting; IME composition and blanks do not commit',()=>{
 const h=harness();h.find('select').props.onChange({target:{value:'__other'}});h.find('input').props.onChange({target:{value:'趟'}});let prevented=0;
 h.find('input').props.onKeyDown({key:'Enter',nativeEvent:{isComposing:true},preventDefault(){prevented++;}});assert.equal(h.added.length,0);
 h.find('input').props.onKeyDown({key:'Enter',nativeEvent:{isComposing:false},preventDefault(){prevented++;}});assert.equal(prevented,1);assert.equal(h.find('input'),undefined);
 h.find('select').props.onChange({target:{value:'__other'}});h.find('input').props.onBlur();assert.equal(h.added.length,1);
});
test('aliases collapse to one option and a historical unit is selected without rewriting the row',()=>{
 const h=harness();
 h.props.units=['公斤','KG','台斤','斤','臺斤','g','公克','克','L','升','公升','ML','毫升','兩','臺兩','台兩','箱(6)','箱'];
 h.props.value='斤';
 assert.equal(h.find('select').props.value,'台斤');
 assert.deepEqual(h.options(),['單位','公斤','台斤','克','公升','ml','台兩','箱(6)','箱','＋ 新增單位']);
 assert.equal(h.props.value,'斤');
});
import {recipeFactor} from '../lib/recipe-model.ts';
import {purchaseUnitPrice} from '../lib/cost-price.ts';
import {bindingFor} from '../lib/receipt-ingredient-matching.ts';
test('同重量別名換算與歷史進貨配對保留原單位優先順序',()=>{
 for(const unit of ['斤','台斤','臺斤']){
  assert.equal(recipeFactor(unit),600);
  assert.equal(purchaseUnitPrice({amount:600,quantity:1,unit},'克'),1);
 }
 assert.equal(recipeFactor('兩'),37.5);
 assert.equal(recipeFactor('升'),1000);
 const bindings=[{name:'測試',supplier:'甲',unit:'斤',specification:'',ingredient_id:'1'}];
 const pick=unit=>bindingFor({bindings},'甲',{product_name:'測試',unit,specification:''})?.ingredient_id;
 assert.equal(pick('台斤'),'1');
 for(const unit of ['公斤','台兩','包'])assert.equal(pick(unit),undefined);
 bindings.push({...bindings[0],unit:'台斤',ingredient_id:'2'});
 assert.equal(pick('台斤'),'2');
 assert.equal(pick('臺斤'),undefined);
});
test('commit only fires on real selections and finished custom units',()=>{
 const h=harness(),commits=[];h.props.onCommit=v=>commits.push(v);
 h.find('select').props.onChange({target:{value:'公斤'}});
 h.find('select').props.onChange({target:{value:'__other'}});
 h.find('input').props.onChange({target:{value:'小'}});
 h.find('input').props.onChange({target:{value:'小盒'}});
 assert.deepEqual(commits,['公斤']);
 h.find('input').props.onBlur();assert.deepEqual(commits,['公斤','小盒']);
});
test('moving to cancel while editing a custom unit does not register it',()=>{
 const h=harness(),commits=[];h.props.onCommit=v=>commits.push(v);
 h.find('select').props.onChange({target:{value:'__other'}});
 h.find('input').props.onChange({target:{value:'半'}});
 h.find('input').props.onBlur({relatedTarget:{closest:()=>true}});
 assert.deepEqual(commits,[]);
});
