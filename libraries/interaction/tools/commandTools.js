// @ts-check
/** Frame explicit support; the host decides which selection and units it describes.
 * @param {{requireIdle:()=>void,getBounds:()=>{min:number[],max:number[]},frameBounds:(min:number[],max:number[])=>void}} adapter */
export function createFrameTool(adapter){return {execute(){adapter.requireIdle();const {min,max}=adapter.getBounds();adapter.frameBounds(min,max);}};}
/** Enter/Leave workflows shared by buttons, keyboard commands and other clients.
 * The host supplies identity, containment and placed/container semantics.
 * @param {{requireIdle:()=>void,getSelection:()=>string[],getCurrent:()=>string|null,
 * isPlaced:(id:string)=>boolean,exists:(id:string)=>boolean,isContainer:(id:string)=>boolean,
 * getParent:(id:string)=>string|null,enter:(id:string)=>void,home:()=>void,invalidSelectionMessage?:string}} adapter */
export function createGroupNavigationTool(adapter){
    function selectedContainer(){
        const ids=adapter.getSelection();if(ids.length!==1||!adapter.isPlaced(ids[0]))return null;
        let id=adapter.exists(ids[0])?ids[0]:null;
        while(id&&!adapter.isContainer(id)){const parent=adapter.getParent(id);id=parent&&adapter.exists(parent)?parent:null;}
        return id&&id!==adapter.getCurrent()?id:null;
    }
    return {canEnter:()=>selectedContainer()!==null,
        enter(){adapter.requireIdle();const id=selectedContainer();if(!id)throw Error(adapter.invalidSelectionMessage??'Select one placed container or one of its objects to enter.');adapter.enter(id);},
        leave(){adapter.requireIdle();const id=adapter.getCurrent();if(!id)return;const parent=adapter.getParent(id);if(parent)adapter.enter(parent);else adapter.home();}};
}
