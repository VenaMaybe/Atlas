import test from 'node:test';
import assert from 'node:assert/strict';
import {migratePropertiesLayout,migratePropertiesRequest} from '../scripts/propertiesState.js';

test('Properties migration retains active/inactive/floating tabs, targets, variants and unrelated editors',()=>{
    const value={version:1,maximized:'main',areas:[{id:'main',editor:'galaxy',states:{galaxy:{ownerId:'g'}},x:0,y:0,width:1,height:1,activeTab:'galaxy-tab',tabs:[
        {id:'galaxy-tab',editor:'galaxy',states:{galaxy:{ownerId:'g'}},title:'Galaxy editor'},
        {id:'style-tab',editor:'atlasStyle',states:{atlasStyle:{target:'style:custom',variant:'light'}}},
        {id:'map-tab',editor:'map',states:{map:{zoom:2}}}
    ]}],floating:[{id:'float',editor:'material',states:{material:{target:'material:ink'}},x:.1,y:.1,width:.3,height:.3,pinned:true}]};
    const previous=structuredClone(value),next=migratePropertiesLayout(value);
    assert.deepEqual(value,previous,'migration does not mutate caller');
    assert.equal(next.areas[0].editor,'properties');
    assert.equal(next.areas[0].activeTab,'galaxy-tab');
    assert.equal(next.areas[0].tabs[0].title,'Properties');
    assert.equal(next.areas[0].tabs[0].states.properties.target,'entity:g');
    assert.deepEqual(next.areas[0].tabs[1].states.properties,{target:'style:custom',variant:'light',scope:'style',followSelection:false});
    assert.deepEqual(next.areas[0].tabs[2],previous.areas[0].tabs[2]);
    assert.equal(next.floating[0].states.properties.target,'material:ink');
    assert.equal(next.floating[0].states.properties.followSelection,false);
    assert.equal(next.floating[0].pinned,true);
    assert.equal(next.maximized,'main');
    assert.deepEqual(migratePropertiesLayout(next),next,'idempotent');
});

test('legacy requests preserve placement/key and object presentation opens local appearance controls',()=>{
    const request={editor:'objectPresentation',placement:'floating',key:'object-style',state:{},size:{width:350,height:500}};
    const next=migratePropertiesRequest(request);
    assert.equal(next.editor,'properties');assert.equal(next.placement,request.placement);assert.equal(next.key,request.key);assert.deepEqual(next.size,request.size);
    assert.deepEqual(next.state.sections,{appearance:true,object:false});assert.equal(next.state.followSelection,true);
    assert.equal(request.editor,'objectPresentation');
    const yaml={editor:'yaml',state:{target:'entity:a'}};assert.deepEqual(migratePropertiesRequest(yaml),yaml);
});
