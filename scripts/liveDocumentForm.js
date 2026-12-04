// @ts-check
/** A form is another view of the shared live document, not a separate preview owner.
 * @param {()=>import('./atlasDocuments.js').AtlasDocument|null} document */
export function createLiveDocumentForm(document){
 let lastPath='',lastEdit=0,batch=0;const id=crypto.randomUUID();
 return {
  /** Continuous edits to one control share an undo batch, as scene YAML typing does.
   * @param {string[]} path @param {unknown} value */
  change(path,value){const model=document();if(!model)throw Error('Choose an object first.');const key=JSON.stringify([model.target,path]),now=Date.now();if(key!==lastPath||now-lastEdit>1500)batch++;lastPath=key;lastEdit=now;if(!model.patch(path,value,`atlas-form:${id}:${batch}`))throw Error(model.getState().status);},
  getState(){const state=document()?.getState();return {state,blocked:!state||state.readOnly||state.missing||state.preview||state.dirty&&state.diagnostics.length>0,status:!state?'Choose an object to edit.':state.dirty&&state.diagnostics.length?`YAML is incomplete or invalid. Fix it in Edit YAML, or Reload saved. ${state.status}`:state.status};}
 };
}
