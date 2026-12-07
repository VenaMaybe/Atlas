// @ts-check
import * as THREE from 'three';
import {newComponent} from '../libraries/galaxy/authoring.js';
import {shapeGuides,shapeGuideDiameter} from '../libraries/galaxy/shapeGuides.js';
/** Immediate wire preview; no density generation, project writes or history entries.
 * Its editing outline and nominal size are shared with the committed shape guides.
 * @param {THREE.Scene} scene */
export function createDensityPlacementPreview(scene){
    const group=new THREE.Group();group.name='Density placement preview';group.visible=false;scene.add(group);
    const material=new THREE.LineBasicMaterial({color:'#b5dce4',transparent:true,opacity:.85,depthTest:false});
    let current='',extent=1;
    function clearGeometry(){for(const child of [...group.children]){if(child instanceof THREE.Line)child.geometry.dispose();group.remove(child);}}
    /** @param {number[][]} points */function line(points){group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points.map(p=>new THREE.Vector3(...p))),material));}
    /** @param {number} rx @param {number} rz @param {boolean} [vertical] */function ellipse(rx,rz,vertical=false){line(Array.from({length:65},(_,i)=>{const a=i/64*Math.PI*2;return vertical?[rx*Math.cos(a),rz*Math.sin(a),0]:[rx*Math.cos(a),0,rz*Math.sin(a)];}));}
    return {
        /** @param {string} kind @param {THREE.Vector3} position @param {number} diameter */
        show(kind,position,diameter){
            if(kind!==current){current=kind;clearGeometry();
                if(['brush','add','carve','noise','warp','mask'].includes(kind)){extent=1;ellipse(.5,.5);ellipse(.5,.5,true);}
                else if(kind==='group'){extent=1;ellipse(.5,.5);}
                else{const component=newComponent(/** @type {Parameters<typeof newComponent>[0]} */(kind),'preview');extent=shapeGuideDiameter(component);
                    for(const guide of shapeGuides(component)){const points=guide.closed?[...guide.points,guide.points[0]]:guide.points;line(points);}
                }
            }
            group.position.copy(position);group.scale.setScalar(diameter/extent);group.visible=true;
        },
        hide(){group.visible=false;},
        dispose(){clearGeometry();material.dispose();group.removeFromParent();}
    };
}
