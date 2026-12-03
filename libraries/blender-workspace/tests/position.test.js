import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveFloatingBounds } from '../position.js';
import { floatTab } from '../floating.js';
import { singleArea } from '../layout.js';
import { addTab, tabLayout } from '../tabs.js';

test('floating positions resolve coordinates, center, edges and corners in CSS pixels', () => {
    const viewport = {width:1000,height:800}, size = {width:200,height:160};
    for (const [position,x,y] of [
        ['center',.4,.4], ['left',0,.4], ['right',.8,.4], ['top',.4,0], ['bottom',.4,.8],
        ['top-left',0,0], ['top-right',.8,0], ['bottom-left',0,.8], ['bottom-right',.8,.8],
        [{x:80,y:120},.08,.15], [{anchor:'bottom-right',offsetX:30,offsetY:40},.77,.75],
        [{anchor:'center',offsetX:20,offsetY:-40},.42,.35],
    ]) {
        assert.deepEqual(resolveFloatingBounds(viewport,{size,position}),{x,y,width:.2,height:.2});
    }
});

test('floating placements preserve legacy bounds, clamp to the workspace and reject invalid input', () => {
    const viewport={width:1000,height:800};
    assert.deepEqual(resolveFloatingBounds(viewport,{bounds:{x:80,y:40,width:400,height:200}}),{x:.08,y:.05,width:.4,height:.25});
    assert.deepEqual(resolveFloatingBounds(viewport,{position:'bottom-right',size:{width:2000,height:2000}}),{x:0,y:0,width:1,height:1});
    assert.throws(()=>resolveFloatingBounds(viewport,{position:'unknown'}));
    assert.throws(()=>resolveFloatingBounds(viewport,{position:{x:NaN,y:20}}));
    assert.throws(()=>resolveFloatingBounds(viewport,{size:{width:-1,height:40}}));
    assert.throws(()=>resolveFloatingBounds(viewport,{size:{width:Infinity,height:40}}));
});

test('floating one tab preserves its descriptor, state and identity without moving its siblings', () => {
    let layout=tabLayout(singleArea('text'));
    const id=layout.areas[0].id;
    layout=addTab(layout,id,'timeline',{timeline:{frame:18}},'Timing');
    const tab=layout.areas[0].tabs[1]; tab.content={documentId:'scene'};
    const next=floatTab(layout,id,tab.id,{x:.1,y:.1,width:.4,height:.4});
    assert.equal(layout.areas[0].tabs.length,2);
    assert.equal(next.areas[0].tabs.length,1);
    assert.deepEqual(next.floating[0].tabs[0],tab);
});
