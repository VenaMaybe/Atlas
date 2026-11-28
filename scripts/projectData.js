// @ts-check
import { isDistanceUnit } from "./units.js";

/** @typedef {{x: number, y: number, z: number}} Position */
/**
 * @typedef {object} CoordinateSpace
 * @property {string} id
 * @property {string} name
 * @property {import('./units.js').DistanceUnit} unit
 * @property {string | null} parentSystemId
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
 * @typedef {object} StarSystem
 * @property {string} id
 * @property {string} name
 * @property {string} notes
 * @property {string} spaceId
 * @property {Position} position
 * @property {Provenance | null} source
 */
/**
 * @typedef {object} Project
 * @property {2} version
 * @property {{title: string, description: string}} project
 * @property {CoordinateSpace[]} spaces
 * @property {StarSystem[]} systems
 * @property {CatalogSource[]} sources
 */

export const GALACTIC_SPACE_ID = "galaxy";
export const CUSTOM_AXES = "Right-handed; X/Z editing floor, +Y height";
export const GALACTIC_AXES = "Right-handed; +X toward Galactic center, +Y north Galactic pole, -Z direction of Galactic rotation";

/** @returns {Project} */
export function emptyProject() {
    return { version: 2, project: { title: "Untitled starmap", description: "" }, sources: [], systems: [],
        spaces: [{ id: GALACTIC_SPACE_ID, name: "Galactic space", unit: "ly", parentSystemId: null,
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
/** Validate completely before replacing a live project. Version 1 snapshots are migrated.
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
    if (data.version !== 2) throw new Error("Unsupported project version. Expected version 2 (or legacy version 1).");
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
            parentSystemId: s.parentSystemId === null ? null : id(s.parentSystemId, "Parent system"),
            frame: s.frame, origin, axes, epoch: nullableNumber(s.epoch, "Reference epoch") };
    });
    /** @type {StarSystem[]} */
    const systems = array(data.systems, "Systems").map(value => {
        const s = object(value, "System");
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
        return { id: id(s.id, "System ID"), name: string(s.name, "System name"), notes: string(s.notes, "Notes"),
            spaceId: id(s.spaceId, "System space"), position: readPosition(s.position), source };
    });
    unique(spaces, "space"); unique(systems, "system"); unique(sources, "catalog");
    if (!spaces.some(s => s.id === GALACTIC_SPACE_ID && s.parentSystemId === null)) throw new Error("Missing root galaxy space.");
    for (const system of systems) {
        if (!spaces.some(s => s.id === system.spaceId)) throw new Error("Unknown system coordinate space.");
    }
    for (const space of spaces) {
        const visited = new Set([space.id]);
        let current = space;
        while (current.parentSystemId !== null) {
            const parent = systems.find(s => s.id === current.parentSystemId);
            if (!parent) throw new Error("Unknown parent system.");
            const next = spaces.find(s => s.id === parent.spaceId);
            if (!next || visited.has(next.id)) throw new Error("Cyclic coordinate-space containment.");
            visited.add(next.id); current = next;
        }
    }
    return { version: 2, project: { title: id(metadata.title, "Project title"), description: string(metadata.description, "Description") },
        spaces, systems, sources };
}
/** @param {unknown} project */
export function serializeProject(project) { return JSON.stringify(validateProject(project), null, 2) + "\n"; }
/** @param {string} text */
export function parseProject(text) { return validateProject(JSON.parse(text.replace(/^\uFEFF/, ""))); }
