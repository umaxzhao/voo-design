// Start npm run dev -- --host 127.0.0.1 --port 5253, then:
// flock /tmp/voo-e2e.lock node tests/e2e/roundtrip.e2e.mjs
import { withEditorBrowser } from "./editor-browser-fixture.mjs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { access, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY = '1';
const phase = process.env.ROUNDTRIP_PHASE || 'after';
const shots = process.env.ROUNDTRIP_SHOTS_DIR || join(tmpdir(), "voo-roundtrip");
const root = new URL('../fixtures/roundtrip/', import.meta.url);
await mkdir(shots,{recursive:true});
const rows = [];
const lossEvidence = [];
const cancelChecked = new Set();
const unexpectedNativeDialogs = [];
await withEditorBrowser(async ({ page: initialPage, origin }) => {
 const browser = initialPage.context().browser();
 let page;
 let downloads = [];
 const downloadWaiters = [];
 const freshPage = async () => {
  if (page) await page.context().close();
  page = await browser.newPage({viewport:{width:1280,height:900},acceptDownloads:true});
  downloads = [];
  downloadWaiters.length = 0;
  page.on('download', file => { const waiter = downloadWaiters.shift(); if (waiter) waiter(file); else downloads.push(file); });
  page.setDefaultTimeout(90000);
  page.on('worker', worker=>console.log('ROUNDTRIP WORKER module',worker.url()));
  page.on('requestfailed', request=>console.log('ROUNDTRIP WORKER requestfailed',request.url(),request.failure()?.errorText));
  page.on('pageerror',error=>console.error('PAGE ERROR',error.message));
  page.on('console',message=>{if(message.text().startsWith('ROUNDTRIP WORKER')) console.log(message.text());});
  if (phase === 'before') {
   for (const source of ['src/canvas/store/project_io.js','src/canvas/editor/editor_svg_import.js']) {
    const original=execFileSync('git',['show',`${process.env.ROUNDTRIP_BASELINE_REF || 'origin/main'}:${source}`],{encoding:'utf8'});
    await page.route(`**/${source}*`,route=>route.fulfill({contentType:'application/javascript',body:original}));
   }
  }
  page.on('dialog', async d => {
   if (d.type() === 'beforeunload') { await d.accept(); return; }
   unexpectedNativeDialogs.push({ type: d.type(), message: d.message() });
   await d.accept();
  });
  await page.addInitScript(()=>{
   const NativeWorker = window.Worker;
   window.Worker = class extends NativeWorker {
    constructor(...args) {
     super(...args);
     console.log('ROUNDTRIP WORKER constructed',String(args[0]));
     this.addEventListener('error', event=>console.log('ROUNDTRIP WORKER error',event.message));
     this.addEventListener('messageerror', ()=>console.log('ROUNDTRIP WORKER messageerror'));
     this.addEventListener('message',({data})=>{
      if (data?.type) console.log('ROUNDTRIP WORKER', data.type, data.stage || '', data.percent ?? '');
     });
    }
   };
  });
  await page.addInitScript(()=>{localStorage.setItem('ciw.locale',JSON.stringify('en'));for(const name of ['showSaveFilePicker','showOpenFilePicker']){try{delete window[name];}catch{}try{window[name]=undefined;}catch{}}});
 };
 const start = async () => {await page.goto(`${origin}/?voo-test=1`,{waitUntil:'domcontentloaded'});await page.getByTestId('editor-top-bar').getByRole('button',{name:'New File',exact:true}).waitFor();};
 const deadline = promise => { let timer; return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('operation exceeded 120 seconds')),120000);})]).finally(()=>clearTimeout(timer)); };
 const open = async (name,bytes,allowEmpty=false) => {
  console.log('OPEN',name);
  await deadline(page.evaluate(async ({name,bytes})=>{
   const {openVooProject}=await import('/src/canvas/store/project_io.js');
   await openVooProject({fileOrPath:new File([new Uint8Array(bytes)],name)});
  },{name,bytes:Array.from(bytes)}));
  console.log('IMPORTED',name);
  await page.getByTestId('design-editor').waitFor();
  console.log('EDITOR',name);
  await page.waitForFunction(allowEmpty ? ()=>!!window.__vooEditor?.getDocument() : ()=>window.__vooEditor?.getDocument()?.nodes?.length>0);
  await deadline(page.evaluate(()=>document.fonts.ready));
  console.log('READY',name);
  await page.waitForTimeout(500);
 };
 const capture = async (label) => {
  await page.screenshot({path:`${shots}/${label}.png`});
  const value = await page.evaluate(async ()=>{
   const engine=window.__vooEditor;
   const png=await engine.exportFullResPng();
   return {document:engine.serialise(),png};
  });
  await writeFile(`${shots}/${label}.json`,JSON.stringify(value.document,null,2));
  return value;
 };
 const nextDownload = (timeout = 120000) => {
  if (downloads.length) return Promise.resolve(downloads.shift());
  return new Promise((resolve, reject) => {
   const onDownload = file => { clearTimeout(timer); resolve(file); };
   const timer = setTimeout(() => {
    const index = downloadWaiters.indexOf(onDownload);
    if (index >= 0) downloadWaiters.splice(index, 1);
    reject(new Error(`download timeout after ${timeout}ms`));
   }, timeout);
   downloadWaiters.push(onDownload);
  });
 };
 const expectedLosses = format => page.evaluate(async format => {
  const { formatSaveLosses } = await import('/src/canvas/store/save_formats.js');
  const { useDesignStore } = await import('/src/store/design_store.js');
  const document = window.__vooEditor.serialise();
  return formatSaveLosses(format, { pageCount: useDesignStore.getState().pages?.length ?? 1, sceneDoc: document, psdOutputDepth: document.psdDepth });
 }, format);
 const save = async (name, { cancelOnce = false } = {}) => {
  const format = name.split('.').pop().toLowerCase();
  await page.evaluate(async name=>{const {useDesignStore}=await import('/src/store/design_store.js');useDesignStore.setState({fileName:name,filePath:null,fileHandle:null});},name);
  const path=`${shots}/${phase}-${name}`;
  await assert.rejects(access(path), /ENOENT/, `refusing to overwrite ${path}`);
  assert.equal(downloads.length, 0, `stray download before saving ${name}`);
  const losses = await expectedLosses(format);
  const saveResult = page.evaluate(async () => {
   const { saveVooProject } = await import('/src/canvas/store/project_io.js');
   const { useDesignStore } = await import('/src/store/design_store.js');
   const store = useDesignStore.getState();
   return saveVooProject({ store, saveAs: true,
    enginesRef: { current: new Map([[store.editingNodeId, { engine: window.__vooEditor, ready: true }]]) } });
  });
  const dialog = page.locator('[data-testid=confirm-save-loss]');
  const first = await Promise.race([
   saveResult.then(result => ({ kind: 'settled', result })),
   dialog.waitFor({ state: 'visible', timeout: 30000 }).then(() => ({ kind: 'dialog' })),
  ]);
  if (first.kind === 'dialog') {
   assert.ok(losses.length > 0, `unexpected loss dialog for ${name}: ${format} reported no losses`);
   const text = (await dialog.innerText()).replace(/\s+/g, ' ').trim();
   assert.match(text, /^Save anyway\?/, `loss warning title for ${name}`);
   if (format === 'svg') assert.match(text, /SVG/, `SVG loss warning must name SVG: ${name}`);
   if (format === 'psd') assert.match(text, /pixel layers/i, `PSD loss warning must name pixel layers: ${name}`);
   lossEvidence.push({ name, format, losses, text });
   if (cancelOnce && !cancelChecked.has(format)) {
    cancelChecked.add(format);
    await page.locator('[data-testid=confirm-save-loss-cancel]').click();
    const canceled = await saveResult;
    assert.equal(canceled?.canceled, true, `cancel must report canceled for ${name}`);
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForTimeout(1500);
    assert.equal(downloads.length, 0, `canceled save must not download ${name}`);
    await assert.rejects(access(path), /ENOENT/, `canceled save must not write ${path}`);
    return save(name, { cancelOnce: false });
   }
   await page.locator('[data-testid=confirm-save-loss-confirm]').click();
  } else {
   assert.equal(losses.length, 0, `expected loss dialog for ${name}: ${losses.map(loss=>loss.key).join(', ')}`);
   assert.notEqual(first.result?.canceled, true, `save ${name} must not be canceled`);
  }
  const result = await saveResult;
  assert.notEqual(result?.canceled, true, `confirmed save must not be canceled for ${name}`);
  const file = await nextDownload();
  await file.saveAs(path);
  return readFile(path);
 };
 const compare = async (a,b) => {
  const fields=['kind','name','x','y','width','height','fill','fills','text'];
  const normalize=d=>d.nodes.map(n=>Object.fromEntries(fields.filter(k=>n[k]!==undefined).map(k=>[k,n[k]])));
  const tree=JSON.stringify(normalize(a.document))===JSON.stringify(normalize(b.document));
  const pixel=await page.evaluate(async ({a,b})=>{
   const decode=async data=>{const img=await createImageBitmap(await(await fetch(data)).blob());const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);img.close();return {w:c.width,h:c.height,data:ctx.getImageData(0,0,c.width,c.height).data};};
   const x=await decode(a),y=await decode(b);if(x.w!==y.w||x.h!==y.h)return 100;
   let different=0;for(let i=0;i<x.data.length;i+=4){if([0,1,2,3].some(c=>Math.abs(x.data[i+c]-y.data[i+c])>2))different++;}return 100*different/(x.w*x.h);
  },{a:a.png,b:b.png});
  return {tree,pixel};
 };
 for (const name of (await readdir(root)).filter(n=>/\.(fig|svg|psd)$/.test(n) && (!process.env.ROUNDTRIP_FILTER || n.includes(process.env.ROUNDTRIP_FILTER)))) {
  const row={fixture:name};rows.push(row);
  try {
   await freshPage();
   await start();await open(name,await readFile(new URL(name,root)));
   await page.evaluate(()=>{const e=window.__vooEditor;const n=e.addRectAt({x:20,y:120});e.updateNode(n.id,{name:'Roundtrip live edit',width:25,height:18,fill:'#ff6600'});});
   const before=await capture(`${phase}-${name}-open`);row.nodes=before.document.nodes.length;
   const native=await save(`${name}.voo`);
   const exported=await save(name, { cancelOnce: /\.(psd|svg)$/i.test(name) });
   await start();await open(`${name}.voo`,native,true);
   const after=await capture(`${phase}-${name}-native`);row.native=await compare(before,after);row.reopenedNodes=after.document.nodes.length;
   await start();await open(name,exported,true);
   const original=await capture(`${phase}-${name}-original`);row.originalNodes=original.document.nodes.length;
   row.original=await compare(before,original);
  } catch(error) {row.error=error.message;await page.screenshot({path:`${shots}/${phase}-${name}-failure.png`,timeout:15000}).catch(()=>{});}
  console.log(JSON.stringify(row));
 }
 console.log('LOSS_EVIDENCE', JSON.stringify({ lossEvidence: lossEvidence.map(item => ({ name: item.name, format: item.format, losses: item.losses.map(loss => loss.key) })), cancelChecked: [...cancelChecked], unexpectedNativeDialogs }));
 assert.deepEqual(unexpectedNativeDialogs, [], 'unexpected native dialogs must not be dismissed');
}, { openDocument: false, mcpLink: false });
await writeFile(`${shots}/${phase}-report.json`,JSON.stringify(rows,null,2));
const table=['| Fixture | Nodes | Native tree | Native pixel Δ % | Original tree | Original pixel Δ % | Error |','|---|---:|---|---:|---|---:|---|',...rows.map(r=>`| ${r.fixture} | ${r.nodes??'-'} → ${r.reopenedNodes??'-'} | ${r.native?.tree??'-'} | ${r.native?.pixel??'-'} | ${r.original?.tree??'-'} | ${r.original?.pixel??'-'} | ${(r.error||'').replaceAll('\n',' ').replaceAll('|','/')} |`)];
await writeFile(`${process.env.ROUNDTRIP_REPORT_DIR || shots}/roundtrip-${phase}.md`,table.join('\n')+'\n');
await writeFile(`${process.env.ROUNDTRIP_REPORT_DIR || shots}/loss-warnings.json`,JSON.stringify({lossEvidence,cancelChecked:[...cancelChecked],unexpectedNativeDialogs},null,2));
if(phase==='after')assert.ok(rows.length > 0 && rows.every(r=>!r.error&&r.native?.tree&&r.native.pixel===0),'All native round trips must preserve nodes and pixels; see report');
if(phase==='after'&&!process.env.ROUNDTRIP_FILTER){
 assert.ok(lossEvidence.some(item=>item.format==='psd'),'PSD loss warning must be verified');
 assert.ok(lossEvidence.some(item=>item.format==='svg'),'SVG loss warning must be verified');
 assert.ok(cancelChecked.has('psd'),'PSD save cancellation must be verified');
 assert.ok(cancelChecked.has('svg'),'SVG save cancellation must be verified');
}

if (phase === "after") {
  for (const row of rows.filter(item => item.fixture.endsWith(".svg"))) {
    assert.equal(row.original?.pixel, 0, `SVG save and reopen must preserve painted pixels: ${row.fixture}`);
  }
}
