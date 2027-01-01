import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';

const base='6202d012d980f18cad1727441cf4713a424b64f1';
const src='experiments/stage-2a/', evidence='docs/diagnostics/a3.3-f-stage-2a/';
const run=(file,...args)=>execFileSync(file,args,{encoding:'utf8',maxBuffer:8e6}).replaceAll('\r','').trimEnd();
const git=(...args)=>run('git',...args);
const read=p=>readFileSync(p,'utf8').replaceAll('\r','').trimEnd();
const sha=s=>createHash('sha256').update(s).digest('hex');
const tree=ref=>new Map(git('ls-tree','-r',ref).split('\n').map(l=>l.split('\t').reverse()));
const old=tree(base), current=tree('HEAD');
assert.equal(old.size,139);
assert.equal(read(evidence+'tree.txt'),git('ls-tree','-r',base));
git('merge-base','--is-ancestor',base,'HEAD');
const paths=[...old.keys()],hashes=git('hash-object','--',...paths).split('\n');
for(const [i,path] of paths.entries()){
  const entry=current.get(path);
  assert(entry.endsWith(hashes[i]),path);
  if(['tests/README.md','docs/tracks.md'].includes(path)){
    assert.equal(old.get(path).slice(0,12),entry.slice(0,12));
    const original=execFileSync('git',['show',base+':'+path]);
    assert(original.equals(execFileSync('git',['show','HEAD:'+path]).subarray(0,original.length)));
  }else assert.equal(entry,old.get(path),path);
}
git('diff','--exit-code','HEAD','--',...paths);
assert.equal(git('rev-parse','HEAD:docs/Wreck-Rush-v0.7.0-A3.3-F-Stage-2A-Codex-Prompt.md'),'2543be252deaa5e15ebb11420a7e1066da849b5c');
console.log('PASS all 139 source entries, two append-only guides, brief and manifest');
console.log(git('ls-tree','HEAD','--','index.html','tests/neon-loop-v4.json','js/config.js','js/main.js'));
const scripts=readdirSync(src).filter(n=>/\.m?js$/.test(n));
for(const f of scripts) run(process.execPath,'--check',src+f);
console.log('PASS syntax',scripts.length,scripts.join(' '));
if(!process.argv.includes('--tree')){
  const log=run(process.execPath,'--experimental-vm-modules','tests/intent-checks.mjs');
  const suffix=s=>s.slice(s.indexOf('node tests/intent-core.mjs'));
  const part=suffix(log);
  assert.equal(part,suffix(read('docs/diagnostics/a3.2/checks.txt')));
  assert.equal(sha(part),'9b030fc97e0032dfbe3f64dc3ce78dcfdd758751a48359df368a8c5e8bd167cd');
  console.log(log.split('\n').filter(l=>l.startsWith('PASS')||l.includes('loss')||l.includes(' ms ')&&l.length<180).join('\n'));
  console.log('PASS exact LF suffix A3.2',sha(part));
  console.log(run(process.execPath,src+'smoke.mjs'));
  for(const suite of ['proof','escape','walls','routes']){
    const actual=run(process.execPath,src+suite+'.mjs');
    assert(sha(actual)===sha(read(evidence+suite+'.jsonl')),suite);
    console.log('PASS',suite,actual.split('\n').length,sha(actual));
  }
}
