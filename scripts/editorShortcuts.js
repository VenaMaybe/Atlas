// @ts-check
/** @param {object} options
 * @param {import('./editorCommands.js').EditorCommands} options.commands
 * @param {import('./editorUI.js').PanelActions} options.actions
 * @param {import('./history.js').History} [options.history]
 * @param {() => void} options.save
 * @param {() => void} [options.open]
 * @param {(home:boolean,target:Element|null)=>void} [options.navigateView]
 * @param {ReturnType<import('./mapToolState.js').createMapToolState>} [options.toolState]
 */
export function createEditorShortcuts({ commands, actions, save, open, toolState, navigateView, history }) {
    const events = new AbortController();
    // History belongs to the shared document. Capture it before controls (including
    // Firefox editing widgets) can consume the bubbling key event. Ace keeps its
    // own draft-aware routing; unbound text inputs retain native text undo.
    window.addEventListener('keydown',event=>{
        if(event.defaultPrevented||event.altKey||!(event.ctrlKey||event.metaKey))return;
        const target=event.target instanceof Element?event.target:null;
        if(target?.closest('.yaml-panel'))return;
        if(target?.closest('input, textarea, select, [contenteditable]')&&!target.closest('[data-live-document-form]'))return;
        const key=event.key.toLowerCase(),isZ=key==='z'||event.code==='KeyZ',isY=key==='y'||event.code==='KeyY';
        if(!isZ&&!isY)return;
        event.preventDefault();event.stopPropagation();
        const redo=isY||event.shiftKey;
        if(history&&!history.getState()[redo?'redo':'undo']){actions.reportError(redo?'Nothing to redo in this session.':'Nothing to undo in this session.');return;}
        actions.run(redo?commands.redo:commands.undo);
    },{capture:true,signal:events.signal});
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
