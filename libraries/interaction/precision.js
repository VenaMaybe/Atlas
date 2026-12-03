// @ts-check
/** One modifier convention for every editable handle. */
export const fineControlScale=0.1;
/** @param {{shiftKey?:boolean}} event */
export function precisionScale(event){return event.shiftKey?fineControlScale:1;}

/** Integrate pointer changes rather than rescaling displacement from the start.
 * Pressing/releasing Shift mid-drag changes speed without jumping the value.
 * Raw coordinates and accumulated values may live in different units/origins.
 * @param {number[]} raw @param {number[]} [value] */
export function createPrecisionMotion(raw,value=raw) {
    let previous=[...raw],current=[...value];
    if(previous.length!==current.length)throw Error('Precision motion dimensions must match.');
    return {
        /** @param {number[]} next @param {{shiftKey?:boolean}} [event] */
        update(next,event={}){if(next.length!==previous.length||!next.every(Number.isFinite))throw Error('Precision motion needs finite coordinates of the same dimension.');
            const scale=precisionScale(event);current=current.map((v,i)=>v+(next[i]-previous[i])*scale);previous=[...next];return [...current];},
        get value(){return [...current];}
    };
}
