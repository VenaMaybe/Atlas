// @ts-check
import { createSystemVisual } from "./systemVisual.js";

/**
 * Keep saved systems and scene objects synchronized. Tools never manage this registry.
 * @param {import('three').Scene} scene
 * @param {import('./worldStore.js').WorldStore} store
 * @param {import('./editingContext.js').EditingContext} context
 */
export function createSystemLayer(scene, store, context) {
    /** @type {Map<string, ReturnType<typeof createSystemVisual>>} */
    const visuals = new Map();

    /** @param {import('./worldStore.js').StarSystem} system */
    function show(system) {
        if (system.spaceId !== context.spaceId) return;
        const existing = visuals.get(system.id);
        if (existing) existing.update(system, context.getOrigin().y);
        else {
            const visual = createSystemVisual(system, context.getOrigin().y);
            visuals.set(system.id, visual);
            scene.add(visual.group);
        }
    }

    for (const system of store.getSystems(context.spaceId)) show(system);
    const unsubscribeStore = store.subscribe(change => {
        if (!change.system) return;
        if (change.type === "system-removed") {
            visuals.get(change.system.id)?.dispose();
            visuals.delete(change.system.id);
        } else show(change.system);
    });
    const unsubscribeContext = context.subscribe(() => {
        for (const visual of visuals.values()) visual.setFloor(context.getOrigin().y);
    });

    function dispose() {
        unsubscribeStore();
        unsubscribeContext();
        for (const visual of visuals.values()) visual.dispose();
        visuals.clear();
    }

    return { dispose };
}
