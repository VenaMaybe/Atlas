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
        /** A dimension endpoint with its drag axis visibly connected to its anchor.
         * @param {{id:string,guide:NonNullable<ReturnType<import('./parameterDrag.js').projectParameterAxis>>,label:string,value:number,min?:number,max?:number,attributes?:Record<string,string|number>}} handle */
        parameter(handle){const {id,guide:g,label,value}=handle;
            add('path',{d:`M${g.origin.x},${g.origin.y}L${g.x},${g.y}`,class:'guide'});
            const h=add('rect',{x:g.x-5,y:g.y-5,width:10,height:10,class:'handle parameter-handle','data-handle':id,role:'button',tabindex:0,'aria-label':`${label} ${value.toFixed(2)}`,'data-axis-x':g.direction.x,'data-axis-y':g.direction.y,'data-units-per-pixel':g.unitsPerPixel,'data-axis-degenerate':String(g.degenerate),'aria-disabled':String(g.degenerate),...(g.degenerate?{style:'pointer-events:none'}:{}),'data-min':handle.min??.001,'data-max':handle.max??Infinity,...handle.attributes});
            const text=add('text',{x:g.x+10,y:g.y+4,class:'parameter-label'});text.textContent=`${label} ${value.toFixed(2)}`;if(g.degenerate){const title=add('title',{});title.textContent='Axis points into the camera. Orbit or switch views to edit.';h.append(title);}return h;
        },
        /** A scalar channel rail attached to a projected spatial anchor. Ranges
         * describe the parameter, never another spatial coordinate.
         * @param {{id:string,x:number,y:number,label:string,value:number,offset?:number,min?:number,max?:number,length?:number,active?:boolean,className?:string,attributes?:Record<string,string|number>}} handle */
        channel(handle){
            const {id,x,y,label,value}=handle,min=handle.min??0,max=handle.max??1,length=handle.length??65;
            if(!(max>min)||!(length>0))throw Error('Channel rail requires an increasing range and positive length.');
            const group=add('g',{class:`channel-widget ${handle.className??''}`,'data-channel':id});
            /** @param {string} tag @param {Record<string,string|number>} attributes */
            function draw(tag,attributes){const node=add(tag,attributes);group.append(node);return node;}
            const railX=x+(handle.offset??0),bottom=y-35,top=bottom-length,f=Math.max(0,Math.min(1,(value-min)/(max-min))),railY=bottom-length*f;
            draw('path',{d:`M${x},${y}L${railX},${railY}`,class:'guide'});
            if(handle.active){
                draw('path',{d:`M${railX},${top}V${bottom}M${railX-7},${top}H${railX+7}M${railX-7},${bottom}H${railX+7}`,class:'channel-range','data-range-indicator':''});
                draw('path',{d:`M${railX},${bottom}V${railY}`,class:'channel-range-fill'});
                for(const [text,at]of [[String(max),top],[String(min),bottom]]){const t=draw('text',{x:railX-11,y:Number(at)+4,'text-anchor':'end',class:'range-label'});t.textContent=String(text);}
            }
            draw('circle',{cx:railX,cy:railY,r:5,'data-handle':id,role:'button',tabindex:0,'aria-label':`${label} ${value.toFixed(2)}`,class:`handle channel ${handle.className??''}`,'data-axis-x':0,'data-axis-y':-1,'data-units-per-pixel':(max-min)/length,'data-min':min,'data-max':max,...handle.attributes});
            const text=draw('text',{x:railX+9,y:railY-6});text.textContent=`${label} ${value.toFixed(2)}`;
            return {x:railX,y:railY};
        },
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
