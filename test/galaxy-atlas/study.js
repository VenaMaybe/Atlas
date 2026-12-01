// @ts-check
import { defaultStructure } from './density.js';
import { defaultAppearance } from './appearance.js';
import { fieldFromStructure, sampleField, readField, maxEdits } from './field.js';
import { readStudy } from './studyData.js';

/** Shared serializable model. No textures, renderers or GPU state live here.
 * @param {(message:string) => void} [report] */
export function createStudy(report = () => {}) {
    let structure = { ...defaultStructure }, appearance = { ...defaultAppearance };
    let field = fieldFromStructure(structure); field.detail.strength = 0.4;
    let revision = 0;
    /** @typedef {{field:import('./field.js').Field,structure:import('./density.js').Structure}} State */
    /** @type {{label:string,before:State,after:State}[]} */const history=[];
    /** @type {{label:string,before:State,after:State}[]} */const future=[];
    /** @type {{label:string,before:State}|null} */let transaction=null;
    const capture=()=>({field,structure});
    /** @param {State} state */function restore(state){field=state.field;structure=state.structure;changed();}
    /** @param {string} label */function beginEdit(label){if(transaction)commitEdit();transaction={label,before:capture()};}
    function commitEdit(){if(!transaction)return;const after=capture();if(after.field!==transaction.before.field||after.structure!==transaction.before.structure){history.push({...transaction,after});if(history.length>32)history.shift();future.length=0;}transaction=null;notify();}
    function cancelEdit(){if(!transaction)return;const before=transaction.before;transaction=null;restore(before);}
    /** @param {string} label @param {()=>void} action */function operation(label,action){const own=!transaction;if(own)beginEdit(label);try{action();if(own)commitEdit();}catch(error){if(own)transaction=null;throw error;}}
    /** @type {number[]} */
    const strokes = [];
    /** @type {Set<() => void>} */
    const listeners = new Set();
    const notify = () => { for (const listener of listeners) listener(); };
    const changed = () => { revision++; notify(); };
    return {
        report,beginEdit,commitEdit,cancelEdit,
        get editing(){return !!transaction;},get canUndo(){return !!transaction||history.length>0;},get canRedo(){return future.length>0;},
        undo(){if(transaction){cancelEdit();return;}const item=history.pop();if(item){future.push(item);restore(item.before);}},
        redo(){if(transaction)return;const item=future.pop();if(item){history.push(item);restore(item.after);}},
        get structure() { return structure; }, get appearance() { return appearance; }, get field() { return field; }, get revision() { return revision; },
        /** @param {import('./field.js').Vector} p @param {number} [footprint] */
        sampleDensity(p, footprint = 0) { return sampleField(field, p, footprint); },
        /** @param {() => void} listener */
        subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
        /** Template sliders replace primitive dimensions, retaining component transforms, weights and edits.
         * @param {Partial<import('./density.js').Structure>} patch */
        shape(patch) {
            operation('Template parameters',()=>{
            const next = { ...structure, ...patch }, template = fieldFromStructure(next);
            const previousTemplate = fieldFromStructure(structure);
            for (const c of template.components) {
                const existing = field.components.find(old => old.id === c.id && old.kind === c.kind);
                const previous = previousTemplate.components.find(old => old.id === c.id && old.kind === c.kind);
                if (existing && previous) {
                    c.parameters = /** @type {import('./field.js').Component['parameters']} */ (c.parameters.map((value, i) => value === previous.parameters[i] ? existing.parameters[i] : value));
                    Object.assign(c, { enabled: existing.enabled, density: existing.density, center: existing.center, rotation: existing.rotation, scale: existing.scale });
                }
            }
            template.components.push(...field.components.filter(c => !previousTemplate.components.some(old => old.id === c.id)));
            const validated=readField({ ...template, detail: field.detail, edits: field.edits });field={...validated,edits:field.edits};structure = next; changed();
            });
        },
        /** @param {string} id @param {Partial<import('./field.js').Component>} patch */
        component(id, patch) {
            operation('Edit component',()=>{
            if (!field.components.some(c => c.id === id)) throw Error('Unknown density component.');
            const validated=readField({ ...field, components: field.components.map(c => c.id === id ? { ...c, ...patch } : c) });
            field={...field,components:field.components.map(c=>c.id===id?/** @type {import('./field.js').Component} */(validated.components.find(c=>c.id===id)):c)}; changed();
            });
        },
        /** @param {import('./field.js').Component} component */
        addComponent(component){operation('Add component',()=>{const validated=readField({...field,components:[...field.components,component]});field={...field,components:[...field.components,/** @type {import('./field.js').Component} */(validated.components.at(-1))]};changed();});},
        /** @param {string} id */
        deleteComponent(id){operation('Delete component',()=>{field={...field,components:field.components.filter(c=>c.id!==id)};changed();});},
        /** @param {string} id */
        duplicateComponent(id){const source=field.components.find(c=>c.id===id);if(!source)throw Error('Unknown component.');const next={...structuredClone(source),id:crypto.randomUUID(),name:source.name+' copy'};operation('Duplicate component',()=>{const validated=readField({...field,components:[...field.components,next]});field={...field,components:validated.components};changed();});return next.id;},
        /** @param {import('./field.js').Component[]} components @param {boolean} [replace] */
        installTemplate(components,replace=false){operation(replace?'Clear components':'Add construction template',()=>{const validated=readField({...field,components:replace?components:[...field.components,...components]});field={...field,components:validated.components};changed();});},
        /** @param {string} id @param {import('./field.js').Component[]} components */
        convertComponent(id,components){operation('Convert spiral to curves',()=>{const validated=readField({...field,components:[...field.components.filter(c=>c.id!==id),...components]});field={...field,components:validated.components};changed();});},
        /** @param {Partial<import('./field.js').Detail>} patch */
        detail(patch) {operation('Procedural detail',()=>{const validated=readField({ ...field, detail: { ...field.detail, ...patch } });field={...field,detail:validated.detail};changed();}); },
        /** @param {Partial<import('./appearance.js').Appearance>} patch */
        style(patch) { appearance = { ...appearance, ...patch }; notify(); },
        beginStroke() { strokes.push(field.edits.length);beginEdit('Paint density'); },
        endStroke:commitEdit,
        /** @param {import('./density.js').Brush} brush */
        paint(brush) {
            if (field.edits.length >= maxEdits) { report(`Brush limit reached (${maxEdits.toLocaleString()}). Undo or clear painting to continue. Existing edits are intact.`); return false; }
            // Validate just the new kernel; the existing definition is already validated.
            readField({ ...field, components: [], edits: [brush] });
            field = { ...field, edits: [...field.edits, { ...brush }] }; changed(); return true;
        },
        undoStroke() {if(transaction?.label==='Paint density'){cancelEdit();strokes.pop();return;}if(history.at(-1)?.label==='Paint density'){const item=history.pop();if(item){future.push(item);restore(item.before);}strokes.pop();return;}const count = strokes.pop(); if (count !== undefined) {field = { ...field, edits: field.edits.slice(0, count) }; changed(); } },
        clearPaint() {operation('Clear painting',()=>{field = { ...field, edits: [] }; strokes.length = 0; changed();}); },
        snapshot() { return structuredClone({ version: 3, kind: 'galaxy-material-study', template: structure, appearance, field }); },
        /** Version 1 recipe/brush saves migrate without losing authored marks. @param {unknown} value */
        load(value) {
            const loaded = readStudy(value);
            structure = loaded.template; appearance = loaded.appearance; field = loaded.field; strokes.length = 0;transaction=null;history.length=0;future.length=0;changed();
        },
        dispose() { listeners.clear(); }
    };
}
