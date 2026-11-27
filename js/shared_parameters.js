import {SLIDER_TYPES,isImageType,kind, value, graphNodes} from './node_bindings.js';

const imageFields=['required','file_name','selection_file','request_id'];
export const sharedFields = {
  VP_Seed:['value','mode'], ...Object.fromEntries(SLIDER_TYPES.map(type=>[type,['value','min','max','step']])),
  VP_Prompt:['text'], VP_Batch:['value'],
  VP_Resolution:['value'], VP_ResolutionString:['value'],
  VP_Image:imageFields,VP_ImageV2:imageFields,
};
export function groupKey(node) {
  const type=kind(node);
  if(!sharedFields[type])return null;
  if(isImageType(type))return `VP_Image:${value(node,'slot')}`;
  if(type==='VP_ResolutionString')return 'VP_Resolution';
  if(SLIDER_TYPES.includes(type)||type==='VP_Prompt') {
    try {const source=JSON.parse(value(node,'source_json'));return `${type==='VP_SliderFloat'?'VP_Slider':type}:${source.kind}:${source.key}`;}
    catch {return null;}
  }
  return type;
}
export function groupMembers(node) {
  const key=groupKey(node);
  return key?graphNodes(node.graph?.rootGraph||node.graph).filter(n=>groupKey(n)===key):[];
}
export function sharedValues(node) {
  return Object.fromEntries((sharedFields[kind(node)]||[]).map(name=>[name,value(node,name)]));
}
