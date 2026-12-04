// @ts-check
import { createAtlasFixture } from './fixture.js';
import { cameraPoses, cameraPaths, sampleCameraPath, createFixtureLayout } from './cameras.js';

// Bounded smoke profile, independent of the authored scene and future material fidelity.
export const fixtureRenderSettings = { pixelBudget: 120000, pixelBudgetUnit: /** @type {const} */ ('pixels'),
    steps: 32, errorPixels: 3, maxLevel: 4, densityBlocks: 128, maxInFlight: 1 };

// Set a distinct project AND layout namespace before importing the real application.
// A new fixture visit never joins the user's ordinary live project session.
const address = new URL(location.href);
address.searchParams.set('mapSession', `atlas-fixture-${crypto.randomUUID()}`);
address.searchParams.set('mapWindow', 'fixture');
history.replaceState(null, '', address);
export const ready = (async () => {
    const app = await import('../../scripts/map.js');
    app.galaxyScene.configure(fixtureRenderSettings);
    const fixture = createAtlasFixture();
    app.commands.openProject(fixture.project);
    app.selectionState.setIds(fixture.metadata.selectedIds);
    app.workspace.load(createFixtureLayout());
    /** @param {string} id */
    function select(id) {
        const element = document.getElementById(id);
        if (!(element instanceof HTMLSelectElement)) throw Error(`Missing ${id}`);
        return element;
    }
    const poseSelect = select('fixture-camera'), pathSelect = select('fixture-path');
    for (const name of Object.keys(cameraPoses)) poseSelect.add(new Option(name, name));
    for (const name of Object.keys(cameraPaths)) pathSelect.add(new Option(name, name));
    /** @param {import('./cameras.js').Pose} pose */
    function stage(pose) {
        app.commands.requireIdle();
        app.workspace.load(createFixtureLayout(pose));
    }
    /** @param {string} name */
    function setPose(name) {
        if (!Object.hasOwn(cameraPoses, name)) throw Error(`Unknown fixture camera: ${name}`);
        stage(cameraPoses[name]); poseSelect.value = name;
    }
    /** @param {string} name @param {number} t */
    function setPath(name, t) { stage(sampleCameraPath(name, t)); }
    poseSelect.addEventListener('change', () => setPose(poseSelect.value));
    const time = document.getElementById('fixture-time');
    if (!(time instanceof HTMLInputElement)) throw Error('Missing fixture time.');
    // Commit on release: reloading editors is deliberately excluded from performance measurement.
    time.addEventListener('change', () => setPath(pathSelect.value, Number(time.value)));
    pathSelect.addEventListener('change', () => setPath(pathSelect.value, Number(time.value)));
    const status = document.getElementById('fixture-state');
    if (status) status.textContent = `${fixture.metadata.revision} · ${fixture.project.celestialObjects.length} objects · ${fixture.project.celestialGroups.length} galaxies`;
    // Runs after the application's synchronous pagehide flush/disposal. Only this
    // visit's transient project/layout keys are removed; ordinary sessions stay intact.
    window.addEventListener('pagehide', event => {
        if (event.persisted) return;
        try {
            const prefix = `starmap.live/${address.searchParams.get('mapSession')}/`;
            for (const key of Object.keys(localStorage)) if (key.startsWith(prefix)) localStorage.removeItem(key);
            localStorage.removeItem(`starmap.popout-layout/${address.searchParams.get('mapSession')}/fixture`);
        } catch { /* Storage is optional in the main application too. */ }
    });
    return { app, fixture, setPose, setPath };
})();
