// @ts-check
import * as THREE from 'three';
import {symbolShapes,symbolMetrics,resolveSymbolSize} from '../libraries/atlas/symbols.js';
import {worldUnitsPerPixel} from './screenSize.js';
import {getViewCanvas} from './viewSurface.js';

// One analytical quad vocabulary for all symbols; per-instance uniforms can become batch attributes.
const vertexShader=`varying vec2 vPoint;
#include <common>
#include <logdepthbuf_pars_vertex>
void main(){vPoint=uv-0.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
#include <logdepthbuf_vertex>
}`;
const fragmentShader=`varying vec2 vPoint;
uniform float shape,diameter,extent,outlineWidth,haloWidth,opacity,aspect;
uniform vec3 ink,outlineInk,haloInk;
#include <common>
#include <logdepthbuf_pars_fragment>
float box(vec2 p,vec2 b){vec2 q=abs(p)-b;return length(max(q,0.0))+min(max(q.x,q.y),0.0);}
float distanceToShape(vec2 p){
 if(shape<0.5)return length(p)-0.5;
 if(shape<1.5)return abs(length(p)-0.38)-0.12;
 if(shape<2.5)return max(-p.y-0.25,abs(p.x)*0.8660254+p.y*0.5-0.25);
 if(shape<3.5)return (abs(p.x)+abs(p.y)-0.5)*0.70710678;
 if(shape<4.5)return min(box(p,vec2(0.48,0.14)),box(p,vec2(0.14,0.48)));
 if(shape>5.5&&shape<6.5)return (length(p/vec2(aspect,1.0))-0.5)*min(aspect,1.0);
 if(shape>6.5&&shape<7.5)return min(abs(length(p)-0.4)-0.05,length(p)-0.18);
 if(shape>7.5)return min(length(p-vec2(-0.2,0.0)),length(p-vec2(0.2,0.0)))-0.25;
 float d=100.0;float signValue=1.0;
 vec2 a=vec2(0.0,0.5);
 for(int i=1;i<=10;i++){
  float angle=1.57079632679+float(i)*0.628318530718;
  float radius=mod(float(i),2.0)<0.5?0.5:0.22;
  vec2 b=vec2(cos(angle),sin(angle))*radius,e=b-a,q=p-a;
  d=min(d,length(q-e*clamp(dot(q,e)/dot(e,e),0.0,1.0)));
  if((a.y>p.y)!=(b.y>p.y)){if(p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)signValue=-signValue;}
  a=b;
 }
 return d*signValue;
}
void main(){
 #include <logdepthbuf_fragment>
 float d=distanceToShape(vPoint*extent/diameter)*diameter;
 float aa=max(fwidth(d),0.001);
 float fill=1.0-smoothstep(-aa,aa,d);
 float stroke=1.0-smoothstep(outlineWidth-aa,outlineWidth+aa,d);
 float halo=1.0-smoothstep(outlineWidth+haloWidth-aa,outlineWidth+haloWidth+aa,d);
 vec3 color=mix(haloInk,mix(outlineInk,ink,fill),stroke);
 if(halo<0.001)discard;
 gl_FragColor=vec4(color,halo*opacity);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;
/** @type {THREE.PlaneGeometry|null} */let sharedGeometry=null;
let users=0;
/** Per-marker materials avoid cross-view uniform leakage; geometry is shared and reference-counted. */
export function createAtlasSymbolVisual(){
 sharedGeometry??=new THREE.PlaneGeometry(1,1);users++;
 const material=new THREE.ShaderMaterial({vertexShader,fragmentShader,transparent:true,depthWrite:false,side:THREE.DoubleSide,uniforms:{shape:{value:0},diameter:{value:16},extent:{value:16},outlineWidth:{value:0},haloWidth:{value:0},opacity:{value:1},aspect:{value:1},ink:{value:new THREE.Color()},outlineInk:{value:new THREE.Color()},haloInk:{value:new THREE.Color()}}});
 const mesh=new THREE.Mesh(sharedGeometry,material);mesh.visible=false;mesh.userData.role='atlas-symbol';
 const parentRotation=new THREE.Quaternion(),point=new THREE.Vector3();
 let radiusPixels=0,disposed=false;
 return {mesh,
  /** @param {import('./views.js').View} view @param {import('../libraries/atlas/symbols.js').SymbolStyle} style @param {import('../libraries/atlas/symbols.js').SizeInputs} [inputs] */
  prepare(view,style,inputs={}){
   mesh.getWorldPosition(point);const units=worldUnitsPerPixel(view.camera,getViewCanvas(view),point);
   mesh.visible=units!==null;if(units===null){radiusPixels=0;return;}
   const size=resolveSymbolSize(style,units,inputs),metrics=symbolMetrics(style,units,inputs);radiusPixels=metrics.radiusPixels;
   if(size.hidden||size.pixels===0||style.opacity===0){mesh.visible=false;radiusPixels=0;return;}
   // One drawing-buffer pixel of padding prevents antialiasing from clipping at the quad edge.
   const padding=2/(view.renderer.getPixelRatio?.()??1),extent=metrics.radiusPixels*2+padding;
   mesh.scale.setScalar(extent*units);
   const u=material.uniforms;u.shape.value=symbolShapes.indexOf(style.shape);u.diameter.value=metrics.diameterPixels;u.extent.value=extent;
   u.outlineWidth.value=style.outlinePixels;u.haloWidth.value=style.haloPixels;
   u.opacity.value=style.opacity;u.aspect.value=style.aspect;
   u.ink.value.set(style.color);u.outlineInk.value.set(style.outlineColor);u.haloInk.value.set(style.haloColor);
   if(style.orientation==='billboard')view.camera.getWorldQuaternion(mesh.quaternion);
   else mesh.quaternion.setFromEuler(new THREE.Euler(style.orientation==='xz'?-Math.PI/2:0,style.orientation==='yz'?Math.PI/2:0,0));
   mesh.parent?.getWorldQuaternion(parentRotation);mesh.quaternion.premultiply(parentRotation.invert());
   mesh.rotateZ(THREE.MathUtils.degToRad(style.rotation));
  },
  getRadiusPixels:()=>radiusPixels,
  dispose(){if(disposed)return;disposed=true;mesh.removeFromParent();material.dispose();if(--users===0){sharedGeometry?.dispose();sharedGeometry=null;}}
 };
}
