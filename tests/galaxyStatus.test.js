import test from 'node:test';
import assert from 'node:assert/strict';
import { createGalaxyLayer } from '../scripts/galaxyLayer.js';
import { createWorldStore } from '../scripts/worldStore.js';

test('adding a galaxy and inspecting statistics never initialize GPU resources',()=>{
    const store=createWorldStore();
    const layer=createGalaxyLayer({setBackgroundPass(){},invalidate(){},get renderer(){throw Error('GPU access during a model/statistics update');}},store);
    try{
        store.addCelestialGroup('Deferred galaxy',{x:0,y:0,z:0},'galaxy',null,'galaxy');
        const stats=layer.stats();
        assert.equal(stats.galaxies,1);assert.equal(stats.densityBytes,0);assert.equal(stats.backend,undefined);
        layer.setRenderingReady(false);layer.setRenderingReady(true);
        assert.equal(layer.stats().backend,undefined,'restoring readiness still waits for an actual visible render');
    }finally{layer.dispose();}
});

function setup(t) {
    const previousWindow=globalThis.window,previousDocument=globalThis.document;
    t.mock.timers.enable({apis:['setTimeout']});
    globalThis.window={setTimeout:(fn,ms)=>setTimeout(fn,ms),clearTimeout:id=>clearTimeout(id)};
    globalThis.document={createElement:()=>({hidden:false,textContent:'',dataset:{},setAttribute(){},remove(){this.removed=true;}})};
    let pass;
    const layer=createGalaxyLayer({setBackgroundPass(value){pass=value;},invalidate(){}},createWorldStore());
    const elements=[],view={element:{dataset:{},append(element){elements.push(element);}}};
    t.after(()=>{layer.dispose();globalThis.window=previousWindow;globalThis.document=previousDocument;});
    return {layer,view,elements,tick:ms=>t.mock.timers.tick(ms),pending:()=>pass.draw(view),ready:()=>layer.prepare()};
}

test('short streaming bursts never show the galaxy notice; sustained work appears after 150ms',t=>{
    const {pending,ready,elements,view,tick}=setup(t);
    pending();tick(100);ready();tick(200);
    assert.equal(elements[0].hidden,true);
    assert.equal(view.element.dataset.galaxyState,'ready');
    pending();tick(149);assert.equal(elements[0].hidden,true);
    pending();tick(1);assert.equal(elements[0].hidden,false);
    assert.equal(elements[0].textContent,'Streaming galaxy density...');
});

test('a visible streaming notice survives brief ready gaps and hides after stable completion',t=>{
    const {pending,ready,elements,tick}=setup(t);
    pending();tick(150);ready();tick(100);pending();tick(100);
    assert.equal(elements[0].hidden,false);
    ready();tick(100);ready();tick(50);
    assert.equal(elements[0].hidden,true);
    assert.equal(elements[0].textContent,'');
});

test('removing a view cancels its delayed notice',t=>{
    const {layer,view,pending,elements,tick}=setup(t);
    pending();layer.removeView(view);tick(500);
    assert.equal(elements[0].removed,true);
    assert.equal(elements[0].hidden,true);
    assert.equal(view.element.dataset.galaxyState,undefined);
});
