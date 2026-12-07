// @ts-check
import * as THREE from 'three';
import {symbolKey,sizeKey} from '../libraries/atlas/legend.js';
import {defaultSymbol} from '../libraries/atlas/symbols.js';
import {greekLetters} from '../libraries/atlas/typography.js';
import {createAtlasSymbolVisual} from './atlasSymbolVisual.js';
import {createCelestialMarker,getCelestialMarkerStyle,celestialMarkerRadius} from './visualAssets.js';
import {createCoordinateResolver} from './celestialScene.js';
/** @param {ReturnType<import('./mapScene.js').createMapScene>} session
 * @returns {import('../libraries/blender-workspace/workspace.js').EditorDefinition} */
export function createAtlasKeyEditor(session){return {label:'Atlas key',icon:'',symbol:'list_alt',create(host){
 host.classList.add('atlas-options','atlas-key');host.dataset.editorUi='';
 const scene=new THREE.Scene(),camera=new THREE.OrthographicCamera(-32,32,32,-32,.1,100),target=new THREE.WebGLRenderTarget(64,64),symbol=createAtlasSymbolVisual();camera.position.z=50;scene.add(symbol.mesh);
 target.texture.colorSpace=THREE.SRGBColorSpace;
 target.samples=Math.min(4,session.rendering.renderer.capabilities.maxSamples);
 let frame=0,disposed=false;
 /** @param {string} text @param {HTMLElement} [parent] */function title(text,parent=host){const h=document.createElement('h3');h.textContent=text;parent.append(h);}
 /** Draw through the map renderer into a disposable target, preserving its state.
  * @param {HTMLCanvasElement} canvas @param {import('../libraries/atlas/symbols.js').SymbolStyle|null} style @param {string} type @param {import('../libraries/atlas/symbols.js').SizeInputs} [inputs] @param {number} [legacyDiameter] */
 function sample(canvas,style,type,inputs={},legacyDiameter=24){
  const renderer=session.rendering.renderer,oldTarget=renderer.getRenderTarget(),viewport=renderer.getViewport(new THREE.Vector4()),scissor=renderer.getScissor(new THREE.Vector4()),test=renderer.getScissorTest(),clear=renderer.getClearColor(new THREE.Color()),alpha=renderer.getClearAlpha();
  const ratio=Math.min(2,window.devicePixelRatio||1),size=64*ratio;canvas.width=size;canvas.height=size;target.setSize(size,size);
  /** @type {THREE.Mesh|null} */let legacy=null;
  try{
   camera.zoom=1;camera.updateProjectionMatrix();
   scene.background=new THREE.Color(session.atlasPresentation.resolve().palette.background);
   if(style){symbol.prepare(/** @type {import('./views.js').View} */({camera,renderer,canvas}),style,inputs);}
   else{symbol.mesh.visible=false;legacy=createCelestialMarker(type==='default'?'star':type);const preset=getCelestialMarkerStyle(type);legacy.scale.setScalar(legacyDiameter/(preset.shape==='sphere'?2*celestialMarkerRadius:1));scene.add(legacy);}
   if(style){camera.zoom=Math.min(1,60/Math.max(1,symbol.mesh.scale.x));camera.updateProjectionMatrix();}
   renderer.setRenderTarget(target);renderer.setViewport(0,0,size,size);renderer.setScissorTest(false);renderer.clear();renderer.render(scene,camera);
   const pixels=new Uint8Array(size*size*4);renderer.readRenderTargetPixels(target,0,0,size,size,pixels);const context=canvas.getContext('2d');if(context){const output=context.createImageData(size,size);for(let row=0;row<size;row++)output.data.set(pixels.subarray((size-row-1)*size*4,(size-row)*size*4),row*size*4);context.putImageData(output,0,0);}
  }finally{legacy?.removeFromParent();renderer.setRenderTarget(oldTarget);renderer.setViewport(viewport);renderer.setScissor(scissor);renderer.setScissorTest(test);renderer.setClearColor(clear,alpha);}
 }
 function render(){
  if(disposed||!host.isConnected)return;host.replaceChildren();const palette=session.atlasPresentation.resolve().palette;host.style.background=palette.background;host.style.color=palette.nameText;
  title('Object symbol key');const note=document.createElement('p');note.textContent='Type previews fit the available space. The selected object’s appearance and a star size scale appear below.';host.append(note);
  /** @type {{canvas:HTMLCanvasElement,style:import('../libraries/atlas/symbols.js').SymbolStyle|null,type:string,inputs?:import('../libraries/atlas/symbols.js').SizeInputs,legacyDiameter?:number}[]} */const samples=[];
  for(const item of symbolKey(type=>session.atlasPresentation.resolveSymbol(type))){const row=document.createElement('div'),canvas=document.createElement('canvas'),label=document.createElement('span');canvas.style.cssText='width:64px;height:64px;vertical-align:middle';canvas.setAttribute('aria-label',item.type+' symbol sample');label.textContent=item.type.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./,c=>c.toUpperCase());row.append(canvas,label);host.append(row);samples.push({canvas,style:item.style?{...item.style,sizing:'screen',sizePixels:24,minPixels:0,maxPixels:64,orientation:'billboard',rotation:item.style.rotation}:null,type:item.type});}
  const selected=session.store.getEntity(session.selection.getIds()[0]??'');
  if(selected){title('Selected object: '+selected.name);const type=selected.kind==='celestialGroup'?'celestialGroup':selected.type;if(type!=='label'){const resolved=session.atlasPresentation.resolveSymbol(type,selected.id),canvas=document.createElement('canvas');canvas.style.cssText='width:64px;height:64px';canvas.setAttribute('aria-label','Selected object symbol sample');host.append(canvas);samples.push({canvas,style:resolved?{...resolved,sizing:'screen',sizePixels:24,minPixels:0,maxPixels:64,orientation:'billboard'}:null,type});}}
  const configuredStar=session.atlasPresentation.resolveSymbol('star'),style=configuredStar??defaultSymbol(session.atlasPresentation.getVariant());title('Size key: '+(configuredStar?style.sizing:'legacy screen samples'));
  const rootUnit=createCoordinateResolver(session.store.getSnapshot()).rootUnit;
  const assumptions=document.createElement('p');assumptions.textContent=`Reference scale: 1 ${rootUnit} per CSS pixel; ${style.band} band, zero extinction. Labels show the unscaled diameter; previews fit their swatch.`;host.append(assumptions);
  for(const item of sizeKey(style)){const row=document.createElement('div'),canvas=document.createElement('canvas'),label=document.createElement('span');canvas.style.cssText='width:64px;height:64px;vertical-align:middle';label.textContent=`${item.label} → ${item.size.pixels.toFixed(1)} px`;row.append(canvas,label);host.append(row);samples.push({canvas,style:configuredStar?{...item.style,orientation:'billboard'}:null,type:'star',inputs:item.inputs,legacyDiameter:item.size.pixels});}
  title('Bayer notation reference');const explanation=document.createElement('p');explanation.textContent='Greek letter names used in Bayer designations. Assign designations and describe fictional conventions in Properties under Appearance overrides.';host.append(explanation);
  const greek=document.createElement('table');greek.setAttribute('aria-label','Greek letter reference');for(const [glyph,name]of greekLetters){const tr=document.createElement('tr'),symbol=document.createElement('td'),word=document.createElement('td');symbol.textContent=glyph;word.textContent=name;tr.append(symbol,word);greek.append(tr);}host.append(greek);
  title('Designation index');const index=document.createElement('ul');index.setAttribute('aria-label','Authored designation index');for(const entity of session.store.getEntities()){const metadata=session.atlasPresentation.metadata(entity.id);if(!metadata?.bayer&&!metadata?.flamsteed&&!metadata?.catalogIds?.length)continue;const item=document.createElement('li');item.textContent=[entity.name,metadata.bayer,metadata.flamsteed,...metadata.catalogIds??[]].filter(Boolean).join(' · ');index.append(item);}if(!index.children.length){const empty=document.createElement('li');empty.textContent='No authored designations.';index.append(empty);}host.append(index);
  for(const item of samples)sample(item.canvas,item.style,item.type,item.inputs,item.legacyDiameter);
 }
 function request(){cancelAnimationFrame(frame);frame=requestAnimationFrame(render);}
 const unstyle=session.atlasPresentation.subscribe(request),unstore=session.store.subscribe(request),unselect=session.selection.subscribe(request),resize=new ResizeObserver(request);resize.observe(host);request();
 return {dispose(){disposed=true;cancelAnimationFrame(frame);resize.disconnect();unstyle();unstore();unselect();symbol.dispose();target.dispose();}};
}};}
