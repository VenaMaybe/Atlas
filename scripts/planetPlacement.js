// @ts-check
import * as THREE from "three";

/** Purpose:
 *      Track placement state and render planet placer
*/

/**
 * @param {THREE.Scene} scene
 * @param {import("./map.js").View[]} views
 * @param {import("./cursor.js").CursorController} cursorController
 * @param {(position: {x: number, y: number, z: number}) => void} onConfirm
 */
export function createPlanetPlacementController(scene, views, cursorController, onConfirm) {
    // You need to start thinking of these little classes inside functions, it's weird in js
    const state = {
        placing: false,
        startMouseY: 0,
        height: 0,
        footprintLocation: new THREE.Vector3()
    };

    // Make the planet placer
    /** @type {{canvas: HTMLCanvasElement, pointerId: number} | null} */
    let activeDrag = null;

    function finishPlacement() {
        // Set this first so releasing capture cannot trigger another cancellation.
        state.placing = false;

        stem.visible = false;
        footprint.visible = false;

        cursorController.setFollowingPointer(true);

        for (const view of views) {
            view.controls.enabled = true;
        }

        const drag = activeDrag;
        activeDrag = null;

        if (drag?.canvas.hasPointerCapture(drag.pointerId)) {
            drag.canvas.releasePointerCapture(drag.pointerId);
        }
    }

    function cancelPlacement() {
        if (!state.placing) return;
        finishPlacement();
    }

    // Make the planet placer stuff
    const stemMaterial = new THREE.LineBasicMaterial({ color: '#ffe36d', transparent: true, opacity: 0.65 });
    const footprintMaterial = new THREE.MeshBasicMaterial({ color: '#85cebb', side: THREE.DoubleSide });
    const footprintGeometry = new THREE.RingGeometry(0.12, 0.19, 24);
    const stem = new THREE.Line(new THREE.BufferGeometry(), stemMaterial);
    const footprint = new THREE.Mesh(footprintGeometry, footprintMaterial);
    footprint.rotation.x = -Math.PI / 2;
    stem.visible = false;
    footprint.visible = false;
    scene.add(stem, footprint);


    for (const view of views) {
        const canvas = view.renderer.domElement;

        canvas.addEventListener("contextmenu", event => {
            event.preventDefault();
        });

        /** Put the stem and footprint down and start placing 
         * @param {PointerEvent} event */
        canvas.addEventListener("pointerdown", event => {
            if (event.button !== 2 || state.placing) return; // RMB or still placing

            state.footprintLocation.copy(cursorController.locationClone());
            state.startMouseY = event.clientY;
            state.height = 0;
            state.placing = true;

            cursorController.setFollowingPointer(false);

            for (const view of views) {
                view.controls.enabled = false;
            }

            stem.visible = true;
            footprint.visible = true;

            canvas.setPointerCapture(event.pointerId);

            activeDrag = {
                canvas,
                pointerId: event.pointerId
            };
        });

        /** Update the stem height based on mouse movement
         * @param {PointerEvent} event */
        canvas.addEventListener("wheel", event => {
            if (!state.placing) return;

            event.preventDefault();

            // Wheel deltas may be measured in pixels, lines, or pages.
            const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE
                ? 16
                : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
                    ? canvas.clientHeight
                    : 1;

            const sensitivity = event.shiftKey ? 0.001 : 0.01;

            state.height -= event.deltaY * unit * sensitivity;
        }, { passive: false });
        
        // canvas.addEventListener("pointermove", event => {
        //     if (!state.placing) return;

        //     const pixelsUp = state.startMouseY - event.clientY;
        //     const worldUnitsPerPixel = 0.02; // = sensitivity for now

        //     state.height = pixelsUp * worldUnitsPerPixel;
        // });

        /** Handle stopping the movement
         * @param {PointerEvent} event */
        canvas.addEventListener("pointerup", event => {
            if (event.button !== 2 || !state.placing) return;
            updatePlanetPlacer();

            // Confirm/save the planet here.
            onConfirm({
                x: state.footprintLocation.x,
                y: state.height,
                z: state.footprintLocation.z,
            })

            finishPlacement();
        });

        canvas.addEventListener("pointercancel", cancelPlacement);
        canvas.addEventListener("lostpointercapture", cancelPlacement);
    } // END OF FOR LOOP FOR CANVAS SPECIFIC STUFF

    // Not canvas specific
    /** If you hit escape, cancle the placement
     * @param {KeyboardEvent} event */
    window.addEventListener("keydown", event => {
        if (event.key !== "Escape" || !state.placing) return;

        event.preventDefault();
        cancelPlacement();
    });

    function updatePlanetPlacer() {
        if (!state.placing) return;

        const {x,y,z} = state.footprintLocation;

        // Footprint and stem
        footprint.position.set(x, 0.015, z);
        stem.geometry.setFromPoints([
            new THREE.Vector3(x, 0, z),
            new THREE.Vector3(x, state.height, z)
        ]);

        stem.geometry.computeBoundingSphere();
        // Once you create a planet preview mesh:
        // previewPlanet.position.set(x, state.height, z)

        // Cursor update
        cursorController.setPosition(
            new THREE.Vector3(x, state.height, z)
        );
    }

    return {
        update: updatePlanetPlacer
    };

    // attach it to right click
    //      on right click -> enter placing mode, grab cursor pos
    //
    // in update:
    //      if in placing mode
    //           update height when mouse moves
    //           render that
    //         if right click
    //               call makeNewPlanet(location) from planetMaker.js
    //         if esc
    //               placing = false
}