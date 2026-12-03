// @ts-check
/** Restore exactly the enabled states that existed before a gesture.
 * @param {{enabled:boolean}[]} controls */
export function createControlLock(controls=[]) {
    /** @type {Map<{enabled:boolean},boolean>} */const previous=new Map();
    /** @param {{enabled:boolean}} control */function add(control){if(!previous.has(control))previous.set(control,control.enabled);control.enabled=false;}
    /** @param {{enabled:boolean}} control */function remove(control){const value=previous.get(control);if(value!==undefined)control.enabled=value;previous.delete(control);}
    for(const control of controls)add(control);
    return {add,remove,release(){for(const control of [...previous.keys()])remove(control);}};
}

/** @typedef {{move:(event:PointerEvent)=>void,end:(event:PointerEvent)=>void,cancel:()=>void,
 * wheel?:(event:WheelEvent)=>void,controls?:{enabled:boolean}[]}} PointerEdit */
/** Shared capture/cancellation for SVG, canvas, and ordinary DOM controllers.
 * Returning null leaves the event untouched for camera/navigation tools.
 * @param {Element} surface
 * @param {{start:(event:PointerEvent)=>PointerEdit|null,captureElement?:Element,onError?:(error:unknown)=>void}} options */
export function bindPointerDrag(surface,options) {
    const events=new AbortController(),element=options.captureElement??surface;
    /** @type {{id:number,button:number,edit:PointerEdit,lock:ReturnType<typeof createControlLock>}|null} */let active=null;
    /** @param {Event} event */function consume(event){event.preventDefault();event.stopImmediatePropagation();}
    function release(){const old=active;active=null;if(old){old.lock.release();if(element.hasPointerCapture(old.id))element.releasePointerCapture(old.id);}return old;}
    function cancel(){const old=release();old?.edit.cancel();}
    /** @param {()=>void} action */function run(action){try{action();}catch(error){try{cancel();}finally{if(options.onError)options.onError(error);else throw error;}}}
    surface.addEventListener('pointerdown',event=>{
        const pointer=/** @type {PointerEvent} */(event);
        if(active){if(pointer.button===2&&active.button===0){consume(event);run(cancel);}return;}
        run(()=>{const edit=options.start(pointer);if(!edit)return;consume(event);active={id:pointer.pointerId,button:pointer.button,edit,lock:createControlLock(edit.controls)};element.setPointerCapture(pointer.pointerId);});
    },{capture:true,signal:events.signal});
    element.addEventListener('pointermove',event=>{const p=/** @type {PointerEvent} */(event);if(!active||active.id!==p.pointerId)return;consume(event);if(active.button===0&&(p.buttons&2)){run(cancel);return;}run(()=>active?.edit.move(p));},{capture:true,signal:events.signal});
    element.addEventListener('pointerup',event=>{const p=/** @type {PointerEvent} */(event);if(!active||active.id!==p.pointerId||p.button!==active.button)return;consume(event);run(()=>{const old=release();if(old)try{old.edit.end(p);}catch(error){old.edit.cancel();throw error;}});},{capture:true,signal:events.signal});
    for(const type of ['pointercancel','lostpointercapture'])element.addEventListener(type,event=>{if(active?.id===(/** @type {PointerEvent} */(event)).pointerId)run(cancel);},{signal:events.signal});
    element.addEventListener('wheel',event=>{if(!active?.edit.wheel)return;consume(event);run(()=>active?.edit.wheel?.(/** @type {WheelEvent} */(event)));},{capture:true,passive:false,signal:events.signal});
    window.addEventListener('keydown',event=>{if(active&&event.key==='Escape'){consume(event);run(cancel);}},{capture:true,signal:events.signal});
    window.addEventListener('blur',()=>run(cancel),{signal:events.signal});
    return {cancel,get active(){return active!==null;},dispose(){try{cancel();}finally{events.abort();}}};
}
