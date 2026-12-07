import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchChrome,wait} from '../test/atlas-baseline/chrome.mjs';
const browser=await launchChrome(fileURLToPath(new URL('../',import.meta.url)));
const {evaluate,call}=browser;
async function until(expr){for(let i=0;i<150;i++){if(await evaluate(expr))return;await wait(100);}throw Error('Timeout: '+expr);}
try{
    await call('Page.navigate',{url:browser.origin+'/'});await until(`!!document.querySelector('.area-tab')`);
    await evaluate(`(async()=>{
        window.app=await import('/scripts/map.js');
        app.workspace.load({version:1,maximized:null,areas:[
            {id:'follow',editor:'properties',states:{},x:0,y:0,width:.4,height:1},
            {id:'pin',editor:'properties',states:{},x:.4,y:0,width:.4,height:1},
            {id:'tree',editor:'outliner',states:{},x:.8,y:0,width:.2,height:1}
        ]});
        const store=app.worldStore;window.g=store.addCelestialGroup('Editable galaxy',{x:0,y:0,z:0},'galaxy',null,'galaxy');
        window.a=store.addCelestialObject('Star A','star',{x:1,y:2,z:3},'galaxy',g.id);window.b=store.addCelestialObject('Star B','star',{x:4,y:5,z:6});
        window.p=id=>document.querySelector('[data-area="'+id+'"] .properties-editor');
        window.field=(name,id='follow')=>p(id).querySelector('[aria-label="'+name+'"]');
        window.pick=(target,id='follow')=>{const s=field('Properties target',id);s.value=target;s.dispatchEvent(new Event('change'));};
        window.edit=(name,value,id='follow',event='input')=>{const e=field(name,id);e.value=String(value);e.dispatchEvent(new Event(event));};
        app.selectionState.setIds([a.id]);return true;
    })()`);
    assert.equal(await evaluate(`field('Name').value`),'Star A');
    for(const [theme,background,color]of [['light','rgb(250, 249, 245)','rgb(52, 75, 78)'],['dark','rgb(30, 30, 30)','rgb(204, 204, 204)']]){
        const actual=await evaluate(`(()=>{document.documentElement.dataset.mapTheme='${theme}';const css=getComputedStyle(field('Name'));return {background:css.backgroundColor,color:css.color};})()`);
        assert.deepEqual(actual,{background,color},'inspector inputs follow the UI palette');
    }
    await evaluate(`field('Pin Properties target','pin').click();app.selectionState.setIds([b.id]);`);
    assert.equal(await evaluate(`field('Name').value`),'Star B');assert.equal(await evaluate(`field('Name','pin').value`),'Star A');
    await evaluate(`edit('Name','Pinned star','pin');edit('Mass (kg)',42,'pin');`);
    assert.equal(await evaluate(`app.worldStore.getEntity(a.id).name`),'Pinned star');assert.equal(await evaluate(`app.worldStore.getEntity(a.id).properties.massKg`),42);
    assert.deepEqual(await evaluate(`app.selectionState.getIds()`),[await evaluate('b.id')],'pinned edits do not redirect scene selection');
    await evaluate(`app.commands.undo()`);assert.equal(await evaluate(`field('Mass (kg)','pin').value`),'');
    await evaluate(`field('Mass (kg)','pin').focus();field('Mass (kg)','pin').select();`);
    for(const char of ['0','.','2','5'])await call('Input.insertText',{text:char});
    assert.equal(await evaluate(`app.worldStore.getEntity(a.id).properties.massKg`),.25,'native decimal typing retains the active field');
    await evaluate(`app.commands.undo()`);assert.equal(await evaluate(`field('Mass (kg)','pin').value`),'','undo synchronizes a focused numeric field');

    await evaluate(`field('Pin Properties target','pin').click();app.selectionState.setIds([g.id]);`);
    assert.equal(await evaluate(`field('Field unit (ly)').value`),'50000');
    const before=await evaluate(`(async()=>{window.resolver=(await import('/scripts/celestialScene.js')).createCoordinateResolver;return resolver(app.worldStore.getSnapshot()).positionOf(a.id).x;})()`);
    await evaluate(`edit('Position X',10,'follow','change')`);
    assert.equal(await evaluate(`resolver(app.worldStore.getSnapshot()).positionOf(a.id).x`),before+10,'position controls move descendants consistently');
    await evaluate(`app.commands.undo();window.curve=app.galaxyAuthoring.add('curve',g.id);`);
    await until(`!!field('Closed curve')`);
    await evaluate(`edit('Name','Inspected curve');`);
    assert.equal(await evaluate(`app.galaxyAuthoring.target(curve).value.name`),'Inspected curve');
    await evaluate(`app.selectionState.setIds([a.id]);p('follow').querySelector('[data-properties-section="appearance"]').open=true;field('Pin Properties target','follow').click();`);
    await evaluate(`{const s=field('Symbol customization');s.value='custom';s.dispatchEvent(new Event('change'));edit('Symbol Screen diameter (px)',25);}`);
    assert.equal(await evaluate(`app.atlasDocuments.get('entity:'+a.id).getState().value.symbol.sizePixels`),25);
    await evaluate(`{const s=field('Symbol customization');s.value='inherit';s.dispatchEvent(new Event('change'));}`);
    assert.equal(await evaluate(`app.atlasDocuments.get('entity:'+a.id).getState().value.symbol??null`),null);
    await evaluate(`p('follow').querySelector('[data-properties-section="shared"]').open=true;[...p('follow').querySelectorAll('button')].find(b=>b.textContent==='Edit shared atlas style').click();`);
    assert.match(await evaluate(`p('follow').querySelector('.properties-scope').textContent`),/Shared atlas style/);
    await evaluate(`window.styleKey=app.atlasDocuments.create('style');pick(styleKey);edit('Asset name','Inspector style');`);
    assert.equal(await evaluate(`app.atlasDocuments.get(styleKey).getState().value.name`),'Inspector style');
    await evaluate(`window.materialKey=app.atlasDocuments.create('material');pick(materialKey);edit('Wash opacity',.4);`);
    assert.equal(await evaluate(`app.atlasDocuments.get(materialKey).getState().value.washOpacity`),.4);
    assert.equal(await evaluate(`app.worldStore.getEntity(a.id).name`),'Pinned star','asset edits do not change scene identity');
    await evaluate(`app.selectionState.setIds([b.id]);`);
    assert.equal(await evaluate(`field('Properties target').value`),await evaluate('materialKey'),'shared asset target stays pinned');
    await evaluate(`app.workspace.load(app.workspace.getLayout())`);
    assert.equal(await evaluate(`field('Properties target').value`),await evaluate('materialKey'));
    assert.equal(await evaluate(`field('Follow selection').checked`),false);

    // Deleted pinned targets remain explicit; they never silently switch to another object.
    await evaluate(`pick('entity:'+a.id);app.selectionState.setIds([a.id]);app.commands.deleteSelected();`);
    assert.match(await evaluate(`p('follow').querySelector('.properties-scope').textContent`),/deleted/);
    await evaluate(`app.commands.undo()`);assert.equal(await evaluate(`field('Name').value`),'Pinned star');
    await evaluate(`document.querySelector('[data-area="follow"] .area-editor-tab .workspace-dropdown-trigger').click()`);
    const names=await evaluate(`[...document.querySelectorAll('.workspace-dropdown-option')].map(e=>e.textContent.trim())`);
    assert.equal(names.filter(n=>n==='Properties').length,1);
    for(const old of ['Galaxy editor','Object presentation','Atlas Style','Galaxy appearance'])assert.equal(names.includes(old),false);
    await until(`JSON.parse(localStorage.getItem('starmap.map-workspace.v2')??'null')?.areas.find(a=>a.id==='follow')?.states.properties?.followSelection===false`);
    await call('Page.reload');
    await until(`!!document.querySelector('[data-area="follow"] .properties-editor [aria-label="Name"]')`);
    assert.equal(await evaluate(`document.querySelector('[data-area="follow"] [aria-label="Name"]').value`),'Pinned star');
    assert.equal(await evaluate(`document.querySelector('[data-area="follow"] [aria-label="Follow selection"]').checked`),false,'pin persists across a real page reload');
    assert.deepEqual(browser.errors,[]);
    console.log('PASS Properties follow/pin, isolated targets, physical data, group movement, density inspection, inheritance, shared assets, undo/deletion, remount/reload and consolidated menu');
}finally{await browser.close();}
