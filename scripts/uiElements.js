// @ts-check
/** Checked HTML lookups keep panel code focused on its form, with useful missing-element errors. */

/** @param {string} id @param {Document | HTMLElement} [root] */
export function getElement(id, root = document) {
    const element = root.querySelector(`[data-yaml-element="${id}"], #${id}`);
    if (!element) throw new Error(`Missing editor element: ${id}`);
    return /** @type {HTMLElement} */ (element);
}

/** @param {string} id @param {Document | HTMLElement} [root] */
export function getInput(id, root = document) {
    const element = getElement(id, root);
    if (!(element instanceof HTMLInputElement)) throw new Error(`Expected input: ${id}`);
    return element;
}

/** @param {string} id */
export function getTextarea(id) {
    const element = getElement(id);
    if (!(element instanceof HTMLTextAreaElement)) throw new Error(`Expected textarea: ${id}`);
    return element;
}

/** @param {string} id */
export function getButton(id) {
    const element = getElement(id);
    if (!(element instanceof HTMLButtonElement)) throw new Error(`Expected button: ${id}`);
    return element;
}
