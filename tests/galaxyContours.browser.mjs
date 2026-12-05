import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchChrome,wait} from '../test/atlas-baseline/chrome.mjs';
import {launchFirefox} from '../test/atlas-baseline/firefox.mjs';
const firefox=process.argv.includes('--firefox'),b=await (firefox?launchFirefox:launchChrome)(fileURLToPath(new URL('../',import.meta.url)));
try{
 if(firefox)await b.call('browsingContext.navigate',{context:b.context,url:b.origin+'/libraries/interaction/demo/',wait:'complete'});
 else await b.call('Page.navigate',{url:b.origin+'/libraries/interaction/demo/'});
 await wait(500);
 const result=await b.evaluate(`(async()=>{const THREE=await import('three'),{checkCubicBricks,checkRayPeaks}=await import('/tests/galaxyContours.fixture.js'),renderer=new THREE.WebGLRenderer();try{return {cubic:checkCubicBricks(renderer),rays:checkRayPeaks(renderer),lost:renderer.getContext().isContextLost()};}finally{renderer.dispose();}})()`);
 // Hardware trilinear weights have finite precision; the quadratic bias is tiny.
 assert.equal(result.lost,false);assert.ok(result.cubic.error<5e-5,JSON.stringify(result));
 for(const row of result.rays){assert.ok(row.n>30);assert.ok(row.fixed<row.raw*.02,JSON.stringify(row));assert.ok(row.worst<.001,JSON.stringify(row));assert.equal(row.rgbError,0,'Contour refinement must preserve all three integrated columns');}
 assert.deepEqual(b.errors,[]);console.log(firefox?'Firefox':'Chrome',JSON.stringify(result));
}finally{await b.close();}
