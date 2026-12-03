// @ts-check
import {createPositionPlacementTool as createTool} from '../libraries/interaction/tools/placementTool.js';
import {getViewCanvas} from './viewSurface.js';
import {createSpatialMarker} from './spatialMarker.js';
import {footprintRadius,footprintSizePixels} from './visualAssets.js';
/** @param {Omit<Parameters<typeof createTool<import('./views.js').View>>[0],'getSurface'|'preview'|'footprintRadius'|'footprintSizePixels'>} options */
export function createPositionPlacementTool(options){return createTool({...options,getSurface:getViewCanvas,
    preview:createSpatialMarker({showMarker:false}),footprintRadius,footprintSizePixels});}
