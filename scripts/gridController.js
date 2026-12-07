// @ts-check
import { getViewCanvas } from "./viewSurface.js";
import { worldUnitsPerPixel } from "./screenSize.js";
import { Vector3, Quaternion, Group, PerspectiveCamera } from "three";
import { gridAppearance, groundRulerAppearance, createGroundRuler, createGridRulerLabel } from "./visualAssets.js";
import { convertDistance } from "./units.js";
import { cameraSpan } from "./mapCamera.js";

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

/** Crossfade between the X/Z surface and its edge-on one-dimensional ruler.
 * @param {number} verticalDirection Y component of the unit viewing direction at the grid origin.
 */
export function groundViewBlend(verticalDirection) {
    const radians = Math.PI / 180;
    const surface = smoothFade(Math.sin(groundRulerAppearance.fullOpacityAngleDegrees * radians),
        Math.sin(groundRulerAppearance.fadeInAngleDegrees * radians), Math.abs(verticalDirection));
    return { surface, edge: 1 - surface };
}

/** Axis-aligned side views use signed X or Z distances; oblique views measure along the line.
 * @param {import('three').Camera} camera
 */
export function groundRulerDirection(camera) {
    const right = new Vector3(1, 0, 0).applyQuaternion(camera.getWorldQuaternion(new Quaternion()));
    right.y = 0; right.normalize();
    const axis = Math.abs(right.x) > 0.99999 ? 'x' : Math.abs(right.z) > 0.99999 ? 'z' : null;
    return { right, axis, sign: axis ? Math.sign(right[axis]) : 1 };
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
    let transitions = new WeakMap();
    let transitionFrame = `${context.spaceId}:${context.unit}:${context.rootUnit}`;
    const labelPosition = new Vector3();
    const edgeRoot = new Group(); edgeRoot.visible = false;
    const edgeRuler = createGroundRuler(); edgeRoot.add(edgeRuler); context.frame.add(edgeRoot);
    /** @type {Map<import('./views.js').View, Map<string, ReturnType<typeof createGridRulerLabel>>>} */
    const edgeLabels = new Map();

    /** @param {import('./views.js').View} view
     * @param {ReturnType<typeof gridDetail>} detail @param {ReturnType<typeof gridDetail>} oldDetail
     * @param {RulerTransition} transition @param {number} localPixel @param {number} opacity
     */
    function prepareEdge(view, detail, oldDetail, transition, localPixel, opacity) {
        edgeRoot.visible = opacity > 0;
        if (!edgeRoot.visible) return;
        const orientation = view.camera.getWorldQuaternion(new Quaternion());
        const frame = groundRulerDirection(view.camera);
        // Fit the fading ends in a side viewport while retaining the surface grid's tick spacing.
        const radius = Math.min(detail.radius, getViewCanvas(view).clientWidth * 0.48 * localPixel);
        edgeRuler.quaternion.copy(orientation);
        edgeRuler.scale.set(radius / context.gridSpacing,
            groundRulerAppearance.halfHeightPixels * localPixel / context.gridSpacing, 1);
        edgeRuler.updateTicks(detail.spacing / radius, detail.fineOpacity,
            oldDetail.spacing / radius, oldDetail.fineOpacity, transition.blend, localPixel / radius);
        edgeRuler.material.opacity = opacity;
        if (typeof document === 'undefined') return;
        const pixelRatio = view.renderer.getPixelRatio();
        let labels = edgeLabels.get(view);
        if (!labels) { labels = new Map(); edgeLabels.set(view, labels); }
        /** @param {ReturnType<typeof gridDetail>} scale @param {string} unit @param {number} weight */
        function ticksFor(scale, unit, weight) {
            return gridRulerTicks(scale, context.unit, unit).filter(tick => tick.axis === 'x' && Math.abs(tick.distance) < radius * 0.85)
                .map(tick => ({ ...tick, text: formatGridDistance(convertDistance(tick.distance * frame.sign, context.unit, unit), unit), opacity: tick.opacity * weight }));
        }
        const ticks = ticksFor(detail, transition.toUnit, transition.blend);
        ticks.push({ axis:'x', distance:0, text:formatGridDistance(0, transition.toUnit), opacity:transition.blend });
        if (transition.blend < 1 && transition.fromUnit !== transition.toUnit) {
            ticks.push(...ticksFor(oldDetail, transition.fromUnit, 1 - transition.blend),
                {axis:'x',distance:0,text:formatGridDistance(0,transition.fromUnit),opacity:1-transition.blend});
        }
        if (frame.axis) ticks.push({axis:'x',distance:radius * frame.sign * 0.95,text:'+' + frame.axis.toUpperCase(),opacity:0.8});
        const up = new Vector3(0, 1, 0).applyQuaternion(orientation);
        const labelRotation = orientation.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(1,0,0), Math.PI/2));
        const height = groundRulerAppearance.labelHeightPixels * localPixel / context.gridSpacing;
        const offset = (groundRulerAppearance.halfHeightPixels + groundRulerAppearance.labelGapPixels + groundRulerAppearance.labelHeightPixels / 2) * localPixel / context.gridSpacing;
        const used = new Set();
        for (const tick of ticks) {
            const key = tick.text; used.add(key);
            let label = labels.get(key);
            if (!label || label.pixelRatio !== pixelRatio) {
                label?.dispose(); label = createGridRulerLabel(tick.text,pixelRatio); labels.set(key,label); edgeRoot.add(label.mesh);
            }
            label.mesh.position.copy(frame.right).multiplyScalar(tick.distance / context.gridSpacing).addScaledVector(up,tick.text.startsWith('+') ? offset : -offset);
            label.mesh.quaternion.copy(labelRotation); label.mesh.scale.set(height * label.aspect,1,height);
            const fade = 1 - smoothFade(0.9,1,Math.abs(tick.distance / radius));
            label.mesh.material.opacity = opacity * tick.opacity * fade;
            label.mesh.visible = label.mesh.material.opacity > 0;
        }
        for (const [key,label] of labels) if (!used.has(key)) { label.dispose(); labels.delete(key); }
    }

    let enabled=true;
    /** @param {import('./views.js').View} view */
    function prepareForView(view) {
        grid.quaternion.identity();
        for (const labels of rulers.values()) for (const label of labels.values()) label.mesh.visible = false;
        for (const labels of edgeLabels.values()) for (const label of labels.values()) label.mesh.visible = false;
        edgeRoot.visible = false;
        if(!enabled){grid.visible=false;return;}
        // Perspective incidence belongs to the grid's origin/foot, which can be
        // at a different height from the orbit target. Orthographic rays remain
        // parallel regardless of the grid's position within the viewport.
        const direction = view.camera instanceof PerspectiveCamera ?
            context.getOrigin().sub(view.camera.getWorldPosition(new Vector3())).normalize() :
            view.camera.getWorldDirection(new Vector3());
        const blend = groundViewBlend(direction.y);
        grid.visible = blend.surface > 0;
        // Size the fade and subdivisions from the stable orbit scale. The fixed grid
        // origin can change depth or pass behind the camera during a pan or orbit.
        const units = cameraSpan(view.camera, view.controls?.target ?? context.getOrigin()) / getViewCanvas(view).clientHeight;
        if (!Number.isFinite(units) || units <= 0) { grid.visible = false; return; }
        const localPixel = units / context.unitScale;
        const currentFrame = `${context.spaceId}:${context.unit}:${context.rootUnit}`;
        if (currentFrame !== transitionFrame) {
            // Enter/exit jumps to a new scale. Old ruler families belong to the previous frame;
            // crossfading them here makes the new grid and labels briefly flash.
            transitions = new WeakMap();
            transitionFrame = currentFrame;
        }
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
        grid.material.uniforms.viewOpacity.value = blend.surface;
        grid.userData.cellSpacing = detail.spacing;
        grid.userData.rulerUnit = displayUnit;
        prepareEdge(view, detail, oldDetail, transition, localPixel, blend.edge);
        if (!grid.visible) return;

        // Pure scene tests can run without a browser canvas.
        if (typeof document === "undefined") return;
        const pixelRatio = view.renderer.getPixelRatio();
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
        ticks.push({ axis: "x", distance: detail.radius * gridAppearance.axisLabelRadiusFraction, text: '+X', opacity: 1 },
            { axis: "z", distance: detail.radius * gridAppearance.axisLabelRadiusFraction, text: '+Z', opacity: 1 });
        const used = new Set();
        for (const tick of ticks) {
            const key = `${tick.axis}:${tick.text}`;
            used.add(key);
            let label = labels.get(key);
            if (!label || label.pixelRatio !== pixelRatio) {
                label?.dispose(); label = createGridRulerLabel(tick.text,pixelRatio); labels.set(key, label); grid.add(label.mesh);
            }
            // Keep ruler text readable from Top and Bottom while it stays flat on X/Z.
            label.mesh.quaternion.identity();
            if (!view.camera.userData.freeOrbit) label.mesh.quaternion.copy(grid.quaternion).invert()
                .multiply(view.camera.getWorldQuaternion(new Quaternion()))
                .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2));
            const pixel = localPixel / detail.radius;
            const offset = gridAppearance.labelOffsetPixels * pixel;
            const title = tick.text === "+X" || tick.text === "+Z" || tick.text === "+Y";
            const margin = title ? offset * gridAppearance.axisLabelOffsetMultiplier : offset;
            label.mesh.position.set(tick.axis === "x" ? tick.distance / detail.radius : margin,
                pixel * 0.5, tick.axis === "z" ? tick.distance / detail.radius : margin);
            // Perspective labels use their own depth, just like the cursor. This prevents
            // text near the bottom of the view from ballooning as the camera approaches it.
            labelPosition.copy(label.mesh.position);
            labelPosition.multiplyScalar(detail.radius * context.unitScale).add(context.getOrigin());
            const labelUnits = worldUnitsPerPixel(view.camera, getViewCanvas(view), labelPosition);
            if (labelUnits === null) { label.mesh.visible = false; continue; }
            const height = gridAppearance.labelHeightPixels * labelUnits / (detail.radius * context.unitScale);
            label.mesh.scale.set(height * label.aspect, 1, height);
            if (tick.axis === "z") label.mesh.position.x += height * label.aspect / 2;
            label.mesh.material.opacity = tick.opacity * blend.surface;
            label.mesh.visible = true;
        }
        for (const [key, label] of labels) if (!used.has(key)) { label.dispose(); labels.delete(key); }
    }

    /** @param {import('./views.js').View} view */
    function removeView(view) {
        for (const label of rulers.get(view)?.values() ?? []) label.dispose();
        for (const label of edgeLabels.get(view)?.values() ?? []) label.dispose();
        edgeLabels.delete(view);
        rulers.delete(view); transitions.delete(view);
    }

    function dispose() {
        for (const labels of rulers.values()) for (const label of labels.values()) label.dispose();
        rulers.clear();
        for (const labels of edgeLabels.values()) for (const label of labels.values()) label.dispose();
        edgeLabels.clear(); edgeRoot.removeFromParent(); edgeRuler.geometry.dispose(); edgeRuler.material.dispose();
        grid.removeFromParent();
        grid.geometry.dispose();
        grid.material.dispose();
    }
    return { prepareForView, removeView, dispose,
        /** Includes the plane, axis lines and all edge/ground ruler labels. @param {boolean} visible */
        setVisible(visible){enabled=visible;}
    };
}
