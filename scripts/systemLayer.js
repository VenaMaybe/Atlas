// @ts-check
import { createSystemVisual } from "./systemVisual.js";
import { createSelectionState } from "./selectionState.js";
import { footprintRadius, footprintPickRadius } from "./visualAssets.js";

/**
 * Keep saved systems and scene objects synchronized. Tools never manage this registry.
 * @param {import('three').Scene} scene
 * @param {import('./worldStore.js').WorldStore} store
 * @param {import('./editingContext.js').EditingContext} context
 * @param {import('./selectionState.js').SelectionState} [selection]
 */
export function createSystemLayer(scene, store, context, selection = createSelectionState()) {
    /** @type {Map<string, ReturnType<typeof createSystemVisual>>} */
    const visuals = new Map();

    /** @param {import('./worldStore.js').StarSystem} system */
    function show(system) {
        if (system.spaceId !== context.spaceId) return;
        const existing = visuals.get(system.id);
        if (existing) existing.update(system, context.getOrigin().y);
        else {
            const visual = createSystemVisual(system, context.getOrigin().y);
            visual.setSelected(selection.getIds().includes(system.id));
            visuals.set(system.id, visual);
            scene.add(visual.group);
        }
    }

    for (const system of store.getSystems(context.spaceId)) show(system);
    const unsubscribeStore = store.subscribe(change => {
        if (change.type === "project-replaced") {
            for (const visual of visuals.values()) visual.dispose();
            visuals.clear();
            selection.setIds(selection.getIds().filter(id => store.getSystem(id)?.spaceId === context.spaceId));
            for (const system of store.getSystems(context.spaceId)) show(system);
            return;
        }
        if (!change.system) return;
        if (change.type === "system-removed") {
            visuals.get(change.system.id)?.dispose();
            visuals.delete(change.system.id);
            selection.setIds(selection.getIds().filter(id => id !== change.system?.id));
        } else show(change.system);
    });
    const unsubscribeContext = context.subscribe(() => {
        for (const visual of visuals.values()) visual.setFloor(context.getOrigin().y);
    });
    const unsubscribeSelection = selection.subscribe(ids => {
        const selected = new Set(ids);
        for (const [id, visual] of visuals) visual.setSelected(selected.has(id));
    });

    /** Footprints are projected onto the current editing floor, independently of system height. */
    function getFootprints() {
        return [...visuals].map(([id, visual]) => ({
            id,
            x: visual.group.position.x,
            z: visual.group.position.z,
            radius: footprintRadius,
            pickRadius: footprintPickRadius
        }));
    }

    function dispose() {
        unsubscribeStore();
        unsubscribeContext();
        unsubscribeSelection();
        for (const visual of visuals.values()) visual.dispose();
        visuals.clear();
    }

    return { getFootprints, dispose };
}

/** @typedef {ReturnType<typeof createSystemLayer>} SystemLayer */
