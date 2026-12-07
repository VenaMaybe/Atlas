// @ts-check
import {resolveGalaxyTarget,parseGalaxyTarget} from './galaxyTargets.js';
import {galaxyAddKinds} from './galaxyAuthoring.js';
import {createLiveDocumentForm,shouldSyncDocumentInput} from './liveDocumentForm.js';
import {createScalarController,createCompositeController} from '../libraries/interaction/index.js';
import {createDropdown} from '../libraries/blender-workspace/dropdown.js';
/** A live inspector for reference-backed recipe children. All forms
 * patch the same comment-preserving YAML documents; they own no field state.
 * @param {ReturnType<import('./mapScene.js').createMapScene>} session
 * @param {import('./atlasDocuments.js').AtlasDocuments} documents
 * @param {{embedded?:boolean}} [options]
 * @returns {import('../libraries/blender-workspace/workspace.js').EditorDefinition} */
export function createGalaxyEditor(session,documents,options={}){return {label:'Galaxy editor',icon:'',symbol:'blur_circular',create(host,saved,context){
    host.classList.add('galaxy-editor','atlas-options');host.dataset.editorUi='';const events=new AbortController(),service=session.galaxyAuthoring;
    const owner=document.createElement('select');owner.setAttribute('aria-label','Galaxy to edit');if(!options.embedded)context.header.append(owner);
    context.header.dataset.editorUi='';const ownerDropdown=options.embedded?null:createDropdown(owner);
    const actions=document.createElement('div'),kind=document.createElement('select');kind.setAttribute('aria-label','Galaxy child to add');for(const k of galaxyAddKinds)kind.add(new Option(k,k));
    const form=document.createElement('div'),status=document.createElement('p');status.setAttribute('role','status');
    actions.className='atlas-asset-actions';form.className='atlas-option-fields';
    let ownerId=typeof saved==='object'&&saved&&!Array.isArray(saved)&&typeof saved.ownerId==='string'?saved.ownerId:'',target='',structure='';
    /** @type {(()=>void)[]} */let sync=[];
    let formEvents=new AbortController();
    /** @type {import('./atlasDocuments.js').AtlasDocument|null} */let doc=null;
    const live=createLiveDocumentForm(()=>doc,host);
    /** @param {()=>void} action */function run(action){try{action();status.textContent='';}catch(error){status.textContent=String(error);}}
    /** @param {string} label @param {()=>void} action @param {HTMLElement} [parent] */function button(label,action,parent=actions){const b=document.createElement('button');b.type='button';b.textContent=label;b.addEventListener('click',()=>run(action),{signal:parent===form?formEvents.signal:events.signal});parent.append(b);return b;}
    actions.append(kind);button('Add child',()=>service.add(kind.value,target||ownerId));button('Duplicate',()=>service.duplicate(target));if(!options.embedded){button('Delete',()=>session.commands.deleteSelected());button('Frame',()=>session.commands.frameSelected());}button('Earlier',()=>service.reorder(target,-1));button('Later',()=>service.reorder(target,1));
    button('Scene Outliner',()=>context.openEditor({editor:'outliner',placement:'floating',key:'scene-outliner',position:'center',size:{width:320,height:500}}));
    button('Edit YAML',()=>context.openEditor({editor:'yaml',placement:'floating',key:'galaxy-yaml',state:{target:target?'galaxyPart:'+target:'galaxy:'+ownerId,followSelection:!!target},size:{width:560,height:650}}));
    const preview=document.createElement('select');preview.setAttribute('aria-label','Galaxy channel preview');for(const c of ['all','stellar','emission','dust'])preview.add(new Option(c,c));preview.addEventListener('change',()=>run(()=>session.galaxyScene.setChannelPreview(/** @type {'all'|'stellar'|'emission'|'dust'} */(preview.value))),{signal:events.signal});actions.append(preview);
    host.append(actions,form,status);
    /** @param {string[]} path @returns {unknown} */function get(path){
        let value=/** @type {unknown} */(doc?.getState().value);
        for(const key of path)value=/** @type {Record<string,unknown>|null} */(value)?.[key];return value;
    }
    /** @param {string} label @param {string[]} path @param {'number'|'text'|'checkbox'} [type] @param {number} [index] */
    function input(label,path,type='number',index){const row=document.createElement('label'),control=document.createElement('input');control.type=type;control.setAttribute('aria-label',label);if(type==='number')control.step='any';if(label==='Arm count')control.min='1';row.append(label,control);form.append(row);
        const read=()=>index===undefined?(get(path)??(path.at(-1)==='radius'?1:undefined)):/** @type {unknown[]} */(get(path))?.[index];
        control.addEventListener('input',()=>run(()=>{const value=type==='checkbox'?control.checked:type==='number'?Number(control.value):control.value;
            const patch=(/** @type {unknown} */v)=>{if(index===undefined)live.change(path,type==='text'&&v===''&&['populationId','color'].includes(path.at(-1)??'')?undefined:v);else{const a=[.../** @type {unknown[]} */(get(path))];a[index]=v;live.change(path,a);}};
            if(type==='number'&&control.value.trim()==='')return;
            const controller=type==='number'?createScalarController({read:()=>Number(read()),preview:patch,cancel(){}}):createCompositeController({read,preview:patch,cancel(){}});
            try{controller.begin();/** @type {{update:(value:unknown)=>void}} */(controller).update(value);controller.commit();control.removeAttribute('aria-invalid');}catch(error){control.setAttribute('aria-invalid','true');throw error;}finally{controller.dispose();}
        }),{signal:formEvents.signal});
        sync.push(()=>{const v=read();if(type==='checkbox')control.checked=!!v;else if(shouldSyncDocumentInput(control))control.value=v===undefined?'':String(v);control.disabled=live.getState().blocked||service.active;});return control;
    }
    /** @param {string} label @param {string[]} path @param {string[]} choices */function select(label,path,choices){const row=document.createElement('label'),control=document.createElement('select');control.setAttribute('aria-label',label);for(const v of choices)control.add(new Option(v,v));row.append(label,control);form.append(row);control.addEventListener('change',()=>run(()=>live.change(path,control.value)),{signal:formEvents.signal});sync.push(()=>{control.value=String(get(path)??choices[0]??'');control.disabled=live.getState().blocked||service.active;});}
    /** @param {string} name @param {string[]} path */function vector(name,path){for(const [i,axis] of ['X','Y','Z'].entries())input(name+' '+axis,path,'number',i);}
    /** @param {string} label @param {{label:string,value:string}[]} choices @param {()=>string} read @param {(value:string)=>void} write */
    function choice(label,choices,read,write){const row=document.createElement('label'),control=document.createElement('select');control.setAttribute('aria-label',label);for(const c of choices)control.add(new Option(c.label,c.value));row.append(label,control);form.append(row);control.addEventListener('change',()=>run(()=>write(control.value)),{signal:formEvents.signal});sync.push(()=>{control.value=read();control.disabled=live.getState().blocked||service.active;});}
    function build(){formEvents.abort();formEvents=new AbortController();form.replaceChildren();sync=[];if(!doc)return;const value=doc.getState().value;if(!value)return;
        if(!target){const help=document.createElement('p');help.textContent='Select a child in the Scene Outliner or map to edit its shape. Local lengths use the galaxy field unit; rotations are XYZ radians. Shape guides show the authored scales. Density bounds follow those dimensions; spiral outer radius sets its extent.';form.append(help);
            input('Field unit (ly)',['definition','fieldUnitLy']);vector('Galaxy rotation',['definition','rotation']);input('Field seed',['definition','field','seed']);input('Irregularity',['definition','field','irregularity']);input('Detail strength',['definition','field','detail','strength']);input('Detail octaves',['definition','field','detail','octaves']);
            const current=session.store.getEntity(ownerId);if(current?.kind==='celestialGroup'&&(!current.galaxy?.channels||current.galaxy.channels.mode==='legacy')){button('Enable independent normalized channels',()=>service.enableChannels(ownerId,'normalized'),form);button('Enable calibrated channels',()=>service.enableChannels(ownerId,'calibrated'),form);const p=document.createElement('p');p.textContent='These actions deliberately replace legacy stellar saturation with additive source strengths. Undo restores compatibility.';form.append(p);}
            else if(current?.kind==='celestialGroup'&&current.galaxy?.channels?.mode==='calibrated')for(const channel of ['stellar','emission','dust'])input('Calibration '+channel,['definition','channels','calibration',channel]);
            return;
        }
        const t=resolveGalaxyTarget(session.store.getSnapshot(),target);if(!t)return;
        if(t.part.kind==='component'){
            const c=/** @type {import('../libraries/galaxy/field.js').Component} */(t.value);
            choice('Field group',[{label:'Galaxy root',value:''},...(t.recipe.groups??[]).map(g=>({label:g.id,value:g.id}))],()=>String(get(['value','groupId'])??''),v=>live.change(['value','groupId'],v||undefined));input('Name',['value','name'],'text');input('Enabled',['value','enabled'],'checkbox');input('Density / signed source strength',['value','density']);input('Textured',['value','textured'],'checkbox');vector('Center',['value','center']);vector('Rotation',['value','rotation']);vector('Scale',['value','scale']);
            const labels=c.kind==='gaussian'?['Sigma X','Sigma Y','Sigma Z']:c.kind==='disk'?['Radial scale','Thickness']:c.kind==='spiral'?['Arm count','Winding','Width','Thickness']:c.kind==='ring'?['Radius','Width','Thickness']:[];
            labels.forEach((name,i)=>input(name,['value','parameters'],'number',i));if(c.kind==='spiral')input('Outer radius',['value','radius']);
            if(c.curve){input('Closed curve',['value','curve','closed'],'checkbox');const points=document.createElement('select');points.setAttribute('aria-label','Curve point');points.add(new Option('Choose point',''));c.curve.points.forEach((p,i)=>points.add(new Option(String(i+1),String(i))));points.value=service.pointIndex===null?'':String(service.pointIndex);points.addEventListener('change',()=>{service.selectPoint(points.value===''?null:Number(points.value));structure='';render();},{signal:formEvents.signal});form.append(points);
                button('Insert point',()=>service.topology(target,'add'),form);button('Remove point',()=>service.topology(target,'remove'),form);button('Detach curve operations (preserve centers)',()=>service.detachCurveOperations(target),form).title='Operations move to component coordinates. Their centers are preserved; their local support shapes can change. Undo restores attachments.';
                if(service.pointIndex!==null&&c.curve.points[service.pointIndex]){const index=service.pointIndex;for(const [j,axis] of ['X','Y','Z'].entries())curveInput('Point '+axis,'position',j,index);for(const key of ['width','thickness','strength'])curveInput('Point '+key,key,undefined,index);}
            }
            if(value.binding){for(const channel of ['stellar','emission','dust'])input('Source weight '+channel,['binding','weights',channel]);input('Population ID',['binding','populationId'],'text');input('Source color',['binding','color'],'text');}
        }else if(t.part.kind==='group'){vector('Center',['value','center']);vector('Rotation',['value','rotation']);vector('Scale',['value','scale']);choice('Parent field group',[{label:'Galaxy root',value:''},...(t.recipe.groups??[]).filter(g=>g.id!==t.part.id).map(g=>({label:g.id,value:g.id}))],()=>String(get(['value','parentId'])??''),v=>live.change(['value','parentId'],v||null));}
        else if(t.part.kind==='operator'){select('Channel',['value','channel'],['stellar','emission','dust']);select('Operation',['value','kind'],['add','carve','noise','warp',...(t.recipe.version===3?['mask']:[])]);choice('Attachment',[{label:'Galaxy root',value:'group:'},...(t.recipe.groups??[]).map(g=>({label:'Group: '+g.id,value:'group:'+g.id})),...t.recipe.field.components.flatMap(c=>[{label:'Component: '+c.name,value:'component:'+c.id},...(c.curve?[{label:'Curve: '+c.name,value:'curve:'+c.id}]:[])])],()=>String(get(['value','frame']))+':'+String(get(['value','owner'])??''),v=>{const i=v.indexOf(':');live.change(['value'],{.../** @type {Record<string,unknown>} */(get(['value'])),frame:v.slice(0,i),owner:v.slice(i+1)||null});});vector('Position',['value','position']);for(const key of ['radius','amount','seed','frequency','octaves','roughness','referenceLength'])input(key,['value',key]);}
        else{for(const key of ['x','y','z','radius','amount'])input(key,['value',key]);}
    }
    /** @param {string} label @param {string} key @param {number|undefined} axis @param {number} index */function curveInput(label,key,axis,index){const row=document.createElement('label'),control=document.createElement('input');control.type='number';control.step='any';control.setAttribute('aria-label',label);row.append(label,control);form.append(row);const read=()=>{const points=/** @type {Record<string,unknown>[]} */(get(['value','curve','points']));return axis===undefined?points[index]?.[key]:/** @type {number[]} */(points[index]?.[key])?.[axis];};control.addEventListener('input',()=>run(()=>{if(!control.value.trim())return;const points=structuredClone(/** @type {Record<string,unknown>[]} */(get(['value','curve','points']))),value=Number(control.value),c=createScalarController({read:()=>Number(read()),preview(v){if(axis===undefined)points[index][key]=v;else /** @type {number[]} */(points[index][key])[axis]=v;live.change(['value','curve','points'],points);},cancel(){}});try{c.begin();c.update(value);c.commit();}finally{c.dispose();}}),{signal:formEvents.signal});sync.push(()=>{if(shouldSyncDocumentInput(control))control.value=String(read());control.disabled=live.getState().blocked||service.active;});}
    function render(){const p=session.store.getSnapshot(),selected=session.selection.getIds()[0],ref=selected?parseGalaxyTarget(selected):null;if(ref)ownerId=ref.galaxyId;else if(p.celestialGroups.some(g=>g.id===selected&&g.galaxy))ownerId=selected;ownerId=p.celestialGroups.some(g=>g.id===ownerId&&g.galaxy)?ownerId:p.celestialGroups.find(g=>g.galaxy)?.id??'';
        owner.replaceChildren(new Option('Choose Galaxy',''));for(const g of p.celestialGroups.filter(g=>g.galaxy))owner.add(new Option(g.name,g.id));owner.value=ownerId;
        target=ref?.galaxyId===ownerId&&resolveGalaxyTarget(p,selected)?selected:'';const nextKey=ownerId?(target?'galaxyPart:'+target:'galaxy:'+ownerId):'';
        doc=nextKey?documents.get(nextKey):null;const t=target?resolveGalaxyTarget(p,target):null,c=/** @type {import('../libraries/galaxy/field.js').Component|null} */(t?.value),nextStructure=JSON.stringify([nextKey,c?.kind,c?.curve?.points.length,service.pointIndex,!!doc?.getState().value?.binding,p.celestialGroups.find(g=>g.id===ownerId)?.galaxy?.channels?.mode,t?.recipe.groups?.map(g=>g.id),t?.recipe.field.components.map(c=>[c.id,c.kind])]);if(nextStructure!==structure){structure=nextStructure;build();}
        for(const update of sync)update();preview.value=session.galaxyScene.channelPreview();if(live.getState().blocked)status.textContent=live.getState().status;else if(!ownerId)status.textContent='Add or select a Galaxy to edit its children.';
    }
    owner.addEventListener('change',()=>{ownerId=owner.value;if(ownerId)session.selection.setIds([ownerId]);context.changed();render();},{signal:events.signal});
    const unsubs=[session.store.subscribe(render),session.selection.subscribe(render),service.subscribe(render),documents.subscribe(render),session.galaxyScene.subscribeSettings(render)];render();
    return {save:()=>({ownerId}),dispose(){events.abort();formEvents.abort();for(const u of unsubs)u();ownerDropdown?.dispose();owner.remove();}};
}};}
