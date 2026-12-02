// @ts-check
/** @param {object} options
 * @param {import('./editorCommands.js').EditorCommands} options.commands
 * @param {import('./editorUI.js').PanelActions} options.actions
 * @param {() => void} options.save
 * @param {() => void} [options.open]
 * @param {(home:boolean,target:Element|null)=>void} [options.navigateView]
 * @param {ReturnType<import('./mapToolState.js').createMapToolState>} [options.toolState]
 */
export function createEditorShortcuts({ commands, actions, save, open, toolState, navigateView }) {
    const events = new AbortController();
    window.addEventListener("keydown", event => {
        if (event.defaultPrevented || event.repeat || event.altKey) return;
        const target = event.target instanceof Element ? event.target : null;
        if (target?.closest(".yaml-panel")) return;
        const typing = target?.closest("input, textarea, select, [contenteditable]");
        const inPanel = target?.closest("[data-editor-ui]");
        const key = event.key.toLowerCase();
        let action;

        if (event.ctrlKey || event.metaKey) {
            if (key === "s") action = save;
            else if (key === 'o' && open) action = open;
            else if (!typing && key === "z") action = event.shiftKey ? commands.redo : commands.undo;
            else if (!typing && key === "y") action = commands.redo;
        } else if (!typing && toolState && (key === 'm' || key === 'v')) {
            action = () => toolState.set(key === 'm' ? 'move' : 'interact');
        } else if (!typing && !inPanel) {
            if (event.key === "Delete") action = commands.deleteSelected;
            else if (!event.shiftKey && target?.closest('.map-view') && key === 'c') action = commands.enterSelectedGroup;
            else if (!event.shiftKey && target?.closest('.map-view') && key === 'x') action = commands.leaveCelestialGroup;
            else if (key === 'f') action = commands.frameSelected;
            else if (event.code === "Space") action = navigateView ? () => navigateView(event.shiftKey,target) : event.shiftKey ? commands.home : commands.resetCameras;
        }

        if (action) {
            event.preventDefault();
            actions.run(action);
        }
    }, { signal: events.signal });
    return { dispose: () => events.abort() };
}
