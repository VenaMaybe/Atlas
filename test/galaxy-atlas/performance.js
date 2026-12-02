// @ts-check
/** Stable, bounded quality adaptation. It affects presentation, never the recipe. */
export function createBudget() {
    let tier=0,ema=0,bad=0,good=0;
    return {get tier(){return tier;},get milliseconds(){return ema;},
        /** @param {number} ms */
        observe(ms){if(!Number.isFinite(ms)||ms<=0)return;ema=ema?ema*0.8+ms*0.2:ms;
            if(ema>14){bad++;good=0;if(bad>=2){tier=Math.min(3,tier+1);bad=0;}}
            else if(ema<5){good++;bad=0;if(good>=24){tier=Math.max(0,tier-1);good=0;}}
            else {bad=0;good=0;}
        },
        /** @param {boolean} direct @param {boolean} performance */
        draft(direct,performance){
            // Keep edited shapes readable. Back off samples/detail before shrinking a
            // current-density preview below half its initial pixel budget.
            const pixels=direct?Math.max(48000,96000/2**tier):140000/2**tier;
            return {pixels:pixels*(performance?0.6:1),samples:direct?Math.max(12,24-tier*4):Math.max(24,64-tier*12),octaves:direct?Math.max(0,2-tier):6};
        }
    };
}
/** Nonblocking GPU completion/timing and a bounded recent trace. Canvas submission,
 * fence completion and display presentation are deliberately different measurements.
 * @param {import('three').WebGLRenderer} renderer */
export function createPerformance(renderer) {
    const gl=/** @type {WebGL2RenderingContext} */(renderer.getContext());
    const timer=/** @type {{TIME_ELAPSED_EXT:number,GPU_DISJOINT_EXT:number}|null} */(gl.getExtension('EXT_disjoint_timer_query_webgl2'));
    const budget=createBudget(),events=/** @type {Record<string,any>[]} */([]),lastFrame=new Map();
    /** @type {{query:WebGLQuery|null,fence:WebGLSync|null,start:number,data:Record<string,any>}[]} */const pending=[];
    let frame=0,disposed=false,lastInput=performance.now();
    /** @param {string} type @param {Record<string,any>} [data] */
    function record(type,data={}){events.push({time:performance.now(),type,...data});if(events.length>1024)events.splice(0,events.length-1024);}
    function poll(){frame=0;if(disposed)return;
        for(let i=pending.length-1;i>=0;i--){const job=pending[i];
            if(gl.isContextLost()){if(job.fence)gl.deleteSync(job.fence);if(job.query)gl.deleteQuery(job.query);pending.splice(i,1);continue;}
            if(job.fence&&gl.clientWaitSync(job.fence,0,0)===gl.TIMEOUT_EXPIRED)continue;
            let gpuMs=null;
            if(job.query&&timer&&gl.getQueryParameter(job.query,gl.QUERY_RESULT_AVAILABLE)&&!gl.getParameter(timer.GPU_DISJOINT_EXT))gpuMs=gl.getQueryParameter(job.query,gl.QUERY_RESULT)/1e6;
            const elapsed=performance.now()-job.start;
            record('complete',{...job.data,gpuMs,completionObservedMs:elapsed});
            // Fence observations include one polling interval. Without timer queries,
            // use submission cost and only penalize substantial observed queue delay.
            budget.observe(gpuMs??(elapsed>40?elapsed-16:job.data.cpuMs));
            if(job.fence)gl.deleteSync(job.fence);if(job.query)gl.deleteQuery(job.query);pending.splice(i,1);
        }
        if(pending.length)frame=requestAnimationFrame(poll);
    }
    const observer=typeof PerformanceObserver==='undefined'?null:new PerformanceObserver(list=>{for(const entry of list.getEntries())record('long-task',{duration:entry.duration,start:entry.startTime});});
    try{observer?.observe({type:'longtask',buffered:false});}catch{/* Not supported by every browser. */}
    return {budget,record,get inFlight(){return pending.length;},
        /** @param {string} type */input(type){lastInput=performance.now();record('input',{input:type});},
        /** @param {Record<string,any>} data */
        start(data){
            const now=performance.now(),previous=lastFrame.get(data.view);lastFrame.set(data.view,{time:now,moving:data.moving});
            const query=timer&&pending.length<16?gl.createQuery():null;if(query&&timer)gl.beginQuery(timer.TIME_ELAPSED_EXT,query);
            return {query,start:now,data:{...data,intervalMs:!previous||data.moving&&!previous.moving?null:now-previous.time,inputAgeMs:now-lastInput}};
        },
        /** @param {{query:WebGLQuery|null,start:number,data:Record<string,any>}} job @param {Record<string,any>} data */
        finish(job,data){
            if(job.query&&timer)gl.endQuery(timer.TIME_ELAPSED_EXT);
            const fence=pending.length<16?gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0):null;gl.flush();
            const detail={...job.data,...data,cpuMs:performance.now()-job.start};record('submit',detail);
            if(fence||job.query){pending.push({...job,fence,data:detail});if(!frame)frame=requestAnimationFrame(poll);}
        },
        snapshot:()=>({version:1,gpuTimerSupported:!!timer,clock:'performance.now milliseconds',presentationMeasured:false,budget:{tier:budget.tier,observedCostEmaMs:budget.milliseconds},events:[...events]}),
        dispose(){disposed=true;cancelAnimationFrame(frame);observer?.disconnect();for(const job of pending){if(job.fence)gl.deleteSync(job.fence);if(job.query)gl.deleteQuery(job.query);}pending.length=0;}
    };
}
