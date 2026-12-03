// @ts-check
import {createSelectionTool as createTool} from '../libraries/interaction/tools/selectionTool.js';
import {getViewCanvas} from './viewSurface.js';
import {createSelectionBox} from './visualAssets.js';
export {footprintOverlapsBounds} from '../libraries/interaction/tools/selectionTool.js';
/** @param {Omit<Parameters<typeof createTool<import('./views.js').View>>[0],'getSurface'|'createSelectionBox'|'ignorePointerTarget'|'ignoreKeyTarget'>} options */
export function createSelectionTool(options){return createTool({...options,getSurface:getViewCanvas,createSelectionBox,
    ignorePointerTarget:target=>typeof Element!=='undefined'&&target instanceof Element&&!!target.closest('[data-editor-ui], .area-header, .area-edge, .area-corner, .area-menu'),
    ignoreKeyTarget:target=>typeof HTMLElement!=='undefined'&&target instanceof HTMLElement&&!!target.closest('input, textarea, select, [contenteditable], [data-editor-ui], .area-menu, .workspace-dropdown-menu, .area-header, .blender-workspace.modal')});}
