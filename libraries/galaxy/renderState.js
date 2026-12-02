// @ts-check
import * as THREE from 'three';

/** Restore state even if a background/cache pass fails. No synchronous GPU waits.
 * @param {THREE.WebGLRenderer} renderer @param {()=>void} action */
export function withRenderState(renderer, action) {
    const target=renderer.getRenderTarget(), face=renderer.getActiveCubeFace(), mip=renderer.getActiveMipmapLevel();
    const viewport=renderer.getViewport(new THREE.Vector4()), scissor=renderer.getScissor(new THREE.Vector4());
    const test=renderer.getScissorTest(), auto=renderer.autoClear;
    const color=renderer.getClearColor(new THREE.Color()), alpha=renderer.getClearAlpha();
    try { action(); }
    finally {
        renderer.setRenderTarget(target,face,mip);renderer.setViewport(viewport);renderer.setScissor(scissor);
        renderer.setScissorTest(test);renderer.autoClear=auto;renderer.setClearColor(color,alpha);
    }
}
