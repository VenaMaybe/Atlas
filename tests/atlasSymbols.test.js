import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultSymbol,validateSymbols,compileSymbols,symbolMetrics,symbolShapes} from '../libraries/atlas/symbols.js';
import {defaultAtlas,compileAtlas,validateAtlas} from '../libraries/atlas/styles.js';
import {emptyProject,serializeProject,parseProject} from '../scripts/projectData.js';

test('symbol layers inherit by category, reset individual leaves, and explicitly recover legacy markers',()=>{
 const resolve=compileSymbols([{default:{sizePixels:22,color:'#ff0000'},star:{shape:'star'}},{star:{sizePixels:null},planet:null}],'light');
 assert.equal(resolve('star').shape,'star');assert.equal(resolve('star').sizePixels,16);assert.equal(resolve('star').color,'#ff0000');
 assert.equal(resolve('planet'),null);assert.equal(resolve('moon').sizePixels,22);assert.equal(resolve('unknown').sizePixels,22);
 assert.equal(compileSymbols([],'dark')('star'),null);
});
test('symbol styles are variant-specific, inherited, validated and survive project serialization',()=>{
 const atlas={...defaultAtlas(),activeStyleId:'child',styles:[{id:'parent',name:'Parent',extends:null,variants:{dark:{symbols:{star:{shape:'star',sizePixels:24}}},light:{symbols:{star:{shape:'circle',color:'#112233'}}}}},{id:'child',name:'Child',extends:'parent',variants:{dark:{symbols:{star:{haloPixels:3}}}}}]};
 assert.equal(compileAtlas(atlas,'dark').resolveSymbol('star').haloPixels,3);assert.equal(compileAtlas(atlas,'dark').resolveSymbol('star').sizePixels,24);
 assert.equal(compileAtlas(atlas,'light').resolveSymbol('star').shape,'circle');assert.equal(compileAtlas(atlas,'light').resolveSymbol('star').color,'#112233');
 const project=emptyProject();project.atlas=validateAtlas(atlas);assert.deepEqual(parseProject(serializeProject(project)),project);
 assert.equal(compileAtlas(defaultAtlas(),'dark').resolveSymbol('star'),null);
 for(const patch of [{shape:'invalid'},{sizePixels:0},{sizePixels:Infinity},{worldDiameter:-1},{outlinePixels:-1},{haloPixels:129},{rotation:NaN},{color:'red'},{color:'#123456aa'},{sizing:'unknown'},{orientation:'bad'},{unexpected:true}])assert.throws(()=>validateSymbols({star:patch}));
 assert.throws(()=>validateSymbols({typo:{}}));assert.throws(()=>validateSymbols([]));for(const shape of symbolShapes)assert.doesNotThrow(()=>validateSymbols({star:{shape}}));
});
test('screen/world symbol bounds include strokes and halos without reading or changing physical radius',()=>{
 const screen={...defaultSymbol('dark'),sizePixels:20,outlinePixels:2,haloPixels:3};
 assert.deepEqual(symbolMetrics(screen,4),{diameterPixels:20,radiusPixels:15,worldDiameter:80,extentWorld:120});
 assert.equal(symbolMetrics(screen,2).diameterPixels,20);
 const world={...screen,sizing:'world',worldDiameter:100};assert.equal(symbolMetrics(world,4).worldDiameter,100);assert.equal(symbolMetrics(world,2).worldDiameter,100);assert.equal(symbolMetrics(world,2).diameterPixels,50);
});


test('density objects have a compact diamond independent from Other and generic object defaults',()=>{
 const resolve=compileSymbols([{default:{shape:'circle',sizePixels:20},other:{shape:'cross'}}],'dark');
 assert.equal(resolve('density').shape,'diamond');assert.equal(resolve('density').sizePixels,6);
 assert.equal(resolve('other').shape,'cross');assert.equal(resolve('other').sizePixels,20);
 const custom=compileSymbols([{density:{shape:'ring',sizePixels:9}}],'light');
 assert.equal(custom('density').shape,'ring');assert.equal(custom('density').sizePixels,9);
});
