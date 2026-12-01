// @ts-check
import { worldUnitsPerPixel } from "./screenSize.js";
import { Vector3 } from "three";
import { gridAppearance, createGridRulerLabel } from "./visualAssets.js";
import { convertDistance } from "./units.js";

/** Display policy only: use the distance covered by one main ruler interval.
 * Switch down below 0.01 of a unit; switch back up at 0.015 to avoid flicker.
 * @param {number} localUnitsPerPixel @param {string} unit
 * @param {import('./units.js').DistanceUnit} [previous]
 * @returns {import('./units.js').DistanceUnit}
 */
export function chooseRulerUnit(localUnitsPerPixel, unit, previous) {
    const interval = gridAppearance.targetCellPixels * localUnitsPerPixel;
    const lightYears = convertDistance(interval, unit, "ly");
    const au = convertDistance(interval, unit, "au");
    if (lightYears >= (previous === "ly" || previous === undefined ? 0.01 : 0.015)) return "ly";
    if (au >= (previous !== "km" ? 0.01 : 0.015)) return "au";
    return "km";
}

/** @param {number} start @param {number} end @param {number} value */
function smoothFade(start, end, value) {
    const fraction = Math.max(0, Math.min(1, (value - start) / (end - start)));
    return fraction * fraction * (3 - 2 * fraction);
}

/** Fixed powers of ten share lines. Only their visibility changes with zoom.
 * @param {number} localUnitsPerPixel
 */
export function gridDetail(localUnitsPerPixel) {
    const spacing = 10 ** Math.floor(Math.log10(gridAppearance.targetCellPixels * localUnitsPerPixel));
    const pixels = spacing / localUnitsPerPixel;
    return { spacing, fineOpacity: smoothFade(8, 40, pixels),
        labelOpacity: smoothFade(55, 80, pixels), radius: gridAppearance.radiusPixels * localUnitsPerPixel };
}

/** Build round intervals in the DISPLAY unit, then convert their positions back
 * into editing units. This gives 5000 AU rather than relabeling a 0.1 ly tick as 6324 AU.
 * @param {number} localUnitsPerPixel @param {string} unit @param {string} displayUnit
 */
export function gridScaleForUnit(localUnitsPerPixel, unit, displayUnit) {
    const detail = gridDetail(convertDistance(localUnitsPerPixel, unit, displayUnit));
    return { ...detail, spacing: convertDistance(detail.spacing, displayUnit, unit),
        radius: convertDistance(detail.radius, displayUnit, unit) };
}

/** @typedef {{fromUnit: import('./units.js').DistanceUnit, toUnit: import('./units.js').DistanceUnit, startedAt: number, blend: number}} RulerTransition */
/** @param {RulerTransition | undefined} previous
 * @param {import('./units.js').DistanceUnit} unit @param {number} now
 * @returns {RulerTransition}
 */
export function rulerTransition(previous, unit, now) {
    if (!previous) return { fromUnit: unit, toUnit: unit, startedAt: now, blend: 1 };
    const state = previous.toUnit === unit ? previous :
        { fromUnit: previous.toUnit, toUnit: unit, startedAt: now, blend: 0 };
    if (state.fromUnit === state.toUnit) return { ...state, blend: 1 };
    const blend = smoothFade(0, gridAppearance.unitTransitionMs, now - state.startedAt);
    return { ...state, fromUnit: blend === 1 ? unit : state.fromUnit, blend };
}

/** Short distances relative to the editing origin, without floating-point display noise.
 * @param {number} value @param {string} unit
 */
export function formatGridDistance(value, unit) {
    const rounded = Number(value.toPrecision(4));
    const number = rounded !== 0 && (Math.abs(rounded) < 0.001 || Math.abs(rounded) >= 1e6) ?
        rounded.toExponential().replace("e+", "e") : String(rounded);
    return `${number} ${unit === "au" ? "AU" : unit}`;
}

/** Intermediate half-decade ticks keep the rulers useful between subdivision levels.
 * Shared major labels are drawn just once.
 * @param {ReturnType<typeof gridDetail>} detail @param {string} unit @param {string} [displayUnit]
 */
export function gridRulerTicks(detail, unit, displayUnit = unit) {
    /** @type {{axis: 'x' | 'z', distance: number, text: string, opacity: number}[]} */
    const ticks = [];
    for (const level of [1, 5, 10]) {
        const opacity = level === 10 ? 1 : level === 1 ? detail.labelOpacity :
            smoothFade(55, 80, 5 * detail.spacing / (detail.radius / gridAppearance.radiusPixels));
        if (opacity === 0) continue;
        const step = detail.spacing * level;
        const count = Math.floor(detail.radius * 0.85 / step);
        for (let index = -count; index <= count; index++) {
            if (index === 0 || (level === 1 && index % 5 === 0) || (level === 5 && index % 2 === 0)) continue;
            for (const axis of /** @type {const} */ (["x", "z"])) {
                ticks.push({ axis, distance: index * step,
                    text: formatGridDistance(convertDistance(index * step, unit, displayUnit), displayUnit), opacity });
            }
        }
    }
    return ticks;
}

/** Owns grid zoom levels and flat rulers; assets and appearance stay in visualAssets.js.
 * @param {ReturnType<import('./visualAssets.js').createMapGrid>} grid
 * @param {import('./editingContext.js').EditingContext} context
 */
export function createGridController(grid, context) {
    /** Each camera keeps its own text assets so alternating views do not redraw textures. */
    /** @type {Map<import('./views.js').View, Map<string, ReturnType<typeof createGridRulerLabel>>>} */
    const rulers = new Map();
    /** @type {WeakMap<import('./views.js').View, RulerTransition>} */
    const transitions = new WeakMap();
    const labelPosition = new Vector3();

    /** @param {import('./views.js').View} view */
    function prepareForView(view) {
        const side = view.plane === 'xy';
        grid.rotation.x = side ? -Math.PI / 2 : 0;
        const units = worldUnitsPerPixel(view.camera, view.renderer.domElement, context.getOrigin());
        if (units === null || units <= 0) return;
        const localPixel = units / context.unitScale;
        const previous = transitions.get(view);
        const displayUnit = chooseRulerUnit(localPixel, context.unit, previous?.toUnit);
        const transition = rulerTransition(previous, displayUnit, performance.now());
        transitions.set(view, transition);
        const detail = gridScaleForUnit(localPixel, context.unit, displayUnit);
        const oldDetail = gridScaleForUnit(localPixel, context.unit, transition.fromUnit);
        // The extent is continuous; round unit-specific line families crossfade on a unit change.
        grid.scale.setScalar(detail.radius / context.gridSpacing);
        grid.material.uniforms.fineSpacing.value = detail.spacing / detail.radius;
        grid.material.uniforms.fineOpacity.value = detail.fineOpacity;
        grid.material.uniforms.previousFineSpacing.value = oldDetail.spacing / detail.radius;
        grid.material.uniforms.previousFineOpacity.value = oldDetail.fineOpacity;
        grid.material.uniforms.scaleBlend.value = transition.blend;
        grid.userData.cellSpacing = detail.spacing;
        grid.userData.rulerUnit = displayUnit;

        for (const labels of rulers.values()) for (const label of labels.values()) label.mesh.visible = false;
        // Pure scene tests can run without a browser canvas.
        if (typeof document === "undefined") return;
        let labels = rulers.get(view);
        if (!labels) { labels = new Map(); rulers.set(view, labels); }
        const ticks = gridRulerTicks(detail, context.unit, displayUnit)
            .map(tick => ({ ...tick, opacity: tick.opacity * transition.blend }));
        ticks.push({ axis: "x", distance: 0, text: formatGridDistance(0, displayUnit), opacity: transition.blend });
        if (transition.blend < 1 && transition.fromUnit !== displayUnit) {
            ticks.push(...gridRulerTicks(oldDetail, context.unit, transition.fromUnit)
                .map(tick => ({ ...tick, opacity: tick.opacity * (1 - transition.blend) })),
                { axis: "x", distance: 0, text: formatGridDistance(0, transition.fromUnit), opacity: 1 - transition.blend });
        }
        ticks.push({ axis: "x", distance: detail.radius * gridAppearance.axisLabelRadiusFraction, text: "+X", opacity: 1 },
            { axis: "z", distance: detail.radius * gridAppearance.axisLabelRadiusFraction, text: side ? "+Y" : "+Z", opacity: 1 });
        const used = new Set();
        for (const tick of ticks) {
            const key = `${tick.axis}:${tick.text}`;
            used.add(key);
            let label = labels.get(key);
            if (!label) { label = createGridRulerLabel(tick.text); labels.set(key, label); grid.add(label.mesh); }
            // Side view sees the opposite face of the original X/Z label geometry.
            label.mesh.rotation.x = side ? Math.PI : 0;
            const pixel = localPixel / detail.radius;
            const offset = gridAppearance.labelOffsetPixels * pixel;
            const title = tick.text === "+X" || tick.text === "+Z" || tick.text === "+Y";
            const margin = title ? offset * gridAppearance.axisLabelOffsetMultiplier : offset;
            label.mesh.position.set(tick.axis === "x" ? tick.distance / detail.radius : margin,
                pixel * 0.5, tick.axis === "z" ? tick.distance / detail.radius : margin);
            // Perspective labels use their own depth, just like the cursor. This prevents
            // text near the bottom of the view from ballooning as the camera approaches it.
            labelPosition.copy(label.mesh.position);
            if (side) labelPosition.set(labelPosition.x, labelPosition.z, -labelPosition.y);
            labelPosition.multiplyScalar(detail.radius * context.unitScale).add(context.getOrigin());
            const labelUnits = worldUnitsPerPixel(view.camera, view.renderer.domElement, labelPosition);
            if (labelUnits === null) { label.mesh.visible = false; continue; }
            const height = gridAppearance.labelHeightPixels * labelUnits / (detail.radius * context.unitScale);
            label.mesh.scale.set(height * label.aspect, 1, height);
            if (tick.axis === "z") label.mesh.position.x += height * label.aspect / 2;
            label.mesh.material.opacity = tick.opacity;
            label.mesh.visible = true;
        }
        for (const [key, label] of labels) if (!used.has(key)) { label.dispose(); labels.delete(key); }
    }

    /** @param {import('./views.js').View} view */
    function removeView(view) {
        for (const label of rulers.get(view)?.values() ?? []) label.dispose();
        rulers.delete(view); transitions.delete(view);
    }

    function dispose() {
        for (const labels of rulers.values()) for (const label of labels.values()) label.dispose();
        rulers.clear();
        grid.removeFromParent();
        grid.geometry.dispose();
        grid.material.dispose();
    }
    return { prepareForView, removeView, dispose };
}
