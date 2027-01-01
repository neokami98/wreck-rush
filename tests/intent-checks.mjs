// Run from repository root with Node 24 --experimental-vm-modules.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { posix } from 'node:path';
import { SourceTextModule } from 'node:vm';

const base = 'b9c1a02dc9502d6d87f589202665605a6c7c83ef';
const read = path=>readFileSync(path,'utf8').replaceAll('\r\n','\n');
const run = (file,...args)=>execFileSync(file,args,{encoding:'utf8'}).trimEnd();
const git = (...args)=>run('git',...args);
const tree = ref=>new Map(git('ls-tree','-r',ref).split('\n').map(l=>l.split('\t').reverse()));
const baseline = tree(base), current = tree('HEAD');
assert.equal(baseline.size,123);
const paths = [...baseline.keys()];
const hashes = git('hash-object','--',...paths).split('\n');
const guides = ['docs/tracks.md','tests/README.md'];
for (const [i,path] of paths.entries()) {
  if (guides.includes(path)) continue;
  assert.equal(current.get(path),baseline.get(path),path);
  assert(baseline.get(path).endsWith(hashes[i]),path);
}
console.log('PASS baseline',base,baseline.size,'protected',paths.length-guides.length);
for (const path of ['js/car.js','js/config.js','js/grounded-driving.js','js/track-collision.js',
  'tests/neon-loop-v4.json','docs/Wreck-Rush-v0.7.0-A3.2-Codex-Prompt.md'])
  console.log(path,current.get(path));
const graph = new Set();
function visit(path) {
  if (graph.has(path)) return;
  graph.add(path);
  assert(baseline.has(path));
  const source = read(path);
  assert(!/\bimport\s*\(/.test(source));
  for (const {specifier} of new SourceTextModule(source).moduleRequests)
    if (specifier.startsWith('.')) visit(posix.join(posix.dirname(path),specifier));
}
visit('js/main.js');
assert.equal(graph.size,20);
assert(!graph.has('js/driving-intent.js') && !graph.has('js/grounded-driving.js'));
console.log('PASS boot',...graph);

const scripts = ['docs','js','tests'].flatMap(dir=>readdirSync(dir,{recursive:true})
  .filter(f=>/\.m?js$/.test(f)).map(f=>dir+'/'+f.replaceAll('\\','/')));
assert.equal(scripts.filter(f=>baseline.has(f)).length,75);
for (const file of scripts) run(process.execPath,'--check',file);
console.log('PASS syntax',scripts.length,scripts.filter(f=>!baseline.has(f)));
const suites = ('net-sim join-retry combat ai performance track-definitions track-geometry track-curves '+
  'track-junctions track-surface surface-validity surface-reference deck-validity deck-query deck-reference '+
  'body-fit body-motion body-reference body-audit body-precision body-hull body-turns body-prefilter body-custom '+
  'grounded-driving grounded-routes intent-core intent-replay intent-bridge').split(' ');
function routes(log) {
  return [...log.matchAll(/^(straight|ordinary|dense) (1|-1|mixed|rail) (\{.*\})$/gm)]
    .map(([,name,kind,row])=>[name,kind,JSON.parse(row)]);
}
for (const suite of suites) {
  const args = ['tests/'+suite+'.mjs'];
  if (suite==='body-precision') args.push('--gate');
  console.log('node',...args);
  const log = run(process.execPath,...args).replaceAll('\r\n','\n');
  console.log(log);
  if (suite==='grounded-routes') {
    const actual = routes(log);
    assert.equal(actual.length,10);
    assert.deepEqual(actual,routes(read('docs/diagnostics/a3.1/checks.txt')));
    console.log('PASS 6 traversals + 4 fleets, exact archived totals and digests');
  }
  console.log('PASS',suite);
}
console.log('PASS suites',suites.length);
