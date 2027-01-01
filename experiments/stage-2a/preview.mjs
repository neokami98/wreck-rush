// Repository-root launch. Serve only local experiment and static module imports.
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {posix} from 'node:path';
const files=new Map(), base='/experiments/stage-2a/';
function include(path) {
  if(files.has(path)) return;
  const data=readFileSync('.'+path,'utf8');
  files.set(path,data);
  for(const [,dep] of data.matchAll(/from\s+['"](\.[^'"]+\.js)['"]/g))
    include(posix.join(posix.dirname(path),dep));
}
include(base+'index.html');include(base+'play.js');
const server=createServer((req,res)=>{
  const path=req.url===base?base+'index.html':req.url;
  if(req.headers.host!=='127.0.0.1:8876'||req.method!=='GET'||!files.has(path)){
    res.writeHead(404);res.end();return;
  }
  res.writeHead(200,{'Content-Type':(path.endsWith('.html')?'text/html':'text/javascript')+'; charset=utf-8',
    'Cache-Control':'no-store'});
  res.end(files.get(path));
});
server.listen(8876,'127.0.0.1',()=>console.log('http://127.0.0.1:8876'+base));
if(process.argv.includes('--temporary')){
  const close=()=>{server.close();server.closeAllConnections()};
  setTimeout(close,12*60*1000).unref();
  process.stdin.once('data',close);
}
