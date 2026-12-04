import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultAtlas,compileAtlas,validateAtlas} from '../libraries/atlas/styles.js';
import {createAsset,activateAsset,removeAsset,assetState,activeAssetKey} from '../libraries/atlas/assets.js';
import {compatibilityMaterial} from '../libraries/atlas/materials.js';

for(const kind of ['style','material'])test(`${kind} uses the shared create/activate/delete lifecycle and fallback`,()=>{
 const atlas=defaultAtlas(),origin=kind==='style'?{id:'builtin:compatibility',name:'Compatibility',extends:null,variants:{}}:compatibilityMaterial;
 createAsset(atlas,kind,origin,'first',false);createAsset(atlas,kind,origin,'second',true);
 assert.equal(activeAssetKey(atlas,kind),kind+':second');assert.equal(assetState(atlas,kind+':second').canDelete,true);
 activateAsset(atlas,kind+':first');assert.equal(assetState(atlas,kind+':first').deleteLabel,'Delete and use default');
 const before=structuredClone(atlas),inactive=removeAsset(atlas,kind+':second');assert.equal(activeAssetKey(inactive.atlas,kind),kind+':first');assert.deepEqual(atlas,before);
 const active=removeAsset(atlas,kind+':first');assert.equal(active.nextTarget,kind==='style'?'style:builtin:compatibility':'material:builtin:watercolor');assert.doesNotThrow(()=>validateAtlas(active.atlas));
 assert.throws(()=>removeAsset(atlas,kind+':missing'),/already been deleted/);assert.throws(()=>removeAsset(atlas,active.nextTarget),/Built-in/);
});
test('style removal preserves dependent and descendant presentation, expressions and reset semantics in both variants',()=>{
 const atlas={...defaultAtlas(),activeStyleId:'grandchild',styles:[
  {id:'grandparent',name:'Grandparent',extends:'builtin:atlas',variants:{dark:{symbols:{default:{shape:'star',color:'#112233'}},names:{text:'#ff0000'}}}},
  {id:'parent',name:'Parent',extends:'grandparent',variants:{dark:{labels:{importance:20,types:['star'],leaderLines:true},guides:{stemColor:'#123456',footprintSizePixels:36},visibility:{footprints:false,referenceCube:false},symbols:{star:null},names:{visible:['get','selected']},typography:{font:'serif'}},light:{palette:{background:'#ddeeff'},visibility:{grid:false}}}},
  {id:'child',name:'Child',extends:'parent',variants:{dark:{symbols:{star:{color:'#00ff00'}},names:{text:null}}}},
  {id:'grandchild',name:'Grandchild',extends:'child',variants:{light:{typography:{sizePixels:22}}}}
 ]};
 const removed=removeAsset(atlas,'style:parent');assert.deepEqual(removed.affectedKeys,['style:parent','style:child']);assert.equal(removed.atlas.styles.find(s=>s.id==='child').extends,null);
 for(const id of ['child','grandchild'])for(const variant of ['dark','light']){
  const before=compileAtlas({...atlas,activeStyleId:id},variant),after=compileAtlas({...removed.atlas,activeStyleId:id},variant);
  for(const selected of [false,true]){const a=before.resolve({selected}),b=after.resolve({selected});assert.deepEqual(b.palette,a.palette);assert.deepEqual(b.names,a.names);assert.deepEqual(b.visibility,a.visibility);}
  for(const type of ['default','star','planet','other'])assert.deepEqual(after.resolveSymbol(type),before.resolveSymbol(type));
  assert.deepEqual(after.typography,before.typography);
  assert.deepEqual(after.guides,before.guides);
  assert.deepEqual(after.labels,before.labels);
 }
 assert.doesNotThrow(()=>validateAtlas(removed.atlas));
});
