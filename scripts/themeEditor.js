// @ts-check
/** @param {ReturnType<import('./mapTheme.js').createMapTheme>} theme
 * @param {ReturnType<import('./mapScene.js').createMapScene>} session
 * @param {import('./editorUI.js').PanelActions} actions
 * @returns {import('../libraries/blender-workspace/workspace.js').EditorDefinition} */
export function createThemeEditor(theme, session, actions) {
    return { label: 'Theme', icon: '◐', symbol: 'palette',
        create(host) {
            host.classList.add('theme-editor'); host.dataset.editorUi = '';
            const events = new AbortController();
            const styleRow=document.createElement('label'),styleSelect=document.createElement('select');
            styleRow.className='theme-row';styleRow.append('Atlas style');styleSelect.setAttribute('aria-label','Atlas style');styleRow.append(styleSelect);host.append(styleRow);
            styleSelect.addEventListener('change',()=>{actions.run(()=>{const atlas=session.store.getSnapshot().atlas;atlas.activeStyleId=styleSelect.value;session.commands.editAtlas(atlas);});renderStyles();},{signal:events.signal});
            function renderStyles(){const atlas=session.store.getSnapshot().atlas;styleSelect.replaceChildren();for(const option of [{id:'builtin:compatibility',name:'Compatibility'},{id:'builtin:atlas',name:'Atlas'},...atlas.styles]){styleSelect.add(new Option(option.name,option.id));}styleSelect.value=atlas.activeStyleId;}
            const unsubscribeStyles=session.store.subscribe(change=>{if(change.type==='atlas-updated'||change.type==='project-replaced')renderStyles();});renderStyles();
            /** @type {Map<import('./mapTheme.js').ThemeScope, HTMLInputElement>} */
            const toggles = new Map();
            for (const scope of /** @type {const} */ (['ui','atlas'])) {
                const row = document.createElement('div'); row.className = 'theme-row';
                const title = document.createElement('span'); title.textContent = scope === 'ui' ? 'UI' : 'Atlas';
                const label = document.createElement('label'); label.className = 'theme-toggle';
                const dark = document.createElement('span'); dark.textContent = 'Dark';
                const light = document.createElement('span'); light.textContent = 'Light';
                const toggle = document.createElement('input'); toggle.type = 'checkbox'; toggle.dataset.themeScope = scope;
                toggle.setAttribute('role','switch'); toggle.setAttribute('aria-label',`Light ${scope === 'ui' ? 'UI' : 'atlas'} theme`);
                toggle.addEventListener('change', () => theme.set(scope,toggle.checked ? 'light' : 'dark'), {signal:events.signal});
                toggles.set(scope,toggle); label.append(dark,toggle,light); row.append(title,label); host.append(row);
            }
            const render = () => { for (const [scope,toggle] of toggles) toggle.checked = theme.get(scope) === 'light'; };
            const unsubscribe = theme.subscribe(render); render();
            return { dispose() { unsubscribe(); unsubscribeStyles(); events.abort(); } };
        }
    };
}
