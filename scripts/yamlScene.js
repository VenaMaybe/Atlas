// @ts-check
import { parseDocument, isMap, isSeq, isScalar, YAMLMap, YAMLSeq } from "yaml";
import { emptyProject, validateProject, unknownProperties, CUSTOM_AXES } from "./projectData.js";
import { createCoordinateResolver } from "./celestialScene.js";
import { formatSceneDocument } from "./yamlFormat.js";
import { placementBehavior } from "./entityPlacement.js";
import { convertDistance, isDistanceUnit } from "./units.js";
import { templateGalaxy } from '../libraries/galaxy/definition.js';

/** YAML is an outline, with optional parent-relative positions. This module has no UI.
 * @typedef {import('./projectData.js').Project} Project
 * @typedef {import('./projectData.js').CelestialEntity} Entity
 */

/** @param {string[]} tags @returns {{kind: 'celestialGroup', type: import('./projectData.js').GroupType} | {kind: 'celestialObject', type: import('./projectData.js').ObjectType}} */
function classify(tags) {
    const has = (/** @type {string} */ tag) => tags.some(value => value.toLowerCase().replace(/[\s_-]/g, '') === tag);
    if (has('galaxy')) return { kind: 'celestialGroup', type: 'galaxy' };
    if (has('group') || has('starsystem') || has('stellarsystem') || has('planetarysystem')) return { kind: 'celestialGroup',
        type: has('starsystem') || has('stellarsystem') ? 'stellarSystem' : has('planetarysystem') ? 'planetarySystem' : has('association') ? 'association' : 'custom' };
    for (const type of /** @type {import('./projectData.js').ObjectType[]} */ (['label', 'star', 'moon', 'planet', 'brownDwarf', 'smallBody'])) {
        if (has(type.toLowerCase())) return { kind: 'celestialObject', type };
    }
    if (has('gasgiant')) return { kind: 'celestialObject', type: 'planet' };
    return { kind: 'celestialObject', type: 'other' };
}

/** @param {string} text */
function readDocument(text) {
    const doc = parseDocument(text || 'Locations: []\n', { keepSourceTokens: true });
    if (doc.errors.length) throw new Error(doc.errors[0].message);
    if (!isMap(doc.contents)) throw new Error('Start the scene with Locations: followed by a list.');
    // Reject aliases: an outline entry must have its own identity and parent.
    doc.toJS({ maxAliasCount: 0 });
    const locations = doc.get('Locations', true);
    if (!isSeq(locations)) throw new Error('Locations must be a list (use Locations: [] for an empty scene).');
    return { doc, locations };
}

/** Read an outline atomically. Missing positions are valid, but never invented.
 * @param {string} text @param {Project} [base]
 */
export function projectFromYAML(text, base = emptyProject()) {
    const { doc, locations } = readDocument(text);
    const next = structuredClone(base);
    const previous = new Map([...base.celestialGroups, ...base.celestialObjects].map(entity => [entity.id, entity]));
    next.celestialGroups = []; next.celestialObjects = [];
    // YAML-created spaces are owned by the outline, while imported metadata stays intact.
    next.spaces = base.spaces.filter(space => space.parentGroupId === null);
    const root = next.spaces.find(space => space.id === 'galaxy');
    if (!root) throw new Error('Missing root coordinate space.');
    const rootUnit = root.unit;
    const ids = new Set();
    let changedDocument = false;
    const mainParents = new Set();

    /** @param {import('yaml').YAMLSeq} list @param {string | null} parentId */
    function readEntries(list, parentId) {
        for (const node of list.items) {
            if (!isMap(node)) throw new Error('Each location must be an entry with a name and type.');
            const data = node.toJSON();
            if (typeof data.name !== 'string' || !data.name.trim()) throw new Error('Every location needs a name.');
            let id = data.id;
            if (id === undefined) { id = crypto.randomUUID(); node.set('id', id); changedDocument = true; }
            if (typeof id !== 'string' || !id.trim() || ids.has(id)) throw new Error(`${data.name}: IDs must be unique, nonempty text.`);
            ids.add(id);
            if (!Array.isArray(data.type) || !data.type.length || data.type.some((/** @type {unknown} */ tag) => typeof tag !== 'string' || !tag.trim())) {
                throw new Error(`${data.name}: type must be a list, such as [Planet] or [Group, Star System].`);
            }
            if (data.info !== undefined && typeof data.info !== 'string') throw new Error(`${data.name}: info must be text.`);
            if (data.physical !== undefined && (!data.physical || typeof data.physical !== 'object' || Array.isArray(data.physical))) throw new Error(`${data.name}: physical must contain named measurements such as radiusKm.`);
            const classification = classify(data.type);
            const behavior = placementBehavior({ ...classification, tags: data.type });
            if (behavior === 'attached' && parentId === null) throw new Error(`${data.name}: put ${classification.type === 'label' ? 'a Surface label' : 'a City'} inside its planet, or use [City, Planet] for a planet with a city.`);
            if (behavior === 'origin') {
                if (mainParents.has(parentId)) throw new Error(`${data.name}: only one Main entry is allowed per parent (including the root scene).`);
                mainParents.add(parentId);
            }
            if (behavior !== 'manual' && node.has('position')) { node.delete('position'); changedDocument = true; }
            const old = previous.get(id);
            const p = behavior === 'manual' ? data.position : { x: 0, y: 0, z: 0 };
            const parent = [...next.celestialGroups, ...next.celestialObjects].find(entity => entity.id === parentId);
            const defaultUnit = parent?.kind === 'celestialObject' ? (parent.type === 'star' ? 'au' : 'km') :
                parent?.kind === 'celestialGroup' && parent.type === 'stellarSystem' ? 'au' :
                parent?.kind === 'celestialGroup' && parent.type === 'planetarySystem' ? 'km' : rootUnit;
            const unit = p?.unit ?? defaultUnit;
            if (!isDistanceUnit(unit)) throw new Error(`${data.name}: position unit must be ly, pc, au, or km.`);
            const spaceId = parentId ? `yaml:${parentId}:${unit}` : unit === rootUnit ? 'galaxy' : `yaml:root:${unit}`;
            if (!next.spaces.some(space => space.id === spaceId)) next.spaces.push({ id: spaceId,
                name: parentId ? 'Local coordinates' : 'Root coordinates', unit, parentGroupId: parentId,
                frame: 'custom', origin: parentId ?? 'Shared origin', axes: CUSTOM_AXES, epoch: null });
            const common = { id, name: data.name, notes: data.info ?? '', tags: data.type, parentGroupId: parentId,
                placed: p !== undefined && p !== null, position: p ?? { x: 0, y: 0, z: 0 }, spaceId, source: old?.source ?? null };
            if (classification.kind === 'celestialGroup') next.celestialGroups.push({ ...common, ...classification,
                ...(old?.kind==='celestialGroup'&&old.density?{density:old.density}:old?.kind==='celestialGroup'&&old.galaxy?classification.type==='galaxy'?{galaxy:old.galaxy}:{density:old.galaxy}:classification.type==='galaxy'?{galaxy:templateGalaxy()}:{}),
                displayMode: data.display ?? (old?.kind === 'celestialGroup' ? old.displayMode : 'inherit'),
                primaryObjectIds: data.primaries ?? (old?.kind === 'celestialGroup' ? old.primaryObjectIds : []) });
            else next.celestialObjects.push({ ...common, ...classification,
                ...(old?.kind==='celestialObject'&&old.density?{density:old.density,...(old.densityTarget===undefined?{}:{densityTarget:old.densityTarget})}:{}),
                properties: { ...unknownProperties(), ...(data.physical ?? {}) } });
            const children = node.get('contains', true);
            if (data.contains !== undefined && data.contains !== null && !isSeq(children)) {
                throw new Error(`${data.name}: contains must be a list or null.`);
            }
            if (isSeq(children)) readEntries(children, id);
        }
    }
    readEntries(locations, null);
    // Entering an empty object creates an editing space before it has children.
    // Keep those existing frames so the navigation controller's space ID remains valid.
    for (const space of base.spaces) {
        if (space.parentGroupId && ids.has(space.parentGroupId) && !space.id.startsWith('yaml:') &&
            !next.spaces.some(nextSpace => nextSpace.id === space.id)) next.spaces.push(structuredClone(space));
    }
    next.sceneYAML = changedDocument ? doc.toString({ indent: 4, lineWidth: 0 }) : text;
    const atlasEntityIds=new Set([...next.celestialGroups,...next.celestialObjects].map(entity=>entity.id));
    next.atlas.entityOverrides=next.atlas.entityOverrides.filter(entry=>atlasEntityIds.has(entry.entityId));
    return validateProject(next);
}

/** Patch existing nodes, retaining comments, quotes, unknown fields, and entry order.
 * Coordinates are written relative to the hierarchy even when an older map used absolute spaces.
 * @param {Project} project @param {string} [text]
 */
export function yamlFromProject(project, text = project.sceneYAML ?? '') {
    const { doc, locations } = readDocument(text);
    /** @type {Map<string, import('yaml').YAMLMap>} */
    const nodes = new Map();
    /** @param {import('yaml').YAMLSeq} list */
    function collect(list) {
        for (const node of list.items) if (isMap(node)) {
            const id = node.get('id');
            if (typeof id === 'string') nodes.set(id, node);
            const children = node.get('contains', true);
            if (isSeq(children)) collect(children);
        }
    }
    collect(locations);
    const entities = [...project.celestialGroups, ...project.celestialObjects];
    const resolver = createCoordinateResolver(project);
    /** Avoid rewriting untouched scalar nodes or flow sequences. @param {import('yaml').YAMLMap} node @param {string} key @param {unknown} value */
    function set(node, key, value) {
        const existing = node.get(key, true);
        if (JSON.stringify(existing?.toJSON()) === JSON.stringify(value)) return;
        if (isScalar(existing) && (value === null || typeof value !== 'object')) existing.value = value;
        else if (isMap(existing) && value && typeof value === 'object' && !Array.isArray(value)) {
            for (const [field, item] of Object.entries(value)) set(existing, field, item);
        } else node.set(key, doc.createNode(value));
    }
    /** @param {string | null} parentId @param {import('yaml').YAMLSeq} list */
    function writeEntries(parentId, list) {
        // Follow existing YAML order, followed by newly created records.
        const children = entities.filter(entity => entity.parentGroupId === parentId);
        const order = [...nodes.keys()];
        children.sort((a, b) => (order.includes(a.id) ? order.indexOf(a.id) : Infinity) - (order.includes(b.id) ? order.indexOf(b.id) : Infinity));
        list.items = children.map(entity => {
            const node = nodes.get(entity.id) ?? new YAMLMap();
            set(node, 'name', entity.name);
            let tags = entity.tags ?? [entity.kind === 'celestialGroup' ? 'Group' : entity.type === 'label' ? 'Label' : entity.type[0].toUpperCase() + entity.type.slice(1)];
            const inferred = classify(tags);
            if (inferred.kind !== entity.kind || inferred.type !== entity.type) {
                const mainTag = tags.find(tag => tag.toLowerCase().trim() === 'main');
                tags = entity.kind === 'celestialGroup' ? ['Group', ...(entity.type === 'stellarSystem' ? ['Star System'] : entity.type === 'custom' ? [] : [entity.type])] : [entity.type];
                if (mainTag) tags.push(mainTag);
            }
            set(node, 'type', tags);
            const typeNode = node.get('type', true); if (isSeq(typeNode)) typeNode.flow = true;
            set(node, 'info', entity.notes);
            set(node, 'id', entity.id);
            if (entity.placed === false || placementBehavior({ ...entity, tags }) !== 'manual') node.delete('position');
            else {
                const space = project.spaces.find(space => space.id === entity.spaceId);
                const raw = node.get('position', true);
                const priorUnit = isMap(raw) ? raw.get('unit') : undefined;
                const unit = isDistanceUnit(priorUnit) ? priorUnit : space?.unit ?? 'ly';
                const position = resolver.positionOf(entity.id);
                const origin = parentId ? resolver.positionOf(parentId) : { x: 0, y: 0, z: 0 };
                const p = isMap(raw) ? raw : new YAMLMap();
                for (const axis of /** @type {const} */ (['x', 'y', 'z'])) {
                    // Preserve tiny local offsets without subtracting two galactic-sized world positions.
                    const value = space?.parentGroupId === parentId ?
                        convertDistance(entity.position[axis], space.unit, unit) :
                        convertDistance(position[axis] - origin[axis], resolver.rootUnit, unit);
                    set(p, axis, value);
                }
                set(p, 'unit', unit); p.flow = true;
                if (!isMap(raw)) node.set('position', p);
            }
            if (entity.kind === 'celestialObject') {
                if (Object.values(entity.properties).some(value => value !== null) || node.has('physical')) set(node, 'physical', entity.properties);
            } else {
                if (entity.primaryObjectIds.length || node.has('primaries')) set(node, 'primaries', entity.primaryObjectIds);
                if (entity.displayMode !== 'inherit' || node.has('display')) set(node, 'display', entity.displayMode);
            }
            const nested = entities.some(child => child.parentGroupId === entity.id);
            if (nested) {
                const existing = node.get('contains', true);
                const contents = isSeq(existing) ? existing : new YAMLSeq();
                if (!isSeq(existing)) node.set('contains', contents);
                writeEntries(entity.id, contents);
            } else if (isSeq(node.get('contains', true))) node.set('contains', null);
            return node;
        });
    }
    writeEntries(null, locations);
    return formatSceneDocument(doc);
}
