import test from 'node:test';
import assert from 'node:assert/strict';
import {phenomenaFixture} from '../test/atlas-baseline/phenomena.js';
import {readGalaxyDefinition,templateGalaxy} from '../libraries/galaxy/definition.js';
import {sampleChannels,operatorBounds} from '../libraries/galaxy/operators.js';
import {fieldBounds,transformPoint} from '../libraries/galaxy/field.js';
import {createChannelEvaluator} from '../libraries/galaxy/channels.js';
import {numericRecipeKey,channelCohort,channelPreviewValues,channelPreviewMetadata} from '../libraries/galaxy/channelLayout.js';
import {produceBrick,sampleBrick,brickSize} from '../libraries/galaxy/producer.js';
import {changedRegion} from '../libraries/galaxy/invalidation.js';
import {worldCacheSource,worldCacheSources} from '../libraries/galaxy/worldCache.js';
import {createPageCache} from '../libraries/galaxy/pageCache.js';
import {createWorldStore} from '../scripts/worldStore.js';
import {createHistory} from '../scripts/history.js';
import {createSelectionState} from '../scripts/selectionState.js';
import {serializeProject,parseProject} from '../scripts/projectData.js';
import {synchronizeOutline} from '../scripts/sceneOutline.js';
import {resolveGalaxies,sampleWorldChannels,sampleWorldDensity} from '../scripts/galaxyField.js';

const source=(recipe,id='a')=>({id,key:numericRecipeKey(recipe),recipe,position:[0,0,0],rotation:[0,0,0],scale:1,bounds:operatorBounds(recipe,fieldBounds(recipe.field))});
const op=(patch={})=>({id:'mask',owner:'gas',frame:'component',channel:'emission',kind:'mask',position:[0,0,0],radius:.2,amount:.5,seed:1,frequency:8,octaves:3,roughness:.5,referenceLength:1,...patch});
const near=(a,b,epsilon=1e-6)=>assert.ok(Math.abs(a-b)<=epsilon*Math.max(1,Math.abs(b)),`${a} != ${b}`);

test('v3 persistence retains population/color bindings, nested groups and masks through history, JSON and outline synchronization',()=>{
 const store=createWorldStore(),selection=createSelectionState(),history=createHistory(store,selection),group=store.addCelestialGroup('Phenomena',{x:0,y:0,z:0},'galaxy',null,'galaxy');
 const recipe=phenomenaFixture('calibrated');recipe.operators=[op()];
 history.execute('Edit galaxy',()=>store.updateEntity(group.id,{galaxy:recipe}));
 const saved=parseProject(serializeProject(store.getSnapshot()));assert.deepEqual(saved.celestialGroups[0].galaxy,readGalaxyDefinition(recipe));
 assert.deepEqual(synchronizeOutline(saved).celestialGroups[0].galaxy,readGalaxyDefinition(recipe));
 history.undo();assert.equal(store.getEntity(group.id).galaxy.version,1);history.redo();assert.equal(store.getEntity(group.id).galaxy.channels.bindings[0].populationId,'ionized-gas');
 store.replaceProject(saved);assert.deepEqual(store.getEntity(group.id).galaxy,readGalaxyDefinition(recipe));
});

test('legacy imports preserve v1/v2 and unsupported or incomplete channel data fails before replacing a project',()=>{
 for(const version of [1,2])assert.equal(readGalaxyDefinition({...templateGalaxy(),version}).version,version);
 const fixture=phenomenaFixture();
 for(const patch of [{version:2},{version:4},{channels:undefined},{channels:{...fixture.channels,bindings:[]}},{emissivity:1}])assert.throws(()=>readGalaxyDefinition({...fixture,...patch}));
 for(const patch of [{color:'blue'},{populationId:''},{populationId:123},{color:'#abcd'}]){const changed=structuredClone(fixture);Object.assign(changed.channels.bindings[0],patch);assert.throws(()=>readGalaxyDefinition(changed));}
 const legacy=templateGalaxy();legacy.operators=[op({owner:'Bulge'})];assert.throws(()=>readGalaxyDefinition(legacy),/version 3/);
});

test('persisted evaluator and float32 producer agree with the independent reference contract, without stellar invention or unit clamps',()=>{
 for(const mode of ['normalized','calibrated']){
  const recipe=phenomenaFixture(mode),oracle=createChannelEvaluator(recipe),bounds={min:[-.8,-.4,-.5],max:[.8,.4,.5]},brick=produceBrick(recipe,bounds);
  assert.equal(brick.data.byteLength,brickSize**3*4*4);assert.equal(brick.mass[0],0);assert.ok(brick.mass[1]>0&&brick.mass[2]>0);
  for(let i=0;i<16;i++){const p=[bounds.min[0]+(i+.5)/16*1.6,.025,.03125],actual=sampleBrick(brick,bounds,p),expected=oracle.sample(p,brick.footprint).channels;['stellar','emission','dust'].forEach((channel,j)=>near(actual[j],expected[channel]));}
  assert.ok(sampleChannels(recipe,[-.35,0,0]).emission>1);
 }
 const overflow=phenomenaFixture('calibrated');overflow.channels.calibration.emission=1e40;assert.throws(()=>produceBrick(overflow,{min:[-.8,-.2,-.2],max:[.8,.2,.2]}),/float32 storage range/);
});

test('component, group and curve masks multiply only their selected channel and preserve owner transforms',()=>{
 const recipe=phenomenaFixture(),base=sampleChannels(recipe,[-.35,0,0]).emission;recipe.operators=[op()];
 near(sampleChannels(recipe,[-.35,0,0]).emission,base*.5);near(sampleChannels(recipe,[.4,0,0]).dust,2);
 recipe.operators=[op({frame:'group',owner:null,position:[-.35,0,0],amount:1})];near(sampleChannels(recipe,[-.35,0,0]).emission,0);
 const component=recipe.field.components[0];component.groupId='scope';const scope={id:'scope',parentId:null,center:[1,2,3],rotation:[0,.7,0],scale:[2,1,.5]};recipe.groups=[scope];recipe.operators=[op({amount:1})];
 const world=transformPoint(component.center,scope);near(sampleChannels(recipe,world).emission,0);
 component.kind='curve';component.center=[0,0,0];component.curve={closed:false,points:[{position:[0,0,0],width:.1,thickness:.1,strength:1},{position:[1,0,0],width:.1,thickness:.1,strength:1}]};
 recipe.operators=[op({frame:'curve',position:[.5,0,0],amount:1})];near(sampleChannels(recipe,transformPoint([.5,0,0],scope)).emission,0);
 for(const amount of [-.1,1.1,NaN])assert.throws(()=>readGalaxyDefinition({...recipe,operators:[op({amount})]}));
});

test('binding edits invalidate only old/new local support, while calibration or mode changes invalidate the whole recipe',()=>{
 const before=phenomenaFixture();before.field.components[1].center=[5,0,0];const after=structuredClone(before);after.channels.bindings[0].weights.emission=2;
 let dirty=changedRegion(before,after);assert.ok(dirty.max[0]<2&&dirty.min[0]<-.35,'unrelated dust support stays clean');
 const moved=structuredClone(before);moved.field.components[0].center=[-4,0,0];dirty=changedRegion(before,moved);assert.ok(dirty.min[0]<-4&&dirty.max[0]>.4);
 const calibrated=phenomenaFixture('calibrated');dirty=changedRegion(before,calibrated);assert.ok(dirty.max[0]>5);
 const color=structuredClone(before);color.channels.bindings[0].color='#ffffff';color.channels.bindings[0].populationId='old-stars';
 assert.equal(numericRecipeKey(before),numericRecipeKey(color));assert.equal(changedRegion(before,color).min[0],Infinity,'metadata has no scalar footprint');
 assert.notEqual(numericRecipeKey(before),numericRecipeKey(after));
});

test('mask movement/reordering invalidates both affected locations and group warps remain in changed component support',()=>{
 const a=phenomenaFixture();a.operators=[op()];const b=structuredClone(a);b.operators[0].position=[2,0,0];
 const region=changedRegion(a,b);assert.ok(region.min[0]<-.5&&region.max[0]>1.5);
 a.operators=[op({id:'warp',kind:'warp',frame:'group',owner:null,position:[3,0,0],amount:.2})];const changed=structuredClone(a);changed.channels.bindings[0].weights.emission=2;
 assert.ok(changedRegion(a,changed).max[0]>3,'changed sampling coordinates can reach beyond the unwarped component');
});

test('world caches separate incompatible cohorts and preserve additive raw coefficient mass',()=>{
 const a=source(phenomenaFixture()),b={...a,id:'b'},c=source(phenomenaFixture('calibrated'),'c'),d=structuredClone(c);d.id='d';d.recipe.channels.calibration.emission=8;d.key=numericRecipeKey(d.recipe);
 assert.equal(worldCacheSources([a,b,c,d],1).length,3);
 assert.notEqual(channelCohort(c.recipe),channelCohort(d.recipe));assert.throws(()=>worldCacheSource([a,c],1),/matching channel/);
 const bounds={min:[-.8,-.4,-.5],max:[.8,.4,.5]},single=produceBrick(a.recipe,bounds),combined=produceBrick(worldCacheSource([a,b],1).recipe,bounds);
 near(combined.mass[1],single.mass[1]*2);near(combined.mass[2],single.mass[2]*2);assert.equal(combined.mass[0],0);
 const point=[-.35,0,0];assert.ok(sampleBrick(combined,bounds,point)[1]>1);
 assert.deepEqual(worldCacheSource([a,b],1).key,worldCacheSource([b,a],1).key);
});

test('calibration stays raw in moments while source-strength summary geometry and preview remain invariant',()=>{
 const normalized=phenomenaFixture(),calibrated=phenomenaFixture('calibrated'),bounds={min:[-.8,-.4,-.5],max:[.8,.4,.5]},a=produceBrick(normalized,bounds),b=produceBrick(calibrated,bounds);
 near(b.mass[1],a.mass[1]*4);near(b.mass[2],a.mass[2]*.02);b.center.forEach((n,i)=>near(n,a.center[i]));
 channelPreviewValues(calibrated,b.mass).forEach((n,i)=>near(n,a.mass[i]));assert.deepEqual(channelPreviewMetadata(calibrated),[0,2,Math.log2(.02)]);
 calibrated.channels.calibration.emission=1e-40;assert.ok(channelPreviewMetadata(calibrated).every(Number.isFinite),'small coefficients never create infinite reciprocal metadata');
});

test('host sampling requires explicit units in mixed scenes and respects root coordinate conversion',()=>{
 const store=createWorldStore(),group=store.addCelestialGroup('Gas',{x:0,y:0,z:0},'galaxy',null,'galaxy');store.updateEntity(group.id,{galaxy:phenomenaFixture()});
 const galaxies=resolveGalaxies(store.getSnapshot());assert.throws(()=>sampleWorldDensity(galaxies,{x:0,y:0,z:0}),/explicit mode/);
 const value=sampleWorldChannels(galaxies,{x:-.35,y:0,z:0},'normalized');near(value.emission,3);assert.equal(value.stellar,0);
 assert.deepEqual(sampleWorldChannels(galaxies,{x:-.35,y:0,z:0},'calibrated'),{stellar:0,emission:0,dust:0});
});

test('canonical sampling observes replacement bindings without a stale compiled map',()=>{
 const recipe=phenomenaFixture();assert.equal(sampleChannels(recipe,[-.35,0,0]).emission,3);
 recipe.channels.bindings[0].weights={stellar:1,emission:0,dust:0};
 assert.equal(sampleChannels(recipe,[-.35,0,0]).stellar,3);assert.equal(sampleChannels(recipe,[-.35,0,0]).emission,0);
});

test('local invalidation covers neighboring interpolation borders in revise and copy-on-write',()=>{
 const original=globalThis.Worker;globalThis.Worker=class{terminate(){}};const cache=createPageCache({slots:8,workers:1});
 try{
  const recipe=phenomenaFixture(),bounds={min:[-1,-1,-1],max:[1,1,1]},root=cache.register('border',recipe,bounds),first=cache.split(root),neighbor=cache.nodes[first+1];neighbor.data=produceBrick(recipe,neighbor.bounds);neighbor.slot=0;
  const dirty={min:[-.01,-.1,-.1],max:[-.001,-.01,-.01]};assert.ok(neighbor.bounds.min[0]>dirty.max[0],'interior is outside the edited region');
  assert.ok(cache.fork('border','fork',recipe,dirty,bounds));const copy=cache.nodes.find(n=>n.key==='fork'&&n.level===1&&n.bounds.min.every((v,i)=>v===neighbor.bounds.min[i]));assert.equal(copy.data,null,'a changed border cannot be aliased into another recipe');
  assert.ok(cache.revise('border','revised',recipe,dirty,bounds));assert.equal(neighbor.data,null,'border samples must be regenerated');
 }finally{cache.dispose();globalThis.Worker=original;}
});

test('revising a local binding preserves unrelated resident pages and float32 failure retries wait for a corrected generation',async()=>{
 const original=globalThis.Worker;
 class Worker{recipes=new Map();postMessage(work){if(work.recipe)this.recipes.set(work.key,work.recipe);setTimeout(()=>{try{this.onmessage?.({data:{id:work.id,result:produceBrick(this.recipes.get(work.key),work.bounds),milliseconds:1}});}catch(error){this.onmessage?.({data:{id:work.id,error:String(error)}});}},0);}terminate(){}}
 globalThis.Worker=Worker;const cache=createPageCache({slots:16,workers:1});
 const settle=async()=>{for(let i=0;i<200;i++){if(!cache.stats().inFlight&&!cache.stats().queued)return;await new Promise(r=>setTimeout(r,5));}throw Error('Cache did not settle');};
 try{
  const before=phenomenaFixture();before.field.components[0].center=[-3,0,0];before.field.components[1].center=[3,0,0];const support=operatorBounds(before,fieldBounds(before.field)),key=numericRecipeKey(before),root=cache.register(key,before,support),children=cache.split(root);
  cache.request(root);for(let i=0;i<8;i++)cache.request(children+i);const deeper=cache.split(children+1);for(const i of [1,3,5,7])cache.request(deeper+i);await settle();
  const after=structuredClone(before);after.channels.bindings[0].weights.emission=2;const dirty=changedRegion(before,after),clean=cache.nodes.filter(n=>n.data&&n.bounds.min[0]>dirty.max[0]).map(n=>({id:n.id,data:n.data,slot:n.slot}));assert.ok(clean.length>0);
  assert.equal(cache.revise(key,numericRecipeKey(after),after,dirty,support),true);for(const page of clean){assert.equal(cache.nodes[page.id].data,page.data);assert.equal(cache.nodes[page.id].slot,page.slot);}
  const huge=phenomenaFixture('calibrated');huge.channels.calibration.emission=1e40;const failed=cache.register('overflow',huge,{min:[-1,-1,-1],max:[1,1,1]});cache.request(failed);await settle();assert.match(cache.stats().error,/float32/);
  const started=cache.stats().started;for(let i=0;i<10;i++)cache.request(failed);await settle();assert.equal(cache.stats().started,started,'impossible jobs are not resubmitted per frame');
  const corrected=phenomenaFixture('calibrated');assert.ok(cache.revise('overflow','fixed',corrected,{min:[-2,-2,-2],max:[2,2,2]},{min:[-1,-1,-1],max:[1,1,1]}));cache.request(failed);await settle();assert.equal(cache.stats().error,'');assert.ok(cache.nodes[failed].data);
 }finally{cache.dispose();globalThis.Worker=original;}
});
