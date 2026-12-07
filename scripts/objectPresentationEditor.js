// @ts-check
import {createAtlasSymbolControls} from './atlasSymbolControls.js';
import {createTypographyControls} from './atlasTypographyControls.js';
import {getViewCanvas} from './viewSurface.js';
import {createLiveDocumentForm,shouldSyncDocumentInput} from './liveDocumentForm.js';
import {createLabelControls} from './atlasLabelControls.js';
/** @param {import('./atlasDocuments.js').AtlasDocuments} documents @param {ReturnType<import('./mapScene.js').createMapScene>} session
 * @param {{embedded?:boolean}} [options]
 * @returns {import('../libraries/blender-workspace/workspace.js').EditorDefinition} */
export function createObjectPresentationEditor(documents,session,options={}){return {label:'Object presentation',icon:'',symbol:'category',create(host,saved,context){
 host.classList.add('atlas-options');host.dataset.editorUi='';const events=new AbortController();
 const title=document.createElement('h3'),status=document.createElement('p'),content=document.createElement('div'),actions=document.createElement('div');title.textContent='Object presentation';actions.className='atlas-asset-actions';host.append(title,status,actions,content);
 content.className='atlas-option-fields';
 const objectControls=document.createElement('div');objectControls.className='atlas-option-fields';
 const objectRow=document.createElement('label'),objectSelect=document.createElement('select');objectSelect.setAttribute('aria-label','Presentation object');objectRow.append('Object ',objectSelect);objectControls.append(objectRow);host.insertBefore(objectControls,status);
 objectSelect.addEventListener('change',()=>session.selection.setIds(objectSelect.value?[objectSelect.value]:[]),{signal:events.signal});
 if(options.embedded){title.hidden=true;objectControls.hidden=true;}
 const help=document.createElement('p');help.textContent='Choose an object or follow selection in a map. Settings and YAML are live views of the same document. Changes are saved immediately; use Undo to revert. Designations are authored explicitly; original catalog provenance stays unchanged.';content.append(help);
 /** @type {import('./atlasDocuments.js').AtlasDocument|null} */let model=null;
 let id='',error='',unsubscribe=()=>{};
 const live=createLiveDocumentForm(()=>model,host);
 /** @param {string[]} path @param {unknown} value */function change(path,value){error='';try{live.change(path,value);}catch(e){error=String(e);}render();}
 /** @param {string} label @param {()=>void} run */function button(label,run){const b=document.createElement('button');b.type='button';b.textContent=label;actions.append(b);b.addEventListener('click',()=>{error='';try{run();}catch(e){error=String(e);}render();},{signal:events.signal});return b;}
 const reload=button('Reload saved',()=>model?.reload());
 const yaml=button('Edit YAML',()=>{if(model)context.openEditor({editor:'yaml',placement:'floating',key:'yaml/'+model.target,state:{target:model.target,followSelection:false},position:'center',size:{width:620,height:620}});});
 const symbols=createAtlasSymbolControls(content,events.signal,change,'entity');
 const typography=createTypographyControls(content,events.signal,(key,value)=>change(['typography',...(key?[key]:[])],value));
 const labels=createLabelControls(content,events.signal,(key,value)=>change(['label',...(key?[key]:[])],value),true);
 const metadata=document.createElement('fieldset'),legend=document.createElement('legend');legend.textContent='Designations and photometry';metadata.append(legend);content.append(metadata);
 /** @type {Map<string,HTMLInputElement>} */const fields=new Map();
 for(const [key,label]of [['properName','Proper name'],['bayer','Bayer designation'],['flamsteed','Flamsteed designation'],['catalogIds','Catalog identifiers (comma separated)'],['notation','Authored notation / region convention'],['provenance','Designation source / notes'],['band','Measured photometric band'],['bandLuminosityW','Band luminosity (W)'],['extinctionMag','Extinction (magnitudes)']]){
  const row=document.createElement('label'),input=document.createElement('input');input.type=['bandLuminosityW','extinctionMag'].includes(key)?'number':'text';if(input.type==='number'){input.min='0';input.step='any';}input.setAttribute('aria-label',label);row.append(label,input);metadata.append(row);fields.set(key,input);
  const update=()=>change(['metadata',key],input.value===''?undefined:key==='catalogIds'?input.value.split(',').map(s=>s.trim()).filter(Boolean):input.type==='number'?Number(input.value):input.value);input.addEventListener('input',update,{signal:events.signal});input.addEventListener('change',update,{signal:events.signal});
 }
 const details=document.createElement('details'),summary=document.createElement('summary'),metrics=document.createElement('pre');summary.textContent='Selection and picking metrics';details.append(summary,metrics);host.append(details);
 function metricText(){if(!details.open)return;metrics.textContent=JSON.stringify(session.views.filter(view=>getViewCanvas(view).clientHeight>0).map(view=>({view:view.plane,...session.celestialScene.getPresentationMetrics(view).find(m=>m.entityId===id)})),null,2);}
 function render(){
  const entity=session.store.getEntity(id),liveState=live.getState(),state=liveState.state,blocked=!entity||liveState.blocked;
  objectSelect.replaceChildren(new Option('Choose an object…',''));for(const object of session.store.getEntities())objectSelect.add(new Option(object.name,object.id));objectSelect.value=entity?id:'';
  title.textContent=entity?'Object presentation: '+entity.name:'Object presentation';
  status.textContent=error||(!entity?'Choose an object above or select one in a map.':liveState.status);
  const value=state?.value??null;let previewValue=value;
  // Every view reads the same authored document; invalid YAML retains the last valid form.
  if(state)try{previewValue=/** @type {Record<string,unknown>} */(parseSource(state.text));}catch{previewValue=value;}
  symbols.sync(previewValue,blocked,session.atlasPresentation.getVariant(),()=>entity?session.atlasPresentation.resolveSymbol(entity.kind==='celestialGroup'?'celestialGroup':entity.type,id):null);
  typography.sync(session.atlasPresentation.resolveTypography(id),blocked);
  labels.sync(session.atlasPresentation.resolveLabels(id),blocked);
  const data=/** @type {{metadata?:Record<string,unknown>}|null} */(previewValue);
  for(const [key,input]of fields){if(shouldSyncDocumentInput(input)){const v=data?.metadata?.[key];input.value=Array.isArray(v)?v.join(', '):v===undefined?'':String(v);}input.disabled=blocked;}
  reload.hidden=!state?.dirty;yaml.disabled=!model;metricText();
 }
 function choose(){const next=session.selection.getIds()[0]??'';if(next===id&&model){render();return;}unsubscribe();id=next;model=session.store.getEntity(id)?documents.get('entity:'+id):null;unsubscribe=model?.subscribe(render)??(()=>{});render();}
 const unselect=session.selection.subscribe(choose),unlist=documents.subscribe(render),unstore=session.store.subscribe(render),unappearance=session.atlasPresentation.subscribe(render);choose();const timer=setInterval(metricText,500);
 return {dispose(){clearInterval(timer);unsubscribe();unselect();unlist();unstore();unappearance();events.abort();}};
}};}
import {parseSource} from '../libraries/atlas/documents.js';
