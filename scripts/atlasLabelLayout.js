// @ts-check
import {createLabelLayout} from '../libraries/atlas/labelLayout.js';
/** Per-camera layout/transition/debug resources. Screen positions never enter project history.
 * @param {(duration?:number)=>void} invalidate */
export function createAtlasLabelLayout(invalidate){
 /** @type {Map<import('./views.js').View,{solver:ReturnType<typeof createLabelLayout>,result:ReturnType<ReturnType<typeof createLabelLayout>['solve']>|null,svg:SVGSVGElement|null,shown:Map<string,{anchor:string,start:number}>,frame:Parameters<ReturnType<typeof createLabelLayout>['solve']>[0]|null}>} */const states=new Map();
 const ns='http://www.w3.org/2000/svg';
 return {
  /** @param {import('./views.js').View} view @param {Parameters<ReturnType<typeof createLabelLayout>['solve']>[0]} frame */
  prepare(view,frame){
   let state=states.get(view);if(!state){state={solver:createLabelLayout(),result:null,svg:null,shown:new Map(),frame:null};states.set(view,state);}
   const result=state.solver.solve(frame),now=performance.now();
   // Match the physically aligned display canvas, including fractional splits.
   if(state.svg&&view.canvas){state.svg.style.left=view.canvas.style.left;state.svg.style.top=view.canvas.style.top;state.svg.style.width=view.canvas.style.width;state.svg.style.height=view.canvas.style.height;}
   if(result!==state.result){
    state.frame=frame;state.result=result;
    const shown=new Map();let duration=0;
    for(const l of frame.labels){const placed=result.placements.get(l.id);if(!placed?.box)continue;const old=state.shown.get(l.id);shown.set(l.id,old?.anchor===placed.anchor?old:{anchor:placed.anchor,start:now});duration=Math.max(duration,l.policy.fadeMs);}
    state.shown=shown;if(duration)invalidate(duration+20);
    const debug=frame.labels.some(l=>l.policy.debug),lines=frame.labels.some(l=>l.policy.leaderLines);
    if(debug||lines){
     if(!state.svg){state.svg=document.createElementNS(ns,'svg');state.svg.classList.add('atlas-label-overlay');state.svg.setAttribute('aria-hidden','true');Object.assign(state.svg.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none',overflow:'hidden'});view.element.append(state.svg);}
     const svg=state.svg;svg.setAttribute('viewBox',`0 0 ${frame.width} ${frame.height}`);svg.replaceChildren();
     if(view.canvas){svg.style.left=view.canvas.style.left;svg.style.top=view.canvas.style.top;svg.style.width=view.canvas.style.width;svg.style.height=view.canvas.style.height;}
     /** @param {string} tag @param {Record<string,string|number>} attrs */const add=(tag,attrs)=>{const el=document.createElementNS(ns,tag);for(const [k,v]of Object.entries(attrs))el.setAttribute(k,String(v));svg.append(el);return el;};
     if(debug)for(const b of frame.obstacles)add('rect',{x:b.x,y:b.y,width:b.width,height:b.height,fill:'none',stroke:'#d86161','stroke-width':.5,opacity:.5});
     for(const l of frame.labels){const p=result.placements.get(l.id),b=p?.box;
      if(b&&l.policy.leaderLines){const x=Math.max(b.x,Math.min(l.x,b.x+b.width)),y=Math.max(b.y,Math.min(l.y,b.y+b.height));add('line',{x1:l.x,y1:l.y,x2:x,y2:y,stroke:'#8c9ca3','stroke-width':1,opacity:.7});}
      if(debug){if(b)add('rect',{x:b.x,y:b.y,width:b.width,height:b.height,fill:'none',stroke:p?.forced?'#f1ab50':'#54ba99','stroke-width':1});else {const t=add('text',{x:l.x+4,y:l.y-4,fill:'#d98678','font-size':9});t.textContent=p?.reason??'missing';}}
     }
    }else{state.svg?.remove();state.svg=null;}
   }
   const current=state,policies=new Map(frame.labels.map(l=>[l.id,l.policy]));
   return {result,
    /** @param {string} id */opacity(id){const p=policies.get(id),start=current.shown.get(id)?.start??now;return !p?.fadeMs?1:Math.min(1,Math.max(.01,(now-start)/p.fadeMs));}};
  },
  /** @param {import('./views.js').View} view */inspect(view){const s=states.get(view);return s?{runs:s.solver.runs,metrics:s.result?.metrics,placements:[...s.result?.placements.values()??[]],frame:s.frame}:null;},
  /** @param {import('./views.js').View} view */removeView(view){states.get(view)?.svg?.remove();states.delete(view);},
  dispose(){for(const s of states.values())s.svg?.remove();states.clear();}
 };
}
