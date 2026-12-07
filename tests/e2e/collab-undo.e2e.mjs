import assert from "node:assert/strict";
import { withEditorBrowser } from "./editor-browser-fixture.mjs";
await withEditorBrowser(async ({page}) => {
 const result=await page.evaluate(async()=>{
   const {createDocumentBridge}=await import("/src/canvas/collab/document_bridge.js");
   const {createRectNode}=await import("/src/canvas/editor/scene_model.js");
   const editor=window.__vooEditor;
   const initial={...editor.getDocument(),nodes:[
      {...createRectNode({x:20,y:30,width:70,height:90}),id:"collab-shape",opacity:1}
   ]};
   editor.setDoc(initial,{name:"Seed collaboration test"});
   let handlers;
   const detach=createDocumentBridge({
     engine:editor, store:{getState:()=>({images:{}})}, db:{},
     session:{setHandlers(value){handlers=value},getSnapshot:()=>({}),broadcast(){},sendTo(){}},
     delay:60000,
   });
   try {
     editor.updateNode("collab-shape",{x:140});
     const before=editor.getCurrentHistoryIndex();
     const remote={...initial,nodes:[{...initial.nodes[0],opacity:0.5}]};
     await handlers.onDocument({document:remote},"test-peer");
     const read=()=>{ const shape=editor.getNode("collab-shape"); return [shape?.x,shape?.opacity]; };
     const merged=read(), afterRemote=editor.getCurrentHistoryIndex();
     await editor.undo();
     const undone=read();
     await editor.redo();
     return {merged,undone,redone:read(),before,afterRemote};
   } finally {detach();}
 });
 console.log(JSON.stringify(result));
 assert.deepEqual(result.merged,[140,0.5]);
 assert.equal(result.before,result.afterRemote);
 assert.deepEqual(result.undone,[20,0.5]);
 assert.deepEqual(result.redone,[140,0.5]);
 console.log("PASS local undo and redo preserve a collaborator's independent canvas edit");
});
