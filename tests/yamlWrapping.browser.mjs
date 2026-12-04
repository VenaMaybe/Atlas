// Wrapping is window presentation, independent of the shared YAML document target.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchChrome,wait} from '../test/atlas-baseline/chrome.mjs';

const browser=await launchChrome(fileURLToPath(new URL('../',import.meta.url)));
try {
    const {evaluate,call}=browser;
    async function until(expression){for(let i=0;i<150;i++){if(await evaluate(expression))return;await wait(100);}throw Error('Timeout: '+expression);}
    const helpers=`window.yamlRoot=id=>document.querySelector('[data-area="'+id+'"]');
        window.wrapState=id=>{const root=yamlRoot(id);return {wrap:ace.edit(root.querySelector('[data-yaml-element="yaml-input"]')).session.getUseWrapMode(),pressed:root.querySelector('[data-yaml-action="wrap"]').getAttribute('aria-pressed')};};
        window.toggleWrap=id=>yamlRoot(id).querySelector('[data-yaml-action="wrap"]').click();
        window.chooseTarget=(id,key)=>{const select=yamlRoot(id).querySelector('[aria-label="YAML document target"]');select.value=key;select.dispatchEvent(new Event('change'));};`;
    await call('Page.navigate',{url:browser.origin+'/'});
    await until(`document.querySelectorAll('.map-view canvas').length===4`);
    await evaluate(`(async()=>{window.app=await import('/scripts/map.js');window.styleKey=app.atlasDocuments.create('style');window.materialKey=app.atlasDocuments.create('material');
        app.workspace.load({version:1,maximized:null,areas:[{id:'left',editor:'yaml',states:{},x:0,y:0,width:.5,height:1},{id:'right',editor:'yaml',states:{},x:.5,y:0,width:.5,height:1}]});
        ${helpers}window.projectBeforeWrapping=JSON.stringify(app.worldStore.getSnapshot());return true;})()`);
    await until(`document.querySelectorAll('[data-yaml-action="wrap"]').length===2`);
    assert.deepEqual(await evaluate(`wrapState('left')`),{wrap:true,pressed:'true'});
    await evaluate(`toggleWrap('left');true`);
    for(const target of ['styleKey','materialKey',"'scene'",'styleKey']){
        await evaluate(`chooseTarget('left',${target});true`);
        assert.deepEqual(await evaluate(`wrapState('left')`),{wrap:false,pressed:'false'});
        assert.deepEqual(await evaluate(`wrapState('right')`),{wrap:true,pressed:'true'});
    }
    await evaluate(`chooseTarget('right',styleKey);true`);
    assert.deepEqual(await evaluate(`wrapState('right')`),{wrap:true,pressed:'true'},'same shared document has independent window preferences');
    await evaluate(`toggleWrap('left');chooseTarget('left','scene');true`);
    assert.deepEqual(await evaluate(`wrapState('left')`),{wrap:true,pressed:'true'});
    await evaluate(`toggleWrap('left');true`);
    assert.equal(await evaluate(`JSON.stringify(app.worldStore.getSnapshot())===projectBeforeWrapping`),true,'wrap toggles do not edit project data');
    console.log('PASS wrapping survives Scene/style/material switching and remains independent across YAML windows');

    await evaluate(`app.workspace.load(app.workspace.getLayout());true`);
    assert.deepEqual(await evaluate(`wrapState('left')`),{wrap:false,pressed:'false'});
    assert.deepEqual(await evaluate(`wrapState('right')`),{wrap:true,pressed:'true'});
    await until(`JSON.parse(localStorage.getItem('starmap.map-workspace.v2')??'null')?.areas.find(a=>a.id==='left')?.states.yaml?.wrap===false`);
    await call('Page.reload');
    await until(`document.querySelectorAll('[data-yaml-action="wrap"]').length===2`);
    await evaluate(helpers+'true');
    assert.deepEqual(await evaluate(`wrapState('left')`),{wrap:false,pressed:'false'});
    assert.deepEqual(await evaluate(`wrapState('right')`),{wrap:true,pressed:'true'});
    assert.deepEqual(browser.errors,[]);
    console.log('PASS window wrap preferences survive workspace remount/reload without browser errors');
} finally {await browser.close();}
