// @ts-check
import * as THREE from 'three';
import {createMoveTool as createTool} from '../libraries/interaction/tools/moveTool.js';
import {createPointController} from '../libraries/interaction/controller.js';
import {getViewCanvas} from './viewSurface.js';
import {createEntityMovePlan} from './entityMovement.js';
/** @param {object} options
 * @param {import('./views.js').View[]} options.views
 * @param {import('./worldStore.js').WorldStore} options.store
 * @param {import('./editingContext.js').EditingContext} options.context
 * @param {import('./selectionState.js').SelectionState} options.selection
 * @param {import('./celestialLayer.js').CelestialLayer} options.targets
 * @param {import('./cursor.js').CursorController} options.cursor
 * @param {import('./editorCommands.js').EditorCommands} options.commands
 * @param {()=>boolean} options.isEnabled
 * @param {()=>boolean} options.isBlocked
 * @param {()=>void} options.onStart
 * @param {(message:string)=>void} options.report
 */
export function createMoveTool(options){
    const {store,selection,targets,commands,context}=options;
    return createTool({...options,getSurface:getViewCanvas,onFocus:commands.focusEntity,
        isFreeOrbit:view=>view.camera.userData.mapDirection==='free',
        subscribeInvalidation:[listener=>store.subscribe(listener),listener=>context.subscribe(listener),listener=>selection.subscribe(listener)],
        createEdit(id){
            commands.requireIdle();
            const selected=new Set(selection.getIds());
            let owner=store.getEntity(id);
            while(owner&&!selected.has(owner.id))owner=owner.parentGroupId?store.getEntity(owner.parentGroupId):null;
            // Grabbing an expanded child preserves its selected container.
            if(!owner)selection.setIds([id]);
            const ids=selection.getIds(),plan=createEntityMovePlan(store.getSnapshot(),ids);
            // Relative displacement preserves small edits at astronomical coordinates.
            return createPointController({read:()=>[0,0,0],
                preview:value=>targets.setMovePreview(plan.positions(new THREE.Vector3(...value))),
                commit:value=>commands.moveEntities(ids,new THREE.Vector3(...value)),
                cancel:()=>targets.setMovePreview(null)});
        }});
}
