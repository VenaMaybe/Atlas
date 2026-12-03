// @ts-check
import {createToolState} from '../libraries/interaction/tools/toolState.js';
/** @typedef {'interact'|'move'} MapTool */
/** @param {()=>void} cancelTools */
export function createMapToolState(cancelTools){return createToolState(/** @type {MapTool} */('interact'),cancelTools);}
