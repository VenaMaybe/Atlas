// @ts-check
import {fontFamilies} from '../libraries/atlas/typography.js';
let revision=0;
/** @type {Set<()=>void>} */const listeners=new Set();
const changed=()=>{revision++;cache.clear();for(const listener of listeners)listener();};
/** @type {Map<string,ReturnType<typeof measureUncached>>} */const cache=new Map();
/** @type {CanvasRenderingContext2D|null} */let context=null;
export const fontRevision=()=>revision;
/** @param {()=>void} listener */
export function subscribeFonts(listener){
 if(!listeners.size&&typeof document!=='undefined'){document.fonts.addEventListener('loadingdone',changed);document.fonts.ready.then(()=>{if(listeners.size)changed();});}
 listeners.add(listener);return ()=>{listeners.delete(listener);if(!listeners.size&&typeof document!=='undefined')document.fonts.removeEventListener('loadingdone',changed);};
}
/** @param {import('../libraries/atlas/typography.js').Typography} style */
export function fontString(style){return `${style.sizePixels}px ${fontFamilies[style.font]}`;}
/** @param {string} text @param {import('../libraries/atlas/typography.js').Typography} style @param {number} [maxWidth] */
export function measureLabelText(text,style,maxWidth=230){
 const key=JSON.stringify([text,style,maxWidth,revision]);let metrics=cache.get(key);if(!metrics){metrics=measureUncached(text,style,maxWidth);if(cache.size>=512)cache.clear();cache.set(key,metrics);}return metrics;
}
/** @param {string} text @param {import('../libraries/atlas/typography.js').Typography} style @param {number} maxWidth */
function measureUncached(text,style,maxWidth){
 context??=document.createElement('canvas').getContext('2d');if(!context)throw Error('Cannot measure atlas text.');
 context.font=fontString(style);const padding=5+style.haloPixels,limit=Math.max(1,maxWidth-2*padding);
 const chars=Array.from(text);let name=text;
 if(context.measureText(name).width>limit){while(chars.length&&context.measureText(chars.join('')+'…').width>limit)chars.pop();name=chars.join('')+'…';}
 const actual=context.measureText(name),left=Math.max(0,actual.actualBoundingBoxLeft),right=Math.max(actual.width,actual.actualBoundingBoxRight);
 return Object.freeze({text:name,width:Math.ceil(left+right)+2*padding,height:Math.ceil(Math.max(style.sizePixels*1.5,actual.actualBoundingBoxAscent+actual.actualBoundingBoxDescent+2*style.haloPixels+4)),padding,left,font:fontString(style),revision});
}
