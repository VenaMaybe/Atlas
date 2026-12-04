// @ts-check
/** @typedef {import('./styles.js').Context} Context */
/** @typedef {'number'|'nullableNumber'|'boolean'|'color'|'string'|'null'} ValueType */
/** @typedef {{type:ValueType,read:(context:Context)=>string|number|boolean|null}} Evaluator */
/** @param {unknown} value */
function color(value){return typeof value==='string'&&/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(value);}
/** Bounded typed expression compiler; executable source is never accepted.
 * @param {unknown} value @returns {Evaluator} */
export function compileExpression(value) {
    let nodes=0;
    /** @param {unknown} expr @param {number} depth @returns {Evaluator} */
    function visit(expr,depth) {
        if(++nodes>128||depth>16)throw Error('Atlas expression exceeds its budget.');
        if(!Array.isArray(expr)) {
            if(expr!==null&&!['string','number','boolean'].includes(typeof expr)||typeof expr==='number'&&!Number.isFinite(expr))throw Error('Invalid atlas literal.');
            const literal=/** @type {string|number|boolean|null} */(expr);
            return {type:expr===null?'null':color(expr)?'color':/** @type {ValueType} */(typeof expr),read:()=>literal};
        }
        const [op,...args]=expr;
        if(typeof op!=='string')throw Error('Atlas expression needs an operator.');
        if(op==='get') {
            if(args.length!==1)throw Error('get expects one field.');
            const field=/** @type {unknown} */(args[0]);
            if(field==='selected')return {type:'boolean',read:c=>c.selected??false};
            if(field==='zoom')return {type:'number',read:c=>c.zoom??1};
            if(field==='type'||field==='kind')return {type:'string',read:c=>c.entity?.[field]??''};
            if(field==='radiusKm'||field==='luminosityW'||field==='temperatureK')return {type:'nullableNumber',read:c=>c.entity?.properties?.[field]??null};
            throw Error('Unknown atlas expression field.');
        }
        const children=args.map(a=>visit(a,depth+1));
        if(['+','-','*','/'].includes(op)){
            if(children.length!==2||children.some(c=>c.type!=='number'))throw Error('Arithmetic requires two numeric operands.');
            return {type:'number',read:c=>{const a=Number(children[0].read(c)),b=Number(children[1].read(c));return op==='+'?a+b:op==='-'?a-b:op==='*'?a*b:a/b;}};
        }
        const exact=(/** @type {number} */ count)=>{if(children.length!==count)throw Error('Wrong atlas expression arity.');};
        if(op==='coalesce') { exact(2);if(!['nullableNumber','null'].includes(children[0].type)||children[1].type!=='number')throw Error('coalesce expects a nullable measurement and numeric fallback.');return {type:'number',read:c=>children[0].read(c)??children[1].read(c)}; }
        if(op==='case') { exact(3);if(children[0].type!=='boolean'||children[1].type!==children[2].type)throw Error('case expects a boolean and equally typed branches.');return {type:children[1].type,read:c=>children[children[0].read(c)?1:2].read(c)}; }
        if(op==='all'||op==='any'||op==='!') {
            if(op==='!')exact(1);else if(!children.length)throw Error('Empty boolean expression.');
            if(children.some(c=>c.type!=='boolean'))throw Error('Expected boolean operands.');
            return {type:'boolean',read:c=>op==='!'?!children[0].read(c):op==='all'?children.every(x=>x.read(c)):children.some(x=>x.read(c))};
        }
        if(['==','!=','>','>=','<','<='].includes(op)) {
            exact(2);const [a,b]=children;
            if(a.type!==b.type||!['number','string','color','boolean'].includes(a.type)||(!['==','!='].includes(op)&&a.type!=='number'))throw Error('Invalid comparison types; coalesce unknown measurements first.');
            return {type:'boolean',read:c=>{const a0=a.read(c),b0=b.read(c);if(op==='==')return a0===b0;if(op==='!=')return a0!==b0;const x=/** @type {number} */(a0),y=/** @type {number} */(b0);return op==='>'?x>y:op==='>='?x>=y:op==='<'?x<y:x<=y;}};
        }
        throw Error('Unknown atlas expression operator.');
    }
    return visit(value,0);
}
