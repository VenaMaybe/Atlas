// @ts-check
import * as THREE from 'three';
import {densityOf,setDensity,emptyDensity} from './densityOwnership.js';
import {unknownProperties} from './projectData.js';
import {shapeGuideDiameter} from '../libraries/galaxy/shapeGuides.js';
import {readGalaxyDefinition} from '../libraries/galaxy/definition.js';
import {partValue,replacePart,newComponent,duplicatePart} from '../libraries/galaxy/authoring.js';
import {createCompositeController,createPointController,createScalarController,createCurveController,createRingController} from '../libraries/interaction/index.js';
import {createProfileController,createEllipsoidController,createDiskProfileController,createSpiralProfileController} from '../libraries/interaction/profiles.js';
import {resolveGalaxyTarget,parseGalaxyTarget,galaxyTargetId,galaxyTargetPosition,targetPoint,setGalaxyTargetPosition,rootGalaxyTargets,attachedPoint} from './galaxyTargets.js';
import {createCoordinateResolver} from './celestialScene.js';
import {convertDistance} from './units.js';
/** @typedef {import('./projectData.js').Project} Project */
/** @typedef {import('../libraries/galaxy/field.js').Component} Component */
export const galaxyAddKinds=/** @type {const} */(['gaussian','bar','void','disk','spiral','ring','curve','group','add','carve','noise','warp','mask','brush']);
export const galaxyPartDragType='application/x-starmap-galaxy-part';
/** One shared authoring service. Preview recipes are transient; only commits
 * reach world/history. Windows and view handles never own alternate field copies.
 * @param {object} options
 * @param {import('./worldStore.js').WorldStore} options.store
 * @param {import('./selectionState.js').SelectionState} options.selection
 * @param {import('./history.js').History} options.history
 * @param {import('./editorCommands.js').EditorCommands} options.commands
 * @param {ReturnType<import('./galaxyLayer.js').createGalaxyLayer>} options.galaxyScene
 * @param {()=>number} [options.fieldUnitLy]
 * @param {()=>number|undefined} [options.defaultDiameterLy]
 * @param {(positions:Map<string,import('./projectData.js').Position>|null)=>void} [options.previewPositions]
 * @param {()=>void} options.invalidate */
export function createGalaxyAuthoring({store,selection,history,commands,galaxyScene,invalidate,fieldUnitLy=()=>1,previewPositions=()=>{},defaultDiameterLy=()=>undefined}){
    /** @type {Set<()=>void>} */const listeners=new Set();
    /** @type {Set<{active:boolean,cancel:()=>void,dispose:()=>void}>} */const controllers=new Set();
    /** @type {{id:string,before:Project,draft:Project,selection:string[]}|null} */let edit=null;
    /** @type {Map<string,import('./projectData.js').Position>|null} */let movePreview=null;
    /** @type {{kind:string,owner:string,target?:string|null}|null} */let pending=null;
    let pointIndex=/** @type {number|null} */(null),committing=false,revision=0,lastTopology='';
    function notify(){revision++;invalidate();for(const l of listeners)l();}
    function clearPreview(){galaxyScene.setDefinitionPreview(null);previewPositions(null);notify();}
    /** @param {Project} project */function show(project){const r=createCoordinateResolver(project);previewPositions(new Map([...project.celestialGroups,...project.celestialObjects].map(e=>[e.id,r.positionOf(e.id)])));galaxyScene.setDefinitionPreview(new Map([...project.celestialGroups,...project.celestialObjects].flatMap(g=>{const recipe=densityOf(g);return recipe?[[g.id,recipe]]:[];})));notify();}
    function effectiveProject(){if(edit)return structuredClone(edit.draft);const p=store.getSnapshot();if(movePreview){const resolver=createCoordinateResolver(p);for(const e of [...p.celestialGroups,...p.celestialObjects]){const point=movePreview.get(e.id),space=p.spaces.find(s=>s.id===e.spaceId);if(!point||!space)continue;const origin=space.parentGroupId?movePreview.get(space.parentGroupId)??resolver.positionOf(space.parentGroupId):{x:0,y:0,z:0};e.position={x:convertDistance(point.x-origin.x,resolver.rootUnit,space.unit),y:convertDistance(point.y-origin.y,resolver.rootUnit,space.unit),z:convertDistance(point.z-origin.z,resolver.rootUnit,space.unit)};}for(const id of rootGalaxyTargets(p,[...movePreview.keys()].filter(id=>parseGalaxyTarget(id)))){const pos=movePreview.get(id);if(pos)setGalaxyTargetPosition(p,id,pos);}}return p;}
    /** @param {string} id */function target(id){const t=resolveGalaxyTarget(effectiveProject(),id);if(!t)throw Error('Choose a galaxy child.');return t;}
    /** @param {string} id */function begin(id){commands.requireIdle();if(edit)throw Error('Finish the active galaxy gesture.');const before=store.getSnapshot();if(!resolveGalaxyTarget(before,id))throw Error('Galaxy child was deleted.');edit={id,before,draft:structuredClone(before),selection:selection.getIds()};}
    /** @param {(project:Project)=>void} write */function preview(write){if(!edit)throw Error('Begin a galaxy gesture first.');const draft=structuredClone(edit.before);write(draft);for(const g of [...draft.celestialGroups,...draft.celestialObjects]){const recipe=densityOf(g);if(recipe)setDensity(g,readGalaxyDefinition(recipe));}edit.draft=draft;show(draft);}
    function commit(){const current=edit;edit=null;if(!current)return;clearPreview();committing=true;try{commands.editDocumentProject(current.draft);}finally{committing=false;}}
    function cancelBinding(){const current=edit;edit=null;clearPreview();if(current)selection.setIds(current.selection);}
    function cancel(){for(const c of controllers)if(c.active)c.cancel();if(edit)cancelBinding();}
    /** @template T @param {T & {active:boolean,cancel:()=>void,dispose:()=>void}} controller */function own(controller){controllers.add(controller);const dispose=controller.dispose.bind(controller);controller.dispose=()=>{dispose();controllers.delete(controller);};return controller;}
    /** @template T @param {string} id @param {(project:Project)=>T} read @param {(project:Project,value:T)=>void} write @returns {import('../libraries/interaction/controller.js').Binding<T>} */
    function binding(id,read,write){return {read:()=>read(effectiveProject()),begin:()=>begin(id),preview:value=>preview(project=>write(project,value)),commit,cancel:cancelBinding};}
    /** @param {string} id @param {unknown} value @param {Project} p */
    function writePart(id,value,p){const t=resolveGalaxyTarget(p,id);if(!t)throw Error('Galaxy child was deleted.');const owner=[...p.celestialGroups,...p.celestialObjects].find(g=>g.id===t.owner.id);if(owner)setDensity(owner,replacePart(t.recipe,t.part,value));}
    /** @param {string} id */function recordController(id){return own(createCompositeController(binding(id,p=>resolveGalaxyTarget(p,id)?.value,(p,value)=>writePart(id,value,p))));}
    /** @param {string} id */function pointController(id){return own(createPointController(binding(id,p=>Object.values(galaxyTargetPosition(p,id)),(p,v)=>{setGalaxyTargetPosition(p,id,{x:v[0],y:v[1],z:v[2]});})));}
    /** @param {string} id @param {string} key @param {{min?:number,max?:number}} [range] */
    function scalarController(id,key,range={}){return own(createScalarController({...binding(id,p=>Number(/** @type {Record<string,unknown>} */(resolveGalaxyTarget(p,id)?.value)[key]??(key==='radius'?1:undefined)),(p,value)=>{const t=resolveGalaxyTarget(p,id);if(t)writePart(id,{...t.value,[key]:value},p);}),...range}));}
    /** @param {string} id */function profile(id){
        const t=target(id),c=/** @type {Component} */(t.value),b=binding(id,p=>[.../** @type {Component} */(resolveGalaxyTarget(p,id)?.value).parameters],(p,parameters)=>{const t=resolveGalaxyTarget(p,id);if(t)writePart(id,{...t.value,parameters},p);});
        const owner=c.kind==='gaussian'?createEllipsoidController(b):c.kind==='disk'?createDiskProfileController(b):c.kind==='spiral'?createSpiralProfileController(b):createProfileController(b,[{name:'Radius',min:1e-12},{name:'Width',min:1e-12},{name:'Thickness',min:1e-12}]);
        return {channels:owner.channels,parameter(/** @type {number} */index){return own(owner.parameter(index));},dispose:owner.dispose};
    }
    /** @param {string} id */function curve(id){
        const get=()=>/** @type {Component} */(target(id).value).curve;
        const owner=createCurveController({point:i=>{const p=get()?.points[i];if(!p)throw Error('Curve point was removed.');return p.position;},setPoint:(i,value)=>preview(p=>{const t=resolveGalaxyTarget(p,id),c=structuredClone(/** @type {Component} */(t?.value));if(!c.curve?.points[i])throw Error('Curve point was removed.');c.curve.points[i].position=/** @type {[number,number,number]} */(value);writePart(id,c,p);}),
            channel:(i,name)=>Number(/** @type {Record<string,unknown>} */(/** @type {unknown} */(get()?.points[i]))[name]),setChannel:(i,name,value)=>preview(p=>{const t=resolveGalaxyTarget(p,id),c=structuredClone(/** @type {Component} */(t?.value));if(!c.curve?.points[i]||!['width','thickness','strength'].includes(name))throw Error('Unknown curve channel.');Object.assign(c.curve.points[i],{[name]:value});writePart(id,c,p);}),begin:()=>begin(id),commit,cancel:cancelBinding});
        return {point(/** @type {number} */i){return own(owner.point(i));},channel(/** @type {number} */i,/** @type {string} */name,range={}){return own(owner.channel(i,name,range));},dispose:owner.dispose};
    }
    /** @param {string} id */function ring(id){
        const radius=binding(id,p=>/** @type {Component} */(resolveGalaxyTarget(p,id)?.value).parameters[0],(p,r)=>{const c=structuredClone(/** @type {Component} */(resolveGalaxyTarget(p,id)?.value));c.parameters[0]=r;writePart(id,c,p);});
        const rim=binding(id,p=>[...targetPoint(p,id,[/** @type {Component} */(resolveGalaxyTarget(p,id)?.value).parameters[0],0,0])],(p,value)=>{const t=resolveGalaxyTarget(p,id),c=structuredClone(/** @type {Component} */(t?.value)),local=targetPoint(p,id,/** @type {[number,number,number]} */(value),true),length=Math.hypot(...local);if(length<1e-12)throw Error('A ring radius must be positive.');
            const q=new THREE.Quaternion().setFromEuler(new THREE.Euler(...c.rotation)).multiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1,0,0),new THREE.Vector3(...local).normalize())),e=new THREE.Euler().setFromQuaternion(q);c.rotation=[e.x,e.y,e.z];c.parameters[0]=length;writePart(id,c,p);});
        const r=createRingController({center:binding(id,p=>Object.values(galaxyTargetPosition(p,id)),(p,v)=>{setGalaxyTargetPosition(p,id,{x:v[0],y:v[1],z:v[2]});}),radius,rim});own(r.center);own(r.radius);if(r.rim)own(r.rim);return r;
    }
    /** @param {string} owner @param {boolean} [create] @param {import('./projectData.js').Position} [world] */
    function ownerInfo(owner,create=false,world){
        const p=store.getSnapshot(),t=resolveGalaxyTarget(p,owner),id=t?.owner.id??owner;
        let galaxy=[...p.celestialGroups,...p.celestialObjects].find(g=>g.id===id);

        if(!galaxy)throw Error('Choose an owning scene group.');
        let recipe=densityOf(galaxy);
        if(!recipe&&create){recipe=emptyDensity(fieldUnitLy());setDensity(galaxy,recipe);}
        if(!recipe)throw Error('This group has no density field yet. Add a shape first.');
        return {p,t,galaxy,recipe};
    }
    /** @param {string} kind @param {string} owner @param {import('./projectData.js').Position} [world] */
    function addRecipePart(kind,owner='',world){commands.requireIdle();if(!galaxyAddKinds.includes(/** @type {typeof galaxyAddKinds[number]} */(kind)))throw Error('Unknown density shape or operation.');const {p,t,galaxy,recipe:base}=ownerInfo(owner,true,world),recipe=structuredClone(base),id=crypto.randomUUID();
        /** @type {import('../libraries/galaxy/authoring.js').Part} */let part;
        const group=t?.part.kind==='group'?t.part.id:t?.part.kind==='component'?/** @type {Component} */(t.value).groupId:undefined;
        if(kind==='group'){(recipe.groups??=[]).push({id,parentId:group??null,center:[0,0,0],rotation:[0,0,0],scale:[1,1,1]});part={kind:'group',id};}
        else if(kind==='brush'){recipe.field.edits.push({x:0,y:0,z:0,radius:.1,amount:.3});part={kind:'brush',id:String(recipe.field.edits.length-1)};}
        else if(['add','carve','noise','warp','mask'].includes(kind)){if(kind==='mask'&&recipe.version!==3)throw Error('Enable independent channels before adding a mask.');const component=t?.part.kind==='component';(recipe.operators??=[]).push({id,owner:component?t.part.id:group??null,frame:component?'component':'group',channel:'stellar',kind:/** @type {import('../libraries/galaxy/operators.js').Operator['kind']} */(kind),position:[0,0,0],radius:.1,amount:kind==='mask'?.5:.3,seed:1,frequency:8,octaves:4,roughness:.5,referenceLength:1});part={kind:'operator',id};}
        else{const c=newComponent(/** @type {Component['kind']|'bar'|'void'} */(kind),id);if(group)c.groupId=group;recipe.field.components.push(c);if(recipe.channels&&recipe.channels.mode!=='legacy')recipe.channels.bindings.push({componentId:id,weights:{stellar:1,emission:0,dust:0}});part={kind:'component',id};}
        setDensity(galaxy,readGalaxyDefinition(recipe));const targetId=galaxyTargetId(galaxy.id,part);if(world)setGalaxyTargetPosition(p,targetId,world);
        history.execute('add density child',()=>{store.restoreSnapshot(p);selection.setIds([targetId]);});notify();return targetId;
    }
    /** Add a real scene record, with its own identity/position and optional membership.
     * The small recipe describes this object's equation, never a wrapper group.
     * @param {string} kind @param {string} [parentId] @param {import('./projectData.js').Position} [world]
     * @param {number} [diameterLy] @param {string|null} [operationTarget] */
    function add(kind,parentId='',world,diameterLy,operationTarget){
        commands.requireIdle();if(!galaxyAddKinds.includes(/** @type {typeof galaxyAddKinds[number]} */(kind)))throw Error('Unknown density shape or operation.');
        if(parseGalaxyTarget(parentId))return addRecipePart(kind,parentId,world);
        if(kind==='group'){const p=store.getSnapshot(),r=createCoordinateResolver(p),position=world??(parentId?r.positionOf(parentId):{x:0,y:0,z:0});let id='';history.execute('add celestial group',()=>{const g=store.addCelestialGroup('Group',position,'galaxy',parentId||null,'custom');id=g.id;selection.setIds([id]);});return id;}
        diameterLy??=defaultDiameterLy();
        const p=store.getSnapshot(),parent=parentId?p.celestialGroups.find(g=>g.id===parentId):null;
        if(parentId&&!parent)throw Error('Enter a celestial group to place its children.');
        const resolver=createCoordinateResolver(p),position=world??(parent?resolver.positionOf(parent.id):{x:0,y:0,z:0}),id=crypto.randomUUID(),recipe=emptyDensity(fieldUnitLy());
        const operation=['add','carve','noise','warp','mask','brush'].includes(kind);
        if(kind==='brush')recipe.field.edits.push({x:0,y:0,z:0,radius:.5,amount:.3});
        else if(operation)recipe.operators?.push({id,owner:null,frame:'group',channel:'stellar',kind:/** @type {import('../libraries/galaxy/operators.js').Operator['kind']} */(kind),position:[0,0,0],radius:.5,amount:kind==='mask'?.5:.3,seed:1,frequency:8,octaves:4,roughness:.5,referenceLength:1});
        else{const component=newComponent(/** @type {Component['kind']|'bar'|'void'} */(kind),id);recipe.field.components.push(component);if(recipe.channels&&recipe.channels.mode!=='legacy')recipe.channels.bindings.push({componentId:id,weights:{stellar:1,emission:0,dust:0}});}
        if(diameterLy!==undefined){if(!Number.isFinite(diameterLy)||diameterLy<=0)throw Error('Choose a positive shape size.');const extent=operation?1:shapeGuideDiameter(recipe.field.components[0]);recipe.fieldUnitLy=diameterLy/Math.max(extent,1e-12);}
        const space=parent?p.spaces.find(s=>s.parentGroupId===parent.id)??{...p.spaces.find(s=>s.id==='galaxy'),id:crypto.randomUUID(),parentGroupId:parent.id,name:parent.name+' local space'}:p.spaces.find(s=>s.id==='galaxy');
        if(!space)throw Error('Missing scene coordinate space.');if(!p.spaces.some(s=>s.id===space.id))p.spaces.push(/** @type {import('./projectData.js').CoordinateSpace} */(space));
        const origin=parent?resolver.positionOf(parent.id):{x:0,y:0,z:0};
        p.celestialObjects.push({id,kind:'celestialObject',type:'other',name:kind,notes:'',source:null,tags:['Density',kind],parentGroupId:parentId||null,spaceId:space.id,position:{x:convertDistance(position.x-origin.x,resolver.rootUnit,/** @type {import('./units.js').DistanceUnit} */(space.unit)),y:convertDistance(position.y-origin.y,resolver.rootUnit,/** @type {import('./units.js').DistanceUnit} */(space.unit)),z:convertDistance(position.z-origin.z,resolver.rootUnit,/** @type {import('./units.js').DistanceUnit} */(space.unit))},properties:unknownProperties(),density:readGalaxyDefinition(recipe),...(operation||kind==='void'?{densityTarget:operationTarget===undefined?(parentId||null):operationTarget}:{})});
        history.execute('add density object',()=>{store.restoreSnapshot(p);selection.setIds([id]);});notify();return id;
    }
    /** @param {string} id */function duplicate(id){commands.requireIdle();const original=store.getEntity(id);if(original?.kind==='celestialObject'&&original.density){const p=store.getSnapshot(),copy={...structuredClone(original),id:crypto.randomUUID(),name:original.name+' copy'};p.celestialObjects.push(copy);history.execute('duplicate density object',()=>{store.restoreSnapshot(p);selection.setIds([copy.id]);});return copy.id;}const {p,galaxy,recipe}=ownerInfo(id),t=resolveGalaxyTarget(p,id);if(!t)throw Error('Choose a galaxy child.');const result=duplicatePart(t.recipe,t.part,()=>crypto.randomUUID());setDensity(galaxy,result.recipe);const next=galaxyTargetId(galaxy.id,result.part);history.execute('duplicate density child',()=>{store.restoreSnapshot(p);selection.setIds([next]);});notify();return next;}
    /** @param {string} id @param {number} direction */function reorder(id,direction){commands.requireIdle();if(store.getEntity(id)?.kind==='celestialObject'){const p=store.getSnapshot(),i=p.celestialObjects.findIndex(o=>o.id===id),j=i+direction;if(j<0||j>=p.celestialObjects.length)return;[p.celestialObjects[i],p.celestialObjects[j]]=[p.celestialObjects[j],p.celestialObjects[i]];history.execute('reorder density object',()=>store.restoreSnapshot(p));return;}const {p,galaxy,recipe}=ownerInfo(id),t=resolveGalaxyTarget(p,id);if(!t)throw Error('Choose a galaxy child.');const list=t.part.kind==='component'?recipe.field.components:t.part.kind==='group'?recipe.groups:t.part.kind==='operator'?recipe.operators:recipe.field.edits;if(!list)return;const i=t.part.kind==='brush'?Number(t.part.id):list.findIndex(v=>'id' in v&&v.id===t.part.id),j=i+direction;if(j<0||j>=list.length)return;[list[i],list[j]]=[list[j],list[i]];setDensity(galaxy,readGalaxyDefinition(recipe));history.execute('reorder density child',()=>{store.restoreSnapshot(p);selection.setIds([t.part.kind==='brush'?galaxyTargetId(galaxy.id,{kind:'brush',id:String(j)}):id]);});notify();}
    /** @param {string} id @param {'normalized'|'calibrated'} mode */function enableChannels(id,mode){commands.requireIdle();const {p,galaxy,recipe}=ownerInfo(id);const bindings=recipe.field.components.map(c=>({componentId:c.id,weights:{stellar:1,emission:recipe.emissivity??0,dust:0}}));recipe.channels=mode==='calibrated'?{version:1,mode,bindings,calibration:{stellar:1,emission:1,dust:1}}:{version:1,mode,bindings};recipe.emissivity=0;recipe.version=3;setDensity(galaxy,readGalaxyDefinition(recipe));commands.editDocumentProject(p);notify();}
    /** Topology edits retain the component ID and explicitly clear indexed handles.
     * @param {string} id @param {'add'|'remove'} action @param {number} [index] */
    function topology(id,action,index=pointIndex??0){commands.requireIdle();const {p,galaxy,recipe}=ownerInfo(id),t=resolveGalaxyTarget(p,id),c=structuredClone(/** @type {Component} */(t?.value));if(!t||!c.curve)throw Error('Choose a density curve.');if((t?.recipe.operators??[]).some(o=>o.owner===c.id&&o.frame==='curve'))throw Error('Rebind curve-attached operations to component space in YAML before changing topology. Their normalized arc coordinates can move.');
        if(action==='remove')c.curve.points.splice(index,1);else{const before=c.curve.points[index]??{position:[0,0,0],width:.04,thickness:.025,strength:1},after=c.curve.points[index+1];const point=structuredClone(before);point.position=/** @type {[number,number,number]} */(before.position.map((n,i)=>after?(n+after.position[i])/2:n+(i===0?.1:0)));c.curve.points.splice(index+1,0,point);}
        setDensity(galaxy,replacePart(t.recipe,t.part,c));pointIndex=null;commands.editDocumentProject(p);notify();}
    /** Explicit attachment policy: preserve centers when leaving curve coordinates.
     * The local support shapes can change; the action is undoable.
     * @param {string} id */function detachCurveOperations(id){commands.requireIdle();const {p,galaxy,recipe}=ownerInfo(id),t=resolveGalaxyTarget(p,id),c=/** @type {Component} */(t?.value);if(!c?.curve)throw Error('Choose a curve.');for(const op of recipe.operators??[])if(op.owner===c.id&&op.frame==='curve'){op.position=attachedPoint(c.curve,op.position,op.referenceLength);op.frame='component';}setDensity(galaxy,readGalaxyDefinition(recipe));commands.editDocumentProject(p);notify();}
    function syncTopology(){const t=resolveGalaxyTarget(store.getSnapshot(),selection.getIds()[0]??''),c=/** @type {Component|null} */(t?.value),key=JSON.stringify([t?.id,c?.curve?.points.length,c?.curve?.closed]);if(key!==lastTopology)pointIndex=null;lastTopology=key;}
    const unselect=selection.subscribe(()=>{if(edit&&!committing){const ids=selection.getIds();cancel();selection.setIds(ids);}pointIndex=null;syncTopology();notify();});
    const unstore=store.subscribe(change=>{if(change.type==='atlas-updated')return;if(edit&&!committing)cancel();if(change.type==='project-replaced')pending=null;syncTopology();notify();});
    return {effectiveProject,target,recordController,pointController,scalarController,profile,curve,ring,add,addRecipePart,duplicate,reorder,enableChannels,topology,detachCurveOperations,
        get revision(){return revision;},
        get active(){return !!edit;},cancel,
        /** @param {Map<string,import('./projectData.js').Position>|null} positions */setMovePreview(positions){movePreview=positions;if(!edit){if(positions)show(effectiveProject());else clearPreview();}},
        /** @param {string} kind @param {string} owner @param {string|null} [target] */choosePlacement(kind,owner,target=null){commands.requireIdle();if(!galaxyAddKinds.includes(/** @type {typeof galaxyAddKinds[number]} */(kind)))throw Error('Unknown density shape or operation.');if(owner){const p=store.getSnapshot();if(!resolveGalaxyTarget(p,owner)&&!p.celestialGroups.some(g=>g.id===owner))throw Error('Choose an owning scene group.');}pending={kind,owner,target};notify();},cancelPlacement(){pending=null;notify();},pending:()=>pending?{...pending}:null,
        /** @param {import('./projectData.js').Position} world @param {number} [diameterLy] @param {string} [parentId] */place(world,diameterLy,parentId){if(!pending)return false;const next=pending;pending=null;add(next.kind,parentId??next.owner,world,diameterLy,next.target);return true;},
        /** @param {number|null} index */selectPoint(index){pointIndex=index;notify();},get pointIndex(){return pointIndex;},
        /** @param {()=>void} listener */subscribe(listener){listeners.add(listener);return ()=>{listeners.delete(listener);};},
        dispose(){cancel();unselect();unstore();for(const c of controllers)c.dispose();controllers.clear();listeners.clear();}
    };
}
