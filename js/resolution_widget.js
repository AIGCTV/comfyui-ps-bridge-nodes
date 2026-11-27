import {kind, value, widget, RESOLUTION_TIERS, SLIDER_TYPES, normalizeSlider} from './node_bindings.js';
import {setWidgetValue} from './widget_values.js';
import {t} from './i18n.js';

/** ComfyUI validates output types against the registered backend class, including headless runs. */
export function changeOutputType(node, outputType, liteGraph) {
  const slider = SLIDER_TYPES.includes(kind(node));
  const nextType = slider ? (outputType === 'INT' ? 'VP_SliderInt' : 'VP_SliderFloat')
    : (outputType === 'STRING' ? 'VP_ResolutionString' : 'VP_Resolution');
  if (kind(node) === nextType) return;
  const graph = node.graph;
  const links = node.outputs.flatMap(output => output.links || []);
  const connections = links.map(id => {
    const link = graph.getLink?.(id) ?? graph.links[id];
    const target = link && (graph.getNodeById(link.target_id) ??
      (graph.outputNode?.id === link.target_id ? graph.outputNode : null));
    const input = target?.inputs?.[link.target_slot];
    if (!input || !liteGraph.isValidConnection(outputType, input.type))
      throw new Error(t('Disconnect incompatible outputs before changing the type.'));
    return {target, slot:link.target_slot, parentId:link.parentId};
  });
  const replacement = liteGraph.createNode(nextType);
  if (!replacement) throw new Error(t('Reload ComfyUI to use the new node catalog.'));
  const saved = node.serialize();
  const cacheKey = slider ? 'psSliderRanges' : 'psResolutionMappings';
  const cached = {...node.properties?.[cacheKey]};
  const fields = {};
  if (slider) {
    for (const name of ['min','max','step','value','param_id','label','source_json']) fields[name]=value(node,name);
    if (outputType==='INT') {
      cached.floatBounds=[fields.min,fields.max,fields.step];
      fields.min=Math.ceil(fields.min);
      fields.max=Math.floor(fields.max);
      fields.step=Math.max(1,Math.round(fields.step));
      if(fields.min>=fields.max) throw new Error(t('Integer mode requires at least two integers in range'));
    } else if(cached.floatBounds && cached.intBounds?.every((n,i)=>n===[fields.min,fields.max,fields.step][i])) {
      [fields.min,fields.max,fields.step]=cached.floatBounds;
    }
    if(outputType==='INT') cached.intBounds=[fields.min,fields.max,fields.step];
    const v=outputType==='INT'?Math.trunc(fields.value):fields.value;
    fields.value=normalizeSlider(Math.min(fields.max,Math.max(fields.min,v)),fields.min,fields.max,fields.step);
  } else {
    fields.value=value(node,'value');
    cached[kind(node)] = RESOLUTION_TIERS.map(tier => value(node, 'value_'+tier));
    RESOLUTION_TIERS.forEach((tier,i)=>{
      const original=value(node,'value_'+tier);
      const previous=cached[nextType]?.[i];
      if(outputType==='STRING') fields['value_'+tier]=previous ?? String(original);
      else fields['value_'+tier]=previous ?? (/^[+-]?\d+$/.test(original)&&Number.isSafeInteger(Number(original)) ? Number(original) : value(replacement,'value_'+tier));
    });
  }
  const initial = replacement.serialize();
  // Preserve canvas identity, position, flags, title, and group membership.
  // The new class owns its widgets and the typed output socket.
  const properties = {...saved.properties, [cacheKey]:cached};
  if (properties['Node name for S&R'] === kind(node)) properties['Node name for S&R'] = nextType;
  replacement.configure({...saved, type:nextType, inputs:initial.inputs, outputs:initial.outputs,
    widgets_values:initial.widgets_values, properties});
  for (const [name,v] of Object.entries(fields)) setWidgetValue(widget(replacement,name),v);
  // Third-party inputs may veto an otherwise type-compatible connection in onConnectInput.
  const rollback = structuredClone(graph.serialize());
  graph.beforeChange();
  try {
    graph.remove(node);
    graph.add(replacement);
    for (const {target,slot,parentId} of connections) {
      if (!replacement.connect(0,target,slot,parentId))
        throw new Error(t('Disconnect incompatible outputs before changing the type.'));
    }
    replacement.__psUI?.refresh();
    graph.setDirtyCanvas?.(true,true);
    document.dispatchEvent(new CustomEvent('ps-vplugins:edit',{detail:{node:replacement,changes:{},definition:true}}));
  } catch (error) {
    graph.configure(rollback);
    throw error;
  } finally { graph.afterChange(); }
}
