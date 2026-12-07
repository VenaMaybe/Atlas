// @ts-check
import {insertAsset} from './assets.js';
import {compatibilityMaterial} from './materials.js';

/** A starting art direction, expressed entirely through editable P03 assets.
 * Reference images R01–R05 supply paper, compact ink and blue wash; R06 supplies
 * the functional dark palette. No catalog values or designations are invented.
 * @param {import('./styles.js').Variant} variant
 * @returns {import('./styles.js').Values} */
function referenceVariant(variant){
 const light=variant==='light',paper=light?'#faf9f5':'#18232b',ink=light?'#24282b':'#dacb9f';
 return {
  palette:{background:paper,grid:light?'#c3cdd0':'#344c58',axis:light?'#8b9da3':'#58727e',ruler:light?'#a4b5bb':'#48616c',rulerText:light?'#627078':'#a99e86',nameBackground:paper+'00',nameText:light?'#41494e':'#c9bea5',label:light?'#53656a':'#c9bea5'},
  visibility:{grid:true,names:true},
  typography:{font:'sans',sizePixels:10,haloPixels:.75,haloColor:paper,content:['name']},
  symbols:{
   default:{shape:'circle',sizing:'screen',sizePixels:3,color:ink,outlineColor:ink,outlinePixels:0,haloPixels:0,orientation:'billboard',opacity:1,minPixels:1.5,maxPixels:12},
   // Bolometric luminosity gives an illustrative hierarchy, not visual magnitude.
   // Unknown luminosity remains visible as a 3px disc. All policies stay editable.
   star:{sizing:'luminosity',sizePixels:3,referenceLuminosityW:3.828e26,exponent:.12,minPixels:1.5,maxPixels:9,missing:'screen',band:'bolometric',haloColor:paper,haloPixels:.6},
   celestialGroup:{shape:'ring',sizePixels:10,color:light?'#668d9f':'#a5bbc1'},
   planet:{sizePixels:4.5},moon:{sizePixels:3},brownDwarf:{sizePixels:3},smallBody:{shape:'diamond',sizePixels:3},other:{sizePixels:4},density:{shape:'diamond',sizing:'screen',sizePixels:6}
  }
 };
}

/** Add a coordinated, editable style and neutral blue wash without replacing any
 * existing assets, rules or object overrides. The host publishes one undo step.
 * Both palette variants share this wash; the selected material stays independent
 * of the display-mode preference, just like every other authored material.
 * @param {import('./styles.js').Atlas} value @param {string} styleId @param {string} materialId */
export function addReferencePreset(value,styleId,materialId){
 const atlas=structuredClone(value);
 /** @type {import('./styles.js').Style} */
 const style={id:styleId,name:'Leuven-inspired atlas',extends:null,variants:{light:referenceVariant('light'),dark:referenceVariant('dark')}};
 const material={...compatibilityMaterial,id:materialId,name:'Leuven blue bands',color:'#92bbc9',pigment:.4,washOpacity:.42,quantization:1,bandCount:7,contours:0,grain:0};
 const target=insertAsset(atlas,'style',style);
 insertAsset(atlas,'material',material);
 return {atlas,target};
}
