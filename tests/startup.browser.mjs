import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchChrome,wait} from '../test/atlas-baseline/chrome.mjs';
const browser=await launchChrome(fileURLToPath(new URL('../',import.meta.url)));
try {
    const {call,evaluate}=browser;
    async function until(expression){for(let i=0;i<600;i++){if(await evaluate(expression))return;await wait(100);}throw Error('Timeout: '+expression);}
    await call('Page.addScriptToEvaluateOnNewDocument',{source:`window.startupTasks=[];new PerformanceObserver(list=>startupTasks.push(...list.getEntries().map(e=>({start:e.startTime,ms:e.duration})))).observe({type:'longtask',buffered:true});`});
    await call('Page.navigate',{url:browser.origin+'/'});
    await until(`document.querySelector('#map-workspace')?.dataset.startupPhase==='ready'`);
    await until(`performance.getEntriesByName('map-startup-base-ready').length===1`);
    const timing=await evaluate(`({ui:performance.getEntriesByName('map-startup-ui-ready')[0].startTime,render:performance.getEntriesByName('map-startup-render-start')[0].startTime,base:performance.getEntriesByName('map-startup-base-ready')[0].startTime,paint:performance.getEntriesByName('first-contentful-paint')[0]?.startTime,tasks:startupTasks})`);
    assert.ok(timing.base>timing.ui,'base maps start after editors mount');
    // The ready mark releases rendering for a following animation frame. Paint
    // Timing can report that frame's timestamp rather than the preceding task.
    assert.ok(timing.paint<=timing.render+34&&timing.paint<timing.base,'workspace paints before base maps finish: '+JSON.stringify(timing));
    assert.equal(await evaluate(`document.querySelectorAll('.map-view canvas').length`),4);
    console.log('PASS fully restored workspace paints before rendering; all four base maps precede galaxy startup',JSON.stringify(timing));

    await evaluate(`(async()=>{
        const app=await import('/scripts/map.js');
        const renderer=app.mapRendering.renderer,render=renderer.render;
        window.fieldPrograms=[];
        renderer.render=function(scene,camera){
            const field=scene.children.some(child=>child.material?.fragmentShader?.includes('uniform sampler3D atlas'));
            const before=renderer.info.programs.length,result=render.call(this,scene,camera);
            if(field)fieldPrograms.push({before,after:renderer.info.programs.length});
            return result;
        };
        app.worldStore.addCelestialGroup('Saved startup galaxy',{x:0,y:0,z:0},'galaxy',null,'galaxy');
        if(app.galaxyScene.stats().backend)throw Error('Adding a galaxy initialized its backend synchronously');
        window.galaxyAddStarted=performance.now();return true;
    })()`);
    await until(`import('/scripts/map.js').then(app=>{const s=app.galaxyScene.stats();return s.prepared&&s.atlas.uploads>0&&s.pigment.views.length===4&&s.pigment.views.every(v=>v.ready);})`);
    const firstImages=await evaluate(`import('/scripts/map.js').then(app=>({milliseconds:performance.now()-galaxyAddStarted,images:app.galaxyScene.stats().pigment.views.map(v=>({area:v.area,sum:app.galaxyScene.fieldImageSummary(v.area).sum}))}))`);
    assert.ok(firstImages.images.every(image=>image.sum.some(value=>value>0)),'adding a galaxy with default quality draws a nonempty image in every map');
    assert.equal(await evaluate(`fieldPrograms.length>0&&fieldPrograms.every(p=>p.before===p.after)`),true,'field draws reuse precompiled float-target programs');
    console.log('PASS default-quality galaxy appears in all four maps',JSON.stringify(firstImages));
    await evaluate(`(async()=>{
        const app=await import('/scripts/map.js');
        app.galaxyScene.configure({densityBlocks:32,pixelBudget:12000,steps:16,maxLevel:1});
        app.galaxyScene.configureDebugDisplay({showFps:true,showStreaming:false});
        app.workspace.load({version:1,maximized:null,areas:[{id:'yaml',editor:'yaml',states:{yaml:{wrap:false}},x:0,y:0,width:.5,height:.5},{id:'yaml2',editor:'yaml',states:{yaml:{wrap:true}},x:0,y:.5,width:.5,height:.5},{id:'settings',editor:'renderSettings',states:{renderSettings:{advanced:true,statistics:true}},x:.5,y:0,width:.5,height:1}]});
        localStorage.setItem('starmap.map-workspace.v2',JSON.stringify(app.workspace.getLayout()));app.liveSession.flush();return true;
    })()`);
    await call('Page.reload');
    await until(`document.querySelector('#map-workspace')?.dataset.startupPhase==='ready'&&!!document.querySelector('.ace_editor')`);
    const restored=await evaluate(`(async()=>{const app=await import('/scripts/map.js');const s=app.galaxyScene.stats(),q=app.galaxyScene.settings();return {galaxies:s.galaxies,bytes:s.densityBytes,backend:s.backend??null,wrap:[...document.querySelectorAll('.ace_editor')].map(el=>ace.edit(el).session.getUseWrapMode()),maps:document.querySelectorAll('.map-view').length,advanced:document.querySelector('[data-render-advanced]').open,statistics:document.querySelector('[data-render-statistics]').open,quality:[q.densityBlocks,q.pixelBudget,q.steps,q.maxLevel],display:app.galaxyScene.debugDisplay()};})()`);
    assert.deepEqual(restored,{galaxies:1,bytes:0,backend:null,wrap:[false,true],maps:0,advanced:true,statistics:true,quality:[32,12000,16,1],display:{showFps:true,showStreaming:false}});
    await evaluate(`document.querySelector('.area-tab').click();true`);
    const icons=await evaluate(`(async()=>{await document.fonts.load('13px "Workspace Material Symbols"');return [...document.querySelectorAll('.workspace-dropdown-option [data-icon]')].map(icon=>{const context=document.createElement('canvas').getContext('2d');context.font='13px "Workspace Material Symbols"';return {name:icon.dataset.icon,width:context.measureText(icon.dataset.icon).width,font:getComputedStyle(icon,'::before').fontFamily};});})()`);
    assert.equal(icons.length,12);assert.ok(icons.every(icon=>icon.width<=14&&icon.font.includes('Workspace Material Symbols')));
    console.log('PASS restored YAML windows retain independent wrap, quality/debug preferences and panel expansion; all 12 icon ligatures load; diagnostics do not allocate a density backend');
    await evaluate(`(async()=>{const app=await import('/scripts/map.js');const {singleArea}=await import('/libraries/blender-workspace/layout.js');app.workspace.load(singleArea('map'));app.galaxyScene.configure({densityBlocks:32,pixelBudget:12000,steps:16,maxLevel:1});return true;})()`);
    await until(`document.querySelectorAll('.map-view canvas').length===1`);
    await until(`import('/scripts/map.js').then(app=>app.galaxyScene.stats().backend==='sparse')`);
    assert.equal(await evaluate(`import('/scripts/map.js').then(app=>app.galaxyScene.stats().galaxies)`),1);
    await evaluate(`window.startupHeartbeat=0;window.startupTimer=setInterval(()=>startupHeartbeat++,25);document.querySelector('.area-tab').click();true`);
    await wait(300);
    assert.equal(await evaluate(`!!document.querySelector('.workspace-dropdown-menu')`),true);
    const heartbeat=await evaluate(`({ticks:startupHeartbeat,tasks:startupTasks.slice(-5)})`);
    assert.ok(heartbeat.ticks>=4,'UI tasks keep running during galaxy preparation: '+JSON.stringify(heartbeat));
    await evaluate(`clearInterval(startupTimer);true`);
    console.log('PASS saved galaxy backend starts after map activation; menus and UI tasks remain responsive during preparation');
    await until(`import('/scripts/map.js').then(app=>{const stats=app.galaxyScene.stats();return stats.prepared&&stats.pigment.draws>0;})`);
    await until(`import('/scripts/map.js').then(app=>app.galaxyScene.stats().atlas.uploads>0)`);
    const summary=await evaluate(`import('/scripts/map.js').then(app=>app.galaxyScene.fieldImageSummary(document.querySelector('.map-view').closest('[data-area]').dataset.area))`);
    assert.ok(summary.sum.some(value=>value>0),'the completed image contains sampled density, not just an empty drawing target');
    console.log('PASS galaxy preparation finishes, generated bricks upload and a nonempty galaxy image is drawn');
    await evaluate(`import('/scripts/map.js').then(app=>{window.startupRestoreDraws=app.galaxyScene.stats().pigment.draws;window.startupContextLoss=app.mapRendering.renderer.getContext().getExtension('WEBGL_lose_context');startupContextLoss.loseContext();})`);
    await until(`import('/scripts/map.js').then(app=>app.mapRendering.stats().lost)`);
    await evaluate(`startupContextLoss.restoreContext();true`);
    await until(`import('/scripts/map.js').then(app=>{const s=app.galaxyScene.stats();return app.mapRendering.stats().restorations>0&&s.prepared&&s.atlas.ready>0&&s.pigment.draws>startupRestoreDraws;})`);
    console.log('PASS context restoration reuploads generated atlas blocks and resumes galaxy rendering');
    await evaluate(`(async()=>{
        const app=await import('/scripts/map.js'),{tabLayout,addTab,activateTab}=await import('/libraries/blender-workspace/tabs.js');
        let layout=tabLayout({version:1,maximized:null,areas:[{id:'saved',editor:'map',states:{map:{direction:'front',projection:'orthographic',reverse:false,position:[2,3,54],target:[2,3,4],zoom:1.7,viewHeight:120,resetSpan:40,resetTarget:[2,3,4]}},x:0,y:0,width:1,height:1}]});
        const mapId=layout.areas[0].activeTab;layout=addTab(layout,'saved','yaml',{yaml:{wrap:false}},'Saved YAML');layout=activateTab(layout,'saved',mapId);
        app.workspace.load(layout);return true;
    })()`);
    await until(`JSON.parse(localStorage.getItem('starmap.map-workspace.v2')??'{}').areas?.[0]?.tabs?.length===2`);
    // A font load failure must not stop scene startup or state restoration.
    await call('Page.addScriptToEvaluateOnNewDocument',{source:`document.fonts.load=()=>Promise.reject(new Error('Simulated font load failure'));`});
    await call('Page.reload');
    await until(`document.querySelector('#map-workspace')?.dataset.startupPhase==='ready'&&!!document.querySelector('[data-map-view="front"]')`);
    const camera=await evaluate(`import('/scripts/map.js').then(app=>{const area=app.workspace.getLayout().areas[0],map=area.states.map;return {tabs:area.tabs.map(t=>t.editor),direction:map.direction,projection:map.projection,zoom:map.zoom,position:map.position,target:map.target,span:map.resetSpan};})`);
    assert.deepEqual({...camera,position:undefined,target:undefined},{tabs:['map','yaml'],direction:'front',projection:'orthographic',zoom:1.7,position:undefined,target:undefined,span:40});
    for(const [key,expected] of [['position',[2,3,54]],['target',[2,3,4]]])camera[key].forEach((value,index)=>assert.ok(Math.abs(value-expected[index])<1e-10,'camera '+key+' survives restoration'));
    await evaluate(`document.querySelector('.area-tab[aria-selected="false"]').click();true`);
    assert.equal(await evaluate(`ace.edit(document.querySelector('.ace_editor')).session.getUseWrapMode()`),false);
    console.log('PASS automatic saving retains camera, tabs and inactive-editor settings; font load rejection does not block startup');
    await call('Page.addScriptToEvaluateOnNewDocument',{source:`document.fonts.load=()=>new Promise(()=>{});`});
    await call('Page.reload');
    await until(`document.querySelector('#map-workspace')?.dataset.startupPhase==='ready'`);
    console.log('PASS a stalled font request cannot leave scene startup waiting forever');
    assert.deepEqual(browser.errors,[]);
} finally {await browser.close();}
