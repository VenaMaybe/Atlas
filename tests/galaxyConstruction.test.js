import test from 'node:test';
import assert from 'node:assert/strict';
import {makeComponent,curvePoint,createConstruction,templateComponents,spiralCurves} from '../test/galaxy-atlas/construction.js';
import {curveSegments,sampleCurve,curveBounds} from '../test/galaxy-atlas/curve.js';
import {sampleField,readField,fieldBounds,transformPoint} from '../test/galaxy-atlas/field.js';
import {createStudy} from '../test/galaxy-atlas/study.js';
import {createBudget} from '../test/galaxy-atlas/performance.js';
const close=(a,b,e=1e-9)=>assert.ok(Math.abs(a-b)<e,`${a} vs ${b}`);
function straight(){return {closed:false,points:[curvePoint([-0.5,0,0]),curvePoint([0.5,0,0])]};}
test('curve field has Gaussian elliptical falloff, rounded endpoints and no density inflation at segment joints',()=>{
    const curve=straight();close(sampleCurve(curve,[0,0,0]),1);close(sampleCurve(curve,[0,0.025,0]),Math.exp(-0.5));close(sampleCurve(curve,[0,0,0.065]),Math.exp(-0.5));
    close(sampleCurve(curve,[0.565,0,0]),Math.exp(-0.5));close(sampleCurve(curve,[0.5,0,0]),1);
    assert.ok(curveSegments(curve).length>1);assert.ok(sampleCurve(curve,[0,0,0])<=1);
    assert.equal(sampleCurve(curve,[0,1,0]),0);
});
test('variable profiles and transported frames remain finite through vertical segments, duplicate points and closed loops',()=>{
    const curve={closed:false,points:[{...curvePoint([0,-0.4,0]),width:0.02,strength:0.2},{...curvePoint([0,0,0]),width:0.08,thickness:0.04,strength:0.7},{...curvePoint([0,0,0]),width:0.08},{...curvePoint([0.4,0.2,0.1]),width:0.03}]};
    for(const s of curveSegments(curve))for(const axis of [...s.across,...s.up])assert.ok(Number.isFinite(axis));
    for(let i=0;i<100;i++)assert.ok(Number.isFinite(sampleCurve(curve,[Math.sin(i)*0.2,Math.cos(i)*0.3,0])));
    assert.equal(sampleCurve({closed:false,points:[curvePoint([0,0,0]),curvePoint([0,0,0])]},[0,0,0]),0);
    const ring={closed:true,points:[[0.4,0,0],[0,0,0.4],[-0.4,0,0],[0,0,-0.4]].map(curvePoint)};
    close(sampleCurve(ring,[0.4,0,0]),1);assert.ok(curveSegments(ring).length===24);
    const b=curveBounds(ring);assert.ok(b.min[0]<-0.4&&b.max[0]>0.4);
});
test('curve transforms, subtractive composition, brush ordering and support beyond the legacy radial envelope',()=>{
    const study=createStudy();study.installTemplate([],true);const c=makeComponent('curve');c.density=0.3;c.curve={closed:false,points:[curvePoint([1.2,0,0]),curvePoint([1.8,0,0])]};study.addComponent(c);
    close(study.sampleDensity([1.5,0,0]),0.3);const b=fieldBounds(study.field);assert.ok(b.max[0]>1.8);
    study.component(c.id,{center:[0.2,0.1,0],rotation:[0.2,0.4,0.1],scale:[1.2,0.7,0.8]});const moved=study.field.components[0],p=transformPoint([1.5,0,0],moved);close(study.sampleDensity(p),0.3);
    const second={...structuredClone(moved),id:'second',density:-0.1};study.addComponent(second);close(study.sampleDensity(p),0.2);
    study.beginStroke();study.paint({x:p[0],y:p[1],z:p[2],radius:0.1,amount:0.9});study.paint({x:p[0],y:p[1],z:p[2],radius:0.1,amount:-0.4});study.endStroke();close(study.sampleDensity(p),0.6);study.undo();close(study.sampleDensity(p),0.2);
});
test('one completed drag is one undo step; cancel, component management and branching preserve identities and profiles',()=>{
    const study=createStudy(),editor=createConstruction(study);study.installTemplate([],true);const c=editor.add('curve');editor.select(c.id,1);
    const original=structuredClone(study.field);study.beginEdit('Move point');for(let i=0;i<80;i++)editor.pointProperty({position:[i/100,0.1,0.2]});study.commitEdit();study.undo();assert.deepEqual(study.field,original);study.redo();close(editor.component.curve.points[1].position[0],0.79);
    const before=structuredClone(study.field);study.beginEdit('Cancelled');editor.pointProperty({width:0.15});study.cancelEdit();assert.deepEqual(study.field,before);
    const id=study.duplicateComponent(c.id);assert.notEqual(id,c.id);assert.deepEqual(study.field.components[1].curve,study.field.components[0].curve);study.deleteComponent(id);assert.equal(study.field.components.length,1);study.undo();assert.equal(study.field.components.length,2);
    editor.select(c.id,1);editor.branch();assert.equal(study.field.components.length,3);assert.deepEqual(editor.component.curve.points[0],study.field.components[0].curve.points[1]);
    editor.draw();editor.addPoint([0,0,0]);editor.cancel();assert.equal(study.field.components.length,3);editor.dispose();
});
test('templates append without deleting authored curves or brushes; explicit clear can be undone; conversion is explicit',()=>{
    const study=createStudy();study.beginStroke();study.paint({x:0.1,y:0,z:0.2,radius:0.05,amount:0.3});study.endStroke();const custom=makeComponent('curve');study.addComponent(custom);const edits=structuredClone(study.field.edits);
    study.installTemplate(templateComponents('barred',study.structure));assert.ok(study.field.components.some(c=>c.id===custom.id));assert.deepEqual(study.field.edits,edits);
    const spiral=study.field.components.find(c=>c.kind==='spiral'),converted=spiralCurves(spiral);study.convertComponent(spiral.id,converted);assert.ok(!study.field.components.some(c=>c.id===spiral.id));study.undo();assert.ok(study.field.components.some(c=>c.id===spiral.id));
    study.installTemplate([],true);assert.equal(study.field.components.length,0);assert.deepEqual(study.field.edits,edits);study.undo();assert.ok(study.field.components.length>0);
});
test('study v3 round trips curves, legacy saves load, invalid profiles and capacity overflow are atomic',()=>{
    const study=createStudy();study.addComponent(makeComponent('curve'));const save=study.snapshot();assert.equal(save.version,3);assert.ok(!('selection'in save));const copy=createStudy();copy.load(save);assert.deepEqual(copy.field,study.field);
    const legacy={...structuredClone(save),version:2};legacy.field.components=legacy.field.components.filter(c=>c.kind!=='curve');copy.load(legacy);assert.equal(copy.field.components.length,3);
    const bad=structuredClone(save);bad.field.components.at(-1).curve.points[0].width=0;const before=copy.snapshot();assert.throws(()=>copy.load(bad),/profile/);assert.deepEqual(copy.snapshot(),before);
    const crowded=structuredClone(save);crowded.field.components=Array.from({length:8},(_,i)=>{const c=makeComponent('curve','curve'+i);c.curve={closed:true,points:Array.from({length:24},(_,j)=>curvePoint([Math.cos(j)*0.5,Math.sin(j)*0.1,Math.sin(j)*0.5]))};return c;});assert.throws(()=>readField(crowded.field),/1024/);
    assert.equal(sampleField({...save.field,components:[]},[0,0,0]),0);
});
test('adaptive budget backs off quickly, recovers slowly and stays within explicit preview limits',()=>{
    const budget=createBudget();assert.equal(budget.draft(true,false).pixels,96000);budget.observe(40);budget.observe(40);assert.equal(budget.tier,1);const draft=budget.draft(true,true);assert.equal(draft.pixels,28800);assert.ok(draft.samples<24&&draft.octaves<2);
    for(let i=0;i<12;i++)budget.observe(40);assert.equal(budget.tier,3);assert.equal(budget.draft(true,false).pixels,48000);assert.equal(budget.draft(true,true).pixels,28800);assert.ok(budget.draft(false,false).pixels<140000);
    for(let i=0;i<5;i++)budget.observe(1);assert.ok(budget.tier>=1);for(let i=0;i<160;i++)budget.observe(1);assert.equal(budget.tier,0);
});
test('open curves can be extended, end insertion follows the last direction, and cancelled extension preserves the prior curve',()=>{
    const study=createStudy(),editor=createConstruction(study);study.installTemplate([],true);const c=editor.add('curve');study.component(c.id,{curve:{closed:false,points:[curvePoint([0,0,0]),curvePoint([0,0.2,0])]}});editor.select(c.id,1);editor.insert();assert.deepEqual(editor.component.curve.points[2].position,[0,0.4,0]);
    const before=structuredClone(study.field);editor.extend();editor.addPoint([0.1,0.5,0]);editor.cancel();assert.deepEqual(study.field,before);editor.extend();editor.addPoint([0.1,0.5,0]);editor.finishDraw();assert.equal(editor.component.curve.points.length,4);study.undo();assert.deepEqual(study.field,before);editor.dispose();
});
