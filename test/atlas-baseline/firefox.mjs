// Disposable Firefox / WebDriver BiDi harness; no browser downloads or user profiles.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawn} from 'node:child_process';
export const wait=ms=>new Promise(r=>setTimeout(r,ms));
export async function launchFirefox(root,{timeoutMs=20000}={}){
 const profile=await fs.mkdtemp(path.join(os.tmpdir(),'atlas-firefox-'));
 const server=http.createServer(async(req,res)=>{try{const url=new URL(req.url,'http://localhost'),file=path.resolve(root,'.'+decodeURIComponent(url.pathname)+(url.pathname.endsWith('/')?'index.html':'')),relative=path.relative(root,file);if(relative.startsWith('..')||path.isAbsolute(relative))throw Error('Outside root');res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2'})[path.extname(file)]||'application/octet-stream');res.end(await fs.readFile(file));}catch{res.statusCode=404;res.end();}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 await fs.writeFile(path.join(profile,'user.js'),'user_pref("browser.cache.disk.enable", false);\nuser_pref("datareporting.policy.dataSubmissionEnabled", false);\n');
 const browser=spawn(process.env.FIREFOX_BIN||'C:/Program Files/Mozilla Firefox/firefox.exe',['--headless','--no-remote','--profile',profile,'--remote-debugging-port','0','about:blank'],{windowsHide:true,stdio:['ignore','ignore','pipe']});
 let stderr='',ws,call,exited=false;browser.on('exit',()=>{exited=true;});browser.stderr.on('data',d=>stderr+=String(d));
 async function close(){if(call&&ws?.readyState===1)await call('browser.close',{}).catch(()=>{});ws?.close();if(!exited)browser.kill();for(let i=0;i<30&&!exited;i++)await wait(100);server.closeAllConnections();server.close();if(path.dirname(path.resolve(profile))!==path.resolve(os.tmpdir())||!path.basename(profile).startsWith('atlas-firefox-'))throw Error('Unsafe profile cleanup');await fs.rm(profile,{recursive:true,force:true,maxRetries:8,retryDelay:200});}
 try{
  let endpoint;for(let i=0;i<150;i++){endpoint=stderr.match(/WebDriver BiDi listening on (ws:\/\/[^\s]+)/)?.[1];if(endpoint)break;if(exited)throw Error(stderr);await wait(100);}if(!endpoint)throw Error('Firefox debugger unavailable: '+stderr);
  ws=new WebSocket(endpoint+'/session');await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
  let seq=0;const pending=new Map(),errors=[];ws.addEventListener('message',({data})=>{const m=JSON.parse(data);if(m.method==='log.entryAdded'&&m.params.level==='error')errors.push(m.params);pending.get(m.id)?.(m);});
  call=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq,t=setTimeout(()=>{pending.delete(id);reject(Error('Timeout '+method));},timeoutMs);pending.set(id,m=>{clearTimeout(t);pending.delete(id);m.type==='error'?reject(Error(JSON.stringify(m))):resolve(m.result);});ws.send(JSON.stringify({id,method,params}));});
  const session=await call('session.new',{capabilities:{}});await wait(1500);
  let context;for(let i=0;i<80;i++){const tree=await call('browsingContext.getTree',{});context=tree.contexts.find(c=>typeof c.context==='string')?.context;if(context)break;await wait(100);}if(!context)throw Error('Firefox has no ready browsing context');
  await call('session.subscribe',{events:['log.entryAdded']});
  async function evaluate(expression){const r=await call('script.evaluate',{expression:`(async()=>JSON.stringify(await (${expression})))()`,target:{context},awaitPromise:true});if(r.type==='exception')throw Error(JSON.stringify(r.exceptionDetails));return r.result.value===undefined?undefined:JSON.parse(r.result.value);}
  return {call,evaluate,context,errors,version:session.capabilities.browserVersion,origin:'http://127.0.0.1:'+server.address().port,close};
 }catch(e){await close();throw e;}
}
