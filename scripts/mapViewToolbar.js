// @ts-check
/** Floating map tools, with one shared Select/place or Move interaction.
 * @param {HTMLElement} host
 * @param {() => void} focusMap
 * @param {ReturnType<import('./mapScene.js').createMapScene>} session
 */
export function createMapViewToolbar(host, focusMap, session) {
    const { toolState, frameSelected, commands, context, selection, store } = session;
    const toolbar = document.createElement('div');
    toolbar.className = 'map-tool-toolbar';
    toolbar.setAttribute('role', 'toolbar');
    toolbar.setAttribute('aria-label', 'Map tools');
    toolbar.setAttribute('aria-orientation', 'vertical');
    toolbar.dataset.editorUi = '';

    const interact = document.createElement('button');
    interact.type = 'button';
    interact.className = 'map-tool-button';
    interact.title = 'Select / place (V)';
    interact.setAttribute('aria-keyshortcuts', 'v');
    interact.setAttribute('aria-label', 'Select / place');
    interact.setAttribute('aria-pressed', 'true');
    interact.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3.5v15l4.5-4 3.5 6 3-1.75-3.5-6 6-1.25Z"/></svg>';
    const selectPlace = () => { toolState.set('interact'); focusMap(); };
    interact.addEventListener('click', selectPlace);

    const move = document.createElement('button');
    move.type = 'button';
    move.className = 'map-tool-button';
    move.title = 'Move (M) — drag an object or footprint; right-drag pans across the ground; scroll for depth; Escape cancels';
    move.setAttribute('aria-keyshortcuts', 'm');
    move.setAttribute('aria-label', 'Move');
    const chooseMove = () => { toolState.set('move'); focusMap(); };
    move.addEventListener('click', chooseMove);
    move.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/></svg>';

    const frame = document.createElement('button');frame.type='button';frame.className='map-tool-button';
    frame.title='Frame selection (F)';frame.setAttribute('aria-label','Frame selection');frame.setAttribute('aria-keyshortcuts','f');
    frame.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3H3v5M16 3h5v5M3 16v5h5M21 16v5h-5M8 8h8v8H8Z"/></svg>';
    const chooseFrame=()=>{frameSelected();focusMap();};frame.addEventListener('click',chooseFrame);
    const separator = document.createElement('div');
    separator.className = 'map-tool-gap'; separator.setAttribute('aria-hidden', 'true');
    const enter = document.createElement('button');
    enter.type = 'button'; enter.className = 'map-tool-button';
    enter.title = 'Enter selected container or containing group (C)'; enter.setAttribute('aria-label', 'Enter group'); enter.setAttribute('aria-keyshortcuts', 'c');
    enter.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7V4h6l2 3h10v13H3v-3M2 12h12m-4-4 4 4-4 4"/></svg>';
    const exit = document.createElement('button');
    exit.type = 'button'; exit.className = 'map-tool-button';
    exit.title = 'Leave celestial group for its parent (X)'; exit.setAttribute('aria-label', 'Exit group'); exit.setAttribute('aria-keyshortcuts', 'x');
    exit.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7V4h6l2 3h10v13H3v-3M14 12H2m4-4-4 4 4 4"/></svg>';
    const enterGroup = () => { session.navigateGroup(true); focusMap(); };
    const exitGroup = () => { session.navigateGroup(false); focusMap(); };
    enter.addEventListener('click', enterGroup); exit.addEventListener('click', exitGroup);
    const editingTools = document.createElement('div');
    editingTools.className = 'map-tool-group'; editingTools.setAttribute('role', 'group'); editingTools.setAttribute('aria-label', 'Editing tools');
    editingTools.append(interact, move, frame);
    const navigationTools = document.createElement('div');
    navigationTools.className = 'map-tool-group'; navigationTools.setAttribute('role', 'group'); navigationTools.setAttribute('aria-label', 'Group navigation');
    navigationTools.append(enter, exit);
    toolbar.append(editingTools, separator, navigationTools); host.append(toolbar);
    function render() {
        host.dataset.mapTool = toolState.get();
        interact.setAttribute('aria-pressed', String(toolState.get() === 'interact'));
        move.setAttribute('aria-pressed', String(toolState.get() === 'move'));
        enter.disabled = !commands.canEnterSelectedGroup();
        exit.disabled = !context.focusGroupId;
    }
    const unsubscribers = [toolState.subscribe(render), selection.subscribe(render), context.subscribe(render), store.subscribe(render)]; render();
    return { dispose() {
        for (const unsubscribe of unsubscribers) unsubscribe();
        interact.removeEventListener('click', selectPlace);
        move.removeEventListener('click', chooseMove); toolbar.remove();
        frame.removeEventListener('click',chooseFrame);
        enter.removeEventListener('click', enterGroup); exit.removeEventListener('click', exitGroup);
    } };
}
