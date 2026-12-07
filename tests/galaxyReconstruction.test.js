import test from 'node:test';
import assert from 'node:assert/strict';
import {createBrickAtlas} from '../libraries/galaxy/atlas.js';
import {createPageCache} from '../libraries/galaxy/pageCache.js';
import {brickSize} from '../libraries/galaxy/producer.js';
import {templateGalaxy} from '../libraries/galaxy/definition.js';

const brick=()=>({data:new Float32Array(brickSize**3*4),mass:[0,0,0],center:[0,0,0],covariance:[0,0,0,0,0,0],peak:0,footprint:1});

test('density atlas allocates GPU storage without an empty whole-volume CPU payload',()=>{
 const atlas=createBrickAtlas({stats:()=>({slots:512}),nodes:[],recipes:new Map()});
 try{
  assert.equal(atlas.texture.image.data,null);
  assert.equal(atlas.texture.source.dataReady,false,'allocate storage without uploading nonexistent image data');
  assert.equal(atlas.stats().bytes,atlas.size**3*16+256*256*16,'statistics still include the actual GPU capacity');
  atlas.reset();assert.equal(atlas.texture.source.dataReady,false,'restoration also uploads only produced bricks');
 }finally{atlas.dispose();}
});

test('contour neighbor masks follow actual uploads, invalidation and replacement',()=>{
 const pages=[0,1].map(x=>({id:x,key:'r',slot:x,level:1,children:-1,bounds:{min:[x-1,-1,-1],max:[x,0,0]},data:brick()}));
 const cache={nodes:pages,recipes:new Map([['r',{epoch:1}]]),stats:()=>({slots:8})},atlas=createBrickAtlas(cache),renderer={getContext:()=>({isContextLost:()=>false}),initTexture(){},copyTextureToTexture(){}};
 try{
  atlas.produced(pages[0]);atlas.flush(renderer);let metadata=atlas.nodes.image.data;
  assert.ok(metadata[3]&2,'an allocated but not uploaded neighbor still needs fallback');
  atlas.produced(pages[1]);atlas.flush(renderer);assert.equal(metadata[3]&2,0);assert.equal(metadata[7]&1,0);
  pages[1].data=null;atlas.changed();atlas.flush(renderer);assert.ok(metadata[3]&2,'an invalidated neighbor restores fallback');
  pages[1].data=brick();atlas.produced(pages[1]);atlas.flush(renderer);assert.equal(metadata[3]&2,0);
 }finally{atlas.dispose();}
});

test('edits beyond the former half-voxel halo invalidate cubic border samples',async()=>{
 const original=globalThis.Worker;class Worker{postMessage(work){setTimeout(()=>this.onmessage?.({data:{id:work.id,result:brick(),milliseconds:0}}),0);}terminate(){}}
 globalThis.Worker=Worker;const cache=createPageCache({slots:8,workers:1});
 const settle=async()=>{for(let i=0;i<100;i++){if(!cache.stats().inFlight&&!cache.stats().queued)return;await new Promise(r=>setTimeout(r,2));}throw Error('Worker did not settle');};
 try{
  const recipe=templateGalaxy(),bounds={min:[-.9,-.9,-.9],max:[.9,.9,.9]},root=cache.register('r',recipe,bounds);cache.request(root);await settle();
  const child=cache.split(root);cache.request(child);await settle();assert.ok(cache.nodes[child].data);
  cache.revise('r','s',recipe,{min:[.075,-.6,-.6],max:[.085,-.4,-.4]},bounds);
  assert.equal(cache.nodes[child].data,null,'the second border sample reaches an edit 0.08 beyond the page face');
 }finally{cache.dispose();globalThis.Worker=original;}
});
