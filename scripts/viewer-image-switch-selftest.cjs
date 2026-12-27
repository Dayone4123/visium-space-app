// Focused state/race checks without browser, network, or project data.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const ts = require('typescript');
const viewer = fs.readFileSync('components/VisualizationViewer.tsx', 'utf8');
const hook = fs.readFileSync('components/useSignedUrl.ts', 'utf8');
const checks = [];
const check = (name, fn) => { fn(); checks.push(name); };

function runtime() {
  let cursor = 0;
  const slots = [], effects = [];
  return {
    begin() { cursor = 0; },
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
      return [slots[i], (next) => { slots[i] = typeof next === 'function' ? next(slots[i]) : next; }];
    },
    useCallback(fn) { cursor++; return fn; },
    useEffect(fn, deps) {
      const i = cursor++;
      const previous = effects[i];
      if (!previous || deps.some((value, j) => value !== previous.deps[j])) {
        previous?.cleanup?.();
        effects[i] = { deps, cleanup: fn() };
      }
    },
  };
}
function compile(source, context) {
  const output = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  vm.runInNewContext(output, context);
}
const createElement = (type, props, ...children) => ({ type, props: props || {}, children });
function nodes(tree) {
  if (!tree || typeof tree !== 'object') return [];
  return [tree, ...tree.children.flatMap(nodes)];
}
function photoInstance(props) {
  const rt = runtime();
  const ctx = { React: { createElement, Fragment: 'fragment' }, useState: rt.useState, Loader2: 'spinner', ImageIcon: 'placeholder' };
  const start = viewer.indexOf('const ViewerPhoto:');
  const end = viewer.indexOf('const roleLabel', start);
  assert(start > 0 && end > start, 'ViewerPhoto source missing');
  compile(viewer.slice(start, end) + '\nglobalThis.renderPhoto = ViewerPhoto;', ctx);
  return () => { rt.begin(); return ctx.renderPhoto(props); };
}
const keyExpression = viewer.match(/<ViewerPhoto\s+key=\{([^\n]+)\}/)?.[1];
assert(keyExpression, 'Viewer must key the actual photo element');
const photoKey = (file, mediaSrc) => vm.runInNewContext(keyExpression, { file, mediaSrc });
const a = { id: 'a', displayedVersionId: 'v1', storagePath: 'a/v1.jpg' };
const b = { id: 'b', displayedVersionId: 'v1', storagePath: 'b/v1.jpg' };
check('Different material remounts even if source URL is identical', () => assert.notEqual(photoKey(a, 'same'), photoKey(b, 'same')));
check('Different content version remounts', () => assert.notEqual(photoKey(a, 'same'), photoKey({ ...a, displayedVersionId: 'v2' }, 'same')));
check('Resolved or refreshed URL remounts', () => assert.notEqual(photoKey(a, ''), photoKey(a, 'signed-a')));
const renderA = photoInstance({ src: 'a', title: 'A', loading: false, failed: false, style: {} });
let treeA = renderA();
check('New photo is hidden until its own load completes', () => assert.equal(nodes(treeA).find(n => n.type === 'img').props.style.visibility, 'hidden'));
nodes(treeA).find(n => n.type === 'img').props.onLoad();
check('Loaded photo becomes visible', () => assert.equal(nodes(renderA()).find(n => n.type === 'img').props.style.visibility, 'visible'));
const renderB = photoInstance({ src: 'b', title: 'B', loading: false, failed: false, style: {} });
check('Previously loaded photo cannot satisfy new instance', () => assert.equal(nodes(renderB()).find(n => n.type === 'img').props.style.visibility, 'hidden'));
nodes(renderB()).find(n => n.type === 'img').props.onError();
check('Decode/load failure shows unavailable state without old bitmap', () => {
  const tree = renderB();
  assert(!nodes(tree).some(n => n.type === 'img'));
  assert(nodes(tree).some(n => n.type === 'placeholder'));
});

(async () => {
  const rt = runtime(), pending = new Map();
  const ctx = { exports: {}, require(name) {
    if (name === 'react') return rt;
    return {
      peekCachedSignedViewUrl: () => '',
      resolveReadableUrl: (url) => new Promise((resolve, reject) => pending.set(url, { resolve, reject })),
    };
  }};
  compile(hook, ctx);
  const render = (url) => { rt.begin(); return ctx.exports.useStorageUrl(url, url); };
  render('a');
  const next = render('b');
  check('Switch while signing clears old source immediately', () => { assert.equal(next.src, ''); assert.equal(next.loading, true); });
  pending.get('a').resolve('signed-a');
  await Promise.resolve();
  check('Late URL response for previous image is ignored', () => assert.equal(render('b').src, ''));
  pending.get('b').reject(new Error('test failure'));
  await Promise.resolve(); await Promise.resolve();
  check('Current signing failure is reported', () => assert.equal(render('b').failed, true));
  check('Previous failure does not belong to next selection', () => assert.equal(render('c').failed, false));
  pending.get('c').resolve('signed-c');
  await Promise.resolve();
  check('Latest selection receives only its own URL', () => assert.equal(render('c').src, 'signed-c'));
  console.log(JSON.stringify({ result: 'PASS', checks, browserBitmapRendering: 'NOT RUN', note: 'Actual TS sources; simulated React hook lifecycle, not a browser or full React integration.' }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
