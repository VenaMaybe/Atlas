import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultStructure, densityAt } from '../test/galaxy-atlas/density.js';
import { fieldFromStructure, sampleField, sampleComponent, transformPoint, fieldBounds, applyEdits, frequencyWeight, multiscaleDetail, readField, maxEdits } from '../test/galaxy-atlas/field.js';
import { indexBrushes } from '../test/galaxy-atlas/fieldResources.js';
import { createStudy } from '../test/galaxy-atlas/study.js';

test('template interiors retain their original density away from cropped edges and numerical tails', () => {
    for (const shape of ['spiral','ring','elliptical']) {
        const s = { ...defaultStructure, shape }, field = fieldFromStructure(s);
        for (let i = 0; i < 150; i++) {
            const radius=.25+.05*Math.sin(i*7),angle=i*19,p=[Math.cos(angle)*radius,Math.cos(i*3)*.015,Math.sin(angle)*radius];
            assert.ok(Math.abs(densityAt(...p, s) - sampleField(field, p)) < 1e-12);
        }
    }
});
test('transforms invert, bounds contain components, contributions compose independently', () => {
    const field = fieldFromStructure(defaultStructure), c = field.components[0];
    c.center = [1.3,0.4,-0.1]; c.rotation = [0.3,0.7,-0.4]; c.scale = [0.6,1.4,2];
    const p = [0.2,-0.1,0.3], world = transformPoint(p,c), recovered = transformPoint(world,c,true);
    assert.ok(p.every((n,i) => Math.abs(n-recovered[i]) < 1e-12));
    const bounds = fieldBounds(field);
    assert.ok(c.center.every((n,i) => bounds.min[i] < n && bounds.max[i] > n));
    assert.ok(sampleComponent(c.center,c) > 0);
    c.center = [0,0,0]; c.rotation = [0,0,0]; c.scale = [1,1,1]; c.density = 0.4;
    field.components = [c, { ...structuredClone(c), id:'Second', density:0.3 }];
    assert.equal(sampleField(field,[0,0,0]),0.7);
    field.components[1].density=-0.2; assert.equal(sampleField(field,[0,0,0]),0.2);
    field.components[1].enabled=false; assert.equal(sampleField(field,[0,0,0]),0.4);
});
test('detail is deterministic, continuous across scale changes and suppressed when unresolved', () => {
    const field = fieldFromStructure(defaultStructure); field.detail.strength=0.8;
    const p=[0.31,0.015,-0.22];
    assert.equal(multiscaleDetail(p,field),multiscaleDetail(p,field));
    assert.notEqual(multiscaleDetail(p,field,0),multiscaleDetail(p,field,0.01));
    assert.equal(multiscaleDetail(p,field,1),0);
    const weights=Array.from({length:101},(_,i)=>frequencyWeight(i/1000,32));
    assert.ok(weights.every((w,i)=>i===0||w<=weights[i-1]));
    assert.ok(Math.abs(multiscaleDetail(p,field,0.005)-multiscaleDetail(p,field,0.0050001))<0.0001);
});
test('compact kernels retain ordered carving semantics and index every intersecting edit', () => {
    const b={x:0,y:0,z:0,radius:0.1,amount:0.5};
    assert.equal(applyEdits(0.9,[0,0,0],[b,{...b,amount:-0.5}]),0.5);
    assert.equal(applyEdits(0.9,[0,0,0],[{...b,amount:-0.5},b]),0.9);
    assert.equal(applyEdits(0.4,[0.11,0,0],[b]),0.4);
    const field=fieldFromStructure(defaultStructure); field.edits=[b,{...b,amount:-0.2}];
    const bounds=fieldBounds(field), index=indexBrushes(field,bounds);
    try {
        const cell=[16,8,16].map((n,i)=>Math.floor((0-bounds.min[i])/(bounds.max[i]-bounds.min[i])*n));
        const flat=cell[0]+16*(cell[1]+8*cell[2]), entries=index.cellTexture.image.data;
        const offset=entries[flat*4], count=entries[flat*4+1];
        assert.equal(count,2); assert.equal(index.indexTexture.image.data[offset*4],0); assert.equal(index.indexTexture.image.data[(offset+1)*4],1);
    } finally {index.dispose();}
});
test('v1 migrates, v2 preserves custom components, invalid imports are atomic', () => {
    const study=createStudy();
    try {
        const old={version:1,kind:'galaxy-material-study',structure:defaultStructure,appearance:study.appearance,brushes:[{x:0,y:0,z:0,radius:0.1,amount:0.2}]};
        study.load(old); assert.equal(study.appearance.backend,'sampled'); assert.equal(study.field.detail.strength,0); assert.equal(study.field.edits.length,1);
        study.component('Bulge',{center:[0.3,0,0],density:0.4});
        const saved=study.snapshot(); study.load(JSON.parse(JSON.stringify(saved))); assert.deepEqual(study.snapshot(),saved);
        const invalid=structuredClone(saved); invalid.field.components[0].scale=[0,1,1];
        assert.throws(()=>study.load(invalid)); assert.deepEqual(study.snapshot(),saved);
        study.style({backend:'procedural'}); assert.equal(study.field.edits.length,1);
        const extra=study.snapshot();extra.field.components.push({...structuredClone(extra.field.components[0]),id:'Custom',name:'Custom'});study.load(extra);
        study.shape({seed:83});assert.ok(study.field.components.some(c=>c.id==='Custom'));assert.deepEqual(study.field.components[0].center,[0.3,0,0]);
    } finally {study.dispose();}
});
test('brush capacity is explicit and never silently drops existing edits', () => {
    const messages=[], study=createStudy(message=>messages.push(message));
    try {
        const saved=study.snapshot(); saved.field.edits=Array.from({length:maxEdits},()=>({x:0,y:0,z:0,radius:0.1,amount:0.1})); study.load(saved);
        assert.equal(study.paint({x:0,y:0,z:0,radius:0.1,amount:0.2}),false);
        assert.equal(study.field.edits.length,maxEdits); assert.match(messages[0],/limit reached/);
        assert.throws(()=>readField({...study.field,edits:[...study.field.edits,study.field.edits[0]]}));
    } finally {study.dispose();}
});


test('spiral recipe validation rejects arm counts below one and accepts a one-arm spiral',()=>{
 const field=fieldFromStructure(defaultStructure),arms=field.components.find(c=>c.kind==='spiral');
 arms.parameters[0]=.5;assert.throws(()=>readField(field),/at least 1/);
 arms.parameters[0]=1;assert.doesNotThrow(()=>readField(field));
});
