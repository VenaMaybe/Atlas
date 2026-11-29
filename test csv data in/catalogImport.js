// @ts-check
import { convertDistance, isDistanceUnit } from "../scripts/units.js";
import { validateProject, GALACTIC_AXES } from "../scripts/projectData.js";

/** CSV reader supporting quoted commas, escaped quotes, CRLF and multiline fields.
 * @param {string} text @returns {Record<string, string>[]}
 */
export function parseCSV(text) {
    text = text.replace(/^\uFEFF/, "");
    /** @type {string[][]} */ const rows = [];
    /** @type {string[]} */ let row = [];
    let cell = "", quoted = false, closed = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
            if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
            else if (c === '"') { quoted = false; closed = true; }
            else cell += c;
        } else if (c === '"') {
            if (cell || closed) throw new Error("Unexpected quote in CSV.");
            quoted = true;
        } else if (c === ',' || c === '\n' || c === '\r') {
            row.push(cell); cell = ""; closed = false;
            if (c !== ',') {
                if (row.some(value => value.trim())) rows.push(row);
                row = [];
                if (c === '\r' && text[i + 1] === '\n') i++;
            }
        } else {
            if (closed) throw new Error("Unexpected text after quoted CSV field.");
            cell += c;
        }
    }
    if (quoted) throw new Error("Unclosed quoted CSV field.");
    row.push(cell);
    if (row.some(value => value.trim())) rows.push(row);
    const headers = rows.shift()?.map(h => h.trim());
    if (!headers || !rows.length) throw new Error("CSV needs a header and at least one data row.");
    if (headers.some(h => !h) || new Set(headers).size !== headers.length) throw new Error("CSV headers must be nonempty and unique.");
    for (const field of ["name", "source_id", "x", "y", "z", "unit", "frame", "epoch"]) {
        if (!headers.includes(field)) throw new Error(`Missing CSV column: ${field}.`);
    }
    return rows.map((cells, index) => {
        if (cells.length !== headers.length) throw new Error(`CSV row ${index + 2} has the wrong number of columns.`);
        return Object.fromEntries(headers.map((h, i) => [h, cells[i]]));
    });
}

/** @param {string} text @param {string} label */
function numeric(text, label) {
    if (!text.trim() || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text.trim())) throw new Error(`${label} must be a number.`);
    const value = Number(text);
    if (!Number.isFinite(value)) throw new Error(`${label} must be finite.`);
    return value;
}

/** Pure, atomic import preview. Never mutates the live world.
 * Input galactic-sun Cartesian: X center, Y rotation, Z north; output scene: (X, Z, -Y).
 * 'project' coordinates already use the destination space's axes and origin.
 * @param {string} text
 * @param {import('../scripts/projectData.js').Project} current
 * @param {{name: string, release: string}} catalog
 */
export function prepareCatalogImport(text, current, catalog) {
    if (!catalog.name.trim()) throw new Error("Give the catalog a name before previewing.");
    const project = validateProject(current);
    const root = project.spaces.find(s => s.id === "galaxy");
    if (!root) throw new Error("Missing galactic coordinate space.");
    const rows = parseCSV(text);
    const frame = rows[0].frame.trim();
    if (frame !== "project" && frame !== "galactic-sun") throw new Error("Frame must be project or galactic-sun.");
    if (rows.some(r => r.frame.trim() !== frame)) throw new Error("A CSV must use one coordinate frame.");
    const epochs = rows.map(r => r.epoch.trim() ? numeric(r.epoch, "Epoch (Julian year)") : null);
    if (epochs.some(epoch => epoch !== epochs[0])) throw new Error("Rows must use the same reference epoch, including unknown epochs.");
    const epoch = epochs[0];
    const hasRootSystems = project.celestialGroups.some(s => s.spaceId === root.id);
    if (frame === "galactic-sun" && root.frame !== frame) {
        if (hasRootSystems) throw new Error("Cannot mix Sun-centered Galactic data with existing fictional coordinates. Start a new project first.");
        root.frame = frame; root.origin = "Sun"; root.axes = GALACTIC_AXES; root.epoch = epoch;
    } else if (hasRootSystems && root.epoch !== epoch) {
        throw new Error("Reference epoch differs from the project. Propagate the catalog to the project epoch before importing.");
    } else if (!hasRootSystems) root.epoch = epoch;
    const knownCatalog = project.sources.find(s => s.name === catalog.name.trim() && s.release === catalog.release.trim());
    const source = knownCatalog ?? { id: crypto.randomUUID(), name: catalog.name.trim(), release: catalog.release.trim() };
    if (!knownCatalog) project.sources.push(source);
    const knownIds = new Set(project.celestialGroups.filter(s => s.source?.catalogId === source.id).map(s => s.source?.objectId));
    /** @type {string[]} */ const ids = [];
    for (const [i, fields] of rows.entries()) {
        const label = `CSV row ${i + 2}`;
        const objectId = fields.source_id.trim();
        if (!objectId) throw new Error(`${label}: source_id is required.`);
        if (knownIds.has(objectId)) throw new Error(`${label}: duplicate catalog ID ${objectId}.`);
        knownIds.add(objectId);
        const unit = fields.unit.trim();
        if (!isDistanceUnit(unit)) throw new Error(`${label}: unit must be ly, pc, au, or km.`);
        const original = { x: numeric(fields.x, `${label} X`), y: numeric(fields.y, `${label} Y`), z: numeric(fields.z, `${label} Z`) };
        const converted = { x: convertDistance(original.x, unit, root.unit),
            y: convertDistance(original.y, unit, root.unit), z: convertDistance(original.z, unit, root.unit) };
        const position = frame === "galactic-sun" ? { x: converted.x, y: converted.z, z: -converted.y } : converted;
        const uncertainty = fields.distance_uncertainty?.trim() ? numeric(fields.distance_uncertainty, `${label} distance uncertainty`) : null;
        if (uncertainty !== null && uncertainty < 0) throw new Error(`${label}: uncertainty cannot be negative.`);
        const id = crypto.randomUUID(); ids.push(id);
        project.celestialGroups.push({ id, kind: "celestialGroup", type: "stellarSystem", parentGroupId: null,
            primaryObjectIds: [], displayMode: "inherit", name: fields.name.trim() || objectId, notes: fields.notes ?? "", spaceId: root.id, position,
            source: { catalogId: source.id, objectId, position: original, unit, frame, epoch, uncertainty, fields: { ...fields } } });
    }
    return { project: validateProject(project), ids, frame, epoch, count: rows.length };
}
