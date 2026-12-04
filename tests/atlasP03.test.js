import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {defaultSymbol,resolveSymbolSize,validateSymbols,symbolMetrics,sizePolicies} from '../libraries/atlas/symbols.js';
import {defaultAtlas,compileAtlas,validateAtlas} from '../libraries/atlas/styles.js';
import {defaultTypography,validateTypography,validateDesignations,labelText,greekLetters} from '../libraries/atlas/typography.js';
import {symbolKey,sizeKey} from '../libraries/atlas/legend.js';
import {atlasSymbolInputs} from '../scripts/atlasSymbolInputs.js';
import {createWorldStore} from '../scripts/worldStore.js';
import {createHistory} from '../scripts/history.js';
import {createSelectionState} from '../scripts/selectionState.js';
import {createAtlasDocuments} from '../scripts/atlasDocuments.js';
import {parseProject,serializeProject} from '../scripts/projectData.js';

test('physical, logarithmic blend, luminosity and calibrated flux policies use explicit measurements',()=>{
 const base={...defaultSymbol('dark'),sizePixels:16,referenceLuminosityW:100,referenceFluxWm2:1,exponent:.5};
 const size=(policy,inputs={},patch={})=>resolveSymbolSize({...base,sizing:policy,...patch},2,inputs);
 assert.equal(size('physical',{physicalDiameter:8}).pixels,4);
 assert.ok(Math.abs(size('blend',{physicalDiameter:8},{blend:.5}).pixels-8)<1e-12);
 assert.equal(size('blend',{physicalDiameter:8},{blend:0}).pixels,4);
 assert.ok(Math.abs(size('blend',{physicalDiameter:8},{blend:1}).pixels-16)<1e-12);
 assert.equal(size('luminosity',{luminosityW:400}).pixels,32);
 const inputs={luminosityW:4*Math.PI*100,observerDistanceM:10};assert.equal(size('apparent',inputs).pixels,16);
 assert.equal(size('apparent',{...inputs,observerDistanceM:20}).pixels,8);
 assert.ok(Math.abs(size('apparent',{...inputs,extinctionMag:2.5}).pixels-16*Math.sqrt(.1))<1e-12);
 assert.equal(size('luminosity',{luminosityW:400},{band:'V'}).missing,true,'bolometric luminosity is not invented V-band data');
 assert.equal(size('luminosity',{band:'V',bandLuminosityW:400},{band:'V'}).pixels,32);
 for(const policy of ['physical','blend','luminosity','apparent']){
  assert.equal(size(policy).pixels,16);assert.equal(size(policy).missing,true);assert.equal(size(policy,{}, {missing:'hidden'}).hidden,true);
 }
 assert.equal(size('physical',{physicalDiameter:1000},{maxPixels:50}).pixels,50);
 assert.equal(size('physical',{physicalDiameter:.001},{minPixels:2}).pixels,2);
 assert.equal(size('apparent',{luminosityW:100,observerDistanceM:0}).missing,true);
 assert.equal(size('physical',{physicalDiameter:0},{minPixels:2}).pixels,2);assert.equal(size('luminosity',{luminosityW:0}).missing,false);
});
test('authored size expressions are bounded numeric data and invalid results follow fallback',()=>{
 const style={...defaultSymbol('dark'),sizing:'authored',sizeExpression:['*',['get','zoom'],3]};
 assert.equal(resolveSymbolSize(style,1,{context:{zoom:2}}).pixels,6);
 assert.equal(resolveSymbolSize({...style,sizeExpression:['/',1,0]},1).missing,true);
 assert.throws(()=>validateSymbols({star:{sizeExpression:['get','radiusKm']}}),/number/);
 assert.throws(()=>validateSymbols({star:{sizeExpression:['eval','window.alert(1)']}}));
 assert.throws(()=>validateSymbols({star:{band:''}}));assert.throws(()=>validateSymbols({star:{observer:'invented'}}));
 for(const policy of sizePolicies)assert.doesNotThrow(()=>validateSymbols({star:{sizing:policy}}));
});
test('host observer adapters convert physical radius and fixed/camera/entity distances in root units',()=>{
 const entity={id:'star',kind:'celestialObject',type:'star',properties:{radiusKm:2,luminosityW:100}},camera=new THREE.PerspectiveCamera();camera.position.set(3,0,0);
 const style={...defaultSymbol('dark'),observer:'fixed',observerX:1},view={camera},position={x:5,y:0,z:0};
 const input=atlasSymbolInputs(entity,position,'km',view,style,{band:'V',bandLuminosityW:80},()=>({x:4,y:0,z:0}));
 assert.equal(input.physicalDiameter,4);assert.equal(input.observerDistanceM,4000);assert.equal(input.bandLuminosityW,80);
 assert.equal(atlasSymbolInputs(entity,position,'km',view,{...style,observer:'camera'},undefined,()=>null).observerDistanceM,2000);
 assert.equal(atlasSymbolInputs(entity,position,'km',view,{...style,observer:'entity'},undefined,()=>({x:4,y:0,z:0})).observerDistanceM,1000);
 assert.equal(atlasSymbolInputs(entity,position,'km',view,{...style,observer:'entity'},undefined,()=>null).observerDistanceM,null);
});
test('designation content is explicit, missing fields stay missing and provenance is preserved',()=>{
 const entity={name:'Display',source:{objectId:'HIP 123',fields:{original:'untouched'}}},metadata={properName:'Authored proper',bayer:'α Test',flamsteed:'12 Test',notation:'Fictional Test region',catalogIds:['CAT 8']};
 const typography={...defaultTypography('light'),content:['properName','bayer','flamsteed','catalogIds']};
 assert.equal(labelText(entity,metadata,typography),'Authored proper · α Test · 12 Test · CAT 8');
 assert.equal(labelText(entity,undefined,{...typography,content:['bayer']}),'');
 assert.equal(labelText(entity,undefined,{...typography,content:['catalogIds']}),'HIP 123');
 assert.equal(entity.source.fields.original,'untouched');assert.equal(greekLetters.length,24);
 for(const patch of [{font:'script'},{sizePixels:0},{haloPixels:9},{content:['invented']},{content:['name','name']}])assert.throws(()=>validateTypography(patch));
 assert.throws(()=>validateDesignations({bandLuminosityW:100}),/band/);assert.throws(()=>validateDesignations({bayer:42}));
});
test('per-object overrides inherit and reset theme defaults; invalid inherited ranges fail before publication',()=>{
 const atlas={...defaultAtlas(),activeStyleId:'style',styles:[{id:'style',name:'Style',extends:null,variants:{dark:{symbols:{star:{shape:'star',sizePixels:32}},typography:{font:'serif',sizePixels:20}}}}],entityOverrides:[{entityId:'a',names:{},symbol:{sizePixels:12,color:null},typography:{content:['bayer']},metadata:{bayer:'β Test'}},{entityId:'b',names:{},symbol:null}]};
 const resolved=compileAtlas(atlas,'dark');assert.equal(resolved.resolveSymbol('star','a').shape,'star');assert.equal(resolved.resolveSymbol('star','a').sizePixels,12);assert.equal(resolved.resolveSymbol('star','b'),null);assert.equal(resolved.resolveSymbol('star','other').sizePixels,32);
 assert.equal(resolved.resolveTypography('a').font,'serif');assert.deepEqual(resolved.resolveTypography('a').content,['bayer']);assert.equal(resolved.metadata('a').bayer,'β Test');
 const invalid=structuredClone(atlas);invalid.styles[0].variants.dark.symbols.star.minPixels=40;invalid.styles[0].variants.dark.symbols.star.maxPixels=20;assert.throws(()=>validateAtlas(invalid),/minimum/);
 const other=structuredClone(atlas);other.entityOverrides[0].symbol={minPixels:100,maxPixels:1};assert.throws(()=>validateAtlas(other),/minimum/);
 const scoped=structuredClone(atlas);scoped.styles[0].variants.dark.symbols.planet={maxPixels:8};scoped.entityOverrides[0].symbol={minPixels:10};assert.doesNotThrow(()=>validateAtlas(scoped,new Set(['a','b']),new Map([['a','star'],['b','planet']])));assert.equal(compileAtlas(scoped,'dark').resolveSymbol('star','a').minPixels,10);
});
test('object presentation edits share YAML, preserve comments, undo and JSON without touching world records',()=>{
 const store=createWorldStore(),selection=createSelectionState(),history=createHistory(store,selection),commands={editAtlas(atlas){history.execute('presentation',()=>store.updateAtlas(atlas),undefined,'atlas');}},docs=createAtlasDocuments({store,history,commands,atlasPresentation:{preview(){}}});
 try{
  const object=store.addCelestialObject('Test','star',{x:0,y:0,z:0},'galaxy',null),doc=docs.get('entity:'+object.id),before=store.getSnapshot().celestialObjects;
  doc.changeText('# Keep authored designations\n'+doc.getState().text);assert.equal(doc.flush(),true);
  doc.preview('form',['metadata','bayer'],'α Test');doc.preview('form',['symbol','sizing'],'physical');doc.preview('form',['typography','content'],['bayer']);assert.equal(doc.commitPreview('form'),true);
  assert.match(doc.getState().text,/# Keep authored designations/);assert.equal(store.getSnapshot().atlas.entityOverrides[0].metadata.bayer,'α Test');assert.deepEqual(store.getSnapshot().celestialObjects,before);
  const after=store.getSnapshot();assert.deepEqual(parseProject(serializeProject(after)),after);history.undo();assert.equal(store.getSnapshot().atlas.entityOverrides[0].metadata,undefined);history.redo();assert.deepEqual(store.getSnapshot(),after);
 }finally{docs.dispose();}
});
test('symbol and size keys reuse the same definition and sizing functions as map objects',()=>{
 for(const sizing of sizePolicies){const style={...defaultSymbol('dark'),sizing,sizeExpression:['*',['get','zoom'],2]};for(const sample of sizeKey(style))assert.deepEqual(sample.size,resolveSymbolSize(sample.style,1,sample.inputs));}
 const style={...defaultSymbol('light'),shape:'variable'};assert.equal(symbolKey(()=>style)[0].style,style);
 assert.equal(symbolMetrics({...style,sizing:'physical',missing:'hidden'},1).radiusPixels,0);
});
