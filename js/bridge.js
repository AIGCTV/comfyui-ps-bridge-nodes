import {responseError, requestError} from "./transport_errors.js";
import {t,initLocalization} from "./i18n.js";
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { NODE_TYPES, isImageType, kind, value, widget, graphNodes } from "./node_bindings.js";
import {setWidgetValue} from "./widget_values.js";
import { commitChange, changed, reconcileShared, reconcileResultIds, reconcileBoolBindings } from "./node_state.js";
import { installStyle, installNode, refreshNode, checkNodes } from "./node_widgets.js";
import { editorFor } from "./inline_editor.js";
import { ParameterSyncClient } from "./parameter_sync_client.js";
import { applySnapshot, migrateBridgeOutputSlots } from "./workflow_export.js";
import { TestModeClient } from "./test_mode_client.js";
import { NODE_MENU_ORDER, filterSwitchOnlyTypes, installNodeMenuOrder, switchOnlyTypes } from "./node_menu.js";
import { installTestModeToolbar } from "./test_mode_toolbar.js";
import {exportedNode,exportedNodeId,previewResults,previewNodeOutputs} from "./export_bindings.js";
import {invalidateNativeImagePreviews,disposeNativeImagePreviews} from "./native_preview_guard.js";
import {ExecutionHost} from "./execution_host.js";
import {pipelineDiagnostics} from "./pipeline_diagnostics.js";

let status=t("Local mode"), configuring=false, heartbeatBusy=false;
let renderTestMode=()=>{};
let testOperation=null;
const notify=(message,severity="info")=>app.extensionManager.toast.add({severity,summary:"PS Vplugins",detail:message,life:5000});
const previewFrame=async response=>{
  const width=Number(response.headers.get("X-PS-Image-Width")),height=Number(response.headers.get("X-PS-Image-Height"));
  const blob=await response.blob();
  return width>0&&height>0?{blob,size:[width,height],tag:response.headers.get("ETag")}:blob;
};
const client=new ParameterSyncClient({
  executionHost:new ExecutionHost(app,api),
  pipelineDiagnostic:record=>pipelineDiagnostics.record(record),
  executionError:message=>notify(message,"warn"),
  fetchApi:(...args)=>api.fetchApi(...args),
  nodeId:(manifest,node)=>exportedNodeId(app,manifest,node),
  apply:(manifest,snapshot)=>applySnapshot(app,manifest,snapshot,refreshNode),
  resultPreview:run=>previewResults(app,api,client.session.manifest,run),
  nodePreview:(run,outputs)=>previewNodeOutputs(app,api,client.session.manifest,run,outputs),
  previewInvalidated:()=>{
    invalidateNativeImagePreviews(app);
    for(const node of graphNodes(app.rootGraph||app.graph))
      if(kind(node)==="VP_SendToPS")node.__psUI?.resources.cancel("preview");
  },
  preview:async payload=>{
    await Promise.all(payload.nodes.map(async binding=>{
      const node=exportedNode(app,client.session.manifest,binding.nodeId);
      if(!node?.__psUI)return;
      const body=JSON.stringify({...client.context(),payload:{scope:client.session.scope,runId:payload.runId,nodeId:binding.nodeId}});
      await node.__psUI.loadPreview(async signal=>{
        let response;
        const headers=client.headers();
        if(node.__psUI.previewTag)headers["If-None-Match"]=node.__psUI.previewTag;
        try{response=await api.fetchApi("/ps-bridge/v3/editor/preview",{method:"POST",headers,body,signal});}
        catch(error){throw requestError("/ps-bridge/v3/editor/preview",error);}
        if(response.status===304)return null;
        if(response.status===204){if(!signal.aborted)void node.__psUI.showPreview(null);return null;}
        if(!response.ok)throw await responseError(response,"/ps-bridge/v3/editor/preview");
        return previewFrame(response);
      },"business");
    }));
  },
  capture:request=>testMode.capture(request),
  modeChanged:state=>testMode.observe(state),
  disconnected:()=>testMode.disconnected(),
  changed:message=>{status=message;if(!client.session)clearPreviews(true,true);}
});
let lastMode=null;
const testMode=new TestModeClient(app,client,{metadata,changed:()=>{
  if(lastMode&&(!testMode.enabled||lastMode!==testMode.state?.modeId))clearPreviews(true,true);
  lastMode=testMode.enabled?testMode.state?.modeId:null;
  renderTestMode();
}});

function metadata() {
  const graph=app.rootGraph||app.graph;
  graph.extra ??= {};
  graph.extra.ps_vplugins ??= {featureId:"workflow-"+crypto.randomUUID(),workflowId:"workflow-"+crypto.randomUUID(),
    workflowVersion:"0.0.0-dev",name:"PS Vplugins Workflow",providerId:"comfy_bridge"};
  return {...graph.extra.ps_vplugins};
}
function enableTest() {
  let operation;
  try {
    clearPreviews(true,true);
    if(testMode.exitPending||testMode.intent||(testMode.enabled&&testMode.owned))operation=testMode.disable();
    else if(testMode.state?.enabled&&testMode.state.ownerClientId!==client.clientId) {
      if(testMode.state.status!=="unavailable")throw new Error(t("Testing belongs to another browser"));
      operation=app.extensionManager.dialog.confirm({title:t("Replace offline test editor"),
        message:t("Replace the offline editor and test this workflow instead?")})
        .then(replace=>{if(replace&&testOperation===operation)return testMode.enable(metadata(),true);});
    } else operation=testMode.enable(metadata());
  } catch(error){operation=Promise.reject(error);}
  if(testOperation===operation)return;
  testOperation=operation;
  return operation.catch(error=>{
    if(testOperation===operation)notify(error.message,"error");
  }).finally(()=>{if(testOperation===operation)testOperation=null;});
}
function reportEdit(operation) {
  const generation=client.generation;
  return operation.catch(error=>{
    if(generation===client.generation)notify(error.message,"error");
  });
}
function clearPreviews(keepLocal=false,keepImages=false) {
  for(const node of graphNodes(app.rootGraph||app.graph))if(node.__psUI?.showPreview){
    node.__psUI.closeMenu?.();
    if(keepLocal&&!value(node,'request_id')&&node.__psUI.previewKind!=='business')continue;
    node.__psUI.resources.invalidate();
    if(keepImages&&isImageType(kind(node)))continue;
    node.__psUI.showPreview(null);
  }
}
app.registerExtension({
  name:"comfyui_ps_bridge.six_nodes",
  async init() {await initLocalization(app,api);},
  commands:[
    {id:"ps-vplugins.test",label:t("PS Vplugins: Toggle test mode"),function:enableTest}
  ],
  actionBarButtons:[{icon:"pi pi-link",label:"PS Vplugins",tooltip:"PS Vplugins",class:"ps-vplugins-test-toggle",onClick:enableTest}],
  beforeRegisterNodeDef(nodeClass,def) {
    if(switchOnlyTypes.has(def.name))nodeClass.skip_list=true;
  },
  beforeRegisterVueAppNodeDefs(defs) {
    filterSwitchOnlyTypes(app);
    // Reorder only this category's entries; leave all other node definitions in place.
    const order=NODE_MENU_ORDER;
    const own=defs.filter(def=>order.includes(def.name)).sort((a,b)=>order.indexOf(a.name)-order.indexOf(b.name));
    let index=0;for(let i=0;i<defs.length;i++)if(order.includes(defs[i].name))defs[i]=own[index++];
  },
  nodeCreated(node) {
    if(kind(node)==='VP_Bool'&&!configuring&&!app.configuringGraph){
      // New switches are independent. Loading or pasting restores the saved binding.
      const key='switch-'+crypto.randomUUID();
      setWidgetValue(widget(node,'param_id'),key);
      setWidgetValue(widget(node,'source_json'),JSON.stringify({kind:'parameter',key}));
    }
    installNode(node,app,api);
    if(!configuring&&!app.configuringGraph)queueMicrotask(()=>{
      if(configuring||app.configuringGraph||!node.graph)return;
      if(kind(node)==='VP_SendToPS'&&graphNodes(app.rootGraph||app.graph).some(n=>n!==node&&kind(n)==='VP_SendToPS'&&value(n,'result_id')===value(node,'result_id')))
        commitChange(node,{result_id:'result-'+crypto.randomUUID()},{source:'restore'});
      if(kind(node)==='VP_Bool')reconcileBoolBindings(app.rootGraph||app.graph,node);
      reconcileShared(app.rootGraph||app.graph,node);
      node.__psUI?.previewFile?.();checkNodes(app);
    });
  },
  loadedGraphNode(node) {installNode(node,app,api);refreshNode(node);node.__psUI?.previewFile?.();},
  beforeConfigureGraph(graphData) {migrateBridgeOutputSlots(graphData);testOperation=null;configuring=true;changed(app.rootGraph||app.graph);editorFor(app).close();clearPreviews();disposeNativeImagePreviews(app);testMode.changedGraph().catch(()=>{});},
  afterConfigureGraph() {configuring=false;reconcileBoolBindings(app.rootGraph||app.graph);reconcileResultIds(app.rootGraph||app.graph);const normalized=reconcileShared(app.rootGraph||app.graph);if(normalized.length)notify("已统一工作流中的共享参数："+normalized.join(", "));for(const node of graphNodes(app.rootGraph||app.graph))node.__psUI?.syncInputs();checkNodes(app);testMode.follow();renderTestMode();},
  getNodeMenuItems(node) {
    if(!NODE_TYPES.includes(kind(node)))return [];
    return [{content:"PS Vplugins · "+t(status),disabled:true}];
  },
  async setup() {
    installStyle();
    installNodeMenuOrder(LiteGraph);
    renderTestMode=installTestModeToolbar(testMode);
    testMode.subscribe().catch(error=>{testMode.error=error.message;renderTestMode();});
    document.addEventListener("ps-vplugins:edit",event=>{
      const {node,changes,definition}=event.detail;
      if(isImageType(kind(node))&&("slot" in changes||"file_name" in changes)){
        void node.__psUI?.showPreview(null);
      }
      if(definition){clearPreviews(true,true);reportEdit(testMode.invalidate());testMode.follow({delay:300});return;}
      client.edit(node,changes);
      clearTimeout(client.flushTimer);client.flushTimer=setTimeout(()=>reportEdit(client.flush()),120);
    });
    document.addEventListener("ps-vplugins:compositionend",()=>{
      const generation=client.generation;
      reportEdit(client.flush().then(()=>{if(generation===client.generation)client.applyCurrent();}));
    });
    setInterval(async()=>{
      if((!client.session&&!testMode.owned&&!testMode.exitPending)||heartbeatBusy||
        (!testMode.exitPending&&(configuring||app.configuringGraph)))return;
      heartbeatBusy=true;
      try{await testMode.heartbeat();}catch(error){clearPreviews(true,true);testMode.error=error.message;renderTestMode();}
      finally{heartbeatBusy=false;}
    },2000);
  }
});
