// @ts-check
/** Presentation-only tile shelves. Callers own selection, commands and drag payloads.
 * @param {string} label @param {string} [className] */
export function createTileShelf(label, className = '') {
    const shelf = document.createElement('div');
    shelf.className = `tile-shelf ${className}`.trim();
    shelf.setAttribute('role', 'group'); shelf.setAttribute('aria-label', label);
    return shelf;
}

/** @param {{label: string, preview: HTMLElement, title?: string, className?: string, draggable?: boolean, detail?: HTMLElement}} options */
export function createTileOption({label, preview, title, className = '', draggable = true, detail}) {
    const button = document.createElement('button');
    button.type = 'button'; button.className = `tile-option ${className}`.trim();
    button.draggable = draggable; button.title = title ?? label;
    button.setAttribute('aria-pressed', 'false');
    preview.classList.add('tile-preview'); preview.setAttribute('aria-hidden', 'true');
    const caption = document.createElement('span'); caption.className = 'tile-caption'; caption.textContent = label;
    button.append(preview, caption); if (detail) button.append(detail);
    return button;
}
