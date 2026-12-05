// @ts-check
import {createDropdown} from '../../libraries/blender-workspace/dropdown.js';
import {templateComponents,spiralCurves} from './construction.js';
import {createScalarController} from '../../libraries/interaction/index.js';
/** @param {HTMLElement} host @param {ReturnType<import('./study.js').createStudy>} study
 * @param {ReturnType<import('./construction.js').createConstruction>} editor */
export function mountConstructionPanel(host,study,editor){
    const events=new AbortController(),dropdowns=/** @type {ReturnType<typeof createDropdown>[]} */([]),refreshers=/** @type {(()=>void)[]} */([]);
    /** @param {()=>void} action */const run=action=>{try{action();}catch(error){study.report(error instanceof Error?error.message:String(error));}};
    /** @param {HTMLElement} parent @param {string} text @param {()=>void} action */
    function button(parent,text,action){const b=document.createElement('button');b.textContent=text;b.onclick=()=>run(action);parent.append(b);return b;}
    /** @param {HTMLElement} parent @param {string} title @param {string[][]} choices @param {()=>string} read @param {(s:string)=>void} write */
    function select(parent,title,choices,read,write){const label=document.createElement('label'),s=document.createElement('select');label.textContent=title;s.setAttribute('aria-label',title);for(const [value,text]of choices)s.add(new Option(text,value));s.value=read();label.append(s);parent.append(label);const d=createDropdown(s);dropdowns.push(d);s.onchange=()=>run(()=>write(s.value));refreshers.push(()=>{s.value=read();d.refresh();});return s;}
    /** @param {HTMLElement} parent @param {string} title @param {()=>number} read @param {(n:number)=>void} write @param {number} [min] @param {number} [max] @param {number} [step] */
    function number(parent,title,read,write,min=-Infinity,max=Infinity,step=100){const row=document.createElement('label'),input=document.createElement('input');row.textContent=title;input.type='number';if(Number.isFinite(min))input.min=String(min);if(Number.isFinite(max))input.max=String(max);input.step=String(step);input.setAttribute('aria-label',title);row.append(input);parent.append(row);const controller=createScalarController({read,preview:()=>{},commit:write,min,max});input.addEventListener('change',()=>run(()=>{const n=Number(input.value);if(!Number.isFinite(n)||n<min||n>max)throw Error(`${title} must be between ${min} and ${max}.`);controller.begin();try{controller.update(n);controller.commit();}finally{controller.cancel();}}));const refresh=()=>{if(document.activeElement!==input)input.value=String(Number(read().toFixed(4)));};refreshers.push(refresh);refresh();}
    const heading=document.createElement('h2');heading.textContent='Galaxy construction';host.append(heading);
    select(host,'Interaction',[['navigate','Navigate'],['select','Select components'],['edit','Edit curves'],['add','Add pigment'],['carve','Carve void']],()=>editor.mode==='draw'?'edit':editor.mode,value=>{editor.mode=value;});
    let kind='curve';select(host,'New component',[['curve','Density curve'],['gaussian','Gaussian / bulge'],['disk','Stellar disk'],['bar','Elongated Gaussian / bar'],['spiral','Parametric spiral'],['ring','Ring'],['subtract','Subtractive concentration']],()=>kind,value=>{kind=value;});
    const actions=document.createElement('div');actions.className='construction-actions';host.append(actions);
    button(actions,'Add',()=>editor.add(/** @type {Parameters<typeof editor.add>[0]} */(kind)));
    button(actions,'Draw curve',()=>editor.draw());button(actions,'Finish',()=>editor.finishDraw());button(actions,'Cancel',()=>editor.cancel());
    const undo=button(actions,'Undo',()=>study.undo()),redo=button(actions,'Redo',()=>study.redo());
    select(host,'Construction plane',[['top','Top · X/Z'],['front','Front · X/Y'],['right','Right · Z/Y']],()=>editor.plane,value=>{editor.plane=value;});
    number(host,'Plane depth (ly)',()=>editor.depth,value=>{editor.depth=value;});
    const hint=document.createElement('p');hint.className='construction-hint';hint.textContent='Draw: click in the matching orthographic view. Enter finishes; Escape cancels. Drag points in Top / Front / Right. Shift-drag moves the component. Middle mouse pans.';host.append(hint);
    const overlayRow=document.createElement('label'),overlay=document.createElement('input');overlay.type='checkbox';overlay.checked=editor.overlays;overlayRow.append(overlay,' Editing overlays');host.append(overlayRow);overlay.addEventListener('change',()=>{editor.overlays=overlay.checked;},{signal:events.signal});
    let template='spiral';select(host,'Construction template',[['empty','Empty (clear components)'],['spiral','Simple spiral'],['barred','Barred spiral'],['elliptical','Elliptical'],['ring','Ring galaxy']],()=>template,value=>{template=value;templateButton.textContent=value==='empty'?'Clear components':'Append template';});
    const templateButton=button(host,'Append template',()=>{if(editor.mode==='draw')editor.finishDraw();study.installTemplate(templateComponents(template,study.structure),template==='empty');});
    const list=document.createElement('div');list.className='construction-list';list.setAttribute('aria-label','Galaxy components');host.append(list);
    const inspector=document.createElement('section');inspector.className='component-inspector';host.append(inspector);
    let listKey='',inspectorKey='',inspectorRefresh=/** @type {(()=>void)[]} */([]),inspectorDropdowns=/** @type {ReturnType<typeof createDropdown>[]} */([]);
    function rebuild(){
        const key=study.field.components.map(c=>[c.id,c.name,c.enabled,c.density,editor.selected===c.id].join(':')).join('|');
        if(key!==listKey){listKey=key;list.replaceChildren();for(const c of study.field.components){const row=document.createElement('div');row.className='component-row';row.classList.toggle('selected',editor.selected===c.id);const visible=document.createElement('input');visible.type='checkbox';visible.checked=c.enabled;visible.setAttribute('aria-label',c.name+' enabled');visible.addEventListener('change',()=>run(()=>study.component(c.id,{enabled:visible.checked})));const choose=button(row,`${c.kind==='curve'?'∿':'◇'} ${c.name}`,()=>editor.select(c.id));choose.title=c.kind;const strength=document.createElement('input');strength.type='number';strength.min='-4';strength.max='4';strength.step='0.05';strength.value=String(c.density);strength.setAttribute('aria-label',c.name+' density');strength.addEventListener('change',()=>run(()=>study.component(c.id,{density:Number(strength.value)})));row.prepend(visible);row.append(strength);list.append(row);}}
        const c=editor.component,nextKey=c?c.id+':'+c.kind+':'+editor.point+':'+(c.curve?.points.length??0):'';
        if(nextKey!==inspectorKey){
            inspectorKey=nextKey;inspector.replaceChildren();inspectorRefresh.length=0;for(const d of inspectorDropdowns)d.dispose();inspectorDropdowns=[];
            if(c){
                const start=refreshers.length,dropStart=dropdowns.length,h=document.createElement('h2');h.textContent='Selected component';inspector.append(h);
                const row=document.createElement('label'),name=document.createElement('input');row.textContent='Name';name.type='text';name.setAttribute('aria-label','Component name');name.value=c.name;row.append(name);inspector.append(row);name.onchange=()=>run(()=>study.component(c.id,{name:name.value}));refreshers.push(()=>{if(document.activeElement!==name)name.value=editor.component?.name??'';});
                button(inspector,'Duplicate',()=>editor.select(study.duplicateComponent(c.id)));button(inspector,'Delete component',()=>study.deleteComponent(c.id));
                const modulation=document.createElement('input'),modulationRow=document.createElement('label');modulation.type='checkbox';modulation.checked=c.textured;modulationRow.append(modulation,' Procedural modulation');inspector.append(modulationRow);modulation.onchange=()=>run(()=>study.component(c.id,{textured:modulation.checked}));refreshers.push(()=>{modulation.checked=editor.component?.textured??false;});
                const transformGroup=document.createElement('details'),transformTitle=document.createElement('summary');transformTitle.textContent='Component transform';transformGroup.append(transformTitle);inspector.append(transformGroup);
                /** @param {string} label @param {'center'|'rotation'|'scale'} property @param {number} factor @param {number} min @param {number} max @param {number} step */
                function vector(label,property,factor,min,max,step){for(let a=0;a<3;a++)number(transformGroup,`${label} ${'XYZ'[a]}`,()=>(editor.component?.[property][a]??0)*factor,value=>{const next=/** @type {[number,number,number]} */([.../** @type {import('./field.js').Component} */(editor.component)[property]]);next[a]=value/factor;study.component(/** @type {import('./field.js').Component} */(editor.component).id,{[property]:next});},min,max,step);}
                vector('Position (ly)','center',50000,-Infinity,Infinity,100);vector('Rotation (deg)','rotation',180/Math.PI,-Infinity,Infinity,1);vector('Scale','scale',1,1e-12,Infinity,0.05);
                if(c.kind==='curve'&&c.curve){
                    button(inspector,'Continue drawing',()=>editor.extend());
                    const closed=document.createElement('input'),r=document.createElement('label');closed.type='checkbox';closed.checked=c.curve.closed;r.append(closed,' Closed curve');inspector.append(r);closed.addEventListener('change',()=>run(()=>{const curve=editor.component?.curve;if(curve)study.component(c.id,{curve:{...curve,closed:closed.checked}});}));refreshers.push(()=>{closed.checked=editor.component?.curve?.closed??false;});
                    select(inspector,'Control point',[['-1','Select point'],...c.curve.points.map((p,i)=>[String(i),`${i+1} / ${c.curve?.points.length}`])],()=>String(editor.point),value=>editor.select(c.id,Number(value)));
                    if(editor.point>=0){
                        for(let a=0;a<3;a++)number(inspector,`Point ${'XYZ'[a]} (ly)`,()=>(editor.component?.curve?.points[editor.point]?.position[a]??0)*50000,value=>{const p=editor.component?.curve?.points[editor.point];if(!p)return;const position=/** @type {[number,number,number]} */([...p.position]);position[a]=value/50000;editor.pointProperty({position});});
                        for(const [key,label,factor,min,max,step]of /** @type {['width'|'thickness'|'strength',string,number,number,number,number][]} */([['width','Point width σ (ly)',50000,5e-8,Infinity,100],['thickness','Point thickness σ (ly)',50000,5e-8,Infinity,100],['strength','Point strength',1,0,4,0.05]]))number(inspector,label,()=>(editor.component?.curve?.points[editor.point]?.[key]??0)*factor,value=>editor.pointProperty({[key]:value/factor}),min,max,step);
                        button(inspector,'Insert after point',()=>editor.insert());button(inspector,'Delete point',()=>editor.deletePoint());button(inspector,'Branch from point',()=>editor.branch());
                    }
                }else{
                    const names=c.kind==='gaussian'?['Sigma X (ly)','Sigma Y (ly)','Sigma Z (ly)']:c.kind==='disk'?['Radial scale (ly)','Thickness σ (ly)']:c.kind==='ring'?['Radius (ly)','Width σ (ly)','Thickness σ (ly)']:['Arms','Winding','Arm width σ (ly)','Thickness σ (ly)'];
                    names.forEach((label,a)=>{const factor=c.kind==='spiral'&&a<2?1:50000;number(inspector,label,()=>(editor.component?.parameters[a]??0)*factor,value=>{const parameters=/** @type {[number,number,number,number]} */([.../** @type {import('./field.js').Component} */(editor.component).parameters]);parameters[a]=value/factor;study.component(c.id,{parameters});},c.kind==='spiral'&&a===0?1:1e-12*factor,Infinity,c.kind==='spiral'&&a===0?1:factor===1?0.05:100);});
                    if(c.kind==='spiral'){number(inspector,'Outer radius (ly)',()=>(editor.component?.radius??1)*50000,value=>study.component(c.id,{radius:value/50000}),5e-8,Infinity,100);const p=document.createElement('p');p.textContent='Conversion approximates the spiral with editable curves; it changes its density formula. Undo restores the original.';inspector.append(p);button(inspector,'Convert spiral to curves',()=>{const source=editor.component;if(!source)return;const curves=spiralCurves(source);study.convertComponent(source.id,curves);editor.select(curves[0]?.id??null);});}
                }
                inspectorRefresh=refreshers.splice(start);inspectorDropdowns=dropdowns.splice(dropStart);
            }
        }
        for(const refresh of [...refreshers,...inspectorRefresh])refresh();undo.disabled=!study.canUndo;redo.disabled=!study.canRedo;
    }
    const unsubscribe=editor.subscribe(rebuild);rebuild();
    return {dispose(){unsubscribe();events.abort();for(const d of [...dropdowns,...inspectorDropdowns])d.dispose();host.replaceChildren();}};
}
