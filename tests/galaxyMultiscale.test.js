import test from 'node:test';
import assert from 'node:assert/strict';
import {createMultiscaleStudy,diagnosticViews} from '../test/galaxy-atlas/multiscale.js';
import {readStudy} from '../test/galaxy-atlas/studyData.js';
import {sampleField,fieldBounds} from '../test/galaxy-atlas/field.js';
import {localBounds} from '../test/galaxy-atlas/cachePolicy.js';

test('multiscale fixture is deterministic, loadable, and contains independently identifiable structures',()=>{
    const a=createMultiscaleStudy(),b=createMultiscaleStudy();assert.deepEqual(a,b);assert.deepEqual(readStudy(a).field,a.field);
    assert.equal(a.appearance.semantic,false);assert.equal(a.field.detail.strength,0);
    for(const id of ['diagnostic-concentration','diagnostic-filament','diagnostic-cavity','diagnostic-knot']){
        const component=a.field.components.find(c=>c.id===id),without={...a.field,components:a.field.components.filter(c=>c.id!==id)};
        const p=component.center,value=sampleField(a.field,p),base=sampleField(without,p);
        assert.ok(id==='diagnostic-cavity'?value<base-0.1:value>base+0.1,id+' has a measurable canonical contribution');
    }
    const overview=fieldBounds(a.field);const overviewCell=Math.max(...overview.max.map((v,i)=>(v-overview.min[i])/[128,48,128][i]))*50000;
    const fine=diagnosticViews.at(-1),local=localBounds(fine.target.map(n=>n/50),fine.span);
    const localCell=(local.max[0]-local.min[0])*50000/96;
    assert.ok(overviewCell>400&&localCell<3,'fixed targets demonstrate a measurable sampling resolution change');
});
