// @ts-check
import {getViewCanvas} from './viewSurface.js';
import {projectPoint} from '../libraries/interaction/spatial.js';
/** @param {{x:number,y:number,z:number}} position @param {import('./views.js').View} view */
export function projectToView(position,view){const canvas=getViewCanvas(view);return projectPoint(position,view.camera,{width:canvas.clientWidth,height:canvas.clientHeight});}
