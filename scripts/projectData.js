// @ts-check
import { isDistanceUnit } from "./units.js";
import { readGalaxyDefinition, maxGalaxies } from '../libraries/galaxy/definition.js';
import { defaultAtlas, validateAtlas } from '../libraries/atlas/styles.js';

/** @typedef {{x: number, y: number, z: number}} Position */
/**
 * @typedef {object} CoordinateSpace
 * @property {string} id
 * @property {string} name
 * @property {import('./units.js').DistanceUnit} unit
 * @property {string | null} parentGroupId Entity anchoring this space; null means the shared world origin.
 * @property {'custom' | 'galactic-sun'} frame
 * @property {string} origin
 * @property {string} axes
 * @property {number | null} epoch
 */
/** @typedef {{id: string, name: string, release: string}} CatalogSource */
/** Original measurements remain independent from editable worldbuilding coordinates.
 * @typedef {object} Provenance
 * @property {string} catalogId
 * @property {string} objectId
 * @property {Position} position
 * @property {import('./units.js').DistanceUnit} unit
 * @property {'project' | 'galactic-sun'} frame
 * @property {number | null} epoch
 * @property {number | null} uncertainty
 * @property {Record<string, string>} fields
 */
/**
 * @typedef {object} EntityBase
 * @property {boolean} [placed] False until explicitly positioned; legacy records are placed.
 * @property {string[]} [tags] Worldbuilding descriptions, independent of the physical type.
 * @property {string} id
 * @property {string} name
 * @property {string} notes
 * @property {string} spaceId
 * @property {Position} position
 * @property {Provenance | null} source
 * @property {string | null} parentGroupId Hierarchy parent; physical position follows coordinate-space anchors.
 */
/** @typedef {'stellarSystem' | 'planetarySystem' | 'association' | 'custom' | 'galaxy'} GroupType */
/** @typedef {'star' | 'planet' | 'moon' | 'brownDwarf' | 'smallBody' | 'label' | 'other'} ObjectType */
/** @typedef {'inherit' | 'expanded' | 'primary'} GroupDisplay */
/** @typedef {EntityBase & {kind: 'celestialGroup', type: GroupType, primaryObjectIds: string[], displayMode: GroupDisplay, galaxy?: import('../libraries/galaxy/definition.js').GalaxyDefinition, density?: import('../libraries/galaxy/definition.js').GalaxyDefinition}} CelestialGroup */
/** @typedef {'celestialGroup' | 'galaxy' | ObjectType} PlacementType */
/** Physical measurements are nullable when unknown; stored units are explicit in their names.
 * @typedef {object} PhysicalProperties
 * @property {number | null} massKg
 * @property {number | null} luminosityW
 * @property {number | null} temperatureK
 * @property {number | null} radiusKm
 * @property {number | null} ageYears
 */
/** @typedef {EntityBase & {kind: 'celestialObject', type: ObjectType, properties: PhysicalProperties, density?: import('../libraries/galaxy/definition.js').GalaxyDefinition, densityTarget?: string|null}} CelestialObject */
/** @typedef {CelestialGroup | CelestialObject} CelestialEntity */
/** @typedef {{id: string, path: number[]}} SceneBinding */
/**
 * @typedef {object} Project
 * @property {SceneBinding[]} [sceneBindings] Internal identity links for clean outline entries.
 * @property {string} [sceneYAML] Authored document, saved and undone alongside the scene.
 * @property {7} version
 * @property {import('../libraries/atlas/styles.js').Atlas} atlas
 * @property {{title: string, description: string}} project
 * @property {CoordinateSpace[]} spaces
 * @property {CelestialGroup[]} celestialGroups
 * @property {CelestialObject[]} celestialObjects
 * @property {CatalogSource[]} sources
 */

export const GALACTIC_SPACE_ID = "galaxy";
export const CUSTOM_AXES = "Right-handed; X/Z editing floor, +Y height";
export const GALACTIC_AXES = "Right-handed; +X toward Galactic center, +Y north Galactic pole, -Z direction of Galactic rotation";
export const GROUP_TYPES = ["stellarSystem", "planetarySystem", "association", "custom", "galaxy"];
export const OBJECT_TYPES = ["star", "planet", "moon", "brownDwarf", "smallBody", "label", "other"];

/** @returns {PhysicalProperties} */
export function unknownProperties() {
    return { massKg: null, luminosityW: null, temperatureK: null, radiusKm: null, ageYears: null };
}

/** @returns {Project} */
export function emptyProject() {
    return { version: 7, atlas: defaultAtlas(), project: { title: "Untitled starmap", description: "" }, sources: [], celestialGroups: [], celestialObjects: [],
        spaces: [{ id: GALACTIC_SPACE_ID, name: "Galactic space", unit: "ly", parentGroupId: null,
            frame: "custom", origin: "Fictional origin (green cube)", axes: CUSTOM_AXES, epoch: null }] };
}
/** @param {unknown} value @param {string} label @returns {Record<string, unknown>} */
function object(value, label) {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be an object.`);
    return /** @type {Record<string, unknown>} */ (value);
}
/** @param {unknown} value @param {string} label */
function string(value, label) {
    if (typeof value !== "string") throw new Error(`${label} must be text.`);
    return value;
}
/** @param {unknown} value @param {string} label */
function id(value, label) {
    const result = string(value, label);
    if (!result.trim()) throw new Error(`${label} must not be empty.`);
    return result;
}
/** @param {unknown} value @param {string} label */
function number(value, label) {
    if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${label} must be finite.`);
    // JSON has no distinct signed zero; normalize it so save/open and import agree exactly.
    return value === 0 ? 0 : value;
}
/** @param {unknown} value @param {string} label */
function nullableNumber(value, label) { return value === null ? null : number(value, label); }
/** @param {unknown} value @param {string} label */
function unit(value, label) {
    if (!isDistanceUnit(value)) throw new Error(`${label}: supported units are ly, pc, au, km.`);
    return value;
}
/** @param {unknown} value @returns {Position} */
export function readPosition(value) {
    const p = object(value, "Position");
    return { x: number(p.x, "X"), y: number(p.y, "Y"), z: number(p.z, "Z") };
}
/** @param {unknown} value @param {string} label @returns {unknown[]} */
function array(value, label) {
    if (!Array.isArray(value)) throw new Error(`${label} must be an array.`);
    return value;
}
/** @param {{id: string}[]} records @param {string} label */
function unique(records, label) {
    if (new Set(records.map(r => r.id)).size !== records.length) throw new Error(`Duplicate ${label} IDs.`);
}
/** Validate completely before replacing a live project. Version 1/2 snapshots are migrated.
 * @param {unknown} value @returns {Project}
 */
export function validateProject(value) {
    let data = object(value, "Project");
    if (data.version === 1) {
        data = { ...data, version: 2, project: emptyProject().project, sources: [],
            spaces: array(data.spaces, "Spaces").map(value => ({ frame: "custom", origin: "Legacy fictional origin",
                axes: CUSTOM_AXES, epoch: null, ...object(value, "Space") })),
            systems: array(data.systems, "Systems").map(value => ({ notes: "", source: null, ...object(value, "System") })) };
    }
    if (data.version === 2) {
        data = { ...data, version: 3, celestialObjects: [],
            celestialGroups: array(data.systems, "Legacy systems").map(value => ({
                ...object(value, "Legacy system"), kind: "celestialGroup", type: "stellarSystem",
                parentGroupId: null, primaryObjectIds: [], displayMode: "inherit"
            })),
            spaces: array(data.spaces, "Spaces").map(value => {
                const space = object(value, "Space");
                return { ...space, parentGroupId: space.parentSystemId };
            }) };
    }
    // Version 3 groups have no density definition; migration introduces no galaxy content.
    if (data.version === 3) data = { ...data, version: 4 };
    if (data.version === 4) data = { ...data, version: 5, atlas: defaultAtlas() };
    if (data.version === 5) data = { ...data, version: 6 };
    if (data.version === 6) data = { ...data, version: 7 };
    if (data.version !== 7) throw new Error("Unsupported project version. Expected version 7 (or legacy version 1/2/3/4/5/6).");
    const metadata = object(data.project, "Project metadata");
    const sources = array(data.sources, "Sources").map(value => {
        const s = object(value, "Catalog");
        return { id: id(s.id, "Catalog ID"), name: id(s.name, "Catalog name"), release: string(s.release, "Catalog release") };
    });
    /** @type {CoordinateSpace[]} */
    const spaces = array(data.spaces, "Spaces").map(value => {
        const s = object(value, "Space");
        if (s.frame !== "custom" && s.frame !== "galactic-sun") throw new Error("Unknown coordinate frame.");
        const axes = string(s.axes, "Axes");
        const origin = id(s.origin, "Coordinate origin");
        if (s.frame === "galactic-sun" && (axes !== GALACTIC_AXES || origin !== "Sun")) {
            throw new Error("Galactic-sun coordinates require the documented Galactic axes and Sun origin.");
        }
        return { id: id(s.id, "Space ID"), name: string(s.name, "Space name"), unit: unit(s.unit, "Space unit"),
            parentGroupId: s.parentGroupId === null ? null : id(s.parentGroupId, "Space anchor group"),
            frame: s.frame, origin, axes, epoch: nullableNumber(s.epoch, "Reference epoch") };
    });
    /** @param {unknown} value @returns {EntityBase} */
    function readEntity(value) {
        const s = object(value, "Celestial entity");
        /** @type {Provenance | null} */
        let source = null;
        if (s.source !== null) {
            const p = object(s.source, "Source measurements");
            if (p.frame !== "project" && p.frame !== "galactic-sun") throw new Error("Unknown source frame.");
            const fields = Object.fromEntries(Object.entries(object(p.fields, "Original fields"))
                .map(([key, value]) => [key, string(value, `Source field ${key}`)]));
            const uncertainty = nullableNumber(p.uncertainty, "Distance uncertainty");
            if (uncertainty !== null && uncertainty < 0) throw new Error("Uncertainty cannot be negative.");
            source = { catalogId: id(p.catalogId, "Source catalog"), objectId: id(p.objectId, "Catalog object ID"),
                position: readPosition(p.position), unit: unit(p.unit, "Source unit"), frame: p.frame,
                epoch: nullableNumber(p.epoch, "Source epoch"), uncertainty, fields };
            if (!sources.some(c => c.id === source?.catalogId)) throw new Error("Unknown source catalog reference.");
        }
        if (s.placed !== undefined && typeof s.placed !== "boolean") throw new Error("Placed must be true or false.");
        const extra = { ...(s.placed === undefined ? {} : { placed: s.placed }),
            ...(s.tags === undefined ? {} : { tags: array(s.tags, "Tags").map(tag => id(tag, "Tag")) }) };
        return { ...extra, id: id(s.id, "Entity ID"), name: string(s.name, "Entity name"), notes: string(s.notes, "Notes"),
            spaceId: id(s.spaceId, "Coordinate space"), position: readPosition(s.position), source,
            parentGroupId: s.parentGroupId === null ? null : id(s.parentGroupId, "Membership group") };
    }
    /** @type {CelestialGroup[]} */
    const celestialGroups = array(data.celestialGroups, "Celestial groups").map(value => {
        const group = object(value, "Celestial group");
        if (group.kind !== "celestialGroup" || !GROUP_TYPES.includes(String(group.type))) throw new Error("Invalid celestialGroup type.");
        if (!["inherit", "expanded", "primary"].includes(String(group.displayMode))) throw new Error("Invalid group display mode.");
        const primaryObjectIds = array(group.primaryObjectIds, "Primary object IDs").map(value => id(value, "Primary object"));
        if (new Set(primaryObjectIds).size !== primaryObjectIds.length) throw new Error("Duplicate primary object IDs.");
        if (group.type !== 'galaxy' && group.galaxy !== undefined) throw new Error('Only a Galaxy group may own a galaxy definition.');
        if (group.galaxy !== undefined && group.density !== undefined) throw new Error('A group must have one density definition, not both legacy galaxy and density storage.');
        return { ...readEntity(group), kind: "celestialGroup", type: /** @type {GroupType} */ (group.type),
            displayMode: /** @type {GroupDisplay} */ (group.displayMode), primaryObjectIds,
            ...(group.density === undefined ? group.type === 'galaxy' ? { galaxy: readGalaxyDefinition(group.galaxy) } : {} : {density:readGalaxyDefinition(group.density)}) };
    });
    if (celestialGroups.filter(g => g.galaxy||g.density).length > maxGalaxies) throw new Error(`This version supports up to ${maxGalaxies} density-owning groups; none were discarded.`);
    /** @type {CelestialObject[]} */
    const celestialObjects = array(data.celestialObjects, "Celestial objects").map(value => {
        const body = object(value, "Celestial object");
        if (body.kind !== "celestialObject" || !OBJECT_TYPES.includes(String(body.type))) throw new Error("Invalid celestial object type.");
        if(body.galaxy!==undefined)throw Error('Legacy galaxy recipes belong to groups.');
        if(body.densityTarget!==undefined&&!body.density)throw Error('An operation target requires a density operation.');
        const raw = object(body.properties, "Physical properties");
        const properties = unknownProperties();
        for (const key of /** @type {(keyof PhysicalProperties)[]} */ (Object.keys(properties))) {
            const value = nullableNumber(raw[key], key);
            if (value !== null && (value < 0 || (["massKg", "radiusKm"].includes(key) && value === 0))) {
                throw new Error(`${key} must be positive (or nonnegative for luminosity, temperature and age).`);
            }
            properties[key] = value;
        }
        return { ...readEntity(body), kind: "celestialObject", type: /** @type {ObjectType} */ (body.type), properties,
            ...(body.density===undefined?{}:{density:readGalaxyDefinition(body.density)}),
            ...(body.densityTarget===undefined?{}:{densityTarget:body.densityTarget===null?null:id(body.densityTarget,'Density operation target')}) };
    });
    for(const body of celestialObjects)if(body.density){const r=body.density;if(r.field.components[0])r.field.components[0].name=body.name;if(r.groups?.length||r.field.components.length+(r.operators?.length??0)+r.field.edits.length!==1)throw Error('A density scene object stores one shape, operation or brush. Use celestial groups to combine objects.');}
    if(celestialGroups.filter(g=>g.galaxy||g.density).length+celestialObjects.filter(o=>o.density).length>maxGalaxies)throw Error('Too many density scene objects.');
    const entities = [...celestialGroups, ...celestialObjects];
    unique(spaces, "space"); unique(entities, "entity"); unique(sources, "catalog");
    if (!spaces.some(s => s.id === GALACTIC_SPACE_ID && s.parentGroupId === null)) throw new Error("Missing root galaxy space.");
    const entityById = new Map(entities.map(entity => [entity.id, entity]));
    for (const entity of entities) {
        if (!spaces.some(space => space.id === entity.spaceId)) throw new Error("Unknown entity coordinate space.");
        const visited = new Set([entity.id]);
        let parent = entity.parentGroupId;
        while (parent !== null) {
            const group = entityById.get(parent);
            if (!group) throw new Error("Unknown parent celestialGroup.");
            if (visited.has(parent)) throw new Error("Cyclic celestialGroup membership.");
            visited.add(parent);
            parent = group.parentGroupId;
        }
    }
    for(const body of celestialObjects)if(body.densityTarget!==undefined){
        const target=body.densityTarget===null?null:entityById.get(body.densityTarget);
        if(body.densityTarget!==null&&(!target||target.id===body.id||target.kind==='celestialObject'&&(!target.density||target.densityTarget!==undefined)))throw Error('Choose a shape or celestial group as the operation target.');
        if(body.density?.groups?.length)throw Error('Native scene objects use celestial groups for nesting.');
    }
    for (const group of celestialGroups) {
        for (const primaryId of group.primaryObjectIds) {
            const body = celestialObjects.find(body => body.id === primaryId);
            let parent = body?.parentGroupId ?? null;
            while (parent && parent !== group.id) parent = entityById.get(parent)?.parentGroupId ?? null;
            if (!body || parent !== group.id) throw new Error("A primary object must be a descendant body of its celestialGroup.");
        }
    }
    for (const space of spaces) {
        const visited = new Set([space.id]);
        let current = space;
        while (current.parentGroupId !== null) {
            const parent = entityById.get(current.parentGroupId);
            if (!parent) throw new Error("Unknown coordinate-space anchor group.");
            const next = spaces.find(s => s.id === parent.spaceId);
            if (!next || visited.has(next.id)) throw new Error("Cyclic coordinate-space containment.");
            visited.add(next.id); current = next;
        }
    }
    const sceneBindings = data.sceneBindings === undefined ? undefined : array(data.sceneBindings, "Outline bindings").map(value => {
        const binding = object(value, "Outline binding");
        const path = array(binding.path, "Outline path").map(value => {
            const index = number(value, "Outline index");
            if (!Number.isInteger(index) || index < 0) throw new Error("Outline indices must be nonnegative integers.");
            return index;
        });
        if (!path.length) throw new Error("An outline binding needs an entry path.");
        return { id: id(binding.id, "Outline identity"), path };
    });
    if (sceneBindings) {
        unique(sceneBindings, "outline binding");
        if (new Set(sceneBindings.map(binding => binding.path.join('.'))).size !== sceneBindings.length) throw new Error("Duplicate outline paths.");
    }
    return { version: 7, atlas: validateAtlas(data.atlas, new Set(entities.map(entity=>entity.id)),new Map(entities.map(entity=>[entity.id,entity.kind==='celestialGroup'?'celestialGroup':entity.type]))), project: { title: id(metadata.title, "Project title"), description: string(metadata.description, "Description") },
        spaces, celestialGroups, celestialObjects, sources,
        ...(sceneBindings === undefined ? {} : { sceneBindings }),
        ...(data.sceneYAML === undefined ? {} : { sceneYAML: string(data.sceneYAML, "Scene YAML") }) };
}
/** @param {unknown} project */
export function serializeProject(project) { return JSON.stringify(validateProject(project), null, 2) + "\n"; }
/** @param {string} text */
export function parseProject(text) { return validateProject(JSON.parse(text.replace(/^\uFEFF/, ""))); }
