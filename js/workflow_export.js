import {t} from "./i18n.js";
import { assertGraph, graphNodes, widget, parameterTargets } from "./node_bindings.js";
import {commitChange,prepareChange,revision} from './node_state.js';
import {finishEditing} from './inline_editor.js';
import {exportedNode} from './export_bindings.js';

export const draftChanged = message => Object.assign(new Error(t(message)),
  {detail:{code:"DRAFT_CHANGED",retryable:true}});

/** Upgrade editor workflows before LiteGraph restores links. API-format prompts
 * continue to use the original backend node and its five stable indexes. */
export function migrateBridgeOutputSlots(graph) {
  if (!graph || !Array.isArray(graph.nodes)) return;
  const migrated = new Set();
  const links = [...(graph.links || []), ...(graph.floatingLinks || []), ...(graph.extra?.floatingLinks || [])];
  const integerSliders = new Set(links.filter(link => (Array.isArray(link) ? link[2] : link.origin_slot) === 1)
    .map(link => String(Array.isArray(link) ? link[1] : link.origin_id)));
  for (const node of graph.nodes) {
    if (node.subgraph) migrateBridgeOutputSlots(node.subgraph);
    if (node.type === "VP_Slider" && node.outputs?.[0]?.type === "FLOAT" && !node.outputs[1]?.links?.length && !integerSliders.has(String(node.id))) {
      // A connected legacy integer output truncates the float. Preserve its original backend contract.
      node.type="VP_SliderFloat";
      if(node.properties?.["Node name for S&R"]==="VP_Slider") node.properties["Node name for S&R"]=node.type;
      node.outputs.length=1;
    }
    if (node.type !== "VP_Image" || node.outputs?.length !== 5) continue;
    const oldTypes = ["IMAGE", "MASK", "MASK", "INT", "INT"];
    if (!node.outputs.every((port, index) => port.type === oldTypes[index])) continue;
    node.type = "VP_ImageV2";
    if (node.properties?.["Node name for S&R"] === "VP_Image")
      node.properties["Node name for S&R"] = node.type;
    node.outputs.splice(1, 0, {name: "RGBA", type: "IMAGE", links: null});
    node.outputs.forEach((port, index) => { if ("slot_index" in port) port.slot_index = index; });
    migrated.add(String(node.id));
  }
  for (const link of links) {
    const array = Array.isArray(link);
    const origin = array ? link[1] : link.origin_id;
    const slot = array ? link[2] : link.origin_slot;
    if (migrated.has(String(origin)) && Number.isInteger(slot) && slot >= 1 && slot <= 4) {
      if (array) link[2] = slot + 1;
      else link.origin_slot = slot + 1;
    }
  }
  for (const subgraph of graph.definitions?.subgraphs || []) migrateBridgeOutputSlots(subgraph);
}

export async function exportWorkflow(app, flush = async () => {}, {finishEditor=true}={}) {
  const graph = app.rootGraph || app.graph;
  if(finishEditor&&finishEditing(app)===false)throw draftChanged("Finish IME input first");
  await flush();
  if((app.rootGraph||app.graph)!==graph)throw draftChanged("Workflow changed during export");
  assertGraph(graph);
  for (const node of graphNodes(graph)) {
    if (node.__psUI?.composing) throw draftChanged("Finish IME input first");
  }
  const before=revision(graph);
  const exported = await app.graphToPrompt();
  if ((app.rootGraph || app.graph) !== graph) throw draftChanged("Workflow changed during export");
  if(revision(graph)!==before)throw draftChanged("Parameters changed during export");
  // Both are produced by the same official export; never synthesize UI from API.
  return JSON.parse(JSON.stringify({ui: exported.workflow, api: exported.output}));
}

/** @param {any} app @param {import('../types/editor.js').Manifest} manifest
 * @param {import('../types/editor.js').Snapshot} snapshot @param {(node:any)=>void} refresh */
export function applySnapshot(app, manifest, snapshot, refresh) {
  const nodes = graphNodes(app.rootGraph || app.graph);
  // Validate the whole application before mutating any widget, especially during IME.
  const targets = manifest.parameters.flatMap(p => parameterTargets(p).map(targetBinding => {
    const node = exportedNode(app,manifest,targetBinding.nodeId);
    const target = node && widget(node, targetBinding.inputName);
    if (!target) throw new Error(t("The parameter target no longer exists"));
    if (node.__psUI?.composing) throw new Error(t("IME input is active; remote parameters cannot be applied yet"));
    const mode = p.modeTarget && widget(node, p.modeTarget.inputName);

    if (p.modeTarget && !mode) throw new Error(t("The Seed mode target no longer exists"));
    const patch={[targetBinding.inputName]:snapshot.values[p.paramId],...(mode&&p.modeTarget?{[p.modeTarget.inputName]:snapshot.seedModes[p.paramId]}:{})};
    prepareChange(node,patch);
    return {node,patch};
  }));
  for (const {node,patch} of targets) {
    commitChange(node,patch,{source:'remote'});
    refresh(node);
  }
  (app.rootGraph || app.graph)?.setDirtyCanvas?.(true, true);
}
