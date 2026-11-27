import {t} from "./i18n.js";
export const SLIDER_TYPES = ["VP_Slider", "VP_SliderFloat", "VP_SliderInt"];
export const RESOLUTION_TYPES = ["VP_Resolution", "VP_ResolutionString"];
export const RESOLUTION_TIERS = ["1k", "2k", "4k"];
export const PARAMETER_TYPES = ["VP_Seed", ...SLIDER_TYPES, "VP_Prompt", "VP_Batch", "VP_Bool", ...RESOLUTION_TYPES];
export const NODE_TYPES = ["VP_Image", "VP_ImageV2", ...PARAMETER_TYPES, "VP_SendToPS"];
export const CATALOG_SHA256 = "483ee53fbcdf0586e1587318a1e8c8a6cc0c3b0e950085e51296989903e6fda9";
export const SLOTS = ["main", "ref1", "ref2", "ref3", "ref4", "ref5"];
export const SLOT_LABELS = ["main", "IMG2", "IMG3", "IMG4", "IMG5", "IMG6"];
export const RETIRED = ["VP_Strings", "VP_Mask", "VP_RunInfo", "VP_Boolean", "VP_Enum", "Adv_Request", "Adv_SendToPS"];
export const MAX_SEED = Number.MAX_SAFE_INTEGER;
const OUTPUT_TYPES={VP_Image:["IMAGE","MASK","MASK","INT","INT"],VP_ImageV2:["IMAGE","IMAGE","MASK","MASK","INT","INT"],
  VP_Seed:["INT"],VP_Slider:["FLOAT","INT"],VP_SliderFloat:["FLOAT"],VP_SliderInt:["INT"],VP_Bool:["BOOLEAN"],VP_Resolution:["INT"],VP_ResolutionString:["STRING"],
  VP_Prompt:["STRING"],VP_Batch:["INT"],VP_SendToPS:["IMAGE","MASK"]};
export const isImageType = type => type === "VP_Image" || type === "VP_ImageV2";
export const kind = node => node.comfyClass || node.type;
export const widget = (node, name) => node.widgets?.find(w => w.name === name);
export const value = (node, name) => widget(node, name)?.value;
export function graphNodes(graph) {
  const result = [], seen = new Set();
  function visit(g) {
    if (!g || seen.has(g)) return;
    seen.add(g);
    for (const node of g._nodes || []) {
      result.push(node);
      if (node.subgraph) visit(node.subgraph);
    }
  }
  visit(graph);
  return result;
}
export function issues(nodes) {
  const found = [];
  for (const node of nodes) {
    const type = kind(node);
    if(OUTPUT_TYPES[type]&&Array.isArray(node.outputs)
      &&JSON.stringify(node.outputs.map(p=>p.type))!==JSON.stringify(OUTPUT_TYPES[type])) {
      const expected=OUTPUT_TYPES[type], ports=[];
      for(let i=0;i<Math.max(expected.length,node.outputs.length);i++)
        if(node.outputs[i]?.type!==expected[i])ports.push(t('port {index}: {actual} → {expected}',
          {index:i,actual:node.outputs[i]?.type??t('missing'),expected:expected[i]??t('absent')}));
      found.push({node,message:t('Node {id} ({type}) has incompatible outputs: {ports}. Replace this node with its current version.',
        {id:node.id,type,ports:ports.join('; ')})});
    }
    if (RETIRED.includes(type)) found.push({node, message: t('Node {id} ({type}) is retired. Replace this affected node using the current node catalog.',{id:node.id,type})});
    if (isImageType(type) && !SLOTS.includes(value(node,"slot")))
      found.push({node,message:t("Invalid image slot")});
  }
  return found;
}
export function freeSlot(nodes, excluding) {
  const used = new Set(nodes.filter(n => n !== excluding && isImageType(kind(n))).map(n => value(n, "slot")));
  return SLOTS.find(slot => !used.has(slot));
}
export function assertGraph(graph) {
  const errors = issues(graphNodes(graph));
  if (errors.length) throw Object.assign(new Error(errors.map(e => e.message).join("；")),
    {detail:{code:"BINDING_INVALID",retryable:false}});
}
// Decimal grid, origin=min and ties upwards, matching Python Decimal normalization.
/** @param {number} n @returns {[bigint, number]} */
function decimalParts(n) {
  const [coefficient, exponent = "0"] = String(n).toLowerCase().split("e");
  const places = coefficient.includes(".") ? coefficient.length - coefficient.indexOf(".") - 1 : 0;
  return [BigInt(coefficient.replace(".", "")), places - Number(exponent)];
}
export function normalizeSlider(input, min, max, step) {
  if (![input, min, max, step].every(n => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= MAX_SEED)
      || min >= max || step <= 0 || input < min || input > max) throw new Error(t("Invalid value, range or step"));
  const parts = [input, min, max, step].map(decimalParts);
  const scale = Math.max(0, ...parts.map(p => p[1]));
  const [v, lo, hi, delta] = parts.map(([n, p]) => n * 10n ** BigInt(scale - p));
  const ticks = ((v - lo) * 2n + delta) / (2n * delta);
  const result = lo + ticks * delta;
  if (result > hi) throw new Error(t("The nearest step exceeds the maximum"));
  return Number(result.toString() + "e-" + scale);
}
export function randomSeed(cryptoObject = globalThis.crypto) {
  const words = new Uint32Array(2);
  cryptoObject.getRandomValues(words);
  return (words[0] & 0x1fffff) * 4294967296 + words[1];
}
export const parameterTargets = p => [p.target,...(p.additionalTargets||[])];
/** @param {import('../types/editor.js').Manifest} manifest @param {{id:string|number}} node
 * @param {Record<string, unknown>} changes */
export function parameterChange(manifest, node, changes) {
  const entries = [], seedModes = {};
  for (const p of manifest.parameters) {
    const target=parameterTargets(p).find(t=>t.nodeId===String(node.id));
    if (!target) continue;
    if (Object.hasOwn(changes, target.inputName)) entries.push({paramId: p.paramId, value: changes[target.inputName]});
    if (p.modeTarget && Object.hasOwn(changes, "mode")) seedModes[p.paramId] = changes.mode;
  }
  return {changes: entries, seedModes};
}
