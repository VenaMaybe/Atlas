// @ts-check
import * as THREE from 'three';
import { volumeSize } from './density.js';

/** @typedef {{pigment: number, contours: number, grain: number, style: string, color: string, paper: string, semantic: boolean, grid: boolean, systems: boolean, cut: boolean, section: number, quality: number, tilt: number}} Appearance */
/** @type {Readonly<Appearance>} */
export const defaultAppearance = Object.freeze({ pigment: 0.65, contours: 0.28, grain: 0.25, style: 'wash', color: '#7fa9b5', paper: '#faf9f5', semantic: true, grid: true, systems: true, cut: false, section: 0, quality: 112, tilt: 0 });

/** One shared density texture; each camera supplies its own unprojection and scale.
 * @param {Uint8Array} data */
export function createVolume(data) {
    const texture = new THREE.Data3DTexture(data, volumeSize.x, volumeSize.y, volumeSize.z);
    texture.format = THREE.RedFormat; texture.type = THREE.UnsignedByteType;
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.unpackAlignment = 1; texture.needsUpdate = true;
    const uniforms = {
        field: { value: texture }, inverseProjection: { value: new THREE.Matrix4() }, cameraWorld: { value: new THREE.Matrix4() },
        worldToGalaxy: { value: new THREE.Matrix4() }, pigment: { value: 0.65 }, contour: { value: 0.28 }, grain: { value: 0.25 },
        ink: { value: new THREE.Color(defaultAppearance.color) }, fade: { value: 1 }, style: { value: 0 }, steps: { value: 112 },
        cut: { value: false }, section: { value: 0 }
    };
    const material = new THREE.ShaderMaterial({ uniforms, transparent: true, depthTest: false, depthWrite: false,
        vertexShader: `varying vec2 screen; void main(){ screen=position.xy; gl_Position=vec4(position.xy,0.0,1.0); }`,
        fragmentShader: /* glsl */`
            precision highp float;
            precision highp sampler3D;
            varying vec2 screen;
            uniform sampler3D field;
            uniform mat4 inverseProjection, cameraWorld, worldToGalaxy;
            uniform float pigment, contour, grain, fade, section;
            uniform int steps, style;
            uniform bool cut;
            uniform vec3 ink;
            vec3 unproject(float depth) {
                vec4 p = inverseProjection * vec4(screen, depth, 1.0);
                return (worldToGalaxy * cameraWorld * vec4(p.xyz / p.w, 1.0)).xyz;
            }
            void main() {
                // Near-plane origins work for both lenses and for a camera inside the volume.
                vec3 origin=unproject(-1.0), direction=normalize(unproject(1.0)-origin);
                vec3 halfBox=vec3(1.0,0.24,1.0);
                vec3 safeDirection=sign(direction+vec3(1e-12))*max(abs(direction),vec3(1e-8));
                vec3 a=(-halfBox-origin)/safeDirection, b=(halfBox-origin)/safeDirection;
                vec3 lo=min(a,b), hi=max(a,b);
                float start=max(0.0,max(lo.x,max(lo.y,lo.z))), end=min(hi.x,min(hi.y,hi.z));
                if(end<=start) discard;
                float stepLength=(end-start)/float(steps), optical=0.0, peak=0.0;
                for(int i=0;i<192;i++) {
                    if(i>=steps) break;
                    vec3 p=origin+direction*(start+(float(i)+0.5)*stepLength);
                    if(cut && p.y>section) continue;
                    float density=texture(field,p/halfBox*0.5+0.5).r;
                    peak=max(peak,density);
                    optical+=density*stepLength;
                }
                // Ink absorption, without lighting, glow, or per-star decorative particles.
                float alpha=1.0-exp(-optical*pigment*9.0);
                float bands=peak*10.0;
                float edgeDistance=abs(fract(bands+0.5)-0.5);
                float width=max(fwidth(bands),0.018);
                float line=(1.0-smoothstep(width*0.35,width*1.2,edgeDistance))*smoothstep(0.035,0.12,peak);
                if(style==1) alpha=alpha*0.12+line*contour*0.85;
                else if(style==2) alpha=floor(alpha*7.0)/7.0+line*contour*0.3;
                else alpha+=line*contour*0.28;
                float paperNoise=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
                alpha*=1.0-grain*0.35*paperNoise;
                gl_FragColor=vec4(ink,clamp(alpha*fade,0.0,0.92));
                #include <colorspace_fragment>
            }`
    });
    const geometry = new THREE.PlaneGeometry(2, 2);
    const quad = new THREE.Mesh(geometry, material); quad.frustumCulled = false;
    const scene = new THREE.Scene(); scene.add(quad);
    const rotation = new THREE.Matrix4(), inverse = new THREE.Matrix4();
    /** @param {import('../../scripts/views.js').MapCamera} camera @param {typeof defaultAppearance} appearance @param {number} fade */
    function prepare(camera, appearance, fade) {
        camera.updateMatrixWorld();
        rotation.makeRotationX(THREE.MathUtils.degToRad(appearance.tilt));
        inverse.copy(rotation).invert();
        uniforms.worldToGalaxy.value.makeScale(0.02, 0.02, 0.02).multiply(inverse);
        uniforms.inverseProjection.value.copy(camera.projectionMatrixInverse); uniforms.cameraWorld.value.copy(camera.matrixWorld);
        uniforms.ink.value.set(appearance.color); uniforms.pigment.value = appearance.pigment;
        uniforms.contour.value = appearance.contours; uniforms.grain.value = appearance.grain; uniforms.fade.value = fade;
        uniforms.style.value = appearance.style === 'contour' ? 1 : appearance.style === 'bands' ? 2 : 0;
        uniforms.steps.value = appearance.quality; uniforms.cut.value = appearance.cut; uniforms.section.value = appearance.section / 50;
    }
    return { texture, scene, rotation, prepare, dispose() { texture.dispose(); geometry.dispose(); material.dispose(); } };
}
