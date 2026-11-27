import {nodeName} from './i18n.js';
export const NODE_MENU_ORDER=["VP_ImageV2","VP_Image","VP_Prompt","VP_SliderFloat","VP_SliderInt","VP_Slider","VP_Bool","VP_Resolution","VP_ResolutionString","VP_Batch","VP_Seed","VP_SendToPS"];

// These classes are selected on an existing node. Both output modes are production nodes.
export const switchOnlyTypes=new Set(["VP_ResolutionString","VP_SliderInt"]);

export function filterSwitchOnlyTypes(app){
  // ComfyUI exposes the search/library filter on its nodeDef store. Older hosts may
  // only provide LiteGraph's skip_list; keep their registered node definitions intact.
  const catalog=app.extensionManager?._p?._s?.get("nodeDef");
  catalog?.unregisterNodeDefFilter?.("ps-bridge.output-modes");
  catalog?.registerNodeDefFilter?.({
    id:"ps-bridge.output-modes",name:"PS output modes",
    predicate:def=>!switchOnlyTypes.has(def.name),
  });
}

export function orderNodeMenu(items){
  if(!Array.isArray(items)||!items.length||!items.every(item=>item?.has_submenu===false&&NODE_MENU_ORDER.includes(item.value)))return items;
  return [...items].sort((a,b)=>NODE_MENU_ORDER.indexOf(a.value)-NODE_MENU_ORDER.indexOf(b.value))
    .map(item=>({...item,...(item.content?{content:nodeName(item.value,item.content)}:{})}));
}

export function installNodeMenuOrder(litegraph){
  // Legacy Add Node alphabetizes its entries after reading the node registry.
  // Chain the current constructor (including other extensions) and change only
  // a submenu consisting entirely of our node IDs. Keep options/prototype/statics.
  litegraph.ContextMenu=new Proxy(litegraph.ContextMenu,{
    construct(target,[items,...args],newTarget){
      return Reflect.construct(target,[orderNodeMenu(items),...args],newTarget);
    }
  });
}
