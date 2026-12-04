import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultLabels,validateLabels,labelAllowed} from '../libraries/atlas/labels.js';
import {defaultAtlas,compileAtlas,validateAtlas} from '../libraries/atlas/styles.js';
import {layoutLabels,createLabelLayout,createLabelIndex,overlaps} from '../libraries/atlas/labelLayout.js';
const label=(id,x,y,patch={})=>({id,x,y,width:45,height:14,radius:3,selected:false,allowed:true,policy:{...defaultLabels(),...patch}});
const frame=labels=>({width:400,height:250,labels,obstacles:labels.map(l=>({x:l.x-3,y:l.y-3,width:6,height:6}))});
const flat=()=>{const boxes=[];return {insert:b=>boxes.push(b),hit:b=>boxes.some(a=>overlaps(a,b))};};
test('astronomical offscreen coordinates and near-camera projections cannot expand grid work without bounds',()=>{
 const index=createLabelIndex();index.insert({x:1e25,y:1e25,width:10,height:10});index.insert({x:-1e12,y:-1e12,width:2e12,height:2e12});assert.equal(index.hit({x:0,y:0,width:5,height:5}),true);
 const f=frame([label('a',1e25,1e25),label('b',Infinity,0),label('c',100,100)]);assert.ok(layoutLabels(f).placements.get('c').box);
});
test('label validation is bounded and global hard filters cannot be widened by object overrides',()=>{
 for(const patch of [{mode:'maybe'},{anchors:[]},{anchors:['wat']},{importance:Infinity},{offsetX:10001},{contents:['bad']},{types:['star','star']},{debug:1}])assert.throws(()=>validateLabels(patch));
 const a={...defaultAtlas(),activeStyleId:'a',styles:[{id:'a',name:'a',extends:null,variants:{dark:{labels:{types:['star'],contents:['bayer'],importance:5}}}}],entityOverrides:[{entityId:'x',names:{},label:{mode:'always',types:['planet'],contents:['name','bayer']}}]};
 const c=compileAtlas(validateAtlas(a),'dark'),p=c.resolveLabels('x');assert.equal(p.mode,'hidden');assert.deepEqual(p.contents,['bayer']);assert.equal(labelAllowed(p,'planet',true),false);
 a.entityOverrides[0].label={importance:null};assert.equal(compileAtlas(a,'dark').resolveLabels('x').importance,0);
 assert.equal(labelAllowed({...defaultLabels(),mode:'always'},'star',false),false);
});
test('importance and stable ID ties are deterministic; ordinary accepted labels never overlap',()=>{
 const f=frame([label('b',100,100,{importance:1,anchors:['right']}),label('a',100,100,{importance:2,anchors:['right']})]);
 const result=layoutLabels(f);assert.ok(result.placements.get('a').box);assert.equal(result.placements.get('b').reason,'collision');
 assert.deepEqual([...layoutLabels({...f,labels:[...f.labels].reverse()}).placements], [...result.placements]);
});
test('eight candidates recover labels, retention holds anchors, pins clip and forced overlap is explicit',()=>{
 const l=label('a',180,100),f=frame([l]);f.obstacles.push({x:190,y:80,width:80,height:40});
 const first=layoutLabels(f);assert.notEqual(first.placements.get('a').anchor,'right');
 const next=layoutLabels(frame([l]),first.placements);assert.equal(next.placements.get('a').anchor,first.placements.get('a').anchor);
 l.policy.preferredAnchor='bottom';assert.equal(layoutLabels(frame([l]),first.placements).placements.get('a').anchor,'bottom','manual preference takes precedence over retention');
 const pinned=label('p',100,100,{pinned:true,offsetX:1000});assert.equal(layoutLabels(frame([pinned])).placements.get('p').reason,'viewport');
 const forced=label('f',100,100,{mode:'always'}),blocked=frame([forced]);blocked.obstacles=[{x:0,y:0,width:400,height:250}];assert.equal(layoutLabels(blocked).placements.get('f').reason,'forced');
 forced.allowed=false;assert.equal(layoutLabels(blocked).placements.get('f').reason,'filtered');
});
test('independent grid and flat scans agree over moving dense frames and retained states',()=>{
 let grid=new Map(),scan=new Map();
 for(let t=0;t<20;t++){const labels=Array.from({length:100},(_,i)=>label(String(i),(i*67%380)+Math.sin(t/8+i)*4,(i*31%210)+20,{importance:i%4}));const f=frame(labels),a=layoutLabels(f,grid),b=layoutLabels(f,scan,flat);assert.deepEqual([...a.placements],[...b.placements]);grid=a.placements;scan=b.placements;const boxes=[...grid.values()].filter(p=>p.box);for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++)assert.equal(overlaps(boxes[i].box,boxes[j].box),false);}
});
test('per-view retained memo avoids idle solving and never shares placements',()=>{
 const a=createLabelLayout(),b=createLabelLayout(),f=frame([label('a',100,100)]),first=a.solve(f);assert.equal(a.solve(structuredClone(f)),first);assert.equal(a.runs,1);b.solve(frame([label('a',350,100)]));assert.equal(a.runs,1);assert.notDeepEqual([...first.placements],[...b.solve(frame([label('a',350,100)])).placements]);
});
