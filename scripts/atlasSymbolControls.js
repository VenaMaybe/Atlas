// @ts-check
import {shouldSyncDocumentInput} from './liveDocumentForm.js';
import {symbolShapes,symbolCategories,defaultSymbol,sizePolicies} from '../libraries/atlas/symbols.js';
/** Shared form document adapter; symbol drawing and validation stay outside the workspace.
 * @param {HTMLElement} host
 * @param {AbortSignal} signal
 * @param {(path:string[],value:unknown)=>void} change @param {'style'|'entity'} [scope] */
export function createAtlasSymbolControls(host,signal,change,scope='style'){
 const section=document.createElement('fieldset'),legend=document.createElement('legend');legend.textContent='Object symbols';section.append(legend);host.append(section);
 const help=document.createElement('p');help.className='atlas-field-help';help.textContent=scope==='entity'?'Customize this object, or inherit the atlas style. Screen size uses pixels; world size uses root units. These overrides apply in both light and dark modes.':'Choose a category, then Customize. Screen size stays constant while zooming; world diameter uses the project root unit. Neither changes physical radius. These controls apply to the current light/dark style.';section.append(help);
 const category=document.createElement('select');category.setAttribute('aria-label','Symbol category');
 category.hidden=scope==='entity';
 for(const type of symbolCategories)category.add(new Option(type==='default'?'All object types':type==='celestialGroup'?'Celestial groups':type==='brownDwarf'?'Brown dwarfs':type==='smallBody'?'Small bodies':type[0].toUpperCase()+type.slice(1),type));section.append(category);
 const mode=document.createElement('select');mode.setAttribute('aria-label','Symbol customization');for(const [value,label]of [['inherit','Inherit'],['custom','Customize'],['legacy','Legacy marker']])mode.add(new Option(label,value));section.append(mode);
 /** @type {Map<string,HTMLInputElement|HTMLSelectElement>} */const inputs=new Map();
 let variant=/** @type {'dark'|'light'} */('dark');
 let refresh=()=>{};
 category.addEventListener('change',()=>refresh(),{signal});
 const path=()=>scope==='entity'?['symbol']:['variants',variant,'symbols',category.value];
 let fieldHost=/** @type {HTMLElement} */(section);
 mode.addEventListener('change',()=>change(path(),mode.value==='inherit'?undefined:mode.value==='legacy'?null:{}),{signal});
 /** @param {string} key @param {string} title @param {string[]} [options] */
 function field(key,title,options){
  const row=document.createElement('label'),input=options?document.createElement('select'):document.createElement('input');row.append(title,input);fieldHost.append(row);input.setAttribute('aria-label','Symbol '+title);inputs.set(key,input);
  if(input instanceof HTMLSelectElement){for(const option of options??[])input.add(new Option(option,option));}
  else{input.type=key.endsWith('Color')||key==='color'?'color':['band','observerEntityId','sizeExpression'].includes(key)?'text':'number';if(input.type==='number'){input.step='any';input.min=key==='rotation'||key.startsWith('observer')?'-1e20':['sizePixels','worldDiameter','referenceLuminosityW','referenceFluxWm2','exponent','aspect'].includes(key)?'0.000001':'0';input.max=['minPixels','maxPixels','sizePixels'].includes(key)?'4096':['blend','opacity'].includes(key)?'1':'1e100';}}
  input.addEventListener('change',()=>{let value=/** @type {unknown} */(input.value);if(input instanceof HTMLInputElement&&input.type==='number')value=Number(input.value);if(key==='sizeExpression'){try{value=JSON.parse(input.value);}catch{value=input.value;}}change([...path(),key],value);},{signal});
  // Keep the established live-preview input behavior for simple numeric/color controls.
  input.addEventListener('input',()=>{if(key!=='sizeExpression')change([...path(),key],input instanceof HTMLInputElement&&input.type==='number'?Number(input.value):input.value);},{signal});
 }
 field('shape','Shape',[...symbolShapes]);field('sizing','Sizing',[...sizePolicies]);field('sizePixels','Screen diameter (px)');field('worldDiameter','World diameter');field('aspect','Aspect ratio');field('opacity','Opacity');field('color','Ink color');field('outlineColor','Outline color');field('outlinePixels','Outline width (px)');field('haloColor','Halo color');field('haloPixels','Halo width (px)');field('orientation','Orientation',['billboard','xy','xz','yz']);field('rotation','Rotation (degrees)');
 const advanced=document.createElement('details'),summary=document.createElement('summary');summary.textContent='Size policy inputs and limits';advanced.append(summary);section.append(advanced);fieldHost=advanced;
 field('minPixels','Minimum diameter (px)');field('maxPixels','Maximum diameter (px)');field('blend','Schematic blend');field('referenceLuminosityW','Reference luminosity (W)');field('referenceFluxWm2','Reference flux (W/m?)');field('exponent','Transfer exponent');field('missing','Missing data',['screen','hidden']);field('band','Photometric band');field('observer','Observer',['camera','fixed','entity']);field('observerEntityId','Observer object ID');for(const axis of ['X','Y','Z'])field('observer'+axis,'Observer '+axis);field('sizeExpression','Size expression (JSON)');
 const science=document.createElement('p');science.className='atlas-field-help';science.textContent='Physical uses radiusKm; blend interpolates geometrically toward screen size (0 physical, 1 schematic). Luminosity and apparent flux use the declared band: bolometric uses luminosityW; another band requires matching authored photometry on the object. Apparent flux uses the chosen camera, fixed root coordinates or observer object ID, plus authored extinction. Flux is not visual magnitude. Authored sizes accept a numeric JSON expression. Missing or invalid measurements use the declared fallback.';advanced.append(science);
 return {
  /** @param {Record<string,unknown>|null} value @param {boolean} blocked @param {'dark'|'light'} nextVariant @param {(type:string)=>import('../libraries/atlas/symbols.js').SymbolStyle|null} resolve */
  sync(value,blocked,nextVariant,resolve){
   variant=nextVariant;
   refresh=()=>{
    const data=/** @type {{symbol?:unknown,variants?:Record<string,{symbols?:Record<string,unknown>}>}|null} */(value),patch=scope==='entity'?data?.symbol:data?.variants?.[variant]?.symbols?.[category.value];
    mode.value=patch===undefined?'inherit':patch===null?'legacy':'custom';mode.disabled=blocked;
    const style=resolve(category.value)??defaultSymbol(variant);
    for(const [key,input]of inputs){if(shouldSyncDocumentInput(input)){const v=style[/** @type {keyof typeof style} */(key)];input.value=key==='sizeExpression'?JSON.stringify(v):String(v);}input.disabled=blocked||mode.value!=='custom';if(key==='worldDiameter')input.disabled||=style.sizing!=='world';}
   };refresh();
  }
 };
}
