// @ts-check
import {shouldSyncDocumentInput} from './liveDocumentForm.js';
import {labelContents,fontFamilies} from '../libraries/atlas/typography.js';
/** @param {HTMLElement} host @param {AbortSignal} signal @param {(key:string,value:unknown)=>void} change */
export function createTypographyControls(host,signal,change){
 const group=document.createElement('fieldset'),legend=document.createElement('legend');legend.textContent='Name typography and content';group.append(legend);host.append(group);
 /** @type {Map<string,HTMLInputElement|HTMLSelectElement>} */const fields=new Map();
 for(const [key,label]of [['font','Font class'],['sizePixels','Text size (px)'],['haloPixels','Text halo (px)'],['haloColor','Text halo color']]){
  const row=document.createElement('label'),input=key==='font'?document.createElement('select'):document.createElement('input');row.append(label,input);group.append(row);input.setAttribute('aria-label',label);fields.set(key,input);
  if(input instanceof HTMLSelectElement)for(const font of Object.keys(fontFamilies))input.add(new Option(font,font));
  else{input.type=key==='haloColor'?'color':'number';input.min=key==='sizePixels'?'6':'0';input.max=key==='sizePixels'?'96':'8';input.step='1';}
  const update=()=>change(key,input instanceof HTMLInputElement&&input.type==='number'?Number(input.value):input.value);input.addEventListener('input',update,{signal});input.addEventListener('change',update,{signal});
 }
 /** @type {Map<string,HTMLInputElement>} */const contents=new Map();
 const contentNames={name:'Display name',properName:'Proper name',bayer:'Bayer designation',flamsteed:'Flamsteed designation',catalogIds:'Catalog identifiers'};
 for(const content of labelContents){const row=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.setAttribute('aria-label','Label content '+content);row.append(input,contentNames[/** @type {keyof typeof contentNames} */(content)]);group.append(row);contents.set(content,input);input.addEventListener('change',()=>change('content',[...contents].filter(([,input])=>input.checked).map(([key])=>key)),{signal});}
 const reset=document.createElement('button');reset.type='button';reset.textContent='Inherit typography';group.append(reset);reset.addEventListener('click',()=>change('',undefined),{signal});
 return {
  /** @param {import('../libraries/atlas/typography.js').Typography} style @param {boolean} blocked */
  sync(style,blocked){for(const [key,input]of fields){if(shouldSyncDocumentInput(input))input.value=String(style[/** @type {keyof typeof style} */(key)]);input.disabled=blocked;}for(const [key,input]of contents){input.checked=style.content.includes(key);input.disabled=blocked;}reset.disabled=blocked;}
 };
}
