// @ts-check
import {resolveGalaxyTarget} from './galaxyTargets.js';
import {validateProject} from './projectData.js';
import {unpackHistory} from './historyWire.js';
import {validateAtlasDrafts} from './atlasDocuments.js';

/** Popouts join this browser session, never an unrelated normally opened project. */
export function mapSessionAddress() {
    const url = new URL(location.href);
    const child = url.searchParams.get('mapSession');
    let id = child;
    if (!id) {
        try { id = sessionStorage.getItem('starmap.live-session'); } catch { /* Optional storage. */ }
        id ||= crypto.randomUUID();
        try { sessionStorage.setItem('starmap.live-session', id); } catch { /* Optional storage. */ }
    }
    return {id, windowId:child ? url.searchParams.get('mapWindow') || crypto.randomUUID() : null,
        seed:url.hash ? new URLSearchParams(url.hash.slice(1)).get('mapArea') : null};
}

/** Durable same-origin session. Cameras/layouts are deliberately absent from the wire.
 * This is local last-writer synchronization, not simultaneous collaborative text merging.
 * @param {ReturnType<import('./mapScene.js').createMapScene>} session
 * @param {import('./yamlDocument.js').YAMLDocument} document
 * @param {ReturnType<import('./mapTheme.js').createMapTheme>} theme
 * @param {ReturnType<typeof mapSessionAddress>} address
 * @param {(message:string)=>void} report
 * @param {import('./atlasDocuments.js').AtlasDocuments} [atlasDocuments]
 */
export function createLiveMapSession(session, document, theme, address, report, atlasDocuments) {
    const prefix=`starmap.live/${address.id}/`;
    let receiving=false, disposed=false, queued=false, revision='', signature='', historyChanged=false;
    let available=true;
    /** @type {(()=>void)[]} */
    const subscriptions=[];
    /** @param {string} key */
    function read(key) {return JSON.parse(localStorage.getItem(prefix+key)??'null');}
    /** @param {string} key @param {unknown} value */
    function write(key,value) {localStorage.setItem(prefix+key,JSON.stringify(value));}
    /** @param {unknown} value */
    function decode(value) {
        const wire=/** @type {{version:number,id:string,project:import('./projectData.js').Project,history:import('./historyWire.js').HistoryWire,draft:ReturnType<import('./yamlDocument.js').YAMLDocument['exportDraft']>,atlasDrafts?:unknown}} */(value);
        if(!wire||wire.version!==1||typeof wire.id!=='string')throw Error('Invalid live project checkpoint.');
        const project=validateProject(wire.project), history=unpackHistory(project,wire.history), d=wire.draft;
        if(!d||typeof d.text!=='string'||typeof d.status!=='string'||typeof d.dirty!=='boolean'||
            !Array.isArray(d.hints)||!d.hints.every(p=>Array.isArray(p)&&p.length===2&&Number.isInteger(p[0])&&p[0]>=0&&p[0]<=d.text.length&&typeof p[1]==='string')||
            !Array.isArray(d.choices)||!d.choices.every(p=>Array.isArray(p)&&p.length===2&&typeof p[0]==='string'&&(p[1]===null||typeof p[1]==='string')))throw Error('Invalid live YAML draft.');
        if(!d.dirty&&d.text!==(project.sceneYAML??''))throw Error('Shared outline does not match the project.');
        if(wire.atlasDrafts!==undefined)validateAtlasDrafts(wire.atlasDrafts);
        return {wire,project,history};
    }
    /** @param {unknown} value */
    function receiveDocument(value) {
        if(value&&typeof value==='object'&&'id' in value&&value.id===revision)return;
        const {wire,project,history}=decode(value);
        receiving=true;
        try {
            document.restoreSharedState(()=>{
                session.cancelInteractions();session.store.restoreSnapshot(project);session.history.restoreState(history);
                const ids=read('selection');
                if(Array.isArray(ids)&&ids.every(id=>typeof id==='string'))session.selection.setIds(ids.filter(id=>session.store.getEntity(id)||resolveGalaxyTarget(session.store.getSnapshot(),id)));
            },wire.draft);
            if(wire.atlasDrafts!==undefined)atlasDocuments?.restoreDrafts(wire.atlasDrafts);
            revision=wire.id; historyChanged=false;
            signature=JSON.stringify({project:session.store.getSnapshot(),history:session.history.exportState(),draft:document.exportDraft(),...(atlasDocuments?{atlasDrafts:atlasDocuments.exportDrafts()}: {})});
        } finally {receiving=false;}
    }
    function flush() {
        if(receiving||disposed||!available)return;
        try {
            const latest=read('document');
            if(latest&&latest.id!==revision){receiveDocument(latest);report('Another window updated the project. The latest shared state has been loaded.');return;}
            // Direct API writes have no matching undo entry; rebase rather than exporting stale undo.
            if(signature&&!historyChanged&&JSON.stringify(session.store.getSnapshot())!==JSON.stringify(latest?.project)) {
                receiving=true;try{session.history.clear();}finally{receiving=false;}
            }
            const payload={project:session.store.getSnapshot(),history:session.history.exportState(),draft:document.exportDraft(),...(atlasDocuments?{atlasDrafts:atlasDocuments.exportDrafts()}: {})};
            const next=JSON.stringify(payload);
            if(next===signature)return;
            const id=crypto.randomUUID();write('document',{version:1,id,...payload});
            revision=id;signature=next;historyChanged=false;
        } catch(error){available=false;report(`Live window sharing unavailable: ${error instanceof Error?error.message:String(error)}`);}
    }
    function schedule() {if(receiving||disposed||queued)return;queued=true;queueMicrotask(()=>{queued=false;flush();});}
    try {const saved=read('document');if(saved)receiveDocument(saved);else flush();}
    catch(error){available=false;report(`Live window sharing unavailable: ${String(error)}`);}
    subscriptions.push(session.history.beforeAction(()=>{
        if(receiving||!available)return;
        const latest=read('document');
        if(latest&&latest.id!==revision){receiveDocument(latest);throw Error('Project updated in another window. Please retry the action.');}
    }));
    subscriptions.push(session.store.subscribe(schedule),document.subscribe(schedule),session.history.subscribe(()=>{if(!receiving){historyChanged=true;schedule();}}));
    if(atlasDocuments)subscriptions.push(atlasDocuments.subscribe(schedule));
    /** @type {Map<string,(value:any)=>void>} */const receivers=new Map();
    /** @template T @param {string} key @param {()=>T} get @param {(value:T)=>void} set @param {(listener:()=>void)=>()=>void} subscribe */
    function bind(key,get,set,subscribe) {
        const receive=(/** @type {T} */value)=>{receiving=true;try{set(value);}finally{receiving=false;}};
        receivers.set(key,receive);
        try {const value=read(key);if(value!==null)receive(value);else if(available)write(key,get());}catch(error){report(`Shared preference unavailable: ${String(error)}`);}
        subscriptions.push(subscribe(()=>{if(!receiving&&available)try{write(key,get());}catch(error){report(`Shared preference could not be saved: ${String(error)}`);}}));
    }
    bind('selection',()=>session.selection.getIds(),ids=>{if(!Array.isArray(ids)||!ids.every(id=>typeof id==='string'))throw Error('Invalid shared selection.');session.selection.setIds(ids.filter(id=>session.store.getEntity(id)||resolveGalaxyTarget(session.store.getSnapshot(),id)));},session.selection.subscribe);
    bind('palette',()=>({type:session.commands.getPlacementType(),pending:session.commands.getPendingPlacementId()}),value=>{
        session.cancelInteractions();session.commands.setPlacementType(value.type);
        if(value.pending&&session.store.getEntity(value.pending))session.commands.beginPlacement(value.pending);else session.commands.cancelPendingPlacement();
    },session.commands.subscribePlacement);
    bind('markers',session.renderSettings.get,session.renderSettings.update,session.renderSettings.subscribe);
    bind('galaxy',()=>({settings:session.galaxyScene.settings(),display:session.galaxyScene.debugDisplay()}),value=>{
        const savedSettings=/** @type {import('../libraries/galaxy/backend.js').Settings & {interpretation?:unknown}} */(value.settings);
        const {pigment,contours,grain,exposure,color,interpretation,washOpacity,quantization,bandCount,...quality}=savedSettings;
        session.galaxyScene.configure(quality);session.galaxyScene.configureDebugDisplay(value.display);
    },session.galaxyScene.subscribeSettings);
    bind('theme',()=>({ui:theme.get('ui'),atlas:theme.get('atlas')}),value=>{theme.set('ui',value.ui);theme.set('atlas',value.atlas);},listener=>theme.subscribe(()=>listener()));
    /** @param {StorageEvent} event */
    function onStorage(event) {
        if(event.storageArea!==localStorage||!event.key?.startsWith(prefix))return;
        try {const key=event.key.slice(prefix.length),value=read(key);if(value===null)return;
            if(key==='document')receiveDocument(value);else receivers.get(key)?.(value);
        }catch(error){report(`Shared window update rejected: ${String(error)}`);}
    }
    window.addEventListener('storage',onStorage);
    return {flush, get available(){return available;},id:address.id,
        dispose(){disposed=true;for(const unsubscribe of subscriptions)unsubscribe();window.removeEventListener('storage',onStorage);}};
}
