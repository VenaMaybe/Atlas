// @ts-check
/** @typedef {{x:number,y:number,width:number,height:number}} Rect */
/** @typedef {{id:string,x:number,y:number,width:number,height:number,radius:number,policy:import('./labels.js').LabelPolicy,selected:boolean,allowed:boolean}} LabelInput */
/** @typedef {{id:string,anchor:string,box:Rect|null,reason:string,forced:boolean}} Placement */
/** @param {Rect} a @param {Rect} b */
export const overlaps=(a,b)=>a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y;
/** Replaceable collision backend. Cells store IDs, so each rectangle is tested once.
 * @param {number} [cellSize] */
export function createLabelIndex(cellSize=64){
 /** @type {Map<string,number[]>} */const cells=new Map();
 /** @type {Rect[]} */const boxes=[];
 /** @type {Rect[]} */const broad=[];
 /** @param {Rect} b */function keys(b){const x0=Math.floor(b.x/cellSize),x1=Math.floor((b.x+b.width)/cellSize),y0=Math.floor(b.y/cellSize),y1=Math.floor((b.y+b.height)/cellSize);if(![x0,x1,y0,y1].every(Number.isFinite)||Math.max(Math.abs(x0),Math.abs(x1),Math.abs(y0),Math.abs(y1))>1e7||(x1-x0+1)*(y1-y0+1)>4096)return null;const out=[];for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++)out.push(x+','+y);return out;}
 return {
  /** @param {Rect} box */insert(box){const id=boxes.push(box)-1,cover=keys(box);if(!cover){broad.push(box);return;}for(const key of cover){if(!cells.has(key))cells.set(key,[]);cells.get(key)?.push(id);}},
  /** @param {Rect} box */hit(box){const cover=keys(box);if(!cover)return boxes.some(b=>overlaps(b,box));if(broad.some(b=>overlaps(b,box)))return true;const seen=new Set();for(const key of cover)for(const id of cells.get(key)??[]){if(seen.has(id))continue;seen.add(id);if(overlaps(box,boxes[id]))return true;}return false;}};
}
/** @param {LabelInput} l @param {string} anchor @returns {Rect} */
export function labelCandidate(l,anchor){
 const {x,y,width:w,height:h}=l,gap=l.radius+l.policy.gapPixels;
 if(anchor==='pin')return {x:x+l.policy.offsetX,y:y+l.policy.offsetY,width:w,height:h};
 const left=anchor.includes('left')?x-gap-w:anchor.includes('right')?x+gap:x-w/2;
 const top=anchor.includes('top')?y-gap-h:anchor.includes('bottom')?y+gap:y-h/2;
 return {x:left,y:top,width:w,height:h};
}
/** @param {Rect} b @param {number} p @returns {Rect} */
const expand=(b,p)=>({x:b.x-p,y:b.y-p,width:b.width+2*p,height:b.height+2*p});
/** Deterministic importance/retention policy; physical projection belongs to the host.
 * Selected/always labels may overlap obstacles only after all clear candidates fail.
 * Hard gates and viewport clipping always win. Pins reserve their authored position.
 * @param {{width:number,height:number,labels:LabelInput[],obstacles:Rect[]}} frame
 * @param {Map<string,Placement>} [previous]
 * @param {()=>{insert:(box:Rect)=>void,hit:(box:Rect)=>boolean}} [indexFactory] */
export function layoutLabels(frame,previous=new Map(),indexFactory=createLabelIndex){
 const index=indexFactory();for(const b of frame.obstacles){if(![b.x,b.y,b.width,b.height].every(Number.isFinite)||b.x+b.width<0||b.y+b.height<0||b.x>frame.width||b.y>frame.height)continue;const x=Math.max(0,b.x),y=Math.max(0,b.y);index.insert({x,y,width:Math.min(frame.width,b.x+b.width)-x,height:Math.min(frame.height,b.y+b.height)-y});}
 /** @type {Map<string,Placement>} */const placements=new Map();
 const sorted=[...frame.labels].sort((a,b)=>Number(b.policy.pinned)-Number(a.policy.pinned)||Number(b.selected&&b.policy.selectedReveal)-Number(a.selected&&a.policy.selectedReveal)||b.policy.importance-a.policy.importance||a.id.localeCompare(b.id));
 let switches=0,accepted=0,forcedCount=0;
 for(const label of sorted){
  const p=label.policy,forced=p.mode==='always'||label.selected&&p.selectedReveal;
  /** @type {Placement} */let result={id:label.id,anchor:'',box:null,reason:'filtered',forced:false};
  if(label.allowed&&label.width>0&&label.height>0&&[label.x,label.y,label.width,label.height,label.radius].every(Number.isFinite)){
   const prior=previous.get(label.id)?.anchor;
   let order=p.pinned?['pin']:[...(p.preferredAnchor==='auto'?[]:[p.preferredAnchor]),...p.anchors.filter(a=>a!==p.preferredAnchor)];
   if(!p.pinned&&p.preferredAnchor==='auto'&&prior&&order.includes(prior))order=[prior,...order.filter(a=>a!==prior)];
   /** @type {{anchor:string,box:Rect}[]} */const inside=[];
   result.reason='viewport';
   for(const anchor of order){const box=labelCandidate(label,anchor);if(box.x<0||box.y<0||box.x+box.width>frame.width||box.y+box.height>frame.height)continue;
    inside.push({anchor,box});result.reason='collision';
    // A previously visible candidate needs ordinary clearance; a new candidate
    // needs a small extra margin, preventing near-touching anchors from flickering.
    const margin=p.paddingPixels+(prior===anchor?0:p.hysteresisPixels);
    if(index.hit(expand(box,margin)))continue;
    result={id:label.id,anchor,box,reason:'placed',forced:false};break;
   }
   if(!result.box&&(forced||p.pinned)&&inside.length){result={id:label.id,...inside[0],reason:p.pinned?'pinned':'forced',forced:true};forcedCount++;}
   if(result.box){index.insert(expand(result.box,p.paddingPixels));accepted++;if(prior&&prior!==result.anchor)switches++;}
  }
  placements.set(label.id,result);
 }
 return {placements,metrics:{total:frame.labels.length,accepted,forced:forcedCount,switches}};
}
/** A view-local memo retains anchors but performs no solver work for identical input.
 * @param {()=>{insert:(box:Rect)=>void,hit:(box:Rect)=>boolean}} [indexFactory] */
export function createLabelLayout(indexFactory=createLabelIndex){
 let signature='',runs=0;
 /** @type {ReturnType<typeof layoutLabels>|null} */let result=null;
 return {
  /** @param {Parameters<typeof layoutLabels>[0]} frame */solve(frame){const key=JSON.stringify(frame);if(key!==signature||!result){result=layoutLabels(frame,result?.placements,indexFactory);signature=key;runs++;}return result;},get runs(){return runs;}};
}
