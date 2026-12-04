// @ts-check
import { createYAMLEditor } from './yamlEditor.js';
/** Target-specific view of a shared asset session. File imports enter the same validated draft.
 * @param {HTMLElement} root @param {import('./atlasDocuments.js').AtlasDocument} model
 * @param {import('./editorUI.js').PanelActions} actions @param {()=>void} fullscreen
 * @param {import('./editorCommands.js').EditorCommands} commands
 * @param {import('./yamlEditor.js').YAMLEditorPresentation} [presentation] */
export function createAtlasDocumentView(root,model,actions,fullscreen,commands,presentation={}){
    const events=new AbortController(),status=/** @type {HTMLElement} */(root.querySelector('[data-yaml-element="yaml-scene-status"]'));
    const tools=/** @type {HTMLElement} */(root.querySelector('.yaml-scene-actions'));
    tools.replaceChildren();
    /** @param {string} label @param {()=>void} action */
    function button(label,action){const b=document.createElement('button');b.type='button';b.textContent=label;b.addEventListener('click',()=>actions.run(action),{signal:events.signal});tools.append(b);return b;}
    button('Apply',()=>{model.flush();});button('Reload committed',model.reload);
    button('Format',()=>{model.format();});
    const editor=createYAMLEditor({
        ...presentation,
        onChange:()=>actions.run(()=>model.changeText(editor.getText())),
        undo:()=>actions.run(()=>{if(model.getState().dirty)model.reload();else commands.undo();}),redo:()=>actions.run(commands.redo),
        format:()=>actions.run(()=>{model.format();}),fullscreen,
        storageKey:'starmap.atlas-yaml/'+model.target,readOnly:model.getState().readOnly,filename:model.target.replace(/[^a-z0-9_-]/gi,'-')+'.yaml',
        validate:()=>model.flush()?'Schema is valid.':model.getState().status
    },root);
    // Scene samples/history must never be loaded into a style or material by accident.
    for(const action of ['sample','history']){const el=root.querySelector(`[data-yaml-action="${action}"]`);if(el instanceof HTMLElement)el.hidden=true;}
    function render(){const state=model.getState();editor.setText(state.text);editor.setReadOnly(state.readOnly||state.preview||state.missing);status.textContent=`${state.target} · schema ${state.schemaVersion} · revision ${state.baseRevision} — ${state.status}${state.readOnly?' Duplicate this built-in asset to edit.':''}`;}
    const unsubscribe=model.subscribe(render);render();
    return {resize:editor.resize,dispose(){events.abort();unsubscribe();editor.dispose();}};
}
