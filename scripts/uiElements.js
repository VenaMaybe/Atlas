// @ts-check
/** Checked HTML lookups keep panel code focused on its form, with useful missing-element errors. */

/** @param {string} id */
export function getElement(id) {
    const element = document.getElementById(id);
    if (!element) throw new Error(`Missing editor element: ${id}`);
    return element;
}

/** @param {string} id */
export function getInput(id) {
    const element = getElement(id);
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
