// @ts-check
import {GROUP_TYPES,OBJECT_TYPES} from './projectData.js';
import {getDescendantIds} from './celestialScene.js';
import {placementBehavior,isSpatialEntity} from './entityPlacement.js';
import {convertDistance} from './units.js';

/** Scene-record controls independent of presentation documents and density recipes.
 * @param {HTMLElement} host
 * @param {ReturnType<import('./mapScene.js').createMapScene>} session
 * @param {string} id */
export function createEntityProperties(host,session,id){
    const events=new AbortController(),status=document.createElement('p');status.setAttribute('role','status');
    const fields=document.createElement('div');fields.className='atlas-option-fields';host.append(fields,status);
    /** @type {Map<string,HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>} */const controls=new Map();
    let applying=false,batch=0,primaryStructure='';
    const prefix=crypto.randomUUID();
    /** @param {string} key @param {string} label @param {'text'|'number'|'textarea'|'select'} [type] */
    function field(key,label,type='text'){
        const row=document.createElement('label'),input=type==='textarea'?document.createElement('textarea'):type==='select'?document.createElement('select'):document.createElement('input');
        input.setAttribute('aria-label',label);if(input instanceof HTMLInputElement){input.type=type;if(type==='number')input.step='any';}
        row.append(label,input);fields.append(row);controls.set(key,input);
        input.addEventListener('focus',()=>batch++,{signal:events.signal});
        const apply=()=>{
            const entity=session.store.getEntity(id);if(!entity)return;
            if(input instanceof HTMLInputElement&&input.type==='number'&&(input.validity.badInput||!input.value.trim()&&!key.startsWith('physical.')))return;
            applying=true;
            try{
                /** @type {import('./worldStore.js').EntityChanges} */let changes={};
                if(key.startsWith('position.')){
                    const axis=/** @type {'x'|'y'|'z'} */(key.slice(9)),value=Number(input.value),space=session.store.getSpace(entity.spaceId),root=session.store.getSpace('galaxy');
                    if(!Number.isFinite(value)||!space||!root)throw Error('Enter a finite coordinate.');
                    const delta={x:0,y:0,z:0};delta[axis]=convertDistance(value-entity.position[axis],space.unit,root.unit);session.commands.moveEntities([id],delta);
                }else{
                    if(key.startsWith('physical.')&&entity.kind==='celestialObject'){
                        const property=/** @type {keyof import('./projectData.js').PhysicalProperties} */(key.slice(9));
                        const value=input.value.trim()===''?null:Number(input.value);changes={properties:{...entity.properties,[property]:value}};
                    }else if(key==='parentGroupId')changes={parentGroupId:input.value||null};
                    else if(key==='displayMode')changes={displayMode:/** @type {import('./projectData.js').GroupDisplay} */(input.value)};
                    else if(key==='tags')changes={tags:input.value.split(',').map(s=>s.trim()).filter(Boolean)};
                    else if(key==='type')changes={type:input.value};
                    else changes=key==='name'?{name:input.value}:{notes:input.value};
                    session.commands.editEntity(id,changes,`properties:${prefix}:${key}:${batch}`);
                }
                input.removeAttribute('aria-invalid');status.textContent='';
            }catch(error){input.setAttribute('aria-invalid','true');status.textContent=error instanceof Error?error.message:String(error);}
            finally{applying=false;}
        };
        // Coordinates commit once on change, so moving a group is one undoable move.
        input.addEventListener(key.startsWith('position.')?'change':'input',apply,{signal:events.signal});
        if(input instanceof HTMLSelectElement)input.addEventListener('change',apply,{signal:events.signal});
        return input;
    }
    field('name','Name');field('type','Object type','select');field('notes','Notes','textarea');field('tags','Tags (comma separated)');field('parentGroupId','Hierarchy parent','select');
    for(const axis of ['x','y','z'])field('position.'+axis,'Position '+axis.toUpperCase(),'number');
    const spaceInfo=document.createElement('p');fields.append(spaceInfo);
    const entity=session.store.getEntity(id);
    if(entity?.kind==='celestialObject'&&!entity.density)for(const [key,label]of [['massKg','Mass (kg)'],['luminosityW','Luminosity (W)'],['temperatureK','Temperature (K)'],['radiusKm','Physical radius (km)'],['ageYears','Age (years)']])field('physical.'+key,label,'number');
    const primaries=document.createElement('fieldset'),legend=document.createElement('legend');legend.textContent='Primary bodies';primaries.append(legend);
    if(entity?.kind==='celestialGroup'){
        const display=/** @type {HTMLSelectElement} */(field('displayMode','Group display','select'));for(const value of ['inherit','expanded','primary'])display.add(new Option(value,value));
        fields.append(primaries);
        primaries.addEventListener('change',()=>{try{session.commands.editEntity(id,{primaryObjectIds:[...primaries.querySelectorAll('input:checked')].map(input=>/** @type {HTMLInputElement} */(input).value)});status.textContent='';}catch(error){status.textContent=String(error);render();}},{signal:events.signal});
    }
    const source=document.createElement('pre');source.className='properties-source';host.append(source);
    function render(){
        const entity=session.store.getEntity(id);if(!entity)return;
        const project=session.store.getSnapshot(),descendants=getDescendantIds(project,id);
        const type=/** @type {HTMLSelectElement} */(controls.get('type')),types=entity.kind==='celestialGroup'?GROUP_TYPES:OBJECT_TYPES;
        if(JSON.stringify([...type.options].map(o=>o.value))!==JSON.stringify(types))type.replaceChildren(...types.map(value=>new Option(value,value)));
        const parent=/** @type {HTMLSelectElement} */(controls.get('parentGroupId')),parents=[{id:'',name:'Scene root'},...session.store.getEntities().filter(e=>e.id!==id&&!descendants.has(e.id))];
        if(JSON.stringify([...parent.options].map(o=>[o.value,o.text]))!==JSON.stringify(parents.map(p=>[p.id,p.name])))parent.replaceChildren(...parents.map(p=>new Option(p.name,p.id)));
        for(const [key,input]of controls){
            let value=/** @type {unknown} */(key==='tags'?(entity.tags??[]).join(', '):key.startsWith('position.')?entity.position[/** @type {'x'|'y'|'z'} */(key.slice(9))]:key.startsWith('physical.')&&entity.kind==='celestialObject'?entity.properties[/** @type {keyof import('./projectData.js').PhysicalProperties} */(key.slice(9))]:/** @type {Record<string,unknown>} */(/** @type {unknown} */(entity))[key]);
            if(!applying||document.activeElement!==input)input.value=value===null||value===undefined?'':String(value);
            input.disabled=session.galaxyAuthoring.active||key==='type'&&!!(entity.kind==='celestialObject'&&entity.density)||key.startsWith('position.')&&placementBehavior(entity)!=='manual';
        }
        const space=session.store.getSpace(entity.spaceId);spaceInfo.textContent=`Coordinates: ${space?.name??entity.spaceId} (${space?.unit??''}). Hierarchy membership and coordinate space are separate.`;
        if(entity.kind==='celestialGroup'){
            const bodies=project.celestialObjects.filter(body=>descendants.has(body.id)&&isSpatialEntity(body)),next=JSON.stringify(bodies.map(b=>[b.id,b.name]));
            if(next!==primaryStructure){primaryStructure=next;primaries.replaceChildren(legend);for(const body of bodies){const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.value=body.id;label.append(input,body.name);primaries.append(label);}}
            for(const element of primaries.querySelectorAll('input')){element.checked=entity.primaryObjectIds.includes(element.value);element.disabled=session.galaxyAuthoring.active;}
        }
        source.textContent=`ID: ${entity.id}`+(entity.source?'\nCatalog provenance (read only):\n'+JSON.stringify(entity.source,null,2):'');
    }
    const unsubscribe=session.store.subscribe(render),unbusy=session.galaxyAuthoring.subscribe(render);render();
    return {dispose(){events.abort();unsubscribe();unbusy();}};
}
