// @ts-check
/** Floating map tools, with one shared Select/place or Move interaction.
 * @param {HTMLElement} host
 * @param {() => void} focusMap
 * @param {ReturnType<import('./mapToolState.js').createMapToolState>} toolState
 * @param {()=>void} frameSelected
 */
export function createMapViewToolbar(host, focusMap, toolState, frameSelected) {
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
    toolbar.append(interact, move, frame); host.append(toolbar);
    function render() {
        host.dataset.mapTool = toolState.get();
        interact.setAttribute('aria-pressed', String(toolState.get() === 'interact'));
        move.setAttribute('aria-pressed', String(toolState.get() === 'move'));
    }
    const unsubscribe = toolState.subscribe(render); render();
    return { dispose() {
        unsubscribe(); interact.removeEventListener('click', selectPlace);
        move.removeEventListener('click', chooseMove); toolbar.remove();
        frame.removeEventListener('click',chooseFrame);
    } };
}
