// @ts-check
import * as THREE from "three";
import { scaleMeshToPixels } from "./screenSize.js";

/** Purpose:
 *      Find and draw the pointer at intersection with galactic plane.
*/

// Cursor Controller Class
/** Bundle of functions that control the cursor and provide info
 * @typedef {object} CursorController
 * @property {() => void} update
 * @property {(view: import("./map.js").View) => void} scaleForView
 * @property {() => THREE.Vector3} locationClone
 * @property {(enabled: boolean) => void} setFollowingPointer
 * @property {(position: THREE.Vector3) => void} setPosition
*/

/** Create a shared cursorController from either view.
 * @param {THREE.Scene} scene
 * @param {import("./map.js").View[]} views
 * @returns {CursorController}
 */
export function createCursorController(scene, views) {
    const raycaster = new THREE.Raycaster();
    const mousePointer = new THREE.Vector2();

    const girdAsPlane = new THREE.Plane(
        new THREE.Vector3(0, 1, 0),
        0
    )

    const intersection = new THREE.Vector3();
    const cursorGeo = new THREE.SphereGeometry(0.15, 16, 12);
    const cursorMat = new THREE.MeshBasicMaterial({
        color: 0xffdd66
    });

    const cursor = new THREE.Mesh(cursorGeo, cursorMat);

    // flag
    let followingPointer = true;

    // Cursor in View
    scene.add(cursor);
    cursor.visible = false;
    
    /** @type {import("./map.js").View | null} */
    let activeView = null;

    for (const view of views) {
        const canvas = view.renderer.domElement;

        /** callback to update internal mouse pos
         * @param {PointerEvent} event */
        function updateMousePointerPosition(event) {
            if (!followingPointer) return;

            activeView = view;

            const rect = canvas.getBoundingClientRect();

            mousePointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
            mousePointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
        }

        canvas.addEventListener("pointermove", updateMousePointerPosition);
    }

    /** updates internal position when called per frame based on current mouse location */
    function updateCursorPosition() {
        if (activeView === null) return;
        if (!followingPointer) return;

        const camera = activeView.camera;

        camera.updateMatrixWorld();
        raycaster.setFromCamera(mousePointer, camera);

        const hit = raycaster.ray.intersectPlane(
            girdAsPlane,
            intersection
        );

        cursor.visible = hit !== null;

        if (hit !== null) {
            cursor.position.copy(intersection);
        };
    };
    
    /** Scaling
     * @param {import("./map.js").View} view */
    function scaleForView(view) {
        scaleMeshToPixels(cursor, view, 6, 0.3)
    }

    /** Function that exposes the current x/z location of the cursor
     */
    function getLocation() {
        return cursor.position.clone();
    }

    /** @param {boolean} enabled */
    function setFollowingPointer(enabled) {
        followingPointer = enabled;
    }

    /** @param {THREE.Vector3} position */
    function setPosition(position) {
        cursor.position.copy(position);
        cursor.visible = true;
    }

    return {
        update: updateCursorPosition,
        scaleForView,
        locationClone: getLocation,
        setFollowingPointer,
        setPosition
    };

    // canvas.addEventListener("pointerdown", event => {
    //     // Right mouse button
    //     if (event.button !== 2) return;

    //     updateCursorPosition(cursor, canvas, event);
    // });

}
