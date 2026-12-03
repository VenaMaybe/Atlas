// @ts-check
import { parseDocument, isMap, isSeq } from 'yaml';
import { formatSceneDocument, formatSceneYAML } from "./yamlFormat.js";
import { projectFromYAML, yamlFromProject } from './yamlScene.js';
import { createCoordinateResolver } from './celestialScene.js';
import { convertDistance } from './units.js';

/** @typedef {import('./projectData.js').Project} Project */
/** @typedef {{node: import('yaml').YAMLMap, path: number[], parent: string, offset: number}} OutlineEntry */
const metadata = ['id', 'position', 'primaries', 'display'];
const key = (/** @type {number[]} */ path) => path.join('.');

/** Parse the outline and retain source locations for identity tracking. @param {string} text */
export function readOutline(text) {
    const doc = parseDocument(text || 'Locations: []\n', { keepSourceTokens: true });
    if (doc.errors.length) throw new Error(doc.errors[0].message);
    doc.toJS({ maxAliasCount: 0 });
    const root = isMap(doc.contents) ? doc.contents.get('Locations', true) : null;
    if (!isSeq(root)) throw new Error('Start with Locations: followed by a list.');
    /** @type {OutlineEntry[]} */
    const entries = [];
    /** @param {import('yaml').YAMLSeq} list @param {number[]} parent */
    function walk(list, parent) {
        list.items.forEach((node, index) => {
            if (!isMap(node)) throw new Error('Every location needs a name and type.');
            const path = [...parent, index];
            entries.push({ node, path, parent: key(parent), offset: node.range?.[0] ?? 0 });
            const children = node.get('contains', true);
            if (isSeq(children)) walk(children, path);
        });
    }
    walk(root, []);
    return { doc, entries };
}

/** Restore internal IDs to an outline without adding them to the editor. @param {Project} project */
function internalOutline(project) {
    const parsed = readOutline(project.sceneYAML ?? '');
    const bindings = new Map(project.sceneBindings?.map(binding => [key(binding.path), binding.id]));
    for (const entry of parsed.entries) {
        const id = bindings.get(key(entry.path));
        if (id) entry.node.set('id', id);
    }
    return parsed.doc.toString({ indent: 4, lineWidth: 0 });
}

/** Explicit portable export, including IDs and parent-relative positions. @param {Project} project */
export function exportSceneYAML(project) { return yamlFromProject(project, internalOutline(project)); }

/** Move editor bookkeeping into project records and path bindings. @param {Project} project @param {string} fullText */
function cleanDocument(project, fullText, previousText = project.sceneYAML ?? '') {
    const { doc, entries } = readOutline(fullText);
    const sceneBindings = entries.map(entry => ({ path: entry.path, id: String(entry.node.get('id')) }));
    for (const entry of entries) for (const field of metadata) entry.node.delete(field);
    let text = formatSceneDocument(doc);
    // Map placement should not reformat an otherwise unchanged outline.
    const previous = readOutline(previousText);
    for (const entry of previous.entries) for (const field of metadata) entry.node.delete(field);
    const previouslyClean = !readOutline(previousText).entries.some(entry => metadata.some(field => entry.node.has(field)));
    if (previouslyClean && previousText === formatSceneYAML(previousText) &&
        JSON.stringify(previous.doc.toJS()) === JSON.stringify(doc.toJS())) text = previousText;
    return { ...project, sceneYAML: text, sceneBindings };
}

/** Synchronize forms/map changes and migrate existing projects to clean outlines. @param {Project} project */
export function synchronizeOutline(project) {
    const full = exportSceneYAML(project);
    const { sceneBindings, ...base } = project;
    return cleanDocument(projectFromYAML(full, base), full, project.sceneYAML ?? '');
}

/** Ambiguous pasted/replaced entries need an explicit identity choice. */
export class OutlineMatchError extends Error {
    /** @param {string} name @param {string} path @param {{id: string, name: string}[]} candidates */
    constructor(name, path, candidates) {
        super(`Is "${name}" a renamed object or a new one? Choose below to keep its placement safe.`);
        this.path = path;
        this.candidates = candidates;
    }
}

/** Interpret clean YAML while retaining matched objects' placement and identity.
 * @param {string} text @param {Project} base
 * @param {Map<number, string>} [hints] IDs tracked through ordinary text edits, by source offset.
 * @param {Map<string, string | null>} [choices] Explicit resolutions for ambiguous pasted entries.
 */
export function projectFromOutline(text, base, hints = new Map(), choices = new Map()) {
    const { doc, entries } = readOutline(text);
    const old = readOutline(exportSceneYAML(base)).entries;
    const oldById = new Map(old.map(entry => [String(entry.node.get('id')), entry]));
    const entities = new Map([...base.celestialGroups, ...base.celestialObjects].map(entity => [entity.id, entity]));
    const used = new Set();
    const assigned = new Map();
    const hadMetadata = entries.some(entry => metadata.some(field => entry.node.has(field)));
    const nameOf = (/** @type {OutlineEntry} */ entry) => String(entry.node.get('name'));
    // Explicit imported IDs and tracked text edits take precedence over names.
    for (const entry of entries) {
        const explicit = entry.node.get('id');
        const hint = hints.get(entry.offset);
        const id = typeof explicit === 'string' ? explicit : hint && entities.has(hint) ? hint : undefined;
        if (id) {
            if (used.has(id)) throw new Error('Duplicate object identity. Give each location its own entry.');
            assigned.set(key(entry.path), id); used.add(id);
        }
    }
    // Unique names also survive cut/paste, reordering, and moving between parents.
    for (const entry of entries) {
        if (assigned.has(key(entry.path))) continue;
        const matches = old.filter(previous => nameOf(previous) === nameOf(entry) && !used.has(String(previous.node.get('id'))));
        const sameName = entries.filter(next => nameOf(next) === nameOf(entry) && !assigned.has(key(next.path)));
        if (matches.length === 1 && sameName.length === 1) {
            const id = String(matches[0].node.get('id'));
            assigned.set(key(entry.path), id); used.add(id);
        }
    }
    for (const entry of entries) {
        const path = key(entry.path);
        if (assigned.has(path)) continue;
        const parentId = assigned.get(entry.parent) ?? null;
        const candidates = old.filter(previous => {
            const id = String(previous.node.get('id'));
            const entity = entities.get(id);
            return !used.has(id) && entity?.parentGroupId === parentId;
        });
        let id = choices.get(path);
        if (!choices.has(path) && candidates.length) {
            throw new OutlineMatchError(nameOf(entry), path, candidates.map(previous => ({
                id: String(previous.node.get('id')), name: nameOf(previous)
            })));
        }
        if (id && (!entities.has(id) || used.has(id))) throw new Error('That object is already matched to another entry.');
        id ??= crypto.randomUUID();
        assigned.set(path, id); used.add(id);
    }
    const resolver = createCoordinateResolver(base);
    for (const entry of entries) {
        const id = assigned.get(key(entry.path));
        entry.node.set('id', id);
        const previous = oldById.get(id);
        const entity = entities.get(id);
        if (!previous || !entity) continue;
        const parentId = assigned.get(entry.parent) ?? null;
        if (!entry.node.has('position') && entity.placed !== false) {
            const position = previous.node.get('position', true);
            if (isMap(position)) {
                const value = position.toJSON();
                if (parentId !== entity.parentGroupId) {
                    const world = resolver.positionOf(id);
                    const origin = parentId && entities.has(parentId) ? resolver.positionOf(parentId) : { x: 0, y: 0, z: 0 };
                    for (const axis of /** @type {const} */ (['x','y','z'])) value[axis] = convertDistance(world[axis] - origin[axis], resolver.rootUnit, value.unit);
                }
                entry.node.set('position', doc.createNode(value));
            }
        }
        for (const field of ['primaries', 'display']) {
            if (!entry.node.has(field) && previous.node.has(field)) {
                let value = previous.node.get(field, true)?.toJSON();
                if (field === 'primaries' && Array.isArray(value)) {
                    const descendants = entries.filter(child => child.path.length > entry.path.length && entry.path.every((index, i) => child.path[i] === index));
                    const descendantIds = new Set(descendants.map(child => assigned.get(key(child.path))));
                    value = value.filter(primary => descendantIds.has(primary));
                }
                entry.node.set(field, doc.createNode(value));
            }
        }
    }
    const full = doc.toString({ indent: 4, lineWidth: 0 });
    const { sceneBindings, ...rawBase } = base;
    const result = cleanDocument(projectFromYAML(full, rawBase), full);
    if (!hadMetadata) result.sceneYAML = text;
    return result;
}

/** Track map-node offsets through Ace deltas; removed nodes lose their hints.
 * @param {string} text @param {import('./projectData.js').SceneBinding[]} bindings
 */
export function createOutlineTracker(text, bindings) {
    const byPath = new Map(bindings.map(binding => [key(binding.path), binding.id]));
    let positions = readOutline(text).entries.flatMap(entry => {
        const id = byPath.get(key(entry.path));
        return id ? [{ offset: entry.offset, id }] : [];
    });
    let source = text;
    return {
        /** @param {import('ace-builds').Ace.Delta} delta @param {string} updated */
        change(delta, updated) {
            const lines = source.split('\n');
            const offset = lines.slice(0,delta.start.row).reduce((sum,line)=>sum+line.length+1,0) + delta.start.column;
            const length = delta.lines.join('\n').length;
            if (delta.action === 'remove') positions = positions.filter(item => item.offset < offset || item.offset >= offset + length);
            for (const item of positions) {
                if (item.offset >= offset) item.offset += delta.action === 'insert' ? length : -length;
            }
            source = updated;
        },
        /** Restore tracked identities with a shared draft, even if its YAML is incomplete.
         * @param {string} updated @param {[number,string][]} hints */
        restore(updated,hints){source=updated;positions=hints.map(([offset,id])=>({offset,id}));},
        hints: () => new Map(positions.map(item=>[item.offset,item.id]))
    };
}
