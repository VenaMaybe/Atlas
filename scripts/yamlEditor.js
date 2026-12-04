// @ts-check
import { formatSceneYAML } from "./yamlFormat.js";
import { getElement as lookupElement, getInput as lookupInput } from "./uiElements.js";

// A small worldbuilding outline; the scene starts empty until the user writes or opens one.
const sampleYAML = `Locations:
    - name: Gelidum System
      type: [Group, Star System]
      info: "Home of the twin planets"
      contains:
        - name: Dawn
          type: [Star, Main]
          info: ""
        - name: Caelifer
          type: [Planet, Gas Giant]
          info: "A gas giant with inhabited moons"
          contains:
            - name: Aurion
              type: [Moon]
              info: "A giant moon"
    - name: Far Space
      type: [Label]
      info: "Starless space"
`;
const storageKey = "starmap.yaml-editor.previous";

/** @typedef {{wrap?:boolean,onWrapChange?:(wrap:boolean)=>void}} YAMLEditorPresentation */
/** Ace presentation and file tools. Scene synchronization is injected by yamlSceneController.
 * @param {YAMLEditorPresentation & {onChange?: (delta: import('ace-builds').Ace.Delta) => void, onBlur?: () => void, undo?: () => void, redo?: () => void, format?: () => void, fullscreen?: () => void, validate?:()=>string, storageKey?:string, readOnly?:boolean, filename?:string}} [callbacks]
 * @param {Document | HTMLElement} [root]
 */
export function createYAMLEditor(callbacks = {}, root = document) {
    const getElement = (/** @type {string} */ id) => lookupElement(id, root);
    const getInput = (/** @type {string} */ id) => lookupInput(id, root);
    const panel = getElement("yaml-panel");
    const input = getElement("yaml-input");
    const feedback = getElement("yaml-feedback");
    const validationPanel = getElement("yaml-validation");
    const fileInput = getInput("yaml-file");
    const events = new AbortController();
    const libraries = /** @type {Window & {ace?: typeof import('ace-builds'), YAML?: {parse: (text: string) => unknown}}} */ (window);
    if (!libraries.ace || !libraries.YAML) throw new Error("YAML editor dependencies could not load.");
    const ace = libraries.ace;
    const parser = libraries.YAML;
    ace.config.set("basePath", new URL("../node_modules/ace-builds/src-noconflict/", import.meta.url).href);
    const editor = ace.edit(input);
    editor.setReadOnly(callbacks.readOnly??false);
    const previousKey=callbacks.storageKey??storageKey;
    let fontSize = 16;
    let filename = callbacks.filename??"worldbuilding.yaml";
    let toastTimer = 0;
    let disposed = false;
    /** @type {import('ace-builds').Ace.Editor | null} */
    let output = null;
    /** @type {{x: number, y: number, position: string, overflow: string, top: string, left: string, width: string, placeholder: HTMLElement} | null} */
    let fullscreen = null;

    // Source defaults: TextMate, four-space tabs, wrapped lines, 16px default Ace font.
    editor.setTheme("ace/theme/textmate");
    editor.session.setMode("ace/mode/yaml");
    editor.session.setUseWorker(false);
    editor.setFontSize(fontSize);
    editor.setOptions({ showPrintMargin: false, placeholder: "Paste or type your data here....",
        tabSize: 4, useSoftTabs: true, wrap: callbacks.wrap??true, scrollSpeed: 2, scrollPastEnd: 0,
        animatedScroll: false, customScrollbar: false });
    panel.querySelector('[data-yaml-action="wrap"]')?.setAttribute('aria-pressed', String(editor.session.getUseWrapMode()));
    input.querySelector("textarea")?.setAttribute("aria-label", "YAML input");
    editor.setValue("", -1);

    /** Reference notification behavior, for file/clipboard failures rather than YAML syntax errors.
     * @param {string} message @param {boolean} [error]
     */
    function report(message, error = false) {
        clearTimeout(toastTimer);
        feedback.hidden = false;
        feedback.textContent = message;
        feedback.dataset.error = String(error);
        toastTimer = window.setTimeout(() => { feedback.hidden = true; }, 2000);
    }

    function updateStatus() {
        const cursor = editor.getCursorPosition();
        getElement("yaml-position").textContent = `Ln: ${cursor.row + 1} Col: ${cursor.column}`;
        const text = editor.getValue();
        // Match the reference's StringSize count (one byte per ASCII character,
        // two per non-Latin-1 UTF-16 code unit), including its size formatting.
        const bytes = text.length + (text.match(/[\u0100-\uFFFF]/g)?.length ?? 0);
        getElement("yaml-size").textContent = `size: ${bytes < 1024 ? `${bytes} B` : `${Number((bytes / 1024).toFixed(2))} KB`}`;
    }

    function validate() {
        validationPanel.hidden = false;
        if (!output) {
            output = ace.edit(getElement("yaml-output"));
            output.setTheme("ace/theme/textmate");
            output.session.setMode("ace/mode/yaml");
            output.session.setUseWorker(false);
            output.setFontSize(16);
            output.setOptions({ showPrintMargin: false, wrap: editor.session.getUseWrapMode() });
            getElement("yaml-output").querySelector("textarea")?.setAttribute("aria-label", "YAML validation output");
        }
        output.resize();
        const text = editor.getValue();
        if (!text.trim()) return;
        try {
            if(callbacks.validate){output.setValue(callbacks.validate(),1);return;}
            parser.parse(text);
            output.setValue("YAML is Valid", 1);
        } catch (error) {
            const failure = /** @type {{message?: string, parsedLine?: number, snippet?: string}} */ (error);
            // Same parser/version, field order and message format as validateYAML().
            output.setValue(`YAML is Not Valid \nError Message:->${failure.message}\nLine no:->${failure.parsedLine}\nSnippet:->${failure.snippet}`, 1);
        }
    }

    function save() {
        const url = URL.createObjectURL(new Blob([editor.getValue()], { type: "application/yaml" }));
        const link = document.createElement("a");
        link.href = url; link.download = filename; link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    /** Fullscreen is a fixed page overlay, not the browser Fullscreen API. */
    function toggleFullscreen() {
        const button = panel.querySelector('[data-yaml-action="fullscreen"]');
        if (fullscreen) {
            const previous = fullscreen;
            fullscreen = null;
            panel.classList.remove("yaml-fullscreen");
            Object.assign(document.body.style, { position: previous.position, overflow: previous.overflow,
                top: previous.top, left: previous.left, width: previous.width });
            previous.placeholder.remove();
            window.scrollTo(previous.x, previous.y);
            button?.querySelector("i")?.replaceChildren("open_in_full");
            button?.setAttribute("title", "FullScreen");
        } else {
            const x = window.scrollX;
            const y = window.scrollY;
            const placeholder = document.createElement("div");
            placeholder.style.height = `${panel.getBoundingClientRect().height}px`;
            placeholder.style.flex = getComputedStyle(panel).flex;
            panel.before(placeholder);
            const body = document.body.style;
            fullscreen = { x, y, position: body.position,
                overflow: body.overflow, top: body.top, left: body.left, width: body.width, placeholder };
            Object.assign(body, { position: "fixed", overflow: "hidden", width: "100%",
                top: `${-y}px`, left: `${-x}px` });
            panel.classList.add("yaml-fullscreen");
            button?.querySelector("i")?.replaceChildren("close_fullscreen");
            button?.setAttribute("title", "Close FullScreen");
        }
        editor.resize();
    }

    /** @param {string} action */
    async function run(action) {
        try {
            switch (action) {
                case "history": {
                    const previous = localStorage.getItem(previousKey);
                    if (previous?.trim()) editor.setValue(previous, 1);
                    editor.focus(); break;
                }
                case "open": fileInput.click(); break;
                case "save": save(); break;
                case "format": {
                    if (callbacks.format) { callbacks.format(); editor.focus(); break; }
                    const selection = editor.selection.toJSON();
                    editor.session.setValue(formatSceneYAML(editor.getValue()));
                    editor.selection.fromJSON(selection); editor.focus(); break;
                }
                case "validate": validate(); break;
                case "close-validation": validationPanel.hidden = true; break;
                case "clear": editor.setValue("", -1); editor.focus(); break;
                case "sample": editor.setValue(sampleYAML, 1); editor.focus(); break;
                case "copy": {
                    const text = editor.getValue();
                    if (navigator.clipboard) await navigator.clipboard.writeText(text);
                    else {
                        const temporary = document.createElement("textarea");
                        temporary.value = text; document.body.append(temporary); temporary.select();
                        document.execCommand("copy"); temporary.remove(); editor.focus();
                    }
                    const icon = panel.querySelector('[data-yaml-action="copy"] i');
                    icon?.replaceChildren("check");
                    window.setTimeout(() => { if (!disposed) icon?.replaceChildren("content_copy"); }, 500);
                    report("Copied to Clipboard"); break;
                }
                case "fullscreen": if (callbacks.fullscreen) callbacks.fullscreen(); else toggleFullscreen(); break;
                case "larger": fontSize = fontSize <= 40 ? fontSize + 4 : 12; editor.setFontSize(fontSize); break;
                case "smaller": if (fontSize > 10) fontSize -= 4; editor.setFontSize(fontSize); break;
                case "wrap": {
                    const wrap = !editor.session.getUseWrapMode();
                    editor.session.setUseWrapMode(wrap); output?.session.setUseWrapMode(wrap);
                    panel.querySelector('[data-yaml-action="wrap"]')?.setAttribute('aria-pressed', String(wrap));
                    callbacks.onWrapChange?.(wrap);
                    editor.resize(); output?.resize(); break;
                }
            }
        } catch (error) { report(error instanceof Error ? error.message : String(error), true); }
    }

    panel.addEventListener("click", event => {
        const button = event.target instanceof Element ? event.target.closest("[data-yaml-action]") : null;
        if (button instanceof HTMLElement) void run(button.dataset.yamlAction ?? "");
    }, { signal: events.signal });
    panel.addEventListener("keydown", event => {
        const modifier = event.ctrlKey || event.metaKey;
        const inOutput = event.target instanceof Element && !!event.target.closest('[data-yaml-element="yaml-output"], #yaml-output');
        // Keep Select All and Save local to the editor, even when hosted beside app shortcuts.
        if (modifier && event.key.toLowerCase() === "a") {
            (inOutput && output ? output : editor).selectAll();
            event.preventDefault(); event.stopPropagation();
        } else if (modifier && (event.key.toLowerCase() === "z" || event.key.toLowerCase() === "y") && callbacks.undo && !inOutput) {
            if (event.shiftKey || event.key.toLowerCase() === "y") callbacks.redo?.();
            else callbacks.undo();
            event.preventDefault(); event.stopPropagation();
        } else if (modifier && event.key.toLowerCase() === "s") {
            save(); event.preventDefault(); event.stopPropagation();
        }
    }, { capture: true, signal: events.signal });
    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && fullscreen) {
            toggleFullscreen(); event.preventDefault(); event.stopImmediatePropagation();
        }
    }, { capture: true, signal: events.signal });
    fileInput.addEventListener("change", async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        try {
            const text = await file.text();
            if (disposed) return;
            filename = /\.ya?ml$/i.test(file.name) ? file.name : file.name.replace(/\.[^.]+$/, "") + ".yaml";
            editor.setValue(text, 1); editor.focus();
        } catch (error) { report(String(error), true); }
        finally { fileInput.value = ""; }
    }, { signal: events.signal });

    let settingText = false;
/** @param {import('ace-builds').Ace.Delta} delta */
    function onChange(delta) {
        updateStatus();
        if (!settingText) callbacks.onChange?.(delta);
        // Same Ace YAML worker as the original: gutter annotations and hover errors.
        if (editor.getValue().length) {
            editor.session.setUseWorker(true);
            if(!settingText)try { localStorage.setItem(previousKey, editor.getValue()); } catch { /* Storage can be disabled. */ }
        }
    }
    editor.on("change", onChange);
    const onBlur = () => callbacks.onBlur?.();
    editor.on("blur", onBlur);
    editor.selection.on("changeCursor", updateStatus);
    const observer = new ResizeObserver(() => { editor.resize(); output?.resize(); });
    observer.observe(input);
    updateStatus();
    editor.focus();

    return {
        /** @param {boolean} readOnly */setReadOnly(readOnly){editor.setReadOnly(readOnly);},
        getText: () => editor.getValue(),
        resize() { editor.resize(); output?.resize(); },
        /** Replace text without moving the caret to the beginning or creating a second undo history. @param {string} text */
        setText(text) {
            if (text === editor.getValue()) return;
            const selection = editor.selection.toJSON();
            const scroll = editor.session.getScrollTop();
            settingText = true;
            try { editor.session.setValue(text); editor.selection.fromJSON(selection); editor.session.setScrollTop(scroll); }
            finally { settingText = false; }
        },
        dispose() {
        if (fullscreen) toggleFullscreen();
        disposed = true; events.abort(); observer.disconnect(); clearTimeout(toastTimer);
        editor.off("change", onChange); editor.off("blur", onBlur); editor.selection.off("changeCursor", updateStatus);
        editor.session.setUseWorker(false); editor.destroy(); output?.destroy();
    } };
}
