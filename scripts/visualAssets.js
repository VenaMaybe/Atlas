// @ts-check
import * as THREE from "three";
import {measureLabelText,fontString} from './atlasText.js';
import {defaultTypography} from '../libraries/atlas/typography.js';
import { mapThemeColors } from './mapTheme.js';

/**
 * Reusable shapes and appearance settings for the map.
 * Factories return a NEW object so position, scale, and visibility stay independent.
 * Geometry and materials are shared unless they need per-object editing.
 * Clone a material before changing the appearance of just one instance.
 * Do not dispose shared resources when removing an individual object.
 */

export const sceneBackground = "#181a1b";
let themeColors = mapThemeColors.dark;
/** @type {Set<() => void>} */
const themeListeners = new Set();
/** Theme subscriptions belong to their disposable GPU resource.
 * @param {THREE.Material | THREE.Texture} resource @param {() => void} update */
function followTheme(resource, update) {
    themeListeners.add(update); resource.addEventListener('dispose', () => themeListeners.delete(update)); update();
}
/** Recolor paper, grid and text without rebuilding the scene or changing object colors.
 * @param {import('./mapTheme.js').MapTheme} theme */
export function setMapVisualTheme(theme) {
    setMapVisualPalette(mapThemeColors[theme]);
}
/** @param {import('../libraries/atlas/styles.js').Palette} palette */
export function setMapVisualPalette(palette) {
    themeColors = palette;
    for (const update of themeListeners) update();
}

/** Screen-space navigation art. Interaction is supplied by the map editor.
 * Labels and geometry stay with the other visual assets.
 */
export function createAxisGizmo() {
    const namespace = 'http://www.w3.org/2000/svg';
    /** @param {string} tag */
    const svgElement = tag => document.createElementNS(namespace, tag);
    const element = document.createElement('div'); element.className = 'map-axis-gizmo';
    element.setAttribute('data-editor-ui', ''); element.setAttribute('aria-label', 'View direction');
    const svg = svgElement('svg'); svg.setAttribute('viewBox', '0 0 88 88');
    const background = svgElement('circle'); background.setAttribute('cx', '44'); background.setAttribute('cy', '44');
    background.setAttribute('r', '40'); background.setAttribute('class', 'gizmo-background'); svg.append(background);
    const colors = { x: '#df7279', y: '#88bd70', z: '#75a9e5' };
    const names = { x: ['Right', 'Left'], y: ['Top', 'Bottom'], z: ['Front', 'Back'] };
    const directions = { x: 'right', y: 'top', z: 'front' };
    /** @type {{group: SVGElement, line: SVGElement, circle: SVGElement, text: SVGElement, axis: 'x'|'y'|'z', sign: number, depth: number}[]} */
    const points = [];
    for (const axis of /** @type {const} */ (['x', 'y', 'z'])) for (const sign of [1, -1]) {
        const group = svgElement('g'); group.dataset.direction = directions[axis]; group.dataset.reverse = String(sign < 0);
        group.setAttribute('role', 'button'); group.setAttribute('tabindex', '0');
        const title = names[axis][sign > 0 ? 0 : 1] + ' view';
        group.setAttribute('aria-label', title);
        const tooltip = svgElement('title'); tooltip.textContent = title;
        const line = svgElement('line'); line.setAttribute('x1', '44'); line.setAttribute('y1', '44');
        line.setAttribute('stroke', colors[axis]); line.setAttribute('stroke-width', '1.2');
        const circle = svgElement('circle'); circle.setAttribute('r', '8');
        circle.setAttribute('fill', sign > 0 ? colors[axis] : '#25282c'); circle.setAttribute('stroke', colors[axis]);
        const text = svgElement('text'); text.textContent = (sign < 0 ? '−' : '') + axis.toUpperCase();
        text.setAttribute('text-anchor', 'middle'); text.setAttribute('dy', '.35em'); text.setAttribute('fill', sign > 0 ? '#17191b' : colors[axis]);
        group.append(tooltip, line, circle, text); svg.append(group);
        points.push({ group, line, circle, text, axis, sign, depth: 0 });
    }
    element.append(svg);
    const inverse = new THREE.Quaternion(), point = new THREE.Vector3();
    /** @param {THREE.Camera} camera */
    function update(camera) {
        camera.getWorldQuaternion(inverse).invert();
        for (const entry of points) {
            point.set(0, 0, 0); point[entry.axis] = entry.sign;
            point.applyQuaternion(inverse); entry.depth = point.z;
            const x = 44 + point.x * 29, y = 44 - point.y * 29;
            entry.line.setAttribute('x2', String(x)); entry.line.setAttribute('y2', String(y));
            entry.circle.setAttribute('cx', String(x)); entry.circle.setAttribute('cy', String(y));
            entry.text.setAttribute('x', String(x)); entry.text.setAttribute('y', String(y));
            entry.group.setAttribute('opacity', point.z < -0.1 ? '0.6' : '1');
        }
        // Far axes go first, so the nearer axis remains clickable where they overlap.
        for (const entry of [...points].sort((a, b) => a.depth - b.depth)) svg.append(entry.group);
    }
    return { element, update };
}
/** Screen-space appearance of object name labels. */
export const nameLabelAppearance = {
    labelPixels: 18,
    labelGapPixels: 12,
    labelMaxWidthPixels: 230
};

/** Cursor diameter on screen in CSS pixels, independent of system size and zoom. */
export const cursorSizePixels = 6;
/** Shared screen sizes keep visible markers and selection hit areas in agreement. */
export const markerSizePixels = 16;
export const footprintSizePixels = 24;
export const footprintPickSizePixels = 48;
export const originSizePixels = 42;
/** System marker radius in scene units; markers grow on screen when zooming in. */
export const celestialMarkerRadius = 0.15;

const cursorRadius = 0.15;
/** Unscaled cursor diameter used to calculate its screen-size compensation. */
export const cursorDiameter = cursorRadius * 2;

const cursorGeometry = new THREE.SphereGeometry(cursorRadius, 16, 12);
const systemGeometry = new THREE.SphereGeometry(celestialMarkerRadius, 16, 12);
const cursorMaterial = new THREE.MeshBasicMaterial({ color: "#ffdd66" });
const systemMaterial = new THREE.MeshBasicMaterial({ color: "#ffe36d" });
const celestialMaterials = {
    celestialGroup: systemMaterial,
    star: new THREE.MeshBasicMaterial({ color: "#ffe36d" }),
    planet: new THREE.MeshBasicMaterial({ color: "#86bfff" }),
    moon: new THREE.MeshBasicMaterial({ color: "#d6d6d6" }),
    brownDwarf: new THREE.MeshBasicMaterial({ color: "#ce997b" }),
    smallBody: new THREE.MeshBasicMaterial({ color: "#b1bcaa" }),
    density: new THREE.MeshBasicMaterial({ color: "#7fa9b5" }),
    other: new THREE.MeshBasicMaterial({ color: "#dab0ee" })
};
/** Marker presets: add shapes/sizes here without changing world records or tool code.
 * sizePixels is the nominal shape height; outlines are centered on its edges.
 * @type {Record<string, {shape: 'sphere' | 'triangle' | 'question' | 'diamond', sizePixels: number, borderPixels: number, billboard: boolean}>}
 */
export const markerStyles = {
    body: { shape: "sphere", sizePixels: markerSizePixels, borderPixels: 0, billboard: false },
    celestialGroup: { shape: "triangle", sizePixels: 12, borderPixels: 2, billboard: true },
    other: { shape: "question", sizePixels: 16, borderPixels: 0, billboard: true },
    density: { shape: "diamond", sizePixels: 6, borderPixels: 0, billboard: true }
};

/** @param {string} type */
export function getCelestialMarkerStyle(type) {
    return markerStyles[type] ?? markerStyles.body;
}

/** Shared triangle geometry has a nominal height of one, centered on its centroid.
 * A centered border preserves a real hole even for a thick stroke on a small icon.
 * @param {number} borderRatio Stroke width divided by nominal height.
 */
function triangleOutlineGeometry(borderRatio) {
    const offset = borderRatio / 2;
    const outerScale = 1 + 3 * offset;
    const innerScale = 1 - 3 * offset;
    if (innerScale <= 0) throw new Error("Triangle border must be less than two-thirds of its nominal size.");
    const triangle = (/** @type {number} */ scale) => [
        new THREE.Vector2(0, 2 / 3 * scale),
        new THREE.Vector2(-1 / Math.sqrt(3) * scale, -1 / 3 * scale),
        new THREE.Vector2(1 / Math.sqrt(3) * scale, -1 / 3 * scale)
    ];
    const shape = new THREE.Shape(triangle(outerScale));
    shape.holes.push(new THREE.Path(triangle(innerScale).reverse()));
    return new THREE.ShapeGeometry(shape);
}

/** A camera-facing question mark, one unit tall, with a separate dot. */
function questionMarkGeometry() {
    const hook = new THREE.Shape();
    hook.moveTo(-0.3, 0.22);
    hook.bezierCurveTo(-0.3, 0.6, 0.32, 0.6, 0.32, 0.22);
    hook.bezierCurveTo(0.32, 0.02, 0.08, -0.02, 0.08, -0.17);
    hook.lineTo(0.08, -0.22); hook.lineTo(-0.08, -0.22); hook.lineTo(-0.08, -0.15);
    hook.bezierCurveTo(-0.08, 0.08, 0.15, 0.09, 0.15, 0.23);
    hook.bezierCurveTo(0.15, 0.39, -0.13, 0.39, -0.13, 0.22);
    hook.closePath();
    const dot = new THREE.Shape();
    dot.absarc(0, -0.41, 0.09, 0, Math.PI * 2, false);
    return new THREE.ShapeGeometry([hook, dot]);
}

/** @type {Map<string, THREE.BufferGeometry>} */
const markerGeometries = new Map();
const flatMarkerMaterials = Object.fromEntries(Object.entries(celestialMaterials).map(([type, material]) => {
    const flat = material.clone();
    flat.side = THREE.DoubleSide;
    return [type, flat];
}));
const stemMaterial = new THREE.LineBasicMaterial({
    color: "#ffe36d",
    transparent: true,
    opacity: 0.65
});
const footprintGeometry = new THREE.RingGeometry(0.12, 0.19, 24);
/** Radius used when clicking a footprint, including a small selection tolerance. */
export const footprintPickRadius = 0.26;
/** Visible footprint radius used for overlap with a ground-selection rectangle. */
export const footprintRadius = 0.19;
const footprintMaterial = new THREE.MeshBasicMaterial({
    color: "#85cebb",
    side: THREE.DoubleSide
});
const cubeGeometry = new THREE.BoxGeometry(1, 1, 1);
const cubeMaterial = new THREE.MeshBasicMaterial({
    color: "#00ff00",
    transparent: true,
    opacity: 0.35
});

// Selection shapes are defined here; interaction tools only position/scale instances.
const selectionDotGeometry = new THREE.CircleGeometry(0.045, 16);
const selectionDotMaterial = new THREE.MeshBasicMaterial({
    color: "#ff4545", side: THREE.DoubleSide, depthTest: false, depthWrite: false
});
const selectionFillGeometry = new THREE.PlaneGeometry(1, 1);
const selectionFillMaterial = new THREE.MeshBasicMaterial({
    color: "#d6d6d6", transparent: true, opacity: 0.16,
    side: THREE.DoubleSide, depthWrite: false
});
const selectionBorderGeometry = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-0.5, 0, -0.5),
    new THREE.Vector3(0.5, 0, -0.5),
    new THREE.Vector3(0.5, 0, 0.5),
    new THREE.Vector3(-0.5, 0, 0.5)
]);
const selectionBorderMaterial = new THREE.LineBasicMaterial({
    color: "#d6d6d6", transparent: true, opacity: 0.85, depthWrite: false
});

/** Create the small red selection dot at the +X/+Z corner of a footprint. */
export function createSelectionIndicator() {
    const dot = new THREE.Mesh(selectionDotGeometry, selectionDotMaterial);
    dot.userData.role = "selection-indicator";
    dot.rotation.x = -Math.PI / 2;
    dot.position.set(footprintRadius, 0.025, footprintRadius);
    dot.renderOrder = 4;
    dot.visible = false;
    return dot;
}

/**
 * Create a unit ground rectangle centered at its origin. Scale X/Z to its bounds.
 * A small Y offset avoids flickering against the grid; footprints remain above it.
 * Resources are shared, so removing this group must not dispose them individually.
 */
export function createSelectionBox() {
    const group = new THREE.Group();
    group.userData.role = "selection-box";
    const fill = new THREE.Mesh(selectionFillGeometry, selectionFillMaterial);
    fill.rotation.x = -Math.PI / 2;
    fill.position.y = 0.005;
    fill.renderOrder = 1;
    const border = new THREE.LineLoop(selectionBorderGeometry, selectionBorderMaterial);
    border.position.y = 0.007;
    border.renderOrder = 2;
    group.add(fill, border);
    group.visible = false;
    return group;
}

/** Create an independently movable cursor using the shared cursor geometry. */
export function createCursorMarker() {
    return new THREE.Mesh(cursorGeometry, cursorMaterial);
}

/** Create a marker from its visual preset, sharing geometry and materials. @param {string} type */
export function createCelestialMarker(type = "celestialGroup") {
    const style = getCelestialMarkerStyle(type);
    if(style.shape==='diamond'){
        let geometry=markerGeometries.get('diamond');
        if(!geometry){geometry=new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(0,.5),new THREE.Vector2(-.5,0),new THREE.Vector2(0,-.5),new THREE.Vector2(.5,0)]));markerGeometries.set('diamond',geometry);}
        return new THREE.Mesh(geometry,flatMarkerMaterials.density);
    }
    if (style.shape === "question") {
        let geometry = markerGeometries.get('question');
        if (!geometry) { geometry = questionMarkGeometry(); markerGeometries.set('question', geometry); }
        return new THREE.Mesh(geometry, flatMarkerMaterials.other);
    }
    if (style.shape === "triangle") {
        const key = `triangle:${style.borderPixels / style.sizePixels}`;
        let geometry = markerGeometries.get(key);
        if (!geometry) {
            geometry = triangleOutlineGeometry(style.borderPixels / style.sizePixels);
            markerGeometries.set(key, geometry);
        }
        return new THREE.Mesh(geometry, flatMarkerMaterials[type] ?? flatMarkerMaterials.celestialGroup);
    }
    const material = celestialMaterials[/** @type {keyof typeof celestialMaterials} */ (type)] ?? systemMaterial;
    return new THREE.Mesh(systemGeometry, material);
}

/**
 * Create a height stem with its OWN geometry, since every stem has different endpoints.
 * The caller can update its geometry with setFromPoints and dispose that geometry on removal.
 */
export function createHeightStem() {
    return new THREE.Line(new THREE.BufferGeometry(), stemMaterial);
}

/** Create a ring lying flat just above the x/z floor. */
export function createFootprint() {
    const footprint = new THREE.Mesh(footprintGeometry, footprintMaterial);
    footprint.rotation.x = -Math.PI / 2;
    // The per-view screen-size calculation supplies a scale-appropriate floor offset.
    footprint.position.y = 0;
    return footprint;
}

/** Circular fade distances measured from the grid's own origin in scene units. */
export const gridFadeStart = 9;
export const gridFadeEnd = 10;

/** Grid geometry, shaders and ruler typography live here; the controller supplies scale. */
export const gridAppearance = {
    radiusPixels: 500,
    targetCellPixels: 80,
    unitTransitionMs: 100,
    labelHeightPixels: 22,
    labelOffsetPixels: 18,
    /** 0 = center, 1 = circular edge. */
    axisLabelRadiusFraction: 0.58,
    /** Sideways gap from the axis, as a multiple of labelOffsetPixels. */
    axisLabelOffsetMultiplier: 3
};

/** The edge-on ground uses a screen-facing stroke, not a thicker ground surface. */
export const groundRulerAppearance = {
    halfHeightPixels: 8,
    labelHeightPixels: 16,
    labelGapPixels: 5,
    fadeInAngleDegrees: 8,
    fullOpacityAngleDegrees: 2
};

/** A one-pixel ground line with antialiased minor/major distance ticks.
 * The controller supplies world scale and camera orientation; all geometry stays here.
 */
export function createGroundRuler() {
    // Use actual stroke geometry instead of a transparent full-width shader quad.
    // Empty ruler space then draws no fragments, including on orthographic GPU paths.
    const geometry = new THREE.BufferGeometry();
    const material = new THREE.MeshBasicMaterial({
        color: '#b7bdbb', vertexColors: true, transparent: true,
        depthWrite: false, side: THREE.DoubleSide, toneMapped: false
    });
    followTheme(material, () => material.color.set(themeColors.ruler));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.userData.role = 'ground-ruler';
    mesh.renderOrder = 1;
    let previous = '';
    /** @param {number} fineSpacing @param {number} fineOpacity
     * @param {number} oldSpacing @param {number} oldOpacity @param {number} blend
     * @param {number} pixelWidth Width of a screen pixel in normalized ruler coordinates.
     */
    function updateTicks(fineSpacing, fineOpacity, oldSpacing, oldOpacity, blend, pixelWidth) {
        const key = [fineSpacing, fineOpacity, oldSpacing, oldOpacity, blend, pixelWidth].join(':');
        if (key === previous) return;
        previous = key;
        /** @type {number[]} */
        const positions = [], colors = /** @type {number[]} */([]);
        /** @param {number} x */
        function fade(x) {
            const t = THREE.MathUtils.clamp((Math.abs(x) - gridFadeStart / gridFadeEnd) / (1 - gridFadeStart / gridFadeEnd), 0, 1);
            return 1 - t * t * (3 - 2 * t);
        }
        /** @param {number} left @param {number} right @param {number} bottom @param {number} top @param {number} opacity */
        function stroke(left, right, bottom, top, opacity) {
            if (opacity <= 0) return;
            for (const [x,y] of [[left,bottom],[right,bottom],[right,top],[left,bottom],[right,top],[left,top]]) {
                positions.push(x,y,0); colors.push(1,1,1,opacity * fade(x));
            }
        }
        // Segment the baseline so the final tenth fades at both ends.
        for (let i = 0; i < 100; i++) stroke(-1 + i / 50, -1 + (i + 1) / 50,
            -0.5 / groundRulerAppearance.halfHeightPixels, 0.5 / groundRulerAppearance.halfHeightPixels, 0.5);
        /** @param {number} spacing @param {number} fine @param {number} weight */
        function family(spacing, fine, weight) {
            if (!(spacing > 0) || !Number.isFinite(spacing) || weight <= 0) return;
            const count = Math.floor(1 / spacing);
            for (let index = -count; index <= count; index++) {
                const major = index % 10 === 0, middle = index % 5 === 0;
                const height = (major ? 8 : middle ? 5 : 3) / groundRulerAppearance.halfHeightPixels;
                const opacity = (major ? 1 : middle ? 0.75 : fine * 0.6) * 0.8 * weight;
                const x = index * spacing;
                stroke(Math.max(-1,x - pixelWidth / 2), Math.min(1,x + pixelWidth / 2), -height, height, opacity);
            }
        }
        if (fineSpacing === oldSpacing && fineOpacity === oldOpacity) family(fineSpacing, fineOpacity, 1);
        else { family(oldSpacing, oldOpacity, 1 - blend); family(fineSpacing, fineOpacity, blend); }
        const count = positions.length / 3;
        if (!geometry.attributes.position || geometry.attributes.position.count < count) {
            const capacity = Math.max(2048, count * 2);
            geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage));
            geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage));
        }
        geometry.attributes.position.array.set(positions); geometry.attributes.position.needsUpdate = true;
        geometry.attributes.color.array.set(colors); geometry.attributes.color.needsUpdate = true;
        geometry.setDrawRange(0,count); geometry.computeBoundingSphere();
    }
    return Object.assign(mesh, { updateTicks });
}

/** A flat, antialiased grid. Fine subdivisions fade in without moving existing lines. */
export function createMapGrid() {
    const geometry = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    const material = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
        uniforms: {
            fineSpacing: { value: 0.1 }, fineOpacity: { value: 1 },
            previousFineSpacing: { value: 0.1 }, previousFineOpacity: { value: 1 }, scaleBlend: { value: 1 },
            viewOpacity: { value: 1 },
            fadeStart: { value: gridFadeStart / gridFadeEnd },
            gridColor: { value: new THREE.Color("#939393") },
            axisColor: { value: new THREE.Color("#eeeeee") }
        },
        vertexShader: `
            varying vec2 gridPosition;
            #include <common>
            #include <logdepthbuf_pars_vertex>
            void main() {
                gridPosition = position.xz;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                #include <logdepthbuf_vertex>
            }`,
        fragmentShader: `
            varying vec2 gridPosition;
            uniform float fineSpacing;
            uniform float fineOpacity;
            uniform float previousFineSpacing;
            uniform float previousFineOpacity;
            uniform float scaleBlend;
            uniform float fadeStart;
            uniform float viewOpacity;
            uniform vec3 gridColor;
            uniform vec3 axisColor;
            #include <common>
            #include <logdepthbuf_pars_fragment>
            float lines(float spacing) {
                vec2 cell = gridPosition / spacing;
                vec2 distanceToLine = abs(fract(cell - 0.5) - 0.5) / max(fwidth(cell), vec2(0.000001));
                return 1.0 - min(min(distanceToLine.x, distanceToLine.y), 1.0);
            }
            void main() {
                #include <logdepthbuf_fragment>
                float currentGrid = max(lines(fineSpacing) * fineOpacity, lines(fineSpacing * 10.0));
                float previousGrid = max(lines(previousFineSpacing) * previousFineOpacity, lines(previousFineSpacing * 10.0));
                float grid = mix(previousGrid, currentGrid, scaleBlend);
                vec2 axisDistance = abs(gridPosition) / max(fwidth(gridPosition), vec2(0.000001));
                float axis = 1.0 - min(min(axisDistance.x, axisDistance.y), 1.0);
                float fade = 1.0 - smoothstep(fadeStart, 1.0, length(gridPosition));
                gl_FragColor = vec4(mix(gridColor, axisColor, axis), max(grid * 0.35, axis * 0.5) * fade * viewOpacity);
                #include <colorspace_fragment>
            }`
    });
    followTheme(material, () => {
        material.uniforms.gridColor.value.set(themeColors.grid);
        material.uniforms.axisColor.value.set(themeColors.axis);
    });
    return new THREE.Mesh(geometry, material);
}

const rulerLabelGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

/** Flat text on the X/Z floor, with its own disposable texture and material.
 * @param {string} text
 * @param {number} [pixelRatio] Keep the same text density on high-DPI displays.
 */
export function createGridRulerLabel(text, pixelRatio = 1) {
    const canvas = document.createElement("canvas");
    const drawing = canvas.getContext("2d");
    if (!drawing) throw new Error("Cannot create grid ruler text.");
    drawing.font = "28px sans-serif";
    const width = Math.ceil(drawing.measureText(text).width) + 16, height = 44;
    canvas.width = Math.ceil(width * pixelRatio); canvas.height = Math.ceil(height * pixelRatio);
    drawing.setTransform(canvas.width/width,0,0,canvas.height/height,0,0);
    drawing.font = "28px sans-serif";
    drawing.textAlign = "center";
    drawing.textBaseline = "middle";
    const texture = new THREE.CanvasTexture(canvas);
    followTheme(texture, () => {
        drawing.clearRect(0,0,width,height); drawing.fillStyle = themeColors.rulerText;
        drawing.fillText(text,width/2,height/2); texture.needsUpdate = true;
    });
    texture.colorSpace = THREE.SRGBColorSpace;
    // Flat text is strongly foreshortened in orbit views. Isotropic mip filtering
    // blurs along the wide direction too; anisotropy keeps those strokes readable.
    texture.anisotropy = 16;
    texture.minFilter = THREE.LinearMipmapLinearFilter; texture.magFilter = THREE.LinearFilter;
    const material = new THREE.MeshBasicMaterial({
        map: texture, transparent: true, depthWrite: false,
        side: THREE.DoubleSide, toneMapped: false
    });
    const mesh = new THREE.Mesh(rulerLabelGeometry, material);
    mesh.renderOrder = 1;
    return { mesh, aspect: width / height, pixelRatio,
        dispose() { mesh.removeFromParent(); material.dispose(); texture.dispose(); } };
}

/** Create the translucent demonstration cube. */
export function createDemoCube() {
    return new THREE.Mesh(cubeGeometry, cubeMaterial);
}

/** A compact billboard name tag, independent of the object's physical radius.
 * @param {string} text
 * @param {number} [pixelRatio] Match the view's drawing buffer rather than downsampling text.
 * @param {import('../libraries/atlas/typography.js').Typography} [typography]
 */
export function createObjectNameLabel(text, pixelRatio = 1, typography=defaultTypography('dark')) {
    const canvas = document.createElement("canvas");
    const drawing = (()=>{const context=canvas.getContext('2d');if(!context)throw new Error('Cannot draw object name.');return context;})();
    const metrics=measureLabelText(text,typography,nameLabelAppearance.labelMaxWidthPixels);
    const font = fontString(typography);
    const rasterWidth=Math.ceil(metrics.width*pixelRatio),rasterHeight=Math.ceil(metrics.height*pixelRatio);
    // Display whole texture pixels, including fractional halo padding. Resizing
    // this rectangle back to the unrounded metrics would blur the glyphs again.
    const height = rasterHeight/pixelRatio;
    const padding = metrics.padding+metrics.left;
    drawing.font = font;
    const maxWidth = nameLabelAppearance.labelMaxWidthPixels - padding * 2;
    const name = metrics.text;
    const width = rasterWidth/pixelRatio;
    canvas.width = rasterWidth;
    canvas.height = rasterHeight;
    drawing.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    drawing.font = font;
    drawing.textBaseline = "middle";
    const texture = new THREE.CanvasTexture(canvas);
    /** @type {{text:string,background:string}|null} */let colors=null;
    function drawName() {
        drawing.clearRect(0,0,width,height); drawing.fillStyle = colors?.background??themeColors.nameBackground;
        drawing.fillRect(0,0,width,height); drawing.fillStyle = colors?.text??themeColors.nameText;
        if(typography.haloPixels){drawing.strokeStyle=typography.haloColor;drawing.lineWidth=2*typography.haloPixels;drawing.lineJoin='round';drawing.strokeText(name,padding,height/2);}
        drawing.fillText(name,padding,height/2); texture.needsUpdate = true;
    }
    followTheme(texture, drawName);
    texture.colorSpace = THREE.SRGBColorSpace;
    // These labels stay at one screen size; mipmaps add unnecessary text smoothing.
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    const material = new THREE.SpriteMaterial({ map: texture, transparent: true,
        depthTest: false, depthWrite: false, toneMapped: false });
    const sprite = new THREE.Sprite(material);
    sprite.center.set(0, 0.5);
    sprite.userData.labelText=metrics.text;
    sprite.renderOrder = 6;
    return { sprite, aspect: width / height, pixelRatio, widthPixels:width,heightPixels:height,textureWidth:rasterWidth,textureHeight:rasterHeight,
        /** @param {{text:string,background:string}} next */
        setColors(next) { if(colors?.text===next.text&&colors?.background===next.background)return;colors={...next};drawName(); },
        dispose() { sprite.removeFromParent(); material.dispose(); texture.dispose(); } };
}

/** Atlas-style text: all label texture/material creation lives with the other assets.
 * @param {string} text
 * @param {number} [pixelRatio] Match the renderer just like object-name labels.
 */
export function createAtlasLabel(text, pixelRatio = 1) {
    const canvas = document.createElement("canvas");
    const drawing = canvas.getContext("2d");
    if (!drawing) throw new Error("Cannot draw scene label.");
    const style={...defaultTypography('dark'),sizePixels:16},metrics=measureLabelText(text,style,1e6);
    const font = metrics.font, height = metrics.height;
    drawing.font = font;
    const width = metrics.width;
    canvas.width = Math.ceil(width*pixelRatio); canvas.height = Math.ceil(height*pixelRatio);
    drawing.setTransform(canvas.width/width,0,0,canvas.height/height,0,0);
    drawing.font = font;
    drawing.textAlign = "left";
    drawing.textBaseline = "middle";
    const texture = new THREE.CanvasTexture(canvas);
    followTheme(texture, () => {
        drawing.clearRect(0,0,width,height); drawing.fillStyle = themeColors.label;
        drawing.fillText(text,metrics.padding+metrics.left,height/2); texture.needsUpdate = true;
    });
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter; texture.magFilter = THREE.LinearFilter;
    const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false });
    const sprite = new THREE.Sprite(material);
    return { sprite, aspect: width / height, heightPixels: height, pixelRatio,
        dispose() { sprite.removeFromParent(); material.dispose(); texture.dispose(); } };
}
