// @ts-check
/** @param {ReturnType<import('./mapTheme.js').createMapTheme>} theme
 * @returns {import('../libraries/blender-workspace/workspace.js').EditorDefinition} */
export function createThemeEditor(theme) {
    return { label: 'Theme', icon: '◐', symbol: 'palette',
        create(host) {
            host.classList.add('theme-editor'); host.dataset.editorUi = '';
            const events = new AbortController();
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
            return { dispose() { unsubscribe(); events.abort(); } };
        }
    };
}
