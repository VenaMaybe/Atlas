import {brickSize} from '../libraries/galaxy/producer.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {templateGalaxy,readGalaxyDefinition} from '../libraries/galaxy/definition.js';
import {sampleField,fieldBounds,transformPoint} from '../libraries/galaxy/field.js';
import {sampleChannels,readOperators,operatorNoise,operatorBounds,curvePoint} from '../libraries/galaxy/operators.js';
import {produceBrick,sampleBrick} from '../libraries/galaxy/producer.js';
import {createPageCache} from '../libraries/galaxy/pageCache.js';
import {cacheDomain,changedRegion} from '../libraries/galaxy/invalidation.js';
import {createSourceIndex,intersects,sourcePoint} from '../libraries/galaxy/spatial.js';
import {projectBounds,projectMoments,planView} from '../libraries/galaxy/planner.js';
import {worldCacheSource,worldCacheSources,changedWorldRegion} from '../libraries/galaxy/worldCache.js';
import {sourceUniform} from '../libraries/galaxy/sourceUniform.js';
import {sampleCurve,sampleSegment,curveSegments} from '../libraries/galaxy/curve.js';

const close=(a,b,e=1e-9)=>assert.ok(Math.abs(a-b)<=e,`${a} != ${b}`);
const op=(patch={})=>({id:'paint',owner:null,frame:'group',channel:'stellar',kind:'add',position:[0,0,0],radius:.2,amount:.3,seed:42,frequency:8,octaves:6,roughness:.5,referenceLength:1,...patch});
function empty(){const r=templateGalaxy();r.field.components=[];return r;}
const source=(recipe,id='one')=>({id,key:id,position:[0,0,0],scale:1,rotation:[0,0,0],bounds:operatorBounds(recipe,fieldBounds(recipe.field)),recipe});
function view(perspective=false){const camera=perspective?new THREE.PerspectiveCamera(50,1,.01,1e9):new THREE.OrthographicCamera(-2,2,2,-2,.01,1e9);camera.position.set(0,4,0);camera.up.set(0,0,-1);camera.lookAt(0,0,0);camera.updateMatrixWorld();return {camera,controls:{target:new THREE.Vector3()},element:{}};}

test('CPU curve acceleration preserves the exact canonical maximum for closed and folded profiles',()=>{
 for(const closed of [false,true]){const curve={closed,points:Array.from({length:24},(_,i)=>({position:[Math.cos(i*.5),Math.sin(i*.3)*.2,Math.sin(i*.5)],width:.03+i*.003,thickness:.02+i*.002,strength:.5+i*.04}))};const segments=curveSegments(curve);
  for(let i=0;i<1000;i++){const p=[Math.sin(i*.73)*1.5,Math.cos(i*.31)*.5,Math.cos(i*.27)*1.5];close(sampleCurve(curve,p),Math.max(0,...segments.map(s=>sampleSegment(p,s))),0);}}
});

test('legacy channels preserve canonical density; serialization excludes derived resources',()=>{
 const recipe=templateGalaxy();for(let i=0;i<100;i++){const p=[Math.sin(i)*1.1,Math.cos(i)*.1,Math.cos(i*2)];close(sampleChannels(recipe,p).stellar,sampleField(recipe.field,p));}
 recipe.version=2;recipe.operators=[op({channel:'emission'})];recipe.gpu={};const read=readGalaxyDefinition(recipe);assert.equal(read.version,2);assert.equal(read.gpu,undefined);assert.deepEqual(read.operators,recipe.operators);
 assert.equal(readGalaxyDefinition({...templateGalaxy(),emissivity:1}).version,2);assert.throws(()=>readGalaxyDefinition({...templateGalaxy(),emissivity:NaN}));
});
test('group-local paint follows hierarchy; ordered carve stays separate from component paint',()=>{
 const recipe=empty();recipe.groups=[{id:'arm',parentId:null,center:[2,0,0],rotation:[0,Math.PI/2,0],scale:[2,1,1]}];recipe.operators=[op({owner:'arm',position:[.1,0,0]}),op({id:'void',kind:'carve',position:[2,0,-.2],amount:.1})];
 const point=transformPoint([.1,0,0],recipe.groups[0]);close(sampleChannels(recipe,point).stellar,.2);close(sampleChannels(recipe,[.1,0,0]).stellar,0);
 const ordered=empty();ordered.operators=[op(),op({id:'void',kind:'carve',amount:.5})];const reversed={...ordered,operators:[...ordered.operators].reverse()};assert.notEqual(sampleChannels(ordered,[0,0,0]).stellar,sampleChannels(reversed,[0,0,0]).stellar);
});
test('component paint follows owner transforms and curve paint follows normalized deformation',()=>{
 const recipe=empty(),component=templateGalaxy().field.components[0];component.id='arm';component.kind='curve';component.density=0;component.curve={closed:false,points:[{position:[0,0,0],width:.1,thickness:.1,strength:1},{position:[1,0,0],width:.1,thickness:.1,strength:1}]};recipe.field.components=[component];
 recipe.operators=[op({owner:'arm',frame:'curve',position:[.5,0,0],radius:.1})];close(sampleChannels(recipe,[.5,0,0]).stellar,.3);close(sampleChannels(recipe,[3,0,0]).stellar,0);
 const bent=structuredClone(recipe);bent.field.components[0].curve.points[1].position=[0,0,2];close(sampleChannels(bent,[0,0,1]).stellar,.3);close(sampleChannels(bent,[.5,0,0]).stellar,0);
 recipe.operators[0]=op({owner:'arm',frame:'component'});component.center=[2,1,-1];close(sampleChannels(recipe,[2,1,-1]).stellar,.3);
 assert.ok(curvePoint(component.curve,[-2,0,0],1)[0]<0);
});
test('channels compose independently and noise bands retain their local identity',()=>{
 const recipe=empty();recipe.operators=[op(),op({id:'dust',channel:'dust',amount:2}),op({id:'light',channel:'emission',amount:3})];assert.deepEqual(sampleChannels(recipe,[0,0,0]),{stellar:.3,dust:2,emission:3});
 const detail=op({kind:'noise',octaves:12}),p=[.17,.23,-.41];close(operatorNoise(p,detail,0),operatorNoise(p,detail,0));close(operatorNoise(p,detail,10),0);assert.notEqual(operatorNoise(p,detail,0),operatorNoise(p,{...detail,seed:43},0));
 for(const invalid of [{groups:[{id:'a',parentId:'a',center:[0,0,0],rotation:[0,0,0],scale:[1,1,1]}]},{operators:[op({owner:'missing'})]},{operators:[op(),op()]},{operators:[op({octaves:1.5})]},{operators:{}}])assert.throws(()=>readOperators(invalid,recipe.field));
});
test('support and dirty regions include old/new positions and attached painting',()=>{
 const before=empty();before.operators=[op({position:[3,0,0]})];const after=structuredClone(before);after.operators[0].position=[-3,0,0];const dirty=changedRegion(before,after);assert.ok(dirty.min[0]<=-3.2&&dirty.max[0]>=3.2);assert.ok(!intersects(dirty,{min:[10,10,10],max:[11,11,11]}));
 const bounds=operatorBounds(before,fieldBounds(before.field)),domain=cacheDomain(bounds);assert.ok(domain.max[0]>=bounds.max[0]);assert.ok(Number.isInteger(Math.log2(domain.max[0]-domain.min[0])));
 const grouped=templateGalaxy();grouped.field.components=[grouped.field.components[0]];grouped.field.components[0].groupId='tiny';grouped.groups=[{id:'tiny',parentId:null,center:[5,0,0],rotation:[0,0,0],scale:[.001,.001,.001]}];const support=operatorBounds(grouped,fieldBounds(grouped.field));assert.ok(support.min[0]>4.9&&support.max[0]<5.1,'support excludes the untransformed phantom component');
 const tiny={min:[2.99999999,-1e-8,-1e-8],max:[3.00000001,1e-8,1e-8]},s={...source(empty()),bounds:tiny,position:[1e12,0,0],scale:50000},focus=new THREE.Vector3(...sourcePoint(s,[3,0,0]));const table=sourceUniform(s,tiny,0,focus,50000),matrix=new THREE.Matrix4().fromArray(new Float32Array(table.slice(0,16))),point=new THREE.Vector3().applyMatrix4(matrix);point.toArray().forEach(n=>close(n,.5,1e-5));
});
test('bordered float bricks reconstruct centers and preserve nonnegative channel mass',()=>{
 const recipe=empty();recipe.operators=[op({radius:1})];const bounds={min:[-1,-1,-1],max:[1,1,1]},brick=produceBrick(recipe,bounds),p=[-.0625,.0625,.0625];
 close(sampleBrick(brick,bounds,p)[0],sampleChannels(recipe,p,brick.footprint).stellar,.0003);assert.ok(brick.mass[0]>0);brick.center.forEach(n=>close(n,0,1e-14));
});
test('world BVH restricts contributors and projections use screen footprint in both lens types',()=>{
 const recipe=templateGalaxy(),sources=Array.from({length:1024},(_,i)=>({...source(recipe,String(i)),position:[i*10,0,0]})),index=createSourceIndex(sources),found=index.query(b=>intersects(b,{min:[-2,-2,-2],max:[2,2,2]}));assert.equal(found.sources.length,1);assert.ok(found.visited<40);
 const v=view(),bounds=sources[0].bounds,a=projectBounds(v,bounds,800,800);v.camera.position.y=1000;v.camera.lookAt(0,0,0);v.camera.updateMatrixWorld();close(projectBounds(v,bounds,800,800).diameter,a.diameter);
 const p=view(true),near=projectBounds(p,bounds,800,800);p.camera.position.y=40;p.camera.lookAt(0,0,0);p.camera.updateMatrixWorld();assert.ok(projectBounds(p,bounds,800,800).diameter<near.diameter/5);
});
test('unresolved filtering retains integrated signal, inverse-square perspective and orthographic distance invariance',()=>{
 const recipe=empty();recipe.operators=[op({radius:1})];const s=source(recipe),moments=produceBrick(recipe,{min:[-1,-1,-1],max:[1,1,1]}),v=view(true);
 const energy=shape=>shape.mass[0]*2*Math.PI/Math.sqrt(shape.inverse[0]*shape.inverse[2]-shape.inverse[1]**2);
 const near=projectMoments(v,s,moments,800,800,1);v.camera.position.y=40;v.camera.lookAt(0,0,0);v.camera.updateMatrixWorld();const far=projectMoments(v,s,moments,800,800,1);close(energy(near)/energy(far),100,.001);
 const o=view(),first=projectMoments(o,s,moments,800,800,1);o.camera.position.y=4000;o.camera.lookAt(0,0,0);o.camera.updateMatrixWorld();close(energy(first),energy(projectMoments(o,s,moments,800,800,1)),1e-6);
 assert.ok(far.mass[0]>0);s.position=[.0001,0,0];const shifted=projectMoments(v,s,moments,800,800,1);close(energy(shifted),energy(far),1e-5);
});

test('world producers compose overlapping channels before caching, independent of source ordering',()=>{
 const recipe=empty();recipe.operators=[op({radius:1,amount:.8}),op({id:'light',channel:'emission',radius:1,amount:2})];const a=source(recipe,'a'),b=source(recipe,'b'),world=worldCacheSource([a,b],1),brick=produceBrick(world.recipe,{min:[-.5,-.5,-.5],max:[.5,.5,.5]}),point=[.03125,.03125,.03125],expected=sampleChannels(recipe,point,brick.footprint);
 const sample=sampleBrick(brick,{min:[-.5,-.5,-.5],max:[.5,.5,.5]},point);close(sample[0],Math.min(1,expected.stellar*2),.001);close(sample[1],expected.emission*2,.003);
 assert.equal(world.key,worldCacheSource([b,a],1).key);
 const before=worldCacheSource([a,b],1),moved=structuredClone(b);moved.position=[.1,0,0];const after=worldCacheSource([a,moved],1);const dirty=changedWorldRegion(before,after);assert.ok(dirty.max[0]>=moved.bounds.max[0]+.1);
 const distant={...b,position:[1e12,0,0]};const cells=worldCacheSources([a,distant],1);assert.equal(cells.length,2);assert.ok(cells.every(s=>Math.max(...s.bounds.max.map((n,i)=>n-s.bounds.min[i]))<10));
});

test('bounded residency settles, supports local invalidation/forks, rejects stale completions and disposes workers',async()=>{
 const original=globalThis.Worker,workers=[];class FakeWorker{constructor(){workers.push(this);}postMessage(work){this.recipes??=new Map();if(work.recipe)this.recipes.set(work.key,work.recipe);setTimeout(()=>this.onmessage?.({data:{id:work.id,result:produceBrick(this.recipes.get(work.key),work.bounds),milliseconds:1}}),1);}terminate(){this.terminated=true;}}
 globalThis.Worker=FakeWorker;const cache=createPageCache({slots:16,maxNodes:512,workers:1});
 const wait=async()=>{for(let i=0;i<200;i++){if(!cache.stats().queued&&!cache.stats().inFlight)return;await new Promise(r=>setTimeout(r,5));}throw Error('Producer did not settle');};
 try{const recipe=empty();recipe.operators=[op({radius:.5})];const bounds={min:[-1,-1,-1],max:[1,1,1]},root=cache.register('a',recipe,bounds),v=view();
  planView(v,[{...source(recipe),key:'a',bounds}],cache,{width:800,height:800,errorPixels:1,maxLevel:8,requestLimit:9});await wait();
  for(let i=0;i<5;i++){planView(v,[{...source(recipe),key:'a',bounds}],cache,{width:800,height:800,errorPixels:1,maxLevel:8,requestLimit:9});await wait();}
  const count=cache.stats().started;planView(v,[{...source(recipe),key:'a',bounds}],cache,{width:800,height:800,errorPixels:1,maxLevel:8,requestLimit:9});await wait();assert.equal(cache.stats().started,count);assert.ok(cache.stats().resident<=16);
  const dirty={min:[.1,.1,.1],max:[.3,.3,.3]},clean=cache.nodes.filter(n=>n.key==='a'&&n.data&&!intersects(n.bounds,dirty));assert.ok(clean.length>0);
  assert.ok(cache.fork('a','b',recipe,dirty,bounds));const fork=cache.nodes.filter(n=>n.key==='b'&&n.data);assert.ok(fork.some(n=>clean.some(old=>n.data===old.data&&n.slot===old.slot)));
  assert.ok(cache.stats().resident<=16);assert.ok(cache.stats().pageReferences>=cache.stats().resident);
  assert.ok(cache.revise('b','c',recipe,dirty,bounds));cache.retain(new Set(['c']));assert.ok(cache.nodes.filter(n=>n.key==='c').length>0);assert.equal(cache.recipes.has('a'),false);
  const staleRoot=cache.register('stale',recipe,bounds);cache.request(staleRoot);const newer=structuredClone(recipe);newer.operators[0].amount=.9;
  assert.ok(cache.revise('stale','newer',newer,bounds,bounds));await wait();assert.equal(cache.nodes[staleRoot].data,null);assert.ok(cache.stats().cancelled>0);
  cache.request(staleRoot);await wait();assert.ok(cache.nodes[staleRoot].data);assert.equal(cache.stats().inFlight,0);
 }finally{cache.dispose();globalThis.Worker=original;}assert.ok(workers.every(w=>w.terminated));
});


test('two opposed perspective cameras keep their nearby refinements in one bounded shared cache',async()=>{const original=globalThis.Worker,data=new Float32Array(brickSize**3*4);for(let i=0;i<data.length;i+=4)data[i]=.4;
 class FakeWorker{postMessage(work){setTimeout(()=>this.onmessage?.({data:{id:work.id,result:{data,mass:[1,0,0],center:[0,0,0],covariance:[1,1,1,0,0,0],peak:.4,footprint:1},milliseconds:1}}),0);}terminate(){}}
 globalThis.Worker=FakeWorker;const cache=createPageCache({slots:256,maxNodes:4096,workers:2}),bounds={min:[-1,-1,-1],max:[1,1,1]},s={...source(empty()),bounds,key:'shared'},views=[-.8,.8].map(x=>{const v=view(true);v.camera.up.set(0,1,0);v.camera.position.set(x,.13,.17);v.camera.lookAt(-x,.13,.17);v.camera.updateMatrixWorld();return v;});
 const wait=async()=>{for(let i=0;i<1000;i++){if(!cache.stats().queued&&!cache.stats().inFlight)return;await new Promise(r=>setTimeout(r,2));}throw Error('Cache did not settle');};
 try{let stable=0;for(let i=0;i<64&&stable<2;i++){const before=cache.stats().started;for(const v of views)planView(v,[s],cache,{width:320,height:240,errorPixels:4,requestLimit:65});await wait();stable=cache.stats().started===before?stable+1:0;}assert.equal(stable,2,'uncapped refinement settles under the request budget');
  for(const x of [-.8,.8])assert.ok(cache.nodes.some(n=>n.data&&n.level>=3&&[x,.13,.17].every((v,i)=>v>=n.bounds.min[i]&&v<=n.bounds.max[i])),'both camera neighborhoods retain fine pages');
  const started=cache.stats().started;for(const v of views)planView(v,[s],cache,{width:320,height:240,errorPixels:4,maxLevel:4,requestLimit:65});await wait();assert.equal(cache.stats().started,started);assert.ok(cache.stats().resident<=256);
 }finally{cache.dispose();globalThis.Worker=original;}
});

test('repeated instances count unique page demands rather than spending the budget repeatedly',()=>{const recipe=empty(),s={...source(recipe),bounds:{min:[-1,-1,-1],max:[1,1,1]}},requested=[];const cache={nodes:[{bounds:s.bounds,data:null}],recipes:new Map([['one',{root:0,moments:null}]]),beginPlan(){},endPlan(){},register(){return 0;},touch(id,priority){requested.push([id,priority]);}};const result=planView(view(),[s,{...s,id:'two'},{...s,id:'three'}],cache,{width:800,height:800,errorPixels:1,maxLevel:8,requestLimit:9});assert.equal(result.resolved.length,3);assert.equal(result.requests,1);});

test('multiple requests for one page preserve their maximum priority within a camera plan',async()=>{const original=globalThis.Worker;class FakeWorker{postMessage(work){setTimeout(()=>this.onmessage?.({data:{id:work.id,result:produceBrick(work.recipe,work.bounds),milliseconds:1}}),1);}terminate(){}}globalThis.Worker=FakeWorker;const cache=createPageCache({slots:1,workers:1});try{const a=cache.register('high',empty(),{min:[-1,-1,-1],max:[1,1,1]}),b=cache.register('medium',empty(),{min:[9,-1,-1],max:[11,1,1]});cache.beginPlan({});cache.touch(a,100);cache.touch(a,1);cache.touch(b,50);cache.endPlan();for(let i=0;i<100&&cache.stats().inFlight;i++)await new Promise(r=>setTimeout(r,2));assert.ok(cache.nodes[a].data);assert.equal(cache.nodes[b].data,null);}finally{cache.dispose();globalThis.Worker=original;}});
