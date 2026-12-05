// @ts-check
/** @typedef {import('./layout.js').EditorTab} EditorTab */
/** Inline tabs and their draggable overflow list. Layout mutations belong to workspace.js.
 * @param {HTMLElement} header @param {HTMLElement} editorSelector
 * @param {{areaId: string, theme: () => string, label: (tab: EditorTab) => string,
 * icon: (tab: EditorTab) => {symbol?: string, glyph: string},
 * select: (id: string) => void, typeMenu: (id: string) => void, close: (id: string) => void, rename: (id: string, title: string) => void,
 * drag: (event: DragEvent, id: string) => void, dragEnd: () => void}} options */
export function createTabHeader(header, editorSelector, options) {
    const events = new AbortController();
    let tabEvents = new AbortController();
    const strip = document.createElement('div'); strip.className = 'area-tabs';
    strip.setAttribute('role', 'tablist'); strip.setAttribute('aria-label', 'Editor tabs');
    const overflow = document.createElement('button'); overflow.type = 'button'; overflow.className = 'area-tab-overflow';
    overflow.textContent = '»'; overflow.setAttribute('aria-label', 'More editor tabs'); overflow.setAttribute('aria-haspopup', 'menu');
    const overflowIcon = document.createElement('span'); overflowIcon.className = 'area-overflow-icon'; overflowIcon.setAttribute('aria-hidden', 'true');
    for (let index = 0; index < 2; index++) {
        const chevron = document.createElement('span'); chevron.dataset.icon = 'expand_more'; overflowIcon.append(chevron);
    }
    overflow.append(overflowIcon);
    overflow.setAttribute('aria-expanded', 'false'); overflow.hidden = true;
    header.prepend(strip);
    const actions = header.querySelector('.area-header-actions') ?? header;
    actions.insertBefore(overflow, actions.querySelector('[aria-label="Area options"]'));
    /** @type {EditorTab[]} */ let tabs = [];
    let active = '';
    /** @type {HTMLDivElement | null} */ let menu = null;
    /** @type {AbortController | null} */ let menuEvents = null;
    /** @type {string[]} */ let hiddenIds = [];
    let fitting = false;
    function closeMenu() {
        menuEvents?.abort(); menuEvents = null; menu?.remove(); menu = null;
        overflow.setAttribute('aria-expanded', 'false');
    }
    /** @param {EditorTab} tab @param {boolean} [inMenu] */
    function button(tab, inMenu = false) {
        const item = document.createElement('button'); item.type = 'button';
        item.className = inMenu ? 'area-tab-menu-item' : 'area-tab'; item.dataset.tab = tab.id;
        item.draggable = true; item.title = `${options.label(tab)} — drag to move; middle-click to close`;
        item.setAttribute('aria-haspopup', 'listbox'); item.setAttribute('aria-expanded', 'false');
        item.setAttribute('role', inMenu ? 'menuitem' : 'tab');
        item.setAttribute(inMenu ? 'aria-current' : 'aria-selected', String(tab.id === active));
        if (!inMenu) {
            item.id = `tab-${options.areaId}-${tab.id}`;
            if (tab.id === active) item.setAttribute('aria-controls', `panel-${options.areaId}-${tab.id}`);
            item.tabIndex = tab.id === active ? 0 : -1;
            item.setAttribute('aria-keyshortcuts', 'Delete F2');
        }
        const label = document.createElement('span'); label.className = 'area-tab-label'; label.textContent = options.label(tab);
        const close = document.createElement('span'); close.className = 'area-tab-close'; close.textContent = '×'; close.setAttribute('aria-hidden', 'true');
        if (!inMenu) {
            const definition = options.icon(tab);
            const icon = document.createElement('span'); icon.className = 'area-tab-icon';
            icon.setAttribute('aria-hidden', 'true'); icon.textContent = definition.glyph;
            if (definition.symbol) icon.dataset.icon = definition.symbol;
            item.append(icon);
        }
        item.append(label);
        if (!inMenu) {
            const arrow = document.createElement('span'); arrow.className = 'area-tab-arrow'; arrow.textContent = '▾';
            arrow.dataset.icon = 'expand_more'; arrow.setAttribute('aria-hidden', 'true'); item.append(arrow);
        }
        item.append(close);
        const signal = inMenu ? menuEvents?.signal : tabEvents.signal;
        item.addEventListener('click', event => {
            if (event.target instanceof HTMLInputElement) return;
            const wasOpen = item.getAttribute('aria-expanded') === 'true';
            const wasActive = tab.id === active;
            closeMenu();
            if (event.target instanceof Element && event.target.closest('.area-tab-close')) options.close(tab.id);
            else { options.select(tab.id); if (wasActive && !wasOpen) options.typeMenu(tab.id); }
        }, { signal });
        item.addEventListener('auxclick', event => { if (event.button === 1) { event.preventDefault(); options.close(tab.id); } }, { signal });
        item.addEventListener('dragstart', event => options.drag(event, tab.id), { signal });
        item.addEventListener('dragend', () => { closeMenu(); options.dragEnd(); }, { signal });
        function rename() {
            if (item.querySelector('input')) return;
            item.draggable = false;
            const input = document.createElement('input'); input.className = 'area-tab-name'; input.value = options.label(tab);
            input.setAttribute('aria-label', 'Tab name'); label.hidden = close.hidden = true; item.append(input); input.focus(); input.select();
            let done = false;
            /** @param {boolean} save */
            function finish(save) {
                if (done) return; done = true;
                const name = input.value.trim(); input.remove(); label.hidden = close.hidden = false; item.draggable = true;
                if (save && name) options.rename(tab.id, name);
            }
            input.addEventListener('keydown', event => {
                event.stopPropagation();
                if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault(); finish(event.key === 'Enter'); }
            }, { signal });
            input.addEventListener('blur', () => finish(true), { signal });
        }
        item.addEventListener('keydown', event => {
            if (item.getAttribute('aria-expanded') === 'true') return;
            if (event.key === 'F2') { event.preventDefault(); rename(); return; }
            if (event.key === 'Delete') { event.preventDefault(); options.close(tab.id); return; }
            if (inMenu) return;
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const index = tabs.findIndex(other => other.id === tab.id);
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 :
                (index + (event.key === 'ArrowLeft' ? -1 : 1) + tabs.length) % tabs.length;
            options.select(tabs[next].id);
            strip.querySelectorAll('button').forEach(element => { if (element.dataset.tab === tabs[next].id) element.focus(); });
        }, { signal });
        return item;
    }
    function fit() {
        if (fitting || !header.isConnected || !header.clientWidth) return;
        fitting = true;
        header.toggleAttribute('data-tabs-compact', header.clientWidth < 240);
        // Reserve space for settings, area operations and overflow. Always keep the
        // active tab visible; the other tabs retain their document order in the menu.
        const buttons = [...strip.querySelectorAll('button')];
        buttons.forEach(item => { item.hidden = false; });
        // First try the full row without charging for an overflow button that may not
        // be needed. Only reserve that button when the natural tab widths do not fit.
        overflow.hidden = true;
        const total = buttons.reduce((sum, item) => sum + item.getBoundingClientRect().width, 0);
        overflow.hidden = total <= strip.clientWidth;
        const budget = strip.clientWidth;
        const activeButton = buttons.find(item => item.dataset.tab === active);
        let used = activeButton?.getBoundingClientRect().width ?? 0;
        const hidden = [];
        for (const item of buttons) {
            if (item === activeButton) continue;
            const width = item.getBoundingClientRect().width;
            item.hidden = used + width > budget;
            if (item.hidden) hidden.push(item.dataset.tab ?? ''); else used += width;
        }
        overflow.hidden = hidden.length === 0;
        if (hidden.join('|') !== hiddenIds.join('|')) closeMenu();
        hiddenIds = hidden;
        fitting = false;
    }
    overflow.addEventListener('click', () => {
        if (menu) { closeMenu(); return; }
        menuEvents = new AbortController();
        menu = document.createElement('div'); menu.className = 'area-menu area-tab-menu'; menu.dataset.workspaceTheme = options.theme();
        menu.dataset.tabOwner = options.areaId; menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', 'Overflow editor tabs');
        for (const tab of tabs.filter(tab => hiddenIds.includes(tab.id))) menu.append(button(tab, true));
        document.body.append(menu);
        const rect = overflow.getBoundingClientRect();
        menu.style.left = `${Math.max(8, Math.min(rect.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 8))}px`;
        menu.style.top = `${Math.max(8, Math.min(rect.bottom, innerHeight - menu.offsetHeight - 8))}px`;
        overflow.setAttribute('aria-expanded', 'true'); menu.querySelector('button')?.focus();
    }, { signal: events.signal });
    window.addEventListener('pointerdown', event => {
        if (menu && event.target instanceof Node && !menu.contains(event.target) && !overflow.contains(event.target)) closeMenu();
    }, { capture: true, signal: events.signal });
    window.addEventListener('keydown', event => {
        if (!menu || !(event.target instanceof Node) || !menu.contains(event.target)) return;
        if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); closeMenu(); overflow.focus(); }
        else if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
            event.preventDefault(); event.stopImmediatePropagation();
            const buttons = [...menu.querySelectorAll('button')], index = buttons.indexOf(/** @type {HTMLButtonElement} */ (document.activeElement));
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length;
            buttons[next]?.focus();
        }
    }, { capture: true, signal: events.signal });
    window.addEventListener('blur', closeMenu, { signal: events.signal });
    const observer = new ResizeObserver(fit); observer.observe(header); observer.observe(strip);
    document.fonts.ready.then(fit);
    document.fonts.addEventListener('loadingdone', fit, { signal: events.signal });
    return {
        /** @param {EditorTab[]} next @param {string} selected */
        render(next, selected) {
            const signature = JSON.stringify(next.map(tab => [tab.id, options.label(tab), options.icon(tab)])) + selected;
            if (strip.dataset.signature !== signature) {
                tabEvents.abort(); tabEvents = new AbortController();
                closeMenu(); tabs = next; active = selected; strip.dataset.signature = signature;
                strip.replaceChildren(...tabs.map(tab => button(tab)));
            }
            strip.hidden = false; header.classList.add('has-tabs');
            header.classList.toggle('single-tab', next.length === 1);
            editorSelector.hidden = true;
            fit();
        },
        fit,
        /** @param {string} id */
        element(id) { return [...strip.querySelectorAll('button')].find(item => item.dataset.tab === id); },
        closeMenu,
        dispose() { closeMenu(); observer.disconnect(); events.abort(); tabEvents.abort(); strip.remove(); overflow.remove(); }
    };
}
