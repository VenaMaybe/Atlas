// @ts-check
import { emptyProject, unknownProperties, validateProject } from '../../scripts/projectData.js';
import { galaxyFixtures } from '../../libraries/galaxy/fixtures.js';

export const fixtureRevision = 'atlas-p00a-v1';
export const fixtureSeed = 20261203;
/** @typedef {[number, number, number]} Vector */
/** @typedef {{class:string, importance:number, content:string[]}} LabelIntent */

/** Fresh data on every call; no clock, UUID, browser storage or Math.random dependency. */
export function createAtlasFixture() {
    const project = emptyProject();
    project.project = { title: 'Atlas baseline — P00a', description: `Synthetic worldbuilding fixture ${fixtureRevision}; positions in ly, not an observed catalog.` };
    let seed = fixtureSeed;
    const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    /** @type {Record<string, LabelIntent>} */
    const labels = {};
    /** @param {string} id @param {string} name @param {Vector} p @param {import('../../scripts/projectData.js').ObjectType} type @param {string} labelClass @param {number} importance */
    function body(id, name, p, type, labelClass, importance) {
        project.celestialObjects.push({ id, name, kind: 'celestialObject', type, notes: 'Synthetic atlas acceptance object.',
            spaceId: 'galaxy', parentGroupId: null, source: null, placed: true, tags: ['AtlasFixture', labelClass],
            position: { x: p[0], y: p[1], z: p[2] }, properties: { ...unknownProperties(),
                ...(type === 'star' ? { radiusKm: 200000 + random() * 3000000, luminosityW: 3.828e26 * (0.1 + random() * 20), temperatureK: 2500 + random() * 10000 } : {}) } });
        labels[id] = { class: labelClass, importance, content: ['name', ...(type === 'star' ? ['designation'] : [])] };
    }
    const names = ['α Asterion', 'β Cygni', 'γ Velorum', 'δ — Twin Lanterns', 'ε Eridani', 'ζ Ophiuchi',
        'η Carinae', 'θ¹ Ori', 'A very long worldbuilding system name', '北の灯', 'Étoile', 'HIP 12345'];
    for (let i = 0; i < 36; i++) {
        body(`sparse-${i}`, names[i % names.length] + (i >= names.length ? ` ${i}` : ''),
            [-18000 + random() * 36000, (random() - 0.5) * 1600, -14000 + random() * 28000], 'star', 'proper-name', 60 + i % 5);
    }
    for (let i = 0; i < 240; i++) {
        body(`dense-${i}`, `AT ${String(i + 1).padStart(4, '0')}`, [8000 + (random() - 0.5) * 2600,
            (random() - 0.5) * 500, (random() - 0.5) * 2600], 'star', 'catalog', 10 + i % 10);
    }
    body('landmark', 'κ — Harbor of Many Suns', [8000, 0, 0], 'star', 'landmark', 100);
    body('region-name', 'THE PALE REACH', [-7000, 100, 6000], 'label', 'region', 80);
    body('planet', 'Ananke', [8150, 30, 80], 'planet', 'proper-name', 75);
    body('moon', 'Nacre', [8160, 32, 83], 'moon', 'proper-name', 40);
    body('minor-body', 'Survey point 7', [-3000, 200, -4000], 'smallBody', 'annotation', 25);
    project.celestialGroups = galaxyFixtures(2, { prefix: 'atlas-galaxy', variants: 2, fieldUnitLy: 20000 });
    const [primary, companion] = project.celestialGroups;
    primary.name = 'Asterion'; primary.position = { x: 0, y: 0, z: 0 };
    companion.name = 'Companion'; companion.position = { x: 18000, y: 5000, z: -6000 };
    // Keep stellar structure intact; explicitly exercise the existing v2 channels.
    const recipe = primary.galaxy;
    if (!recipe || !companion.galaxy) throw Error('Missing template galaxy.');
    recipe.version = 2; recipe.emissivity = 0.08; recipe.groups = [];
    recipe.operators = [
        { id: 'dust-cloud', owner: null, frame: 'group', channel: 'dust', kind: 'add', position: [0.38, 0, 0], radius: 0.22, amount: 0.8,
            seed: 42, frequency: 8, octaves: 3, roughness: 0.5, referenceLength: 1 },
        { id: 'emission-knot', owner: null, frame: 'group', channel: 'emission', kind: 'add', position: [-0.25, 0.03, 0.2], radius: 0.18, amount: 0.6,
            seed: 43, frequency: 8, octaves: 3, roughness: 0.5, referenceLength: 1 }
    ];
    companion.galaxy.rotation = [0.3, 0.5, 0.15]; companion.galaxy.fieldUnitLy = 13000;
    for (const group of project.celestialGroups) labels[group.id] = { class: 'galaxy', importance: 90, content: ['name'] };
    return { project: validateProject(project), metadata: {
        revision: fixtureRevision, seed: fixtureSeed, units: 'ly', labels,
        // Intents stay outside Project: the current schema has no atlas paths/regions/priorities.
        paths: [{ id: 'trade-route', endpointIds: ['sparse-0', 'landmark', 'sparse-12'] }],
        regions: [
            { id: 'planar-reach', geometry: 'planar', center: [-7000, 0, 6000], radius: 3000 },
            { id: 'sky-field', geometry: 'spherical', observer: [8000, 0, 0], angularRadiusDegrees: 5 },
            { id: 'harbor-volume', geometry: 'volume', center: [8000, 0, 0], radius: 1500 }
        ],
        selectedIds: ['landmark'],
        limitations: ['Label class/importance/content and path/region records are acceptance metadata only.',
            'Current galaxy compositing is not ordered dust attenuation.', 'Synthetic brightness data is not apparent magnitude.']
    } };
}
