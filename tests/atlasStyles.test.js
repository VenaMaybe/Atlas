import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultAtlas, validateAtlas, compileAtlas, compileExpression, compatibilityPalettes } from '../libraries/atlas/styles.js';
import { emptyProject, validateProject, serializeProject, parseProject } from '../scripts/projectData.js';
import { createWorldStore } from '../scripts/worldStore.js';
import { createHistory } from '../scripts/history.js';
import { createSelectionState } from '../scripts/selectionState.js';
import { projectFromOutline, synchronizeOutline } from '../scripts/sceneOutline.js';
import { createAtlasPresentation } from '../scripts/atlasPresentation.js';
import {compatibilityMaterial,validateMaterial,resolveMaterial} from '../libraries/atlas/materials.js';
import {defaultBackendSettings,patchBackendSettings} from '../libraries/galaxy/backend.js';

const star={id:'star',kind:'celestialObject',type:'star',tags:['Named'],properties:{radiusKm:null,luminosityW:null,temperatureK:null}};
test('watercolor controls migrate former modes without changing their numeric appearance',()=>{
    const legacy={id:'old',name:'Old wash',renderer:'compatibility-watercolor',pigment:.65,contours:.28,grain:.25,exposure:1};
    const migrated=validateMaterial(legacy);assert.equal(migrated.renderer,'watercolor-wash');assert.equal(migrated.quantization,0);assert.equal(migrated.bandCount,7);
    const atlas=validateAtlas({...defaultAtlas(),materials:[legacy],activeMaterialId:'old'});
    assert.equal(resolveMaterial(atlas).color,'#7fa9b5');assert.equal(resolveMaterial(atlas).washOpacity,1);
    for(const interpretation of ['wash','contour','bands']){
        const material=validateMaterial({...legacy,color:'#ab12ef',interpretation});assert.equal('interpretation' in material,false);
        for(const alpha of [0,.017,.19,.53,.99])for(const line of [0,.2,1]){
            const old=interpretation==='contour'?alpha*.12+line*.28*.85:interpretation==='bands'?Math.floor(alpha*7)/7+line*.28*.3:alpha+line*.28*.28;
            const current=(alpha*(1-material.quantization)+Math.floor(alpha*material.bandCount)/material.bandCount*material.quantization)*material.washOpacity+line*material.contours*.85;
            assert.ok(Math.abs(current-old)<1e-14);
        }
    }
    for(const patch of [{color:'#12345'},{color:'#12345678'},{color:'red'},{color:17},{interpretation:'unknown'},{interpretation:null}]){
        assert.throws(()=>validateMaterial({...legacy,...patch}));assert.throws(()=>patchBackendSettings(defaultBackendSettings,patch));
    }
    assert.equal(validateMaterial({...legacy,interpretation:'contour',contours:1}).contours,1);
    for(const patch of [{bandCount:1},{bandCount:3.5},{bandCount:257},{bandCount:NaN},{quantization:-.1},{quantization:1.1},{washOpacity:2},{contours:'1'},{interpretation:'bands'}]){assert.throws(()=>validateMaterial({...migrated,...patch}));assert.throws(()=>patchBackendSettings(defaultBackendSettings,patch));}
    for(const quantization of [0,.25,.5,.75,1])assert.equal(patchBackendSettings(defaultBackendSettings,{quantization,bandCount:12}).quantization,quantization);
    assert.equal(compatibilityMaterial.color,defaultBackendSettings.color);
});
test('guide appearance validates, inherits and resets independently in each variant',()=>{
 const atlas={...defaultAtlas(),activeStyleId:'child',styles:[
  {id:'parent',name:'Parent',extends:null,variants:{dark:{guides:{stemColor:'#123456',stemOpacity:.25,footprintSizePixels:48},visibility:{stems:false,footprints:false,referenceCube:false}}}},
  {id:'child',name:'Child',extends:'parent',variants:{dark:{guides:{stemColor:null},visibility:{stems:null}}}}
 ]};
 const dark=compileAtlas(atlas,'dark').resolve(),light=compileAtlas(atlas,'light').resolve();
 assert.equal(dark.guides.stemColor,'#ffe36d');assert.equal(dark.guides.stemOpacity,.25);assert.equal(dark.guides.footprintSizePixels,48);
 assert.equal(dark.visibility.stems,true);assert.equal(dark.visibility.footprints,false);assert.equal(dark.visibility.referenceCube,false);
 assert.equal(light.guides.footprintSizePixels,24);assert.equal(light.visibility.referenceCube,true);
 assert.equal(dark.origins['guides.stemColor'],'child');
 for(const guides of [{stemOpacity:2},{footprintSizePixels:0},{footprintColor:'red'},{stemWidth:2}]){
  const invalid=structuredClone(atlas);invalid.styles[0].variants.dark.guides=guides;assert.throws(()=>validateAtlas(invalid));
 }
});

test('visibility inherits per variant, resets to visible and gates names after rules and entity overrides',()=>{
    const atlas={...defaultAtlas(),activeStyleId:'child',styles:[
        {id:'parent',name:'Parent',extends:null,variants:{dark:{visibility:{grid:false,names:false}}}},
        {id:'child',name:'Child',extends:'parent',variants:{dark:{visibility:{grid:null}}}}
    ],rules:[{id:'show',match:{type:'star'},names:{visible:true}}],entityOverrides:[{entityId:'star',names:{visible:true}}]};
    const dark=compileAtlas(atlas,'dark').resolve({entity:star,selected:true});assert.deepEqual(dark.visibility,{grid:true,names:false,stems:true,footprints:true,referenceCube:true});assert.equal(dark.names.visible,false);assert.equal(dark.origins['names.visible'],'parent');
    assert.deepEqual(compileAtlas(atlas,'light').resolve().visibility,{grid:true,names:true,stems:true,footprints:true,referenceCube:true});
    for(const visibility of [{grid:'false'},{names:1},{other:true}]){const invalid=structuredClone(atlas);invalid.styles[0].variants.dark.visibility=visibility;assert.throws(()=>validateAtlas(invalid));}
});
function custom() {
    return {...defaultAtlas(),activeStyleId:'child',styles:[
        {id:'parent',name:'Parent',extends:'builtin:atlas',variants:{dark:{palette:{background:'#112233'},names:{text:'#abcdef'}}}},
        {id:'child',name:'Child',extends:'parent',variants:{dark:{palette:{grid:'#334455'}}}}
    ]};
}
test('atlas migration supports versions 1 through 4 and keeps old coordinates, provenance, recipes and YAML',()=>{
    const legacy={version:1,spaces:[{id:'galaxy',name:'Old',unit:'ly',parentSystemId:null}],systems:[{id:'s',spaceId:'galaxy',name:'α',position:{x:1,y:2,z:3}}]};
    assert.equal(validateProject(legacy).atlas.activeStyleId,'builtin:compatibility');
    const migrated=validateProject(legacy);
    for(const version of [3,4]) {
        const value={...migrated,version,sceneYAML:'# Keep this comment\nLocations: []\n'}; delete value.atlas;
        const current=validateProject(value);
        assert.deepEqual(current.celestialGroups,migrated.celestialGroups);
        assert.equal(current.sceneYAML,value.sceneYAML);
        assert.equal(current.version,5);
    }
    const v2={version:2,project:{title:'Old',description:''},sources:[],spaces:migrated.spaces.map(space=>({...space,parentSystemId:space.parentGroupId})),
        systems:[{...legacy.systems[0],notes:'Keep',source:null}]};
    assert.equal(validateProject(v2).celestialGroups[0].notes,'Keep');
    const missing=emptyProject();delete missing.atlas;assert.throws(()=>validateProject(missing));
    for(const variant of ['dark','light']) assert.deepEqual(compileAtlas(defaultAtlas(),variant).palette,compatibilityPalettes[variant]);
});
test('ordered rules, explicit inheritance/reset and entity overrides resolve with traceable origins',()=>{
    const atlas=custom();
    atlas.rules=[{id:'hide-stars',match:{type:'star'},names:{visible:false}},
        {id:'named',match:{tags:['Named']},names:{text:['case',['get','selected'],'#ff0000','#00ff00']}}];
    atlas.entityOverrides=[{entityId:'star',names:{background:'#102030ff'}}];
    let result=compileAtlas(atlas,'dark').resolve({entity:star,selected:true});
    assert.equal(result.palette.background,'#112233'); assert.equal(result.names.text,'#ff0000');
    assert.equal(result.names.background,'#102030ff');assert.equal(result.names.visible,false);
    assert.equal(result.origins['names.text'],'named');assert.equal(result.origins['names.background'],'entity:star');
    atlas.styles[1].variants.dark.names={text:null};atlas.rules=[];atlas.entityOverrides=[];
    result=compileAtlas(atlas,'dark').resolve();assert.equal(result.names.text,compatibilityPalettes.dark.nameText);
    assert.equal(result.origins['names.text'],'child');
    assert.equal(compileAtlas(atlas,'light').palette.background,'#faf9f5');
    atlas.styles[1].variants.dark.palette.background=null;
    assert.equal(compileAtlas(atlas,'dark').palette.background,compatibilityPalettes.dark.background);
});
test('invalid atlas graphs, unknown fields, references and ill-typed/unbounded expressions fail atomically',()=>{
    const store=createWorldStore(),before=store.getSnapshot(),revisions=store.getRevisions();
    const invalid=[a=>a.activeStyleId='missing',a=>a.styles.push({...a.styles[0]}),a=>a.styles[0].extends='child',
        a=>a.styles[0].extends='missing',a=>a.styles[0].variants.dark.palette.background='url(bad)',
        a=>a.styles[0].variants.dark.palette.background='#11223344',
        a=>a.rules.push({id:'bad',match:{},names:{visible:['get','radiusKm']}}),
        a=>a.entityOverrides.push({entityId:'missing',names:{visible:false}}),a=>a.extra='unknown'];
    for(const change of invalid){const atlas=custom();change(atlas);assert.throws(()=>store.updateAtlas(atlas));assert.deepEqual(store.getSnapshot(),before);assert.deepEqual(store.getRevisions(),revisions);}
    for(const expression of [['eval','anything'],['get','unknown'],['>', ['get','radiusKm'],1],['case',true,'#ffffff',false],['all'],['get','type','extra']])assert.throws(()=>compileExpression(expression));
    let expression=true;for(let i=0;i<20;i++)expression=['!',expression];assert.throws(()=>compileExpression(expression));
    assert.equal(compileExpression(['>', ['coalesce',['get','radiusKm'],0],100]).read({entity:star}),false);
    assert.equal(compileExpression(['>', ['coalesce',['get','radiusKm'],200],100]).read({entity:star}),true);
    assert.throws(()=>validateAtlas({...defaultAtlas(),styles:[{id:'builtin:atlas',name:'Overwrite',extends:null,variants:{}}]}));
});
test('style edits, undo and JSON preserve world data and publish only atlas revisions',()=>{
    const store=createWorldStore(),selection=createSelectionState(),history=createHistory(store,selection);
    const body=store.addCelestialObject('α','star',{x:1,y:2,z:3});
    const before=store.getSnapshot(),rev=store.getRevisions(),changes=[];
    store.subscribe(change=>changes.push(change.type));
    history.execute('atlas',()=>store.updateAtlas(custom()));
    assert.deepEqual(changes,['atlas-updated']);assert.equal(store.getRevisions().world,rev.world);
    assert.equal(store.getRevisions().atlas,rev.atlas+1);assert.deepEqual(store.getEntity(body.id),before.celestialObjects[0]);
    assert.deepEqual(parseProject(serializeProject(store.getSnapshot())),store.getSnapshot());
    history.undo();assert.deepEqual(store.getSnapshot(),before);history.redo();assert.equal(store.getSnapshot().atlas.activeStyleId,'child');
});
test('outline comments and identity survive atlas edits; deleting styled entities cleans references and undo restores them',()=>{
    const store=createWorldStore();
    store.replaceProject(synchronizeOutline(projectFromOutline('# My scene\nLocations:\n  - name: Alpha # authored\n    type: [Star]\n',emptyProject())));
    const body=store.getSnapshot().celestialObjects[0],atlas=store.getSnapshot().atlas;
    atlas.entityOverrides=[{entityId:body.id,names:{visible:false}}];store.updateAtlas(atlas);
    const before=store.getSnapshot(),history=createHistory(store,createSelectionState());
    assert.equal(synchronizeOutline(before).sceneYAML,before.sceneYAML);
    history.execute('delete',()=>store.removeEntities([body.id]));assert.deepEqual(store.getSnapshot().atlas.entityOverrides,[]);
    history.undo();assert.deepEqual(store.getSnapshot(),before);
    const removed=projectFromOutline('# My scene\nLocations: []\n',before);assert.deepEqual(removed.atlas.entityOverrides,[]);
});
test('presentation follows atlas assets and variant independently of world edits and can dispose subscriptions',()=>{
    const store=createWorldStore(),colors=[];
    const presentation=createAtlasPresentation(store,palette=>colors.push(palette.background));
    presentation.setVariant('light');store.updateAtlas(custom());
    assert.equal(presentation.resolve().palette.background,'#faf9f5');
    presentation.setVariant('dark');assert.equal(presentation.resolve().palette.background,'#112233');
    const count=colors.length;store.addCelestialObject('Star','star',{x:0,y:0,z:0});assert.equal(colors.length,count);
    presentation.dispose();store.updateAtlas(defaultAtlas());assert.equal(colors.length,count);
});
