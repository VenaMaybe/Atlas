// Bounded CPU/storage comparison, not a universal performance threshold.
import {performance} from 'node:perf_hooks';
import {phenomenaFixture} from './phenomena.js';
import {produceBrick,brickSize} from '../../libraries/galaxy/producer.js';
import {numericRecipeKey} from '../../libraries/galaxy/channelLayout.js';
const bounds={min:[-1,-.5,-1],max:[1,.5,1]},rows=[],cases=[];
for(const mode of ['legacy','normalized','calibrated']){
 const recipe=phenomenaFixture(mode==='calibrated'?'calibrated':'normalized');
 if(mode==='legacy'){recipe.version=2;delete recipe.channels;}
 cases.push({mode,recipe,times:[],brick:null});
}
for(let warm=0;warm<3;warm++)for(const c of cases)produceBrick(c.recipe,bounds);
for(let i=0;i<7;i++)for(const c of cases){const start=performance.now();c.brick=produceBrick(c.recipe,bounds);c.times.push(performance.now()-start);}
for(const {mode,recipe,times,brick} of cases){times.sort((a,b)=>a-b);rows.push({mode,medianMs:+times[3].toFixed(3),minMs:+times[0].toFixed(3),maxMs:+times[6].toFixed(3),pageBytes:brick.data.byteLength,keyBytes:Buffer.byteLength(numericRecipeKey(recipe)),momentBytes:(brick.mass.length+brick.center.length+brick.covariance.length+2)*8});}
console.log(JSON.stringify({node:process.version,samplesPerPage:brickSize**3,rows},null,2));
