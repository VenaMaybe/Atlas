// @ts-check
import { createYAMLDocumentView } from './yamlDocumentView.js';
import { createAtlasDocumentView } from './atlasDocumentView.js';
import { createDropdown } from '../libraries/blender-workspace/dropdown.js';
let nextPanelId = 0;
const panelMarkup = `<section id="yaml-panel" class="yaml-panel" data-editor-ui aria-label="Scene YAML editor">
                <header class="yaml-toolbar">
                    <span class="yaml-heading"><i>Input/Edit YAML</i></span>
                    <div class="yaml-actions" role="toolbar" aria-label="YAML editor tools">
                        <button type="button" data-yaml-action="history" title="Load previous data from Local Storage" aria-label="Load previous data from Local Storage"><i class="yaml-material-icons" aria-hidden="true">history</i></button>
                        <button type="button" data-yaml-action="open" title="Open File" aria-label="Open File"><i class="yaml-material-icons" aria-hidden="true">folder_open</i></button>
                        <button type="button" data-yaml-action="save" title="Download YAML" aria-label="Download YAML"><i class="yaml-material-icons" aria-hidden="true">save</i></button>
                        <button type="button" data-yaml-action="validate" title="YAML Validator" aria-label="YAML Validator"><i class="yaml-material-icons" aria-hidden="true">check</i></button>
                        <button type="button" data-yaml-action="clear" title="Clear" aria-label="Clear"><i class="yaml-material-icons" aria-hidden="true">delete_outline</i></button>
                        <button type="button" data-yaml-action="copy" title="Copy to Clipboard" aria-label="Copy to Clipboard"><i class="yaml-material-icons" aria-hidden="true">content_copy</i></button>
                        <button type="button" data-yaml-action="fullscreen" title="FullScreen" aria-label="FullScreen"><i class="yaml-material-icons" aria-hidden="true">open_in_full</i></button>
                    </div>
                    <button type="button" class="yaml-sample" data-yaml-action="sample" title="Sample YAML Data"><i>Sample</i></button>
                </header>
                <div class="yaml-scene-tools">
                    <div class="yaml-scene-actions">
                        <button id="yaml-export-scene" type="button">Export YAML with placement data</button>
                        <button id="yaml-copy-scene" type="button" title="Copy YAML with placement data">Copy</button>
                        <button id="yaml-format" type="button" data-yaml-action="format" title="Format YAML">Format</button>
                    </div>
                </div>
                <div id="yaml-match" hidden data-editor-ui></div>
                <div id="yaml-input" aria-label="YAML input"></div>
                <section id="yaml-validation" class="yaml-validation" aria-label="YAML validation output" hidden>
                    <header class="yaml-toolbar">
                        <span class="yaml-heading"><i>Validation output</i></span>
                        <div class="yaml-actions"><button type="button" data-yaml-action="close-validation" title="Close validation output" aria-label="Close validation output"><i class="yaml-material-icons" aria-hidden="true">close</i></button></div>
                    </header>
                    <div id="yaml-output" aria-label="YAML validation result"></div>
                </section>
                <p id="yaml-scene-status" role="status" aria-live="polite"></p>
                <footer class="yaml-status-bar">
                    <span id="yaml-position">Ln: 1 Col: 0</span>
                    <span id="yaml-size">size: 0 B</span>
                    <span class="yaml-font-tools">
                        <button type="button" data-yaml-action="smaller" title="Decrease Text Size" aria-label="Decrease Text Size"><i class="yaml-material-icons yaml-small-title" aria-hidden="true">title</i></button>
                        <button type="button" data-yaml-action="larger" title="Increase Text Size" aria-label="Increase Text Size"><i class="yaml-material-icons" aria-hidden="true">title</i></button>
                        <button type="button" data-yaml-action="wrap" title="Toggle line wrapping" aria-label="Toggle line wrapping" aria-pressed="true"><i class="yaml-material-icons" aria-hidden="true">wrap_text</i></button>
                    </span>
                </footer>
                <p id="yaml-feedback" class="yaml-feedback" role="status" aria-live="polite" hidden></p>
                <input id="yaml-file" type="file" accept=".yaml,.yml,.txt,text/yaml,application/yaml" hidden>
            </section>`;

/** Mount the existing YAML editor in an ordinary workspace window.
 * @param {import('./yamlDocument.js').YAMLDocument} documentModel
 * @param {import('./selectionState.js').SelectionState} selection
 * @param {import('./editorUI.js').PanelActions} actions
 * @param {(host: HTMLElement) => void} maximize
 * @param {import('./atlasDocuments.js').AtlasDocuments} documents
 * @param {import('./editorCommands.js').EditorCommands} commands
 * @returns {import('../libraries/blender-workspace/workspace.js').EditorDefinition}
 */
export function createYAMLWorkspaceEditor(documentModel, selection, actions, maximize, documents, commands) {
    return { label: 'YAML editor', icon: '?', symbol: 'article',
        create(host, saved, context) {
            host.classList.add('yaml-workspace-editor');
            const state=saved&&typeof saved==='object'&&!Array.isArray(saved)?saved:{};
            let target=typeof state.target==='string'?state.target:'scene',following=state.followSelection===true;
            // Presentation belongs to this editor window, not any shared document.
            let wrap=typeof state.wrap==='boolean'?state.wrap:true;
            const events=new AbortController();
            const toolbar=document.createElement('div');toolbar.className='atlas-document-target';toolbar.dataset.editorUi='';
            const select=document.createElement('select');select.setAttribute('aria-label','YAML document target');
            const follow=document.createElement('input');follow.type='checkbox';follow.checked=following;
            const label=document.createElement('label');label.append(follow,'Follow selection');label.title='Edit the selected object’s presentation; uncheck to keep the current document pinned.';
            const recovery=document.createElement('button');recovery.textContent='Recover draft';recovery.type='button';
            toolbar.append(select,label,recovery);
            context.header.append(toolbar);
            const targetDropdown=createDropdown(select);
            /** @type {{resize:()=>void,dispose:()=>void}|null} */let view=null;
            function renderTargets(){select.replaceChildren();for(const item of documents.list())select.add(new Option(item.name,item.key));if(![...select.options].some(o=>o.value===target))select.add(new Option('Missing target: '+target,target));select.value=target;targetDropdown.refresh();const drafts=documents.recovery();recovery.hidden=drafts.length===0;recovery.textContent=`Recover draft (${drafts.length})`;recovery.title=drafts[0]?'Recover retained draft: '+drafts[0].target:'';}
            function mount(){
            view?.dispose();host.innerHTML = panelMarkup;
            const presentation={wrap,
                /** @param {boolean} value */
                onWrapChange(value){wrap=value;context.changed();}};
            const prefix = `yaml-window-${++nextPanelId}-`;
            for (const element of host.querySelectorAll('[id]')) {
                if (!(element instanceof HTMLElement)) continue;
                element.dataset.yamlElement = element.id;
                element.id = prefix + element.id;
            }
            if(target!=='scene'){view=createAtlasDocumentView(host,documents.get(target),actions,()=>maximize(host),commands,presentation);renderTargets();return;}
            view = createYAMLDocumentView(host, documentModel, selection, actions, () => maximize(host), () => {
                context.openEditor({ editor: 'place', placement: 'floating', key: 'unplaced-yaml-items',
                    position: 'center', size: { width: 460, height: 350 } });
            },presentation);
            renderTargets();
            }
            select.addEventListener('change',()=>{target=select.value;following=false;follow.checked=false;mount();context.changed();},{signal:events.signal});
            function followSelection(){const id=selection.getIds()[0],next=id?documents.selectionTarget(id):'';if(following&&next&&target!==next){target=next;mount();context.changed();}}
            follow.addEventListener('change',()=>{following=follow.checked;followSelection();context.changed();},{signal:events.signal});
            recovery.addEventListener('click',()=>actions.run(()=>{target=documents.recover(0);following=false;follow.checked=false;mount();context.changed();}),{signal:events.signal});
            const unselect=selection.subscribe(followSelection),unlist=documents.subscribe(renderTargets);
            mount();followSelection();
            return {save:()=>({target,followSelection:following,wrap}),resize:()=>view?.resize(),visibility(shown) { if (shown) view?.resize(); }, dispose(){events.abort();unselect();unlist();targetDropdown.dispose();toolbar.remove();view?.dispose();} };
        }
    };
}
