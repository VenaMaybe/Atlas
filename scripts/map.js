// @ts-check
import { createWorkspace } from '../libraries/blender-workspace/workspace.js';
import { readLayout } from '../libraries/blender-workspace/layout.js';
import { createMapScene } from './mapScene.js';
import { createMapEditors } from './mapEditors.js';
import { createEditorShortcuts } from './editorShortcuts.js';
import { serializeProject, parseProject } from './projectData.js';
import { createYAMLDocument } from './yamlDocument.js';
import { createScenePauseNotice } from './scenePauseNotice.js';
import { createYAMLWorkspaceEditor } from './yamlWorkspaceEditor.js';
import { createMapTheme } from './mapTheme.js';
import { createThemeEditor } from './themeEditor.js';
import { createRenderSettingsEditor } from './renderSettingsEditor.js';
import { createGalaxyToolsTest } from './galaxyToolsTest.js';
import { createAtlasDocuments } from './atlasDocuments.js';
import {createAtlasKeyEditor} from './atlasKeyEditor.js';
import {createSceneOutlinerEditor} from './sceneOutlinerEditor.js';
import {createPropertiesEditor} from './propertiesEditor.js';
import {migratePropertiesLayout,migratePropertiesRequest,legacyPropertiesEditors,legacyPropertiesState} from './propertiesState.js';
import {mapSessionAddress,createLiveMapSession} from './liveMapSession.js';

// Composition root: one world and independent map cameras inside a movable workspace.
const host = document.getElementById('map-workspace');
if (!host) throw new Error('Missing map workspace.');
const status = document.getElementById('workspace-status');
/** @param {string} message */
function report(message){if(status)status.textContent=message;}
/** @param {unknown} error */
function reportError(error){report(error instanceof Error?error.message:String(error));}
const theme = createMapTheme();
const session = createMapScene(report,reportError);
session.setRenderingReady(false);
const applyTheme = () => session.setTheme(theme.get('atlas'));
applyTheme();
const unsubscribeTheme = theme.subscribe(scope => { if (scope === 'atlas') applyTheme(); });
export const yamlDocument = createYAMLDocument(session);
export const atlasDocuments=createAtlasDocuments(session);
const scenePauseNotice = createScenePauseNotice(host, yamlDocument);
const address=mapSessionAddress();
export const liveSession=createLiveMapSession(session,yamlDocument,theme,address,report,atlasDocuments);
let popoutSeed=null;
try {
    popoutSeed=address.seed?JSON.parse(address.seed):null;
    const frame=popoutSeed?.frame,space=frame&&session.store.getSpace(frame.spaceId);
    if(space&&Number.isFinite(frame.gridSpacing)&&frame.gridSpacing>0){session.context.setSpace(space);session.context.setGridSpacing(frame.gridSpacing);session.context.setOrigin(frame.origin);}
}catch{report('Popout view seed unavailable. Using default views.');}

/** @type {import('./editorUI.js').PanelActions} */
const actions = { report, reportError,
    run(action) { try { action(); } catch (error) { this.reportError(error); } }, hasDrafts: ()=>yamlDocument.hasDraft()||atlasDocuments.hasDraft() };
const editors = createMapEditors(session);
editors.outliner=createSceneOutlinerEditor(session);
editors.properties=createPropertiesEditor(session,atlasDocuments,theme,actions);
editors.yaml = createYAMLWorkspaceEditor(yamlDocument, session.selection, actions, host => {
    const area = host.closest('.workspace-area');
    if (area instanceof HTMLElement && area.dataset.area) workspace.maximize(area.dataset.area);
},atlasDocuments,session.commands);
// Editor registration order is also the type menu order: scene, appearance, then diagnostics.
editors.atlasKey=createAtlasKeyEditor(session);
editors.theme = createThemeEditor(theme, session, actions);
editors.renderSettings = createRenderSettingsEditor(session);
editors.galaxyTools = createGalaxyToolsTest(session);
const defaultLayout = readLayout({ version: 1, maximized: null, areas: [
    { id: 'top', editor: 'map', states: { map: { direction: 'top', projection: 'orthographic' } }, x: 0, y: 0, width: 0.5, height: 0.5 },
    { id: 'front', editor: 'map', states: { map: { direction: 'front', projection: 'orthographic' } }, x: 0, y: 0.5, width: 0.5, height: 0.5 },
    { id: 'right', editor: 'map', states: { map: { direction: 'right', projection: 'orthographic' } }, x: 0.5, y: 0, width: 0.5, height: 0.5 },
    { id: 'map', editor: 'map', states: { map: { direction: 'free', projection: 'perspective' } }, x: 0.5, y: 0.5, width: 0.5, height: 0.5 }
] });
// Camera/layout preferences are separate from saved world/project data.
const layoutKey = address.windowId ? `starmap.popout-layout/${address.id}/${address.windowId}` : 'starmap.map-workspace.v2';
let layout = defaultLayout;
/** @param {import('../libraries/blender-workspace/layout.js').Layout} candidate */
function supportedLayout(candidate){return candidate.areas.every(area=>(area.tabs??[area]).every(tab=>editors[tab.editor]));}
if(popoutSeed?.area){try{const candidate=migratePropertiesLayout({version:1,maximized:null,areas:[{...popoutSeed.area,x:0,y:0,width:1,height:1}]});if(supportedLayout(candidate))layout=candidate;}catch{report('Popout layout unavailable. Using default views.');}}
try {
    const saved = localStorage.getItem(layoutKey);
    if (saved) {
        const candidate = migratePropertiesLayout(JSON.parse(saved));
        if (supportedLayout(candidate)) layout = candidate;
    }
} catch { report('Saved workspace unavailable. Using the default views.'); }
let saveTimer = 0;
host.dataset.startupPhase='editors';
const workspaceApi = createWorkspace(host, {
    layout, editors, theme: 'visual-studio', historyShortcuts: false,
    onStatus: report,
    onPopout(area) {
        try {
            session.commands.requireIdle();liveSession.flush();
            if(!liveSession.available)throw Error('Popouts need browser storage to share the live project.');
            const url=new URL(location.href);
            url.searchParams.set('mapSession',address.id);url.searchParams.set('mapWindow',crypto.randomUUID());
            const origin=session.context.getOrigin();
            url.hash=new URLSearchParams({mapArea:JSON.stringify({area,frame:{spaceId:session.context.spaceId,gridSpacing:session.context.gridSpacing,origin:{x:origin.x,y:origin.y,z:origin.z}}})}).toString();
            const child=window.open(url,'_blank','popup,width=1100,height=780');
            report(child?'Opened a linked project window.':'The browser blocked the popup. Allow popups for this site and try again.');
        }catch(error){actions.reportError(error);}
    },
    onChange(next) {
        clearTimeout(saveTimer);
        saveTimer = window.setTimeout(() => {
            try { localStorage.setItem(layoutKey, JSON.stringify(next)); }
            catch { report('Workspace preferences could not be saved in this browser.'); }
        }, 180);
    }
});
// Keep old saved windows and programmatic callers working while exposing one editor type.
const workspace={...workspaceApi,
    /** @param {unknown} value */load(value){workspaceApi.load(migratePropertiesLayout(value));},
    /** @param {import('../libraries/blender-workspace/windows.js').OpenEditorRequest} request */openEditor(request){return workspaceApi.openEditor(migratePropertiesRequest(request));},
    /** @param {import('../libraries/blender-workspace/windows.js').OpenEditorRequest} request */openWindow(request){return workspaceApi.openWindow(migratePropertiesRequest(request));},
    /** @param {string} areaId @param {string} editor @param {Record<string,import('../libraries/blender-workspace/types').Json>} [states] @param {string} [title] */
    addTab(areaId,editor,states={},title){return legacyPropertiesEditors.includes(editor)?workspaceApi.addTab(areaId,'properties',{properties:legacyPropertiesState(editor,states[editor]??states)},title):workspaceApi.addTab(areaId,editor,states,title);}
};
// Restore all editor state synchronously. Only expensive scene drawing waits
// until the fully initialized workspace has had a chance to paint.
performance.mark('map-startup-ui-ready');
let startupTimer=0;
let startupFrame=0,startupCancelled=false,fontWaitTimer=0;
// Request the icon font explicitly: fonts.ready alone can resolve before layout
// discovers a newly mounted icon. Preloading keeps this out of the render burst.
const startupFonts=Promise.allSettled([document.fonts.load('14px "Workspace Material Symbols"'),document.fonts.ready]);
// A failed or stalled font request must never prevent the scene from loading.
Promise.race([startupFonts,new Promise(resolve=>{fontWaitTimer=window.setTimeout(resolve,500);})]).then(()=>{
    clearTimeout(fontWaitTimer);
    if(startupCancelled)return;
    startupFrame=requestAnimationFrame(()=>{
        startupFrame=requestAnimationFrame(()=>{
            startupTimer=window.setTimeout(()=>{
                if(startupCancelled)return;
                host.dataset.startupPhase='ready';performance.mark('map-startup-render-start');
                session.setRenderingReady(true);
            },0);
        });
    });
});

function saveProject() {
    if (!yamlDocument.flush()||!atlasDocuments.flush()) return;
    session.commands.requireIdle();
    const project = session.store.getSnapshot();
    const url = URL.createObjectURL(new Blob([serializeProject(project)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url;
    link.download = (project.project.title.replace(/[^a-z0-9_-]+/gi, '-') || 'starmap') + '.json';
    link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    report('Project JSON downloaded.');
}
const projectPicker=document.createElement('input');projectPicker.type='file';projectPicker.accept='.json,application/json';projectPicker.hidden=true;projectPicker.id='open-map-project';
document.body.append(projectPicker);
const fileEvents=new AbortController();let openRequest=0;
projectPicker.addEventListener('change',async()=>{
    const file=projectPicker.files?.[0];if(!file)return;
    const request=++openRequest;
    try {
        const project=parseProject(await file.text());
        if(request!==openRequest||!yamlDocument.flush()||!atlasDocuments.flush())return;
        session.commands.openProject(project);report(`Opened ${file.name}.`);
    } catch(error){actions.reportError(error);}
    finally {if(request===openRequest)projectPicker.value='';}
},{signal:fileEvents.signal});
const shortcuts = createEditorShortcuts({ commands: session.commands, save: saveProject, open:()=>projectPicker.click(),
    navigateView: session.navigateView,
    actions, history:session.history, toolState: session.toolState
});

// Stable integration points for the next editor panels. World state never lives in a window.
export const { store: worldStore, context: editingContext, selection: selectionState,
    history, commands, renderSettings, atlasPresentation, celestialScene, galaxyScene, galaxyAuthoring, densityScene, densityAuthoring, rendering: mapRendering } = session;
export { workspace };
/** @param {string} id */
export function focusOnEntity(id) { commands.focusEntity(id); }

window.addEventListener('pagehide', event => {
    if (event.persisted) return;
    startupCancelled=true;cancelAnimationFrame(startupFrame);clearTimeout(startupTimer);clearTimeout(fontWaitTimer);
    clearTimeout(saveTimer);
    openRequest++;fileEvents.abort();projectPicker.remove();
    try { localStorage.setItem(layoutKey, JSON.stringify(workspace.getLayout())); } catch { /* Optional preferences. */ }
    yamlDocument.flush(); liveSession.flush(); liveSession.dispose();
    unsubscribeTheme(); shortcuts.dispose(); scenePauseNotice.dispose(); workspace.dispose(); atlasDocuments.dispose(); yamlDocument.dispose(); session.dispose();
});
