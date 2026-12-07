import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchChrome,wait} from '../test/atlas-baseline/chrome.mjs';

const browser=await launchChrome(fileURLToPath(new URL('../',import.meta.url)));
const {evaluate,call}=browser;
async function until(expression){for(let i=0;i<150;i++){if(await evaluate(expression))return;await wait(100);}throw Error('Timeout: '+expression);}
try {
    await call('Page.navigate',{url:browser.origin+'/'});
    await until(`!!document.querySelector('.area-tab')`);
    await evaluate(`(async()=>{
        window.app=await import('/scripts/map.js');
        app.workspace.load({version:1,maximized:null,areas:[
            {id:'tree',editor:'outliner',states:{},x:0,y:0,width:.3,height:1},
            {id:'second',editor:'outliner',states:{},x:.3,y:0,width:.3,height:1},
            {id:'inspector',editor:'galaxy',states:{},x:.6,y:0,width:.4,height:1}
        ]});
        const store=app.worldStore;
        window.group=store.addCelestialGroup('Outer group',{x:0,y:0,z:0});
        window.galaxy=store.addCelestialGroup('Nested galaxy',{x:0,y:0,z:0},'galaxy',group.id,'galaxy');
        window.star=store.addCelestialObject('Nested star','star',{x:1,y:0,z:0},'galaxy',galaxy.id);
        window.other=store.addCelestialGroup('Other galaxy',{x:10,y:0,z:0},'galaxy',null,'galaxy');
        window.fieldGroup=app.galaxyAuthoring.add('group',galaxy.id);
        window.curve=app.galaxyAuthoring.add('curve',fieldGroup);
        window.row=(id,area='tree')=>[...document.querySelectorAll('[data-area="'+area+'"] [data-scene-target]')].find(r=>r.dataset.sceneTarget===id);
        window.beforeBrowsing=JSON.stringify(store.getSnapshot());return true;
    })()`);
    assert.deepEqual(await evaluate(`[row(group.id),row(galaxy.id),row(star.id),row(fieldGroup),row(curve),row(other.id)].map(r=>r.getAttribute('aria-level'))`),['1','2','3','3','4','1']);
    assert.equal(await evaluate(`document.querySelectorAll('.galaxy-editor [role="tree"]').length`),0,'hierarchy moved out of inspector');
    await evaluate(`row(curve).click()`);
    await until(`!!document.querySelector('.galaxy-editor [aria-label="Closed curve"]')`);
    assert.equal(await evaluate(`row(curve,'second').getAttribute('aria-selected')`),'true','selection shared across windows');
    await evaluate(`app.selectionState.setIds([star.id])`);
    assert.equal(await evaluate(`row(star.id).getAttribute('aria-selected')`),'true','external selection reflected');
    assert.equal(await evaluate(`JSON.stringify(app.worldStore.getSnapshot())===beforeBrowsing`),true,'browsing does not change scene data');

    await evaluate(`row(curve).click();row(curve).focus();window.originalRow=row(curve);`);
    await evaluate(`const input=document.querySelector('.properties-editor [aria-label="Name"]');input.value='Renamed curve';input.dispatchEvent(new Event('input'));`);
    assert.equal(await evaluate(`row(curve).textContent`),'Renamed curve');
    assert.equal(await evaluate(`document.activeElement===row(curve)`),true,'focus retained after hierarchy rebuild');
    await evaluate(`app.commands.undo()`);
    assert.equal(await evaluate(`row(curve).textContent`),'curve');
    await evaluate(`row(curve).focus();row(curve).dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true,cancelable:true}))`);
    assert.equal(await evaluate(`document.activeElement===document.querySelector('[data-area="tree"] [role="treeitem"]')`),true);
    await evaluate(`app.selectionState.setIds([curve]);app.commands.deleteSelected()`);
    assert.equal(await evaluate(`!!row(curve)`),false);
    await evaluate(`app.commands.undo()`);
    assert.equal(await evaluate(`!!row(curve)`),true);
    assert.equal(await evaluate(`row(curve,'second').getAttribute('aria-selected')`),'true');
    await evaluate(`app.workspace.load(app.workspace.getLayout())`);
    assert.equal(await evaluate(`row(curve).getAttribute('aria-level')`),'4','workspace remount preserves hierarchy');
    assert.deepEqual(browser.errors,[]);
    console.log('PASS scene and recipe nesting, shared selection/inspector, rename/delete/undo, keyboard navigation, focus and remount');
} finally {await browser.close();}
