import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import React from 'react';
import {taipeiDay,shiftDate} from '../lib/receipt-gallery.ts';
import {receiptGroups,receiptError} from '../lib/receipt-workflow.ts';
const source=readFileSync(new URL('../app/pilot/receipt-photo-workspace.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('photos.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const fn=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='ReceiptPhotoWorkspace');
const code=ts.transpileModule(fn.getText(ast),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText;
const nodes=t=>Array.isArray(t)?t.flatMap(nodes):t?.props?[t,...nodes(t.props.children)]:[];
const settle=async()=>{for(let n=0;n<20;n++)await Promise.resolve();};
for(const scenario of ['replace','ordinary','stale','failure','no request','same replacement']){
 test('general upload gate: '+scenario,async()=>{
  const calls=[],states=[],refs=[],task={id:'request',batch_id:'original'};
  let i,j,open=scenario==='no request'?[]:[task];
  const scope={React,exports:{},AbortController,Event,window:{dispatchEvent(){}},URL:{revokeObjectURL(){}},receiptGroups,receiptError,taipeiDay,shiftDate,
   receiptRead:async()=>({data:scenario==='same replacement'?[{path:'org/original/retake-request-'+'a'.repeat(64)}]:[]}),
   receiptReadRows:r=>r.data,
   useState:v=>{const k=i++;if(!(k in states))states[k]=v;return [states[k],n=>states[k]=typeof n==='function'?n(states[k]):n];},
   useRef:v=>refs[j++]??={current:v},useEffect(){},supabase:{},receiptPhotoAccept:'image/*',ReceiptImage:'img',Camera:'camera',ImagePlus:'plus',Upload:'upload',
   ReceiptUploadDuplicates:'duplicates',ReceiptPhotoTasks:'tasks',RetakeChoice:'choice',readReceiptPhotoTasks:async()=>open,
   submitReplacement:async(store,t,f,h)=>{if(scenario==='failure')throw Error();calls.push([store,t.batch_id,h]);},
   uploadReceiptPhotoGroup:async(client,store,group)=>{calls.push([store,'new',group[0].hash]);return {duplicate:false};}};
  runInNewContext(code,scope);
  const render=()=>{i=j=0;return nodes(scope.exports.default({storeId:'store'}));};
  render();states[1]=(scenario==='same replacement'?['a'.repeat(64),'2']:['1','2']).map(hash=>({hash,file:{type:'image/jpeg'},preview:hash}));
  render().find(n=>n.props.children==='上傳一般進貨（2 張）').props.onClick();await settle();
  if(scenario==='same replacement'){
   assert.equal(calls.length,0);
   assert.equal(states[1].length,1);
   assert.equal(states[1][0].hash,'2');
   assert.equal(render().find(n=>n.type==='duplicates').props.duplicates[0],'original');
   return;
  }
  if(scenario!=='no request'){
   assert.equal(calls.length,0);
   const props=render().find(n=>n.type==='choice').props;
   if(scenario==='stale')open=[];
   if(scenario==='ordinary')props.choose();else props.choose(task,props.photos[1]);
   await settle();
  }
  if(scenario==='replace'){assert.deepEqual(calls,[['store','original','2']]);assert.equal(states[1][0].hash,'1');assert.equal(states[1].length,1);}
  else if(['failure','stale'].includes(scenario)){assert.equal(calls.length,0);assert.equal(states[1].length,2);}
  else {assert.deepEqual(calls,[['store','new','1'],['store','new','2']]);assert.equal(states[1].length,0);}
 });
}
