import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { validCountQuantity } from '../lib/count-flow.ts';
import { findCountDraftConflicts, sameCountCardDraft, unclassifiedCountZone } from '../lib/count-card-drafts.ts';

const compile = code => ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX }, fileName: 'actual.tsx' }).outputText;
const source = readFileSync(new URL('../app/pilot/count-workspace.tsx', import.meta.url), 'utf8');
const ast = ts.createSourceFile('workspace.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const workspace = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'CountWorkspace');
function actualHandler(name, scope) {
  const fn = workspace.body.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
  assert.ok(fn);
  const context = { ...scope };
  runInNewContext(compile(fn.getText(ast)), context);
  return context[name];
}
const cardModule = { exports: {} };
const reactJsx = await import('react/jsx-runtime');
runInNewContext(compile(readFileSync(new URL('../app/pilot/count-entry-card.tsx', import.meta.url), 'utf8')), {
  exports: cardModule.exports, module: cardModule,
  require: name => name === 'react' ? React : name === 'react/jsx-runtime' ? reactJsx : new Proxy({}, { get: () => () => null }),
});
const CountEntryCard = cardModule.exports.default;
function renderCard(props = {}) {
  return renderToStaticMarkup(React.createElement(CountEntryCard, {
    name: '伊比利火腿', unit: '包', quantity: '0', note: '本期用完，下期可移除。',
    unclassified: false, saveState: 'saved', onQuantity() {}, onNote() {}, onAssign() {}, ...props,
  }));
}

test('classified cards retain zero/note but contain no repeated area tag or assignment control', () => {
  const html = renderCard();
  assert.match(html, /value="0"/); assert.match(html, /本期用完，下期可移除/); assert.match(html, /已儲存/);
  assert.doesNotMatch(html, /儲物區|冷藏區|冷凍區|<select|type="range"/);
});
test('a reviewed receipt label is secondary to the existing count name', () => {
  const html=renderCard({receiptName:'Ibérico'});
  assert.match(html,/<strong>伊比利火腿<\/strong><small class="count-item-receipt-name">Ibérico<\/small>/);
  assert.doesNotMatch(renderCard({receiptName:'伊比利火腿'}),/count-item-receipt-name/);
});
test('unclassified cards alone offer area assignment; empty quantity stays blank', () => {
  const html = renderCard({ unclassified: true, quantity: '', note: '', saveState: 'empty' });
  assert.match(html, /儲物區/); assert.match(html, /value=""/); assert.doesNotMatch(html, /已儲存|<textarea/);
  assert.equal(unclassifiedCountZone(' 未 分類 '), true); assert.equal(unclassifiedCountZone('冷藏區'), false);
});
test('a note-only card never invents a count, and invalid quantity gets a repair instruction', () => {
  const noteOnly = renderCard({ quantity: '' });
  assert.match(noteOnly, /value=""/); assert.doesNotMatch(noteOnly, /value="0"/);
  const invalid = renderCard({ quantity: '-1', saveState: 'invalid' });
  assert.match(invalid, /aria-invalid="true"/); assert.match(invalid, /請填 0 或正數/); assert.doesNotMatch(invalid, /儲存中/);
});
test('product source details remain available and only the permitted editor is rendered', () => {
  const html = renderCard({ supplier: '供應商 A', specification: '500g', editor: React.createElement('button', null, '修改') });
  assert.match(html, /<details/); assert.match(html, /供應商 A｜500g/); assert.match(html, />修改<\/button>/);
  assert.doesNotMatch(renderCard(), />修改<\/button>/);
});

function saveHarness(drafts, responder) {
  const scope = {
    saveTimer: { current: null }, pendingSaves: { current: null }, countSession: { id: 'session' },
    dirtyDrafts: { current: drafts }, savedDrafts: { current: {} }, draftVersions: { current: {} },
    conflictDrafts: { current: {} }, countSaveRequests: { current: new Map() }, crypto,
    failedKeys: { current: new Set() }, saveFailure: { current: false }, setNotice() {}, publishDraftStatus() {},
    clearTimeout, validCountQuantity, sameCountCardDraft, persistRecovery:()=>true, setAuthRequired(){}, countAuthRequired:()=>false,
    withCountSaveTimeout: request => request({}),
    supabase: { rpc: (name, args) => ({ abortSignal: () => responder(name, args, scope) }) },
  };
  return { scope, flush: actualHandler('flushDrafts', scope) };
}
test('combined autosave preserves a newer note entered while the quantity request is in flight', async () => {
  const requests = [];
  const h = saveHarness({ 'zone:item': { quantity: '0', note: 'first' } }, async (_name, args, scope) => {
    requests.push(args.p_entries[0]);
    if (requests.length === 1) scope.dirtyDrafts.current['zone:item'] = { quantity: '0', note: 'later' };
    return { data: [{ zone_id: 'zone', product_id: 'item', updated_at: `version-${requests.length}` }] };
  });
  await h.flush();
  assert.equal(requests.length, 2); assert.equal(requests[0].quantity, 0); assert.equal(requests[1].note, 'later');
  assert.equal(requests[1].expected_updated_at, 'version-1');
  assert.equal(h.scope.savedDrafts.current['zone:item'].note, 'later');
  assert.equal(Object.keys(h.scope.dirtyDrafts.current).length, 0);
});
test('the same product in different areas remains independent; only the stale local row conflicts', () => {
  const dirty = { 'cold:milk': { quantity: '3', note: '我的輸入' }, 'frozen:milk': { quantity: '7', note: '' } };
  const conflicts = findCountDraftConflicts(dirty, { 'cold:milk': 'old', 'frozen:milk': 'same' }, [
    { zone_id: 'cold', product_id: 'milk', quantity: 4, note: '他人更新', updated_at: 'new' },
    { zone_id: 'frozen', product_id: 'milk', quantity: 2, note: null, updated_at: 'same' },
    { zone_id: 'other', product_id: 'milk', quantity: 99, note: null, updated_at: 'new' },
  ]);
  assert.deepEqual(Object.keys(conflicts), ['cold:milk']);
  assert.equal(conflicts['cold:milk'].shared.quantity, '4');
  assert.equal(dirty['frozen:milk'].quantity, '7');
});
test('matching retry values are not a conflict, while blank and zero stay distinct', () => {
  const rows = [{ zone_id: 'zone', product_id: 'item', quantity: 0, note: '備註', updated_at: 'new' }];
  assert.deepEqual(findCountDraftConflicts({ 'zone:item': { quantity: '0.0', note: ' 備註 ' } }, {}, rows), {});
  assert.equal(Object.keys(findCountDraftConflicts({ 'zone:item': { quantity: '', note: '備註' } }, {}, rows)).length, 1);
});
function conflictHarness(choice, responder = async () => ({})) {
  let quantities = { 'zone:item': '3', 'other:item': '7' }, notes = { 'zone:item': '我的備註', 'other:item': '保留' };
  const scope = {
    conflictDrafts: { current: { 'zone:item': { shared: { quantity: '4', note: '他人的備註' }, updatedAt: 'reviewed' } } },
    mutationLock: { current: false }, draftVersions: { current: { 'zone:item': 'old', 'other:item': 'other-old' } },
    savedDrafts: { current: {} }, draftValues: { current: { 'zone:item': { quantity: '3', note: '我的備註' }, 'other:item': { quantity: '7', note: '保留' } } },
    dirtyDrafts: { current: { 'zone:item': { quantity: '3', note: '我的備註' }, 'other:item': { quantity: '7', note: '保留' } } },
    failedKeys: { current: new Set(['zone:item', 'other:item']) }, saveFailure: { current: true },
    setQuantities: change => { quantities = change(quantities); }, setNotes: change => { notes = change(notes); },
    setDraftConflicts() {}, publishDraftStatus() {}, setNotice() {}, saveDraft: () => responder(scope),
  };
  return { scope, run: () => actualHandler('resolveDraftConflict', scope)('zone:item', choice), values: () => ({ quantities, notes }) };
}
test('adopting one shared row preserves every unrelated unsaved area and its original version', async () => {
  const h = conflictHarness('shared'); await h.run();
  assert.equal(h.values().quantities['zone:item'], '4');
  assert.equal(h.values().notes['zone:item'], '他人的備註');
  assert.equal(h.scope.dirtyDrafts.current['zone:item'], undefined);
  assert.equal(h.scope.dirtyDrafts.current['other:item'].quantity, '7');
  assert.equal(h.scope.dirtyDrafts.current['other:item'].note, '保留');
  assert.equal(h.scope.draftVersions.current['other:item'], 'other-old');
  assert.equal(h.scope.failedKeys.current.has('other:item'), true);
});
test('keeping local input sends the reviewed token and another concurrent edit remains a conflict', async () => {
  const h = conflictHarness('local', async scope => {
    const saver = saveHarness(scope.dirtyDrafts.current, async (_name, args) => {
      assert.equal(args.p_entries.find(row => row.zone_id === 'zone').expected_updated_at, 'reviewed');
      return { error: new Error('COUNT_DRAFT_CHANGED') };
    });
    saver.scope.draftVersions.current = scope.draftVersions.current;
    await saver.flush();
    assert.equal(saver.scope.saveFailure.current, true);
    assert.equal(saver.scope.dirtyDrafts.current['zone:item'].quantity, '3');
    assert.equal(saver.scope.dirtyDrafts.current['other:item'].note, '保留');
  });
  await h.run();
  assert.equal(h.values().quantities['zone:item'], '3');
  assert.equal(h.values().notes['zone:item'], '我的備註');
});
test('unresolved reviewed conflicts block autosave until the user chooses a value', async () => {
  const h = saveHarness({ 'zone:item': { quantity: '3', note: '' } }, () => assert.fail('unreviewed overwrite'));
  h.scope.conflictDrafts.current['zone:item'] = { shared: { quantity: '4', note: '' }, updatedAt: 'new' };
  await h.flush();
  assert.equal(h.scope.dirtyDrafts.current['zone:item'].quantity, '3');
});
for(const fails of [false,true])test(`comparison reads exact area batches and preserves input when reads ${fails?'fail':'succeed'}`, async () => {
  const dirty = Object.fromEntries(Array.from({ length: 205 }, (_, i) => [`zone:item-${i}`, { quantity: String(i), note: '未存' }]));
  const reads = [];
  const scope = {
    countSession: { id: 'session' }, mutationLock: { current: false }, saveTimer: { current: null }, pendingSaves: { current: null },
    dirtyDrafts: { current: dirty }, draftVersions: { current: {} }, conflictDrafts: { current: {} },
    findCountDraftConflicts, clearTimeout, setBusy() {}, setDraftConflicts() {}, setNotice() {},
    withCountSaveTimeout: request => request({}),
    supabase: { from: table => {
      assert.equal(table, 'count_drafts');
      const filters = {};
      const chain = { select: () => chain, eq: (key, value) => { filters[key] = value; return chain; }, in: (_key, value) => { filters.products = value; return chain; }, abortSignal: async () => {
        reads.push(filters);
        if (fails && reads.length === 2) throw new Error('offline');
        return { data: filters.products.includes('item-0')?[{ zone_id: 'zone', product_id: 'item-0', quantity: 4, note: '他人的備註', updated_at: 'new' }]:[] };
      } };
      return chain;
    } },
  };
  await actualHandler('compareDraftConflicts', scope)();
  assert.equal(reads.length, fails?2:3);
  assert.ok(reads.every(read => read.session_id === 'session' && read.zone_id === 'zone' && read.products.length <= 100));
  assert.equal(Object.keys(scope.dirtyDrafts.current).length, 205);
  assert.equal(scope.dirtyDrafts.current['zone:item-0'].quantity, '0');
  assert.equal(Object.keys(scope.conflictDrafts.current).length, fails?0:1);
  if(!fails)assert.equal(scope.conflictDrafts.current['zone:item-0'].updatedAt,'new');
  assert.equal(scope.mutationLock.current, false);
});
test('note-only save sends null quantity; a failed save retains both input fields for retry', async () => {
  let first = true;
  const h = saveHarness({ 'zone:item': { quantity: '', note: '請行政確認' } }, async (_name, args) => {
    assert.equal(args.p_entries[0].quantity, null); assert.equal(args.p_entries[0].note, '請行政確認');
    if (first) { first = false; return { error: new Error('COUNT_DRAFT_CHANGED') }; }
    return { data: [{ zone_id: 'zone', product_id: 'item', updated_at: 'v1' }] };
  });
  await h.flush(); assert.equal(h.scope.saveFailure.current, true); assert.equal(h.scope.dirtyDrafts.current['zone:item'].note, '請行政確認');
  await h.flush(); assert.equal(h.scope.saveFailure.current, false); assert.equal(Object.keys(h.scope.dirtyDrafts.current).length, 0);
});
test('a pure invalid draft is retained without being sent or marked saved', async () => {
  const h = saveHarness({ 'zone:item': { quantity: '-1', note: '備註' } }, async () => { assert.fail('invalid count must not be submitted'); });
  await h.flush(); assert.equal(h.scope.dirtyDrafts.current['zone:item'].quantity, '-1');
  assert.equal(Object.keys(h.scope.savedDrafts.current).length, 0);
});

function assignmentHarness({ saveError = false, refresh = true, rpcError, action='count.assign-zone' } = {}) {
  const events = [], notices = [], refreshGate=[], pickerGate=[],requests=[];
  const scope = {
    zoneReloadRequired:false,setCountRefreshRequired:value=>refreshGate.push(value),setZoneReloadRequired:value=>pickerGate.push(value),setNotice:value=>notices.push(value),
    mutationLock: { current: false }, setBusy: value => events.push(`busy:${value}`), setZoneNotice: value => notices.push(value),
    draftVersions: { current: { 'source:item': 'old' } },
    persistZone: async () => { events.push('flush'); scope.draftVersions.current['source:item'] = 'saved'; return { error: saveError }; },
    runZoneOperation: async (action, data) => { requests.push({action,data});events.push(`assign:${data.expected_updated_at}`); if (rpcError) throw new Error(rpcError); },
    loadCountData: async () => { events.push('refresh'); return refresh ? {} : undefined; },
    setZonePicker: value => events.push(value === null ? 'close' : 'open'),
    setSelectedZoneId:value=>events.push(`zone:${value}`),setEntryQuery:value=>events.push(`query:${value}`),
  };
  return { scope, events, notices, refreshGate,pickerGate, requests,run: () => actualHandler('mutateZone', scope)(action, { source_zone_id: 'source', product_id: 'item', target_zone_id: 'target' }) };
}
test('assignment first flushes the combined draft and uses the resulting concurrency version', async () => {
  const h = assignmentHarness(); assert.equal(await h.run(), true);
  assert.deepEqual(h.events, ['busy:true', 'flush', 'assign:saved', 'refresh', 'close', 'busy:false']);
  assert.equal(h.scope.mutationLock.current, false);
});
test('failed draft save prevents assignment and failed refresh cannot become false success', async () => {
  const unsaved = assignmentHarness({ saveError: true }); assert.equal(await unsaved.run(), false);
  assert.ok(!unsaved.events.some(event => event.startsWith('assign:')));
  const stale = assignmentHarness({ refresh: false }); assert.equal(await stale.run(), false);
  assert.ok(!stale.events.includes('close')); assert.match(stale.notices.at(-1), /變更已儲存.*重新讀取共同進度/);
});
test('target conflicts explain how to recover rather than inviting an identical retry', async () => {
  const h = assignmentHarness({ rpcError: 'COUNT_TARGET_ALREADY_HAS_PRODUCT' }); await h.run();
  assert.match(h.notices.at(-1), /已有相同品項.*選擇其他區域/);
  assert.ok(!h.events.includes('close'));
});
test('editing a catalog unit blocks new count entry until the actual current snapshot is loaded', async () => {
  for (const refresh of [true, false]) {
    const events = [], notices = [];
    const scope = {
      updateProduct: () => events.push('catalog'),
      setCountRefreshRequired: value => events.push(`block:${value}`),
      loadCountData: async () => { events.push('snapshot'); return refresh ? {} : undefined; },
      setNotice: value => notices.push(value),
    };
    await actualHandler('updateCountProduct', scope)({ id: 'item', count_unit: '箱' });
    assert.deepEqual(events, ['catalog', 'block:true', 'snapshot']);
    if (!refresh) assert.match(notices[0], /重新讀取共同進度/);
  }
});
test('editing a name cannot clear a price that was not loaded', async () => {
  const editorSource = readFileSync(new URL('../app/pilot/product-basic-editor.tsx', import.meta.url), 'utf8');
  const editorAst = ts.createSourceFile('editor.tsx', editorSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const editor = editorAst.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'ProductBasicEditor');
  const form = editor.body.statements.filter(ts.isVariableStatement).flatMap(node => [...node.declarationList.declarations]).find(node => node.name.getText(editorAst) === 'form');
  assert.ok(form?.initializer);
  for (const price of [undefined, null, 123.5]) for (const uncertain of [false,true]) {
    let payload, attempted=false, confirmed=false;
    const scope = {
      exports: {}, require: () => reactJsx, product: { id: 'item' },
      draft: { name: '火腿', count_unit: '包', specification: null, updated_at: 'v1', unit_price: price },
      countContext:undefined,includePrice: true, canEditBasic:true,operation: { busy: false, error: '', run: async (_action, data) => { assert.equal(attempted,true); payload = data; return uncertain?undefined:data; } },
      onSaved: async () => {confirmed=true;}, onSaveAttempt: () => {attempted=true;}, close() {}, setNotice() {}, setDraft() {},
    };
    runInNewContext(compile(`globalThis.form = (${form.initializer.getText(editorAst)});`), scope);
    await scope.form.props.onSubmit({ preventDefault() {} });
    assert.equal(Object.hasOwn(payload, 'unit_price'), price !== undefined);
    if (price !== undefined) assert.equal(payload.unit_price, price);
    assert.equal(attempted,true);assert.equal(confirmed,!uncertain);
  }
});
test('an uncertain product edit keeps counting blocked after its dialog is cancelled', async () => {
  const notices=[], gate=[];
  actualHandler('prepareProductSave',{setCountRefreshRequired:value=>gate.push(value),setNotice:value=>notices.push(value)})();
  assert.deepEqual(gate,[true]);
  const canLeave=await actualHandler('leaveEntry',{
    mutationLock:{current:false},editingProductId:'',countRefreshRequired:gate[0],setNotice:value=>notices.push(value),
    flushDrafts:async()=>assert.fail('must confirm snapshot before further count operations'),
  })();
  assert.equal(canLeave,false);assert.match(notices.at(-1),/重新讀取共同進度/);
});

function actualEditorExpression(name, scope) {
  const text = readFileSync(new URL('../app/pilot/product-basic-editor.tsx', import.meta.url), 'utf8');
  const parsed = ts.createSourceFile('editor.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const component = parsed.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'ProductBasicEditor');
  const declaration = component.body.statements.filter(ts.isVariableStatement).flatMap(node => [...node.declarationList.declarations]).find(node => node.name.getText(parsed) === name);
  assert.ok(declaration?.initializer);
  const context = { exports: {}, require: () => reactJsx, onRemove:undefined,onNoStock:undefined,onEditNote:undefined,removeError:undefined,...scope };
  runInNewContext(compile(`globalThis.result = (${declaration.initializer.getText(parsed)});`), context);
  return context.result;
}
test('staff edit menu exposes area correction without a basic-data form or write call', async () => {
  const menu = actualEditorExpression('editorContent', {
    editView:'actions',onChangeArea:async()=>true,canEditBasic:false,choosingArea:false,product:{name:'火腿'},
    ChevronRight:()=>null,notice:'',form:React.createElement('form',null,'品名 單位 單價'),
  });
  const html=renderToStaticMarkup(menu);
  assert.match(html,/更改儲物區/);assert.doesNotMatch(html,/修改品項資料|<form|<input|單價/);
  const form=actualEditorExpression('form',{
    countContext:undefined,canEditBasic:false,product:{id:'item'},draft:{name:'火腿',count_unit:'包'},includePrice:true,
    operation:{busy:false,error:'',run:()=>assert.fail('staff must not call a basic-product RPC')},
    onSaveAttempt:()=>assert.fail('staff must not start a catalog save'),close(){},
  });
  await form.props.onSubmit({preventDefault(){}});
});
test('manager chooses product or area editing before entering a form, preserving an unsaved basic draft', () => {
  const scope={onChangeArea:async()=>true,canEditBasic:true,choosingArea:false,product:{name:'火腿'},ChevronRight:()=>null,notice:'',form:React.createElement('form',null,React.createElement('input',{defaultValue:'尚未儲存的品名'}))};
  const actions=renderToStaticMarkup(actualEditorExpression('editorContent',{...scope,editView:'actions'}));
  assert.match(actions,/修改品項資料/);assert.match(actions,/更改儲物區/);assert.doesNotMatch(actions,/<form/);
  const basic=renderToStaticMarkup(actualEditorExpression('editorContent',{...scope,editView:'basic'}));
  assert.match(basic,/尚未儲存的品名/);assert.doesNotMatch(basic,/更改儲物區|count-edit-choice/);
});
test('area correction opens only after quantity and note drafts have been saved', async () => {
  for(const failed of [true,false]){
    const events=[];
    const scope={mutationLock:{current:false},countRefreshRequired:false,persistZone:async()=>{events.push('flush');return {error:failed};},setZoneNotice(){},setZonePicker:value=>events.push(value.mode)};
    const result=await actualHandler('openCountZoneCorrection',scope)({productId:'item',sourceZoneId:'source',productName:'火腿'});
    assert.equal(result,!failed);assert.deepEqual(events,failed?['flush']:['flush','move']);
  }
});
test('confirmed correction uses the new move operation and follows the item into its target zone', async () => {
  const h=assignmentHarness({action:'count.move-zone'});assert.equal(await h.run(),true);
  assert.equal(h.requests[0].action,'count.move-zone');assert.equal(h.requests[0].data.expected_updated_at,'saved');
  assert.ok(h.events.indexOf('flush')<h.events.indexOf('assign:saved'));
  assert.ok(h.events.includes('zone:target'));assert.ok(h.events.includes('query:'));
  assert.match(h.notices.at(-1),/儲物區已更正.*數量與備註已保留/);
});
test('a timed-out correction or a failed refresh blocks both counting and repeated area actions', async () => {
  for(const options of [{rpcError:'COUNT_SAVE_TIMEOUT'},{refresh:false}]){
    const h=assignmentHarness({...options,action:'count.move-zone'});assert.equal(await h.run(),false);
    assert.equal(h.refreshGate.at(-1),true);assert.equal(h.pickerGate.at(-1),true);assert.ok(!h.events.includes('close'));
    const gated=actualHandler('mutateZone',{...h.scope,zoneReloadRequired:true});
    const count=h.requests.length;assert.equal(await gated('count.move-zone',{}),false);assert.equal(h.requests.length,count);
  }
});
test('a completed count or changed draft requires fresh progress, while a target collision allows a different choice', async () => {
  for(const rpcError of ['COUNT_SESSION_NOT_ACTIVE','COUNT_DRAFT_CHANGED']){
    const h=assignmentHarness({action:'count.move-zone',rpcError});await h.run();
    assert.equal(h.refreshGate.at(-1),true);assert.equal(h.pickerGate.at(-1),true);assert.match(h.notices.at(-1),/重新讀取共同進度/);
  }
  const collision=assignmentHarness({action:'count.move-zone',rpcError:'COUNT_TARGET_ALREADY_HAS_PRODUCT'});await collision.run();
  assert.equal(collision.refreshGate.length,0);assert.equal(collision.pickerGate.length,0);assert.match(collision.notices.at(-1),/選擇其他區域/);
});
test('unknown move recovery refreshes directly without reopening the normal leave guard', async () => {
  const events=[];
  const scope={mutationLock:{current:false},editingProductId:'',countRefreshRequired:true,setBusy(){},persistZone:async()=>{events.push('flush');return {};},loadCountData:async()=>{events.push('read');return {};},setZonePicker:value=>events.push(value===null?'close':'open'),setZoneNotice(){},setNotice(){},leaveEntry:()=>assert.fail('normal leave is blocked for unknown outcomes')};
  await actualHandler('reloadZoneProgress',scope)();assert.deepEqual(events,['flush','read','close']);assert.equal(scope.mutationLock.current,false);
});
test('a retried uncertain move retains its idempotency request identifier', async () => {
  const requests=[];let sequence=0;
  const scope={zoneRequests:{current:new Map()},storeId:'store',crypto:{randomUUID:()=>`request-${++sequence}`},
    withCountSaveTimeout:request=>request({}),supabase:{rpc:(_name,args)=>({abortSignal:async()=>{requests.push(args);if(requests.length===1)throw new Error('timeout');return {data:{zone_id:'target'}};}})},
  };
  const run=actualHandler('runZoneOperation',scope),payload={session_id:'session',source_zone_id:'source',target_zone_id:'target',product_id:'item',expected_updated_at:'saved'};
  await assert.rejects(run('count.move-zone',payload),/timeout/);await run('count.move-zone',payload);
  assert.equal(requests[0].p_request_id,requests[1].p_request_id);assert.equal(sequence,1);
});


test('field removal flushes pending notes before collecting every area version and reloads shared data',async()=>{
 const order=[];const scope={countSession:{id:'count'},mutationLock:{current:false},window:{confirm:()=>true},setBusy(){},setNotice(){},setCountRefreshRequired(){},setEditingProductId(){},setLastRemoved(){},draftVersions:{current:{'cold:p':'old','bar:p':'bar-version','cold:other':'other-version'}},persistZone:async()=>{order.push('save');scope.draftVersions.current['cold:p']='saved';return{};},fieldOperation:{run:async(action,data)=>{order.push('remove');assert.equal(action,'count.field-remove');assert.equal(JSON.stringify(data.versions),JSON.stringify({cold:'saved',bar:'bar-version'}));return{product_id:'p',removed_at:'now'};}},loadCountData:async()=>{order.push('reload');return{};}};
 assert.equal(await actualHandler('removeCountItem',scope)('p','霸王骨'),true);assert.deepEqual(order,['save','remove','reload']);assert.equal(scope.mutationLock.current,false);
});
test('field removal stops when saving fails, retaining input and avoiding a mutation',async()=>{
 let called=false;const scope={countSession:{id:'count'},mutationLock:{current:false},window:{confirm:()=>true},setBusy(){},setNotice(){},persistZone:async()=>({error:'offline'}),fieldOperation:{run:()=>{called=true;}}};
 assert.equal(await actualHandler('removeCountItem',scope)('p','霸王骨'),false);assert.equal(called,false);assert.equal(scope.mutationLock.current,false);
});

test('field removal is available to staff in the existing edit menu with inline validation',()=>{
 const html=renderToStaticMarkup(actualEditorExpression('editorContent',{editView:'actions',onChangeArea:async()=>true,onRemove:async()=>false,removeError:'各儲物區須先填 0',canEditBasic:false,choosingArea:false,product:{name:'霸王骨'},ChevronRight:()=>null,notice:'',form:null}));
 assert.match(html,/移出盤點/);assert.match(html,/role="alert"/);assert.match(html,/各儲物區須先填 0/);assert.doesNotMatch(html,/修改品項資料/);
});

test('rejected field removal refreshes shared data and releases the edit lock for retry',async()=>{
 const flags=[];let reloads=0;
 const scope={countSession:{id:'count'},mutationLock:{current:false},window:{confirm:()=>true},setBusy(){},setNotice(){},setCountRefreshRequired:v=>flags.push(v),draftVersions:{current:{}},persistZone:async()=>({}),fieldOperation:{run:async()=>undefined},loadCountData:async()=>{reloads++;return{};}};
 assert.equal(await actualHandler('removeCountItem',scope)('p','誤加品項'),false);
 assert.deepEqual(flags,[true,false]);assert.equal(reloads,1);assert.equal(scope.mutationLock.current,false);
});

test('no-stock action invokes only the explicit zero callback and closes after save',async()=>{
 let saves=0,closed=0;
 const menu=actualEditorExpression('editorContent',{editView:'actions',onChangeArea:async()=>true,onNoStock:async()=>{saves++;return true;},canEditBasic:false,choosingArea:false,product:{name:'奶油'},ChevronRight:()=>null,notice:'',form:null,setChoosingArea(){},close(){closed++;},setNotice(){}});
 const children=React.Children.toArray(menu.props.children);const action=children.find(c=>c.type==='button');
 assert.match(renderToStaticMarkup(action),/本次無庫存/);await action.props.onClick();assert.equal(saves,1);assert.equal(closed,1);
});


test('compact field rows show a zero opening without filling the new count or repeating save cards', () => {
  const html=renderCard({compact:true,quantity:'',note:'',opening:{quantity:0,unit:'包'}});
  assert.match(html,/期初：0 包/);
  assert.match(html,/value=""/);
  assert.doesNotMatch(html,/已儲存|>備註</);
  assert.match(renderCard({compact:true,opening:{quantity:null,unit:'包'}}),/期初：未提供/);
  assert.match(renderCard({compact:true,saveState:'error'}),/尚未儲存，輸入已保留/);
});


test('count summary shows the familiar name and code, with supplier details only on expansion',()=>{
 const html=renderCard({compact:true,name:'鐵塔鮮奶油',code:'CP-9001',supplier:'供應商 A'});
 const summary=html.match(/<summary>(.*?)<\/summary>/)[1];
 assert.match(summary,/鐵塔鮮奶油/);assert.match(summary,/CP-9001/);assert.doesNotMatch(summary,/供應商|正式名稱/);
 assert.match(html,/供應商 A/);
 for(const code of ["BH-1234","F000001"]){
  const card=renderCard({compact:true,name:"門市別名",receiptName:"新正式品名",code});
  assert.match(card,/門市別名.*新正式品名/);assert.ok(!card.includes(code));
 }
});
test('swipe reveals removal only after horizontal movement and requires an explicit click',async()=>{
 const hooks=[];let cursor=0,removed=0;const mod={exports:{}};
 const fakeReact={...React,useState:v=>{const i=cursor++;if(!(i in hooks))hooks[i]=v;return [hooks[i],x=>hooks[i]=typeof x==='function'?x(hooks[i]):x];},useRef:v=>{const i=cursor++;return hooks[i]||(hooks[i]={current:v});}};
 runInNewContext(compile(readFileSync(new URL('../app/pilot/count-entry-card.tsx',import.meta.url),'utf8')),{exports:mod.exports,module:mod,require:n=>n==='react'?fakeReact:n==='react/jsx-runtime'?reactJsx:new Proxy({},{get:()=>()=>null})});
 const render=(disabled=false)=>{cursor=0;return mod.exports.default({name:'火腿',unit:'包',quantity:'',note:'',unclassified:false,saveState:'empty',compact:true,disabled,onRemove:async()=>{removed++;return true;}});};
 let tree=render();const event=(x,y,input=false)=>({touches:[{clientX:x,clientY:y}],changedTouches:[{clientX:x,clientY:y}],target:{closest:()=>input?{}:null}});
 tree.props.onTouchStart(event(150,10));tree.props.onTouchMove(event(140,100));tree.props.onTouchEnd(event(20,100));tree=render();assert.doesNotMatch(tree.props.className,/is-revealed/);
 tree.props.onTouchStart(event(150,10,true));tree.props.onTouchEnd(event(20,10));tree=render();assert.doesNotMatch(tree.props.className,/is-revealed/);
 tree.props.onTouchStart(event(150,10));tree.props.onTouchEnd(event(20,12));tree=render();assert.match(tree.props.className,/is-revealed/);assert.equal(removed,0);
 let button=React.Children.toArray(tree.props.children).find(n=>n.type==='button');await button.props.onClick();assert.equal(removed,1);tree=render();assert.doesNotMatch(tree.props.className,/is-revealed/);
 tree=render(true);tree.props.onTouchStart(event(150,10));tree.props.onTouchEnd(event(20,10));assert.doesNotMatch(render(true).props.className,/is-revealed/);
});
