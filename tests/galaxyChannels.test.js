import test from 'node:test';
import assert from 'node:assert/strict';
import {templateGalaxy,readGalaxyDefinition} from '../libraries/galaxy/definition.js';
import {sampleChannels} from '../libraries/galaxy/operators.js';
import {transformPoint} from '../libraries/galaxy/field.js';
import {createChannelEvaluator,createChannelScene,readChannelModel,composeChannelSamples,channelUnits,channelRequirements} from '../libraries/galaxy/channels.js';

const weights=(stellar=0,emission=0,dust=0)=>({stellar,emission,dust});
const model=(recipe,mode='normalized',patch={})=>({version:1,mode,bindings:recipe.field.components.map(c=>({componentId:c.id,weights:weights(1)})),...patch});
const op=(patch={})=>({id:'paint',owner:null,frame:'group',channel:'stellar',kind:'add',position:[0,0,0],radius:.2,amount:.3,seed:42,frequency:8,octaves:6,roughness:.5,referenceLength:1,...patch});
function simple(){const r=templateGalaxy();r.field.components=[{...r.field.components[0],id:'source',density:2,parameters:[.1,.1,.1,0],envelope:'support'}];r.field.irregularity=0;return r;}
const close=(a,b,tolerance=1e-12)=>assert.ok(Math.abs(a-b)<=tolerance*Math.max(1,Math.abs(b)),`${a} != ${b}`);

test('explicit legacy contract is exactly the production evaluator, including groups, curves, negative contributions and ordered stamps',()=>{
 const recipes=[templateGalaxy(),simple()];
 const grouped=templateGalaxy();grouped.version=2;grouped.emissivity=.3;
 grouped.groups=[{id:'scope',parentId:null,center:[.2,.1,-.3],rotation:[.2,.4,-.1],scale:[2,.5,1]}];grouped.field.components[0].groupId='scope';grouped.field.components[1].density=-.3;
 grouped.operators=[op({id:'dust',channel:'dust',amount:.8}),op({id:'carve',kind:'carve',amount:.2}),op({id:'noise',owner:'Bulge',frame:'component',kind:'noise'})];
 grouped.field.edits=[{x:0,y:0,z:0,radius:.2,amount:.4},{x:0,y:0,z:0,radius:.1,amount:-.2}];recipes.push(grouped);
 const curve=simple();curve.field.components[0].kind='curve';curve.field.components[0].curve={closed:false,points:[{position:[0,0,0],width:.1,thickness:.1,strength:2},{position:[1,0,0],width:.1,thickness:.1,strength:1}]};curve.operators=[op({owner:'source',frame:'curve',position:[.5,0,0]})];recipes.push(curve);
 for(const r of recipes){const evaluator=createChannelEvaluator(r,{version:1,mode:'legacy'}),canonical=readGalaxyDefinition(r);
  for(let i=0;i<400;i++)for(const footprint of [0,.003,.08]){const p=[Math.sin(i*.7),Math.cos(i*.3)*.1,Math.sin(i*.2)];assert.deepEqual(evaluator.sample(p,footprint).channels,sampleChannels(canonical,p,footprint));}
 }
});

test('independent emitting and dust shapes do not invent stellar density or inherit an implicit emission multiplier',()=>{
 const recipe=simple(),gas=recipe.field.components[0];gas.id='gas';
 recipe.field.components.push({...structuredClone(gas),id:'dust',density:1.5,center:[2,0,0]});
 const binding=model(recipe,'normalized',{bindings:[{componentId:'gas',weights:weights(0,1)},{componentId:'dust',weights:weights(0,0,1)}]});
 const evaluator=createChannelEvaluator(recipe,binding);
 assert.deepEqual(evaluator.sample([0,0,0]).channels,weights(0,2));
 assert.deepEqual(evaluator.sample([2,0,0]).channels,weights(0,0,1.5));
 assert.deepEqual(evaluator.sample([1,0,0]).channels,weights());
 recipe.emissivity=.2;assert.throws(()=>createChannelEvaluator(recipe,binding),/legacy emissivity/);
});

test('frozen pre-P05 probes protect legacy equations independently of the new evaluator wrapper',()=>{
 // Generated from committed operators.js at 077e49a, before the shared-core refactor.
 const recipe=templateGalaxy();recipe.version=2;recipe.emissivity=.4;recipe.field.components[1].density=-.3;recipe.field.components[0].groupId='scope';
 recipe.groups=[{id:'scope',parentId:null,center:[.12,.02,-.08],rotation:[.2,.4,-.1],scale:[1.5,.8,1]}];
 recipe.field.edits=[{x:0,y:0,z:0,radius:.2,amount:.3},{x:.05,y:0,z:0,radius:.12,amount:-.2}];
 recipe.operators=[op({id:'noise',owner:'Bulge',frame:'component',kind:'noise'}),op({id:'gas',owner:'scope',channel:'emission',amount:2}),op({id:'dust',channel:'dust',amount:1.5}),op({id:'warp',kind:'warp',amount:.04})];
 const values=[
  [[0,0,0],0,[.4118374138616186,.4240801652176326,1.133714312521548]],
  [[0,0,0],.01,[.4927639912237037,.47148845474485146,1.1599432040210653]],
  [[0,0,0],.12,[.7627014708411908,1.2804503239448943,1.5]],
  [[.12,.02,-.08],0,[.9945489588685509,2.418500725347312,.2692633789317926]],
  [[.12,.02,-.08],.12,[.9611936343884502,2.4156140221657227,.2725374723956026]],
  [[.05,0,0],0,[.5579584118580352,1.1404950298885026,1.3268962862402351]],
  [[.05,0,0],.01,[.5475844593710548,1.1284123990811428,1.301270575172282]],
  [[.16,0,-.04],.12,[.6867127197447336,1.9006003075885611,.12222709525200542]]
 ];
 for(const [p,footprint,expected] of values){const actual=sampleChannels(recipe,p,footprint);['stellar','emission','dust'].forEach((channel,i)=>close(actual[channel],expected[i],2e-14));}
});

test('additive normalized strengths can exceed one, with explicit subtractive shapes and ordered owner-local carve',()=>{
 const recipe=simple();recipe.field.components.push({...structuredClone(recipe.field.components[0]),id:'second'});
 const normalized=createChannelEvaluator(recipe,model(recipe));assert.equal(normalized.sample([0,0,0]).channels.stellar,4);
 assert.equal(createChannelEvaluator(recipe,{version:1,mode:'legacy'}).sample([0,0,0]).channels.stellar,1);
 recipe.field.components.push({...structuredClone(recipe.field.components[0]),id:'void',density:-1});assert.equal(createChannelEvaluator(recipe,model(recipe)).sample([0,0,0]).channels.stellar,3);
 recipe.field.components=[];recipe.operators=[op({amount:2}),op({id:'carve',kind:'carve',amount:1.5})];
 assert.equal(createChannelEvaluator(recipe,model(recipe)).sample([0,0,0]).channels.stellar,.5);
 assert.equal(sampleChannels(recipe,[0,0,0]).stellar,0,'legacy still clamps after every stamp');
 recipe.operators.reverse();assert.equal(createChannelEvaluator(recipe,model(recipe)).sample([0,0,0]).channels.stellar,2);
 recipe.operators=[];recipe.field.edits=[{x:0,y:0,z:0,radius:1,amount:.8},{x:0,y:0,z:0,radius:1,amount:.8}];
 assert.equal(createChannelEvaluator(recipe,model(recipe)).sample([0,0,0]).channels.stellar,1.6);
});

test('nested groups and component-local paint follow the same transforms for each phenomenon',()=>{
 const recipe=simple(),component=recipe.field.components[0];component.groupId='inner';component.center=[.2,.1,0];component.rotation=[.1,.3,-.2];component.scale=[2,.7,1];
 const outer={id:'outer',parentId:null,center:[3,0,1],rotation:[0,.5,0],scale:[2,1,1]},inner={id:'inner',parentId:'outer',center:[.5,.2,0],rotation:[.2,0,.3],scale:[1,.5,2]};recipe.groups=[outer,inner];
 recipe.operators=[op({owner:'source',frame:'component',channel:'emission',amount:.25})];
 const p=transformPoint(transformPoint(component.center,inner),outer);
 const evaluator=createChannelEvaluator(recipe,model(recipe,'normalized',{bindings:[{componentId:'source',weights:weights(0,0,1)}]}));
 const sample=evaluator.sample(p).channels;close(sample.stellar,0);close(sample.dust,2);close(sample.emission,.25);
 assert.deepEqual(evaluator.sample([0,0,0]).channels,weights());
});

test('new channels preserve seeded profiles and footprint filtering without changing curve within-source maxima',()=>{
 const recipe=templateGalaxy();for(const c of recipe.field.components)c.density*=.01;
 recipe.field.detail={strength:.5,octaves:6};
 const evaluator=createChannelEvaluator(recipe,model(recipe));
 for(let i=0;i<250;i++)for(const footprint of [0,.005,.15]){const p=[Math.sin(i*.2)*.7,.04*Math.cos(i),Math.cos(i*.4)*.7];close(evaluator.sample(p,footprint).channels.stellar,sampleChannels(recipe,p,footprint).stellar);}
 const curve=simple(),c=curve.field.components[0];c.kind='curve';c.density=1;c.curve={closed:false,points:[{position:[-1,0,0],width:.1,thickness:.1,strength:2},{position:[1,0,0],width:.1,thickness:.1,strength:2},{position:[-1,0,0],width:.1,thickness:.1,strength:2}]};
 assert.equal(createChannelEvaluator(curve,model(curve,'normalized',{bindings:[{componentId:'source',weights:weights(0,1)}]})).sample([0,0,0]).channels.emission,2,'folded segments use a maximum, not a sum');
});

test('calibration converts each source field once after all local/root operations',()=>{
 const recipe=simple();recipe.operators=[op({channel:'dust',amount:.5})];
 const binding=model(recipe,'calibrated',{bindings:[{componentId:'source',weights:weights(1,2,3)}],calibration:weights(4,5,6)});
 const evaluator=createChannelEvaluator(recipe,binding);assert.deepEqual(evaluator.sample([0,0,0]).channels,weights(8,20,39));
 assert.deepEqual(channelUnits('calibrated'),{stellar:'W/ly^3',emission:'W/(sr*ly^3)',dust:'1/ly'});
 const zero=structuredClone(binding);zero.calibration=weights();assert.deepEqual(createChannelEvaluator(recipe,zero).sample([0,0,0]).channels,weights());
 const enormous=structuredClone(binding);enormous.calibration.stellar=Number.MAX_VALUE;assert.throws(()=>createChannelEvaluator(recipe,enormous).sample([0,0,0]),/finite/);
});

test('physical world sampling applies rotation, recipe length and instance size once, with independent local identities',()=>{
 const recipe=simple();recipe.rotation=[0,Math.PI/2,0];recipe.fieldUnitLy=10;recipe.field.components[0].center=[.5,0,0];
 const calibration=weights(1,3,2),binding=model(recipe,'calibrated',{bindings:[{componentId:'source',weights:weights(0,1,1)}],calibration});
 const a={id:'a',recipe,model:binding,positionLy:[100,3,8],scale:2},b={...structuredClone(a),id:'b'};
 const scene=createChannelScene('calibrated',[a,b]),p=transformPoint([.5,0,0],{center:a.positionLy,rotation:recipe.rotation,scale:[20,20,20]});
 assert.deepEqual(scene.sample(p).channels,weights(0,12,8));
 const rearranged={...structuredClone(a),recipe:{...structuredClone(recipe),fieldUnitLy:5},scale:4};
 assert.deepEqual(createChannelScene('calibrated',[rearranged]).sample(p,.01),createChannelScene('calibrated',[a]).sample(p,.01));
 assert.throws(()=>createChannelScene('normalized',[a]),/cannot mix/);
 assert.throws(()=>createChannelScene('calibrated',[a,a]),/identity/);
 assert.deepEqual(createChannelScene('normalized',[]).sample([0,0,0]).channels,weights());
});

test('source composition clamps only compatibility occupancy and refuses mixed or unversioned semantics',()=>{
 const value=(mode,s,e=0,d=0)=>({version:1,mode,channels:weights(s,e,d)});
 for(const mode of ['normalized','calibrated'])assert.deepEqual(composeChannelSamples(mode,[value(mode,2,1,3),value(mode,3,2,1)]).channels,weights(5,3,4));
 assert.deepEqual(composeChannelSamples('legacy',[value('legacy',.8,2,3),value('legacy',.8,2,3)]).channels,weights(1,4,6));
 assert.throws(()=>composeChannelSamples('calibrated',[value('normalized',1)]),/different/);
 assert.throws(()=>composeChannelSamples('calibrated',[{...value('calibrated',1),version:2}]),/different/);
 assert.throws(()=>composeChannelSamples('normalized',[value('normalized',-1)]),/nonnegative/);
});

test('material requirements distinguish columns, peaks, compatibility and ordered transport',()=>{
 const column=channelRequirements('calibrated',{kind:'column',channel:'dust'});assert.deepEqual(column.channels,[{id:'dust',unit:'1/ly'}]);assert.equal(column.requiresSampleOrder,false);assert.equal(column.lengthUnit,'ly');
 const transport=channelRequirements('calibrated',{kind:'ordered-transport'});assert.equal(transport.requiresSampleOrder,true);assert.equal(transport.farSummary,'insufficient for transport');assert.deepEqual(transport.channels.map(c=>c.id),['emission','dust']);assert.equal(transport.precision,'float32');
 const peak=channelRequirements('normalized',{kind:'peak',channel:'emission'});assert.equal(peak.farSummary,'peak required');assert.equal(peak.lengthUnit,null);
 assert.equal(channelRequirements('legacy',{kind:'legacy-pigment'}).requiresStellarPeak,true);
 assert.throws(()=>channelRequirements('normalized',{kind:'ordered-transport'}),/calibrated/);
 assert.throws(()=>channelRequirements('calibrated',{kind:'legacy-pigment'}),/compatibility/);
 assert.throws(()=>channelRequirements('normalized',{kind:'column',channel:'temperature'}));
 assert.throws(()=>channelRequirements('calibrated',{kind:'ordered-transport',channel:'dust'}));
});

test('contracts reject missing bindings, unsupported units/versions, typos and invalid coefficients before evaluation',()=>{
 const recipe=simple(),base=model(recipe);
 for(const invalid of [{...base,version:2},{...base,mode:'physical'},{...base,units:'kg'},{...base,bindings:[]},{...base,bindings:[{componentId:'missing',weights:weights(1)}]},{...base,bindings:[{componentId:'source',weights:{stellar:1,emission:0,dust:-1}}]},{...base,bindings:[{componentId:'source',weights:{stellar:1,emission:0}}]},{...base,bindings:[{componentId:'source',weights:{...weights(1),gas:1}}]},{...base,calibration:weights(1)},{...base,mode:'calibrated'},{version:1,mode:'legacy',bindings:[]},{...base,bindings:[null]}])assert.throws(()=>readChannelModel(invalid,recipe.field));
 const evaluator=createChannelEvaluator(recipe,base);
 for(const p of [[NaN,0,0],[0,Infinity,0],[0,0],null])assert.throws(()=>evaluator.sample(p));
 assert.throws(()=>evaluator.sample([0,0,0],-1));assert.throws(()=>evaluator.sample([0,0,0],Infinity));
 const scene=createChannelScene('normalized',[]);assert.throws(()=>scene.sample([0,0,0],-1));
 assert.throws(()=>createChannelScene('normalized',[{id:'a',recipe,model:base,positionLy:[0,0,0],scale:0}]));
});

test('compiled reference evaluators own their snapshots, with explicit versioned persistence',()=>{
 const recipe=simple(),binding=model(recipe),evaluator=createChannelEvaluator(recipe,binding),before=evaluator.sample([0,0,0]);
 recipe.field.components[0].density=0;binding.bindings[0].weights.stellar=0;evaluator.model.bindings[0].weights.stellar=0;evaluator.recipe.field.components=[];
 assert.deepEqual(evaluator.sample([0,0,0]),before);
 assert.equal(readGalaxyDefinition({...simple(),version:3,channels:binding}).version,3);
 assert.throws(()=>readGalaxyDefinition({...simple(),channels:binding}),/version 3/);
});
