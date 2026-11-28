// @ts-check
import * as THREE from 'three';
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { createCursorController } from "./cursor.js";
import { createPlanetPlacementController } from "./planetPlacement.js";
import { createWorldStore } from "./worldStore.js";
import { createPlanetVisual } from "./planetVisual.js";
//import { scaleMeshToPixels } from "./screenSize.js";

// Hikey this is like making a View class, since it eventually contains all this
/** My type-hint for View, aka camera and a renderer
 * @typedef {object} View
 * @property {HTMLElement} element
 * @property {THREE.PerspectiveCamera | THREE.OrthographicCamera} camera
 * @property {THREE.WebGLRenderer} renderer
 * @property {OrbitControls} controls
*/

/**
 * Create a complete map view inside an HTML container.
 * @param {string} selector
 * @param {THREE.PerspectiveCamera | THREE.OrthographicCamera} camera
 * @returns {View}
 */
function createView(selector, camera) {
    // Link to HTML
    const element = document.querySelector(selector);
    if (!(element instanceof HTMLElement)) {
        throw new Error('Missing view html container: ${selector}');
    }

    // Make renderers
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    element.appendChild(renderer.domElement);

    // Make controls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableRotate = camera instanceof THREE.PerspectiveCamera; // only let persp cams rotate
    controls.mouseButtons = {
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.PAN
    };
    controls.update();
    controls.saveState();

    // Return a 'View'
    return { element, camera, renderer, controls };
}

// Storage for planets
const worldStore = createWorldStore();

/**
 * Save a planet record and display its visual.
 * @param {{x: number, y: number, z: number}} position
 */
function confirmPlanetPlacement(position) {
    const planet = worldStore.addPlanet("Unnamed planet", position);
    const visual = createPlanetVisual(planet);

    scene.add(visual.group);
}

//====================================
// Scene
const scene = new THREE.Scene();

// Cameras
const aspect = window.innerWidth / window.innerHeight;
const perspectiveCamera = new THREE.PerspectiveCamera( 75, aspect, 0.1, 1000 );
perspectiveCamera.position.set(4, 3, 6);

const frustumSize = 20;
const topDownCamera = new THREE.OrthographicCamera(
  (-frustumSize * aspect) / 2,
  (frustumSize * aspect) / 2,
  frustumSize / 2,
  -frustumSize / 2,
  0.1,
  100
);
topDownCamera.position.set(0, 50, 0);
topDownCamera.up.set(0, 0, -1); // Orient top of screen toward -Z (north)
topDownCamera.lookAt(0, 0, 0);
topDownCamera.zoom = 0.9;

// Make our views.
const views = [
    createView("#placer-container", topDownCamera),
    createView("#map-container", perspectiveCamera),
];

function resizeRenderer() {
    for (const view of views) {
        const width = view.element.clientWidth;
        const height = view.element.clientHeight;
        const aspect = width / height;
    
        view.renderer.setSize(width, height, false);
    
        if (view.camera instanceof THREE.PerspectiveCamera) {
            view.camera.aspect = aspect;
        }

        if (view.camera instanceof THREE.OrthographicCamera) {
            const viewHeight = frustumSize;
            const viewWidth = viewHeight * aspect;

            view.camera.left = -viewWidth / 2;
            view.camera.right = viewWidth / 2;
            view.camera.top = viewHeight / 2;
            view.camera.bottom = -viewHeight / 2;
        }

        view.camera.updateProjectionMatrix();
    }
}

resizeRenderer();
window.addEventListener("resize", resizeRenderer);


// Controls Keybinds
window.addEventListener("keydown", event => {
    if (event.code !== "Space" || event.repeat) return;

    // not in html
    if (
        event.target instanceof HTMLElement &&
        event.target.closest("input, textarea, select, [contenteditable]")
    ) return;

    event.preventDefault();

    for (const view of views) {
        view.controls.reset();
    }
})


// Scene
    scene.background = new THREE.Color("#181a1b");

    // Background Grid
        const grid = new THREE.GridHelper(20, 20, "#eeeeee", "#939393")
        grid.material.transparent = true;
        grid.material.opacity = 0.35;
        scene.add(grid);

    // Cube
        const geometry = new THREE.BoxGeometry( 1, 1, 1 );
        const material = new THREE.MeshBasicMaterial( { color: 0x00ff00 } );
        const cube = new THREE.Mesh( geometry, material );
        cube.material.transparent = true;
        cube.material.opacity = 0.35;
        scene.add( cube );

// Setup Cursor Control
    const cursorController = createCursorController(scene, views);

// Setup Planet Placer
    const planetPlacerController = createPlanetPlacementController(scene, views, cursorController, confirmPlanetPlacement);

/** This loop runs per frame
 * @param {number} time Animation timestamp in milliseconds. 
 */
function animate( time ) {
    cube.rotation.x = time / 2000;
    cube.rotation.y = time / 1000;

    for(const view of views) {
        view.controls.update();
    }

    cursorController.update();
    planetPlacerController.update();

    for(const view of views) {
        //scaleMeshToPixels(cube, view, 30, 1);
        cursorController.scaleForView(view);

        view.renderer.render( scene, view.camera);
    }
}

// Just starting the animation loop somewhere
views[0].renderer.setAnimationLoop( animate );
