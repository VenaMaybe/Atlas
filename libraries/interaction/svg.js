// @ts-check
import {Vector3} from 'three';
import {projectPoint,unitsPerPixel} from './spatial.js';
import {isGroundVisible} from './planes.js';
/** Optional SVG presentation adapter. Controllers themselves require no DOM.
 * Measure once per frame, then project/draw every handle with the same dimensions.
 * @param {HTMLElement} host @param {{className?:string,label?:string}} [options] */
export function createSvgOverlay(host,options={}) {
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
    svg.setAttribute('class',options.className??'interaction-overlay');svg.setAttribute('aria-label',options.label??'Editing handles');host.append(svg);
    /** @param {string} tag @param {Record<string,string|number>} attributes */
    function add(tag,attributes){const element=document.createElementNS(ns,tag);for(const [name,value]of Object.entries(attributes))element.setAttribute(name,String(value));svg.append(element);return element;}
    return {element:svg,add,
        /** @param {number} width @param {number} height */beginFrame(width,height){svg.replaceChildren();svg.setAttribute('viewBox',`0 0 ${width} ${height}`);},
        /** @param {{id:string,x:number,y:number,label:string,selected?:boolean,radius?:number,attributes?:Record<string,string|number>}} handle */
        point(handle){return add('circle',{cx:handle.x,cy:handle.y,r:handle.radius??5,'data-handle':handle.id,role:'button',tabindex:0,'aria-label':handle.label,'aria-pressed':String(handle.selected??false),...handle.attributes});},
        /** Default 3D point presentation: raised body, stem and ground footprint.
         * Rendering remains replaceable; the same data-part values select the shared drag policy.
         * @param {{id:string,position:Vector3,camera:import('./spatial.js').MapCamera,size:{width:number,height:number},groundHeight?:number,label:string,selected?:boolean}} handle */
        spatialPoint(handle){
            const {camera,size,position,id,label}=handle,body=projectPoint(position,camera,size);
            if(!body)return;
            const floor=new Vector3(position.x,handle.groundHeight??0,position.z),footer=projectPoint(floor,camera,size);
            if(footer){add('path',{d:`M${body.x},${body.y}L${footer.x},${footer.y}`,class:'spatial-stem'});
                if(isGroundVisible(camera)){
                    const units=unitsPerPixel(camera,size.height,floor);
                    if(units!==null){let d='';for(let i=0;i<=32;i++){const a=i/32*Math.PI*2,p=projectPoint(floor.clone().add(new Vector3(Math.cos(a)*units*10,0,Math.sin(a)*units*10)),camera,size);if(p)d+=`${i?'L':'M'}${p.x},${p.y}`;}
                        add('path',{d:d+'Z',class:`spatial-footer${handle.selected?' selected':''}`,'data-handle':id,'data-part':'footprint',role:'button',tabindex:0,'aria-label':`${label} ground footprint`});
                    }
                }
            }
            add('circle',{cx:body.x,cy:body.y,r:handle.selected?6:5,class:`handle spatial-body${handle.selected?' selected':''}`,'data-handle':id,'data-part':'body',role:'button',tabindex:0,'aria-label':label,'aria-pressed':String(handle.selected??false)});
        },
        dispose(){svg.remove();}
    };
}
