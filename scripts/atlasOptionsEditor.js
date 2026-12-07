// @ts-check
import { parseSource } from '../libraries/atlas/documents.js';
import { compileAtlas, compatibilityPalettes } from '../libraries/atlas/styles.js';
import {createAtlasSymbolControls} from './atlasSymbolControls.js';
import {createTypographyControls} from './atlasTypographyControls.js';
import {createLiveDocumentForm,shouldSyncDocumentInput} from './liveDocumentForm.js';
import {createGuideControls} from './atlasGuideControls.js';
import {createLabelControls} from './atlasLabelControls.js';
/** Common form controls patch the same source document as every YAML window.
 * @param {'style'|'material'} kind
 * @param {import('./atlasDocuments.js').AtlasDocuments} documents
 * @param {ReturnType<import('./mapScene.js').createMapScene>} session
 * @param {ReturnType<import('./mapTheme.js').createMapTheme>} theme
 * @param {import('./editorUI.js').PanelActions} actions
 * @param {{embedded?:boolean,onTargetChange?:(target:string)=>void}} [options]
 * @returns {import('../libraries/blender-workspace/workspace.js').EditorDefinition} */
export function createAtlasOptionsEditor(kind,documents,session,theme,actions,options={}){
 return {label:kind==='style'?'Atlas Style':'Galaxy appearance',icon:'',symbol:kind==='style'?'brush':'texture',create(host,saved,context){
    host.classList.add('atlas-options');host.dataset.editorUi='';
    const state=saved&&typeof saved==='object'&&!Array.isArray(saved)?saved:{};
    const current=session.store.getSnapshot().atlas;
    let target=typeof state.target==='string'&&state.target.startsWith(kind+':')?state.target:`${kind}:`+(kind==='style'?current.activeStyleId:current.activeMaterialId??'builtin:watercolor');
    let variant=state.variant==='light'||state.variant==='dark'?state.variant:theme.get('atlas');
    const events=new AbortController();
    let formError='';
    const heading=document.createElement('h3');heading.textContent=kind==='style'?'Atlas style':'Density material';
    const introduction=document.createElement('p');introduction.textContent=kind==='style'?'Choose the map’s symbols, background, grid and object-name colors. These settings change the atlas in every map view.':'Change the watercolor wash used to draw density shapes and clouds. Star symbols and the map background have separate settings.';
    const appearanceState=document.createElement('p');appearanceState.className='atlas-appearance-state';
    host.append(heading,introduction,appearanceState);
    if(options.embedded)heading.hidden=true;
    const select=document.createElement('select');select.setAttribute('aria-label',kind==='style'?'Style asset':'Material asset');host.append(select);
    if(options.embedded)select.hidden=true;
    const start=document.createElement('div');start.className='atlas-get-started';const startText=document.createElement('p');start.append(startText);host.append(start);
    const controls=document.createElement('div');controls.className='atlas-asset-actions';host.append(controls);
    const feedback=document.createElement('p');feedback.setAttribute('role','status');
    const fields=document.createElement('div');fields.className='atlas-option-fields';
    const variants=document.createElement('select');variants.setAttribute('aria-label','Style variant');variants.add(new Option('Dark atlas','dark'));variants.add(new Option('Light atlas','light'));variants.value=variant;
    if(kind==='style')host.append(variants);
    const note=document.createElement('p');note.textContent='Settings and YAML update the map together. Changes are saved immediately; use Undo to revert.'+(kind==='material'?' Add a density shape or Galaxy from the Add window to see the wash.':'');
    host.append(note,fields,feedback);
    /** @param {HTMLElement} parent @param {string} label @param {()=>void} action */
    function button(parent,label,action){const b=document.createElement('button');b.type='button';b.textContent=label;b.addEventListener('click',()=>{formError='';try{action();}catch(error){formError=error instanceof Error?error.message:String(error);}render();},{signal:events.signal});parent.append(b);return b;}
    /** @type {import('./atlasDocuments.js').AtlasDocument} */let model=documents.get(target);
    const live=createLiveDocumentForm(()=>model,host);
    /** @type {()=>void} */let unsubscribe=()=>{};
    /** @param {string} next */function choose(next){unsubscribe();target=next;model=documents.get(target);unsubscribe=model.subscribe(render);render();context.changed();options.onTargetChange?.(next);}
    button(controls,'New',()=>choose(documents.create(kind)));
    if(kind==='style'){
        button(controls,'Create Leuven preset',()=>choose(documents.createReferencePreset()));
        const help=document.createElement('p');help.className='atlas-field-help';help.textContent='Create and use an editable Leuven-inspired atlas style (light and dark) and Leuven blue bands galaxy material. Existing assets and object overrides are kept. Switch map light/dark mode in Theme; refine its density material in Properties. Undo restores the previous pair.';host.insertBefore(help,controls);
    }
    button(controls,'Duplicate',()=>choose(documents.create(kind,target,true)));
    const activate=button(controls,'Use in atlas',()=>documents.activate(target));
    const remove=button(controls,'Delete',()=>choose(documents.remove(target)));
    button(controls,'Edit YAML',()=>{context.openEditor({editor:'yaml',placement:'floating',key:'yaml/'+target,state:{target,followSelection:false},position:'center',size:{width:620,height:620}});});
    button(start,'Make an editable copy',()=>choose(documents.create(kind,target,true)));
    const file=document.createElement('input');file.type='file';file.accept='.yaml,.yml';file.hidden=true;host.append(file);let disposed=false;
    button(controls,'Import as new asset',()=>file.click());
    file.addEventListener('change',async()=>{try{const chosen=file.files?.[0];if(!chosen)return;if(chosen.size>1000000)throw Error('Asset exceeds 1 MB.');const text=await chosen.text();if(!disposed)choose(documents.importAsset(kind,text));}catch(error){feedback.textContent=String(error);}finally{file.value='';}},{signal:events.signal});
    const reload=button(controls,'Reload saved',()=>model.reload());
    /** @type {{input:HTMLInputElement,path:string[],numeric:boolean}[]} */const inputs=[];
    /** @type {Map<keyof import('../libraries/atlas/styles.js').Visibility,HTMLInputElement>} */const visibilityInputs=new Map();
    /** @type {ReturnType<typeof createGuideControls>|null} */let guideControls=null;
    /** @type {ReturnType<typeof createLabelControls>|null} */let labelControls=null;
    /** @type {ReturnType<typeof createAtlasSymbolControls>|null} */let symbolControls=null;
    /** @type {ReturnType<typeof createTypographyControls>|null} */let typographyControls=null;
    /** @param {string} label @param {string[]} path @param {boolean} [numeric] */
    function field(label,path,numeric=false){const row=document.createElement('label'),input=document.createElement('input');row.append(label);input.type=numeric?'number':'text';input.setAttribute('aria-label',label);input.placeholder='Inherit';if(numeric){input.step=path[0]==='bandCount'?'1':'any';input.min=path[0]==='bandCount'?'2':path[0]==='exposure'?'0.000001':'0';if(path[0]!=='exposure')input.max=path[0]==='bandCount'?'256':'1';}
        input.addEventListener('input',()=>{formError='';try{live.change(path,numeric?Number(input.value):input.value);}catch(error){formError=String(error);feedback.textContent=formError;}},{signal:events.signal});
        row.append(input);fields.append(row);inputs.push({input,path,numeric});
        if(['washOpacity','quantization','contours'].includes(path[0])){
            const slider=document.createElement('input');slider.type='range';slider.min='0';slider.max='1';slider.step='.01';slider.setAttribute('aria-label',label+' slider');row.append(slider);inputs.push({input:slider,path,numeric:true});
            slider.addEventListener('input',()=>{formError='';try{live.change(path,Number(slider.value));}catch(error){formError=String(error);feedback.textContent=formError;}},{signal:events.signal});
        }
        if(path[0]==='color'){
            const picker=document.createElement('input');picker.type='color';picker.dataset.pigmentColor='';picker.setAttribute('aria-label','Pick pigment color');row.append(picker);
            picker.addEventListener('input',()=>{formError='';try{live.change(['color'],picker.value);}catch(error){formError=String(error);feedback.textContent=formError;}},{signal:events.signal});
        }
        if(numeric){const help=document.createElement('small');help.className='atlas-field-help';help.textContent=(/** @type {Record<string,string>} */({pigment:'Density of the colored wash (0–1).',contours:'0 hides contours; 1 matches the former Density contours mode at maximum intensity.',grain:'Texture in the wash (0–1).',exposure:'Brightness of the density wash; 1 is the default.',washOpacity:'Opacity of the wash, independent of contour lines (0–1).',quantization:'0 is a continuous wash; 1 is fully stepped tonal bands. Values between blend the two.',bandCount:'Number of tonal divisions (2–256). Used when Quantization is above 0.'}))[path[0]]??'';row.append(help);}
        if(path[0]==='variants'){
            button(row,'Inherit',()=>live.change(path,undefined));button(row,'Reset',()=>live.change(path,null));
        }
    }
    function build(){fields.replaceChildren();inputs.length=0;visibilityInputs.clear();symbolControls=null;typographyControls=null;field('Asset name',['name']);
        if(kind==='style'){
            symbolControls=createAtlasSymbolControls(fields,events.signal,(path,value)=>{formError='';try{live.change(path,value);}catch(error){formError=String(error);}render();});
            typographyControls=createTypographyControls(fields,events.signal,(key,value)=>{formError='';try{live.change(['variants',variant,'typography',...(key?[key]:[])],value);}catch(error){formError=String(error);}render();});
            labelControls=createLabelControls(fields,events.signal,(key,value)=>{formError='';try{live.change(['variants',variant,'labels',...(key?[key]:[])],value);}catch(error){formError=String(error);}render();});
            const visibility=document.createElement('fieldset'),legend=document.createElement('legend');legend.textContent='Visibility';visibility.append(legend);fields.append(visibility);
            for(const key of /** @type {const} */(['grid','names','stems','footprints','referenceCube'])){
                const label={grid:'Show grid',names:'Show object names',stems:'Show stems',footprints:'Show footprints',referenceCube:'Show reference cube'}[key];
                const row=document.createElement('label'),toggle=document.createElement('input');toggle.type='checkbox';toggle.setAttribute('aria-label',label);row.append(toggle,key==='grid'?'Show grid and rulers':label);visibility.append(row);visibilityInputs.set(key,toggle);
                toggle.addEventListener('change',()=>{formError='';try{live.change(['variants',variant,'visibility',key],toggle.checked);}catch(error){formError=String(error);feedback.textContent=formError;}},{signal:events.signal});
                button(row,'Inherit',()=>live.change(['variants',variant,'visibility',key],undefined));button(row,'Reset',()=>live.change(['variants',variant,'visibility',key],null));
            }
            const visibilityHelp=document.createElement('p');visibilityHelp.className='atlas-field-help';visibilityHelp.textContent='Applies to every map view in this light/dark mode. Object names are the name tags beside markers; authored text objects remain visible.';visibility.append(visibilityHelp);
            guideControls=createGuideControls(fields,events.signal,(key,value)=>{formError='';try{live.change(['variants',variant,'guides',key],value);}catch(error){formError=String(error);}render();});
            const parentRow=document.createElement('label'),parentSelect=document.createElement('select');parentSelect.dataset.baseStyle='';parentSelect.setAttribute('aria-label','Base style');parentRow.append('Base style ',parentSelect);fields.append(parentRow);
            parentSelect.addEventListener('change',()=>{formError='';try{live.change(['extends'],parentSelect.value||null);}catch(error){formError=String(error);feedback.textContent=formError;}},{signal:events.signal});
            for(const key of Object.keys(compatibilityPalettes.dark))field('Palette '+key,['variants',variant,'palette',key]);
            field('Name text color',['variants',variant,'names','text']);field('Name background color',['variants',variant,'names','background']);
            const row=document.createElement('label'),visible=document.createElement('select');visible.setAttribute('aria-label','Name visibility');for(const [text,value]of [['Inherit','inherit'],['Show','true'],['Hide','false'],['Reset','null'],['Expression (edit YAML)','expression']])visible.add(new Option(text,value));row.append('Name visibility',visible);fields.append(row);
            visible.addEventListener('change',()=>{if(visible.value==='expression')return;formError='';try{live.change(['variants',variant,'names','visible'],visible.value==='inherit'?undefined:JSON.parse(visible.value));}catch(error){formError=String(error);feedback.textContent=formError;}},{signal:events.signal});
        }else{
            field('Pigment color',['color']);
            const modeHelp=document.createElement('p');modeHelp.className='atlas-field-help';modeHelp.textContent='One wash with independent controls. Mix smooth shading and tonal bands, and add contours at any strength. For clean flat bands, use Quantization 1 with Contour strength and Grain at 0.';fields.append(modeHelp);
            for(const [key,label]of [['pigment','Pigment'],['washOpacity','Wash opacity'],['quantization','Quantization'],['bandCount','Band count'],['contours','Contour strength'],['grain','Grain'],['exposure','Exposure']])field(label,[key],true);
        }
    }
    const inspector=document.createElement('details'),summary=document.createElement('summary'),table=document.createElement('table'),caption=document.createElement('caption');summary.textContent='Resolved values and origins';
    const zoomLabel=document.createElement('label'),zoomInput=document.createElement('input');zoomInput.type='number';zoomInput.min='0.000001';zoomInput.step='any';zoomInput.value='1';zoomInput.setAttribute('aria-label','Zoom for rule inspection');zoomLabel.append('Zoom for rule inspection ',zoomInput);
    inspector.append(summary,zoomLabel,table);host.append(inspector);zoomInput.addEventListener('input',()=>render(),{signal:events.signal});
    function render(){
        select.replaceChildren();for(const option of documents.list().filter(t=>t.key.startsWith(kind+':')))select.add(new Option(option.name,option.key));if(![...select.options].some(o=>o.value===target))select.add(new Option('Missing target',target));select.value=target;
        const doc=model.getState();let value=doc.value;try{value=parseSource(doc.text);}catch{/* Show the last valid form while YAML is incomplete. */}
        const atlasState=session.store.getSnapshot().atlas,activeId=kind==='style'?atlasState.activeStyleId:atlasState.activeMaterialId??'builtin:watercolor';
        const active=activeId===identityId(target);
        activate.disabled=active||doc.missing;
        const lifecycle=documents.assetState(target);
        remove.disabled=!lifecycle.canDelete;
        remove.textContent=lifecycle.deleteLabel;
        remove.title=lifecycle.deleteTitle;
        appearanceState.textContent=(active?'Currently used in the map.':'This preset is not currently used. Choose “Use in atlas” to see it in the map.')+(kind==='style'?` Editing ${variant} colors; the map is in ${theme.get('atlas')} mode.`:'');
        start.hidden=!doc.readOnly;startText.textContent='This is a built-in preset. Make an editable copy to start changing '+(kind==='style'?'its colors.':'the galaxy wash.');
        const liveState=live.getState(),blocked=liveState.blocked;
        for(const {input,path}of inputs){let v=/** @type {unknown} */(value);for(const key of path)v=v&&typeof v==='object'?/** @type {Record<string,unknown>} */(v)[key]:undefined;if(shouldSyncDocumentInput(input))input.value=v===undefined?'':v===null?'null':typeof v==='object'?JSON.stringify(v):String(v);input.disabled=blocked;}
        for(const input of visibilityInputs.values())input.disabled=blocked;
        const picker=fields.querySelector('[data-pigment-color]');if(picker instanceof HTMLInputElement){picker.value=typeof value?.color==='string'?value.color:'#7fa9b5';picker.disabled=blocked;const text=inputs.find(({path})=>path[0]==='color')?.input;if(text)text.placeholder='#7fa9b5';}
        const baseSelect=fields.querySelector('[data-base-style]');if(baseSelect instanceof HTMLSelectElement){baseSelect.replaceChildren(new Option('None — Compatibility defaults',''));for(const item of documents.list().filter(item=>item.key.startsWith('style:')&&item.key!==target))baseSelect.add(new Option(item.name,identityId(item.key)));baseSelect.value=typeof value?.extends==='string'?value.extends:'';baseSelect.disabled=blocked;}
        const visible=fields.querySelector('[aria-label="Name visibility"]');if(visible instanceof HTMLSelectElement){const data=/** @type {{variants?:Record<string,{names?:{visible?:unknown}}>}} */(value);const v=data?.variants?.[variant]?.names?.visible;visible.value=Array.isArray(v)?'expression':v===undefined?'inherit':JSON.stringify(v);visible.disabled=blocked;}
        for(const button of fields.querySelectorAll('button'))button.disabled=blocked;
        reload.hidden=!doc.dirty;
        feedback.textContent=formError||liveState.status;
        table.replaceChildren();table.append(caption);const entity=session.store.getEntity(session.selection.getIds()[0]??'');caption.textContent=entity?'Selected object: '+entity.name:'No object selected';
        if(kind==='style'){
            const atlas=session.store.getSnapshot().atlas;
            // Settings and YAML share the same validated document values.
            if(value&&identityId(target)&&!doc.dirty&&!doc.missing){const {schemaVersion,...style}=value;if(!doc.readOnly)atlas.styles=atlas.styles.map(s=>s.id===identityId(target)?/** @type {import('../libraries/atlas/styles.js').Style} */(style):s);atlas.activeStyleId=identityId(target);}
            try{const zoom=Number(zoomInput.value),compiled=compileAtlas(atlas,/** @type {'dark'|'light'} */(variant));const resolved=compiled.resolve({...(entity?{entity}:{}),selected:!!entity,zoom:Number.isFinite(zoom)&&zoom>0?zoom:1});
                symbolControls?.sync(value,blocked,/** @type {'dark'|'light'} */(variant),compiled.resolveSymbol);
                typographyControls?.sync(compiled.resolveTypography(),blocked);
                guideControls?.sync(resolved.guides,blocked);
                labelControls?.sync(compiled.labels,blocked);
                for(const [key,input]of visibilityInputs)input.checked=resolved.visibility[key];
                for(const {input,path}of inputs)if(path[0]==='variants'){const resolvedValue=path[2]==='palette'?resolved.palette[/** @type {keyof typeof resolved.palette} */(path[3])]:resolved.names[/** @type {'text'|'background'} */(path[3])];input.placeholder=String(resolvedValue);input.title='Inherited value: '+resolvedValue;}
                const header=document.createElement('tr');for(const label of ['Property','Value','Origin']){const th=document.createElement('th');th.textContent=label;header.append(th);}table.append(header);for(const [key,origin]of Object.entries(resolved.origins)){const [group,leaf]=key.split('.');const val=group==='palette'?resolved.palette[/** @type {keyof typeof resolved.palette} */(leaf)]:group==='visibility'?resolved.visibility[/** @type {keyof typeof resolved.visibility} */(leaf)]:group==='guides'?resolved.guides[/** @type {keyof typeof resolved.guides} */(leaf)]:resolved.names[/** @type {keyof typeof resolved.names} */(leaf)];const tr=document.createElement('tr');for(const text of [key,String(val),origin]){const td=document.createElement('td');td.textContent=text;tr.append(td);}table.append(tr);}}catch(error){const tr=document.createElement('tr');tr.textContent=String(error);table.append(tr);}
        }else{const tr=document.createElement('tr');tr.textContent=`${target} · ${value?.renderer??'Missing material'}`;table.append(tr);}
    }
    select.addEventListener('change',()=>choose(select.value),{signal:events.signal});
    variants.addEventListener('change',()=>{variant=/** @type {'dark'|'light'} */(variants.value);theme.set('atlas',/** @type {'dark'|'light'} */(variant));build();render();context.changed();},{signal:events.signal});
    build();unsubscribe=model.subscribe(render);const unlist=documents.subscribe(render),unselect=session.selection.subscribe(render),untheme=theme.subscribe(()=>render());render();
    return {save:()=>({target,variant}),dispose(){disposed=true;unsubscribe();unlist();unselect();untheme();events.abort();}};
 }};
}
/** @param {string} target */function identityId(target){return target.slice(target.indexOf(':')+1);}
