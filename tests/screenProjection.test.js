import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { projectToView } from "../scripts/screenProjection.js";

const canvas = { clientWidth: 800, clientHeight: 600,
    getBoundingClientRect: () => ({ left: 30, top: 50, width: 800, height: 600 }) };

test("projected mouse targets retain tiny local offsets at a distant origin and extreme clip ranges", () => {
    const origin = new THREE.Vector3(100, 20, -30);
    const camera = new THREE.PerspectiveCamera(60, 4 / 3, 1e-25, 1e15);
    camera.position.copy(origin).add(new THREE.Vector3(0, 0, 1e-8));
    camera.lookAt(origin);
    const view = { camera, renderer: { domElement: canvas } };
    const center = projectToView(origin, view);
    const next = projectToView(origin.clone().add(new THREE.Vector3(1e-11, 0, 0)), view);
    assert.ok(Math.abs(center.x - 400) < 1e-6);
    assert.ok(next.x > center.x, "small offsets remain distinct");
    assert.equal(projectToView(camera.position.clone().add(new THREE.Vector3(0, 0, 1)), view), null);
});
