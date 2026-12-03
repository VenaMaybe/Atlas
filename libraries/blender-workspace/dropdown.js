// @ts-check
// Enhance a native select while keeping its value/change events as the application API.
// The native control remains available in themes that do not use the custom popup.
/** @type {(() => void) | null} */
let closeActiveDropdown = null;

/** @param {HTMLSelectElement} select
 * @param {{theme?: () => string, icon?: (value: string) => string | undefined, onOpen?: () => void}} [options]
 */
export function createDropdown(select, options = {}) {
    const events = new AbortController();
    const originallyHidden = select.hidden;
    const id = `workspace-dropdown-${crypto.randomUUID()}`;
    const trigger = document.createElement('button');
    trigger.type = 'button'; trigger.className = 'workspace-dropdown-trigger';
    trigger.setAttribute('role', 'combobox');
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    const value = document.createElement('span'); value.className = 'workspace-dropdown-value';
    const arrow = document.createElement('span'); arrow.dataset.icon = 'expand_more'; arrow.setAttribute('aria-hidden', 'true');
    trigger.append(value, arrow); select.after(trigger);
    let activeTrigger = /** @type {HTMLElement} */ (trigger);
    /** @type {HTMLDivElement | null} */
    let menu = null;
    /** @type {AbortController | null} */
    let popupEvents = null;
    let highlighted = -1;
    let typed = '', typedAt = 0;
    let disposed = false;
    const theme = () => options.theme?.() ?? select.closest('[data-workspace-theme]')?.getAttribute('data-workspace-theme') ?? 'blender';

    function label() {
        return select.getAttribute('aria-label') ?? ([...(select.closest('label')?.childNodes ?? [])]
            .filter(node => node.nodeType === Node.TEXT_NODE).map(node => node.textContent).join('').trim() || 'Choose an option');
    }
    function refresh() {
        if (disposed) return;
        if (menu) close(false);
        const enabled = theme() === 'visual-studio';
        const hadFocus = document.activeElement === (enabled ? select : trigger);
        select.hidden = enabled || originallyHidden;
        trigger.hidden = !enabled || originallyHidden;
        trigger.disabled = select.disabled;
        value.textContent = select.selectedOptions[0]?.label ?? '';
        trigger.setAttribute('aria-label', `${label()}: ${value.textContent}`);
        if (!enabled) close(false);
        if (hadFocus) (enabled ? trigger : select).focus({ preventScroll: true });
    }
    /** @param {boolean} [restoreFocus] */
    function close(restoreFocus = false) {
        const focusTarget = activeTrigger;
        popupEvents?.abort(); popupEvents = null;
        menu?.remove(); menu = null;
        trigger.setAttribute('aria-expanded', 'false');
        trigger.removeAttribute('aria-activedescendant');
        trigger.removeAttribute('aria-controls');
        if (activeTrigger !== trigger) {
            activeTrigger.setAttribute('aria-expanded', 'false');
            activeTrigger.removeAttribute('aria-controls'); activeTrigger.removeAttribute('aria-activedescendant');
        }
        activeTrigger = trigger;
        if (closeActiveDropdown === closeThisDropdown) closeActiveDropdown = null;
        if (restoreFocus && focusTarget.isConnected && !focusTarget.hidden) focusTarget.focus({ preventScroll: true });
    }
    const closeThisDropdown = () => close(false);
    /** @param {number} index */
    function highlight(index) {
        if (!menu || !select.options[index] || select.options[index].disabled) return;
        highlighted = index;
        for (const option of menu.children) option.classList.toggle('highlighted', option.getAttribute('data-index') === String(index));
        const option = menu.children[index];
        if (option instanceof HTMLElement) {
            activeTrigger.setAttribute('aria-activedescendant', option.id);
            option.scrollIntoView({ block: 'nearest' });
        }
    }
    /** @param {number} index */
    function choose(index) {
        const option = select.options[index];
        if (!option || option.disabled) return;
        close(true);
        if (select.selectedIndex !== index) {
            select.selectedIndex = index;
            select.dispatchEvent(new Event('change', { bubbles: true }));
        }
        refresh();
    }
    /** @param {HTMLElement} [externalTrigger] */
    function open(externalTrigger) {
        if (trigger.disabled || (!externalTrigger && trigger.hidden) || !select.options.length) return;
        closeActiveDropdown?.(); options.onOpen?.();
        activeTrigger = externalTrigger ?? trigger;
        typed = ''; typedAt = 0;
        closeActiveDropdown = closeThisDropdown;
        menu = document.createElement('div'); menu.className = 'workspace-dropdown-menu';
        menu.id = id; menu.dataset.workspaceTheme = theme();
        menu.setAttribute('role', 'listbox'); menu.setAttribute('aria-label', label());
        popupEvents = new AbortController();
        const signal = popupEvents.signal;
        for (const [index, option] of [...select.options].entries()) {
            const row = document.createElement('div'); row.className = 'workspace-dropdown-option';
            row.id = `${id}-${index}`; row.dataset.index = String(index);
            row.setAttribute('role', 'option');
            row.setAttribute('aria-selected', String(index === select.selectedIndex));
            row.setAttribute('aria-disabled', String(option.disabled));
            const symbol = options.icon?.(option.value);
            if (symbol) {
                const icon = document.createElement('span'); icon.dataset.icon = symbol; icon.setAttribute('aria-hidden', 'true'); row.append(icon);
            }
            const text = document.createElement('span'); text.textContent = option.label; row.append(text);
            row.addEventListener('pointermove', () => highlight(index), { signal });
            row.addEventListener('pointerdown', event => event.preventDefault(), { signal });
            row.addEventListener('click', () => choose(index), { signal });
            menu.append(row);
        }
        document.body.append(menu);
        const bounds = activeTrigger.getBoundingClientRect();
        menu.style.minWidth = `${Math.min(Math.max(bounds.width, 160), window.innerWidth - 16)}px`;
        menu.style.left = `${Math.max(8, Math.min(bounds.left, window.innerWidth - menu.offsetWidth - 8))}px`;
        menu.style.top = `${Math.max(8, bounds.bottom + menu.offsetHeight + 2 > window.innerHeight ? bounds.top - menu.offsetHeight - 1 : bounds.bottom + 1)}px`;
        activeTrigger.setAttribute('aria-controls', id); activeTrigger.setAttribute('aria-expanded', 'true');
        activeTrigger.focus({ preventScroll: true });
        if (externalTrigger) externalTrigger.addEventListener('keydown', handleKey, { signal });
        highlight(select.selectedIndex >= 0 ? select.selectedIndex : [...select.options].findIndex(option => !option.disabled));
        window.addEventListener('pointerdown', event => {
            if (event.target instanceof Node && !activeTrigger.contains(event.target) && !menu?.contains(event.target)) close(false);
        }, { capture: true, signal });
        window.addEventListener('resize', closeThisDropdown, { signal });
        window.addEventListener('blur', closeThisDropdown, { signal });
        window.addEventListener('scroll', event => {
            if (event.target instanceof Node && event.target !== menu && !menu?.contains(event.target)) close(false);
        }, { capture: true, signal });
    }
    trigger.addEventListener('click', event => { event.preventDefault(); if (menu) close(true); else open(); }, { signal: events.signal });
    /** @param {KeyboardEvent} event */
    function handleKey(event) {
        if (event.ctrlKey || event.metaKey) return;
        if (event.key === 'Tab') { close(false); return; }
        const handled = ['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' ', 'Escape'].includes(event.key) || event.key.length === 1;
        if (!handled) return;
        event.preventDefault(); event.stopPropagation();
        if (event.key === 'Escape') { close(true); return; }
        if (event.key === 'Enter' || event.key === ' ') { if (menu) choose(highlighted); else open(); return; }
        if (!menu) open();
        const available = [...select.options].map((option, index) => option.disabled ? -1 : index).filter(index => index >= 0);
        if (!available.length) return;
        if (event.key === 'Home') highlight(available[0]);
        else if (event.key === 'End') highlight(available[available.length - 1]);
        else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            const step = event.key === 'ArrowDown' ? 1 : -1;
            const current = available.indexOf(highlighted);
            highlight(available[current < 0 ? step > 0 ? 0 : available.length - 1 : (current + step + available.length) % available.length]);
        } else {
            typed = Date.now() - typedAt < 700 ? typed + event.key.toLowerCase() : event.key.toLowerCase(); typedAt = Date.now();
            const match = available.find(index => select.options[index].label.toLowerCase().startsWith(typed));
            if (match !== undefined) highlight(match);
        }
    }
    trigger.addEventListener('keydown', handleKey, { signal: events.signal });
    select.addEventListener('change', refresh, { signal: events.signal });
    const observer = new MutationObserver(refresh);
    observer.observe(select, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['disabled'] });
    refresh();
    return { refresh, open, close: closeThisDropdown, dispose() {
        close(false); disposed = true; observer.disconnect(); events.abort();
        trigger.remove(); select.hidden = originallyHidden;
    } };
}
