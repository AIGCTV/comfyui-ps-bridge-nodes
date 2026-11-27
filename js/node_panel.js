import {isImageType,kind,value,SLOTS,randomSeed,RESOLUTION_TIERS,RESOLUTION_TYPES,SLIDER_TYPES} from './node_bindings.js';
import {beginGesture} from './node_state.js';
import {t} from './i18n.js';
import {changeOutputType} from './resolution_widget.js';

/** One DOM surface, with all durable values owned by the original widgets. */
export function installPanel(node,state,app,upload) {
  if(!document.getElementById('ps-bridge-panel-style')){
    const css=document.createElement('style');css.id='ps-bridge-panel-style';css.textContent=`
.ps-bridge-panel{box-sizing:border-box;width:100%;height:100%;padding:10px;color:#c7d4e2;font:13px/1.4 'Segoe UI','Microsoft YaHei',sans-serif;overflow:hidden;background:#151e28}
.ps-bridge-panel [hidden]{display:none!important}.ps-bridge-panel *{box-sizing:border-box}.ps-bridge-panel .panel{padding:12px;border:1px solid #334b60;background:#192633;border-radius:12px;height:100%;display:flex;flex-direction:column;gap:10px}
.ps-bridge-panel input:not([type=range]),.ps-bridge-panel select,.ps-bridge-panel textarea{width:100%;min-width:0;border:1px solid #3c5267;border-radius:7px;background:#243647;color:#e3edf4;padding:8px;font:inherit;outline:none}
.ps-bridge-panel input:focus,.ps-bridge-panel textarea:focus{border-color:#65c9e7}.ps-bridge-panel button{cursor:pointer;border:1px solid #3c5267;border-radius:7px;padding:8px 10px;background:#233749;color:#cad8e5;font:inherit;white-space:nowrap}
.ps-bridge-panel button.active{background:#24516a;border-color:#65c9e7;color:#e8f8ff}.ps-bridge-panel button:hover{border-color:#65c9e7}.ps-bridge-panel .row{display:flex;align-items:center;gap:8px}.ps-bridge-panel .row>*{flex:1}.ps-bridge-panel .row>.plus{flex:0 0 34px;padding:6px;font-size:17px}.ps-bridge-panel input[type=range]{accent-color:#65c9e7;width:100%;height:22px;cursor:pointer}
.ps-bridge-panel .row .number{flex:0 0 80px}.ps-bridge-panel textarea{resize:none;flex:1;line-height:1.65}.ps-bridge-panel label{flex:1;font-size:11px;color:#93a9bc}.ps-bridge-panel label input{margin-top:4px}.ps-bridge-panel .preview{flex:1;min-height:0;border-radius:7px;overflow:hidden;background:repeating-conic-gradient(#23394a 0% 25%,#1c2d3d 0% 50%) 0/16px 16px;display:flex;align-items:center;justify-content:center}.ps-bridge-panel .preview img{max-width:100%;max-height:100%;object-fit:contain}.ps-bridge-panel .foot{display:flex;justify-content:space-between;color:#93a9bc;font-size:11px}.ps-bridge-panel .error{color:#ffb3a7;font-size:12px;overflow-wrap:anywhere}.ps-bridge-panel.media{padding:6px}.ps-bridge-panel.media .panel{padding:10px}
.dom-widget:has(.ps-bridge-panel.media),.lg-node-widget:has(.ps-bridge-panel.media),.ps-bridge-panel.media{pointer-events:none!important}
.ps-bridge-panel.media button,.ps-bridge-panel.media select{pointer-events:auto}
.ps-bridge-panel.media img{user-select:none;-webkit-user-drag:none}
.ps-bridge-panel.media .preview{position:relative}
.ps-bridge-panel.media .preview img{position:absolute;inset:0;margin:auto}
.ps-bridge-image .foot{min-height:1.4em}
.ps-bridge-panel .type-switch{align-self:flex-end;display:flex;gap:2px;padding:2px;border-radius:7px;background:#121b24}
.ps-bridge-panel .type-switch button{padding:3px 12px;border:0;border-radius:5px;background:transparent;color:#a6b8c8}
.ps-bridge-panel .type-switch button.active{background:#31546a;color:#fff}
.ps-bridge-panel .tier-row button{flex:0 0 52px}.ps-bridge-panel .tier-row input{flex:1;min-width:0}
.ps-bridge-panel.bool-panel{padding:4px 14px 8px}
.ps-bridge-panel.bool-panel .panel{padding:0;border:0;background:none;justify-content:center;gap:2px}
.ps-bridge-panel .bool-row{display:flex;align-items:center;gap:12px;min-height:42px}
.ps-bridge-panel .bool-row .bool-name{flex:1;min-width:0;padding:4px 2px;text-align:left;font-size:20px;font-weight:650;line-height:1.3;color:#ebf3fa;white-space:nowrap;text-overflow:ellipsis;overflow:hidden;background:none;border:0;cursor:text}
.ps-bridge-panel .bool-row input{flex:1}
.ps-bridge-panel .bool-row .bool-toggle{flex:none;width:64px;height:32px;border-radius:16px;padding:3px;background:#48596a;border:1px solid #718295;display:flex;align-items:center}
.ps-bridge-panel .bool-toggle::after{content:'';width:24px;height:24px;background:#fff;border-radius:50%;box-shadow:0 1px 3px #0005}
.ps-bridge-panel .bool-row .bool-toggle[aria-checked="true"]{background:#1583af;border-color:#65c9e7;justify-content:flex-end}
.ps-bridge-panel .bool-linked{font-size:13px;color:#a6c8da}
.ps-bridge-panel button:disabled,.ps-bridge-panel input:disabled,.ps-bridge-panel select:disabled,.ps-bridge-panel textarea:disabled{opacity:.55;cursor:default}`;
    document.head.append(css);
  }
  const type=kind(node),media=isImageType(type)||type==='VP_SendToPS';
  const element=document.createElement('div');element.className='ps-bridge-panel'+(media?' media':'')+(isImageType(type)?' ps-bridge-image':'');
  const panel=document.createElement('div');panel.className='panel';element.append(panel);
  const abort=new AbortController(),listen=(el,event,fn)=>el.addEventListener(event,fn,{signal:abort.signal});
  const row=()=>{const el=document.createElement('div');el.className='row';panel.append(el);return el;};
  const controls=[],renderers=[];let endGesture=null;
  const start=()=>{if(!endGesture&&!app.canvas?.read_only&&!state.disabled)endGesture=beginGesture(node);};
  const end=()=>{endGesture?.();endGesture=null;};
  const change=(patch,definition=false)=>{try{state.change(patch,definition,!endGesture);}catch(error){state.error=error.message;}state.refresh();};
  const input=(parent,name,field,number=false)=>{
    const el=document.createElement('input');el.type=number?'number':'text';el.setAttribute('aria-label',t(name));parent.append(el);controls.push(el);
    listen(el,'focus',start);listen(el,'blur',()=>{end();state.refresh();});
    const commit=()=>{if(number&&(el.value===''||!Number.isFinite(Number(el.value))))return;change({[field]:number?Number(el.value):el.value,...(type==='VP_Seed'&&field==='value'?{mode:'fixed'}:{})},['min','max','step','label'].includes(field)||field.startsWith('value_'));};
    listen(el,'input',commit);listen(el,'change',commit);
    renderers.push(()=>{if(document.activeElement!==el)el.value=String(value(node,field)??'');});return el;
  };
  const button=(parent,label,action)=>{const el=document.createElement('button');el.type='button';el.textContent=t(label);parent.append(el);controls.push(el);listen(el,'click',action);return el;};
  if(type==='VP_Bool'){
    element.classList.add('bool-panel');
    const fields=row();fields.className='bool-row';
    const name=document.createElement('button');name.type='button';name.className='bool-name';fields.append(name);controls.push(name);
    const edit=document.createElement('input');edit.type='text';edit.hidden=true;
    edit.setAttribute('aria-label',t('Function name'));fields.append(edit);controls.push(edit);
    const rename=()=>{
      if(name.disabled)return;
      edit.value=value(node,'label')??'';name.hidden=true;edit.hidden=false;edit.focus();edit.select();
    };
    const finish=save=>{
      if(edit.hidden)return;
      const label=edit.value.trim();
      edit.hidden=true;name.hidden=false;
      if(save&&label)change({label},true);
    };
    listen(name,'dblclick',event=>{event.stopPropagation();rename();});
    listen(name,'keydown',event=>{
      if(['Enter','F2',' '].includes(event.key)){event.preventDefault();event.stopPropagation();rename();}
    });
    listen(edit,'keydown',event=>{
      event.stopPropagation();
      if(!event.isComposing&&event.keyCode!==229&&['Escape','Enter'].includes(event.key)){
        event.preventDefault();finish(event.key==='Enter');name.focus();
      }
    });
    listen(edit,'blur',()=>finish(true));
    const linked=()=>node.inputs?.some(slot=>slot.name==='value'&&slot.link!=null);
    const toggle=button(fields,'',()=>{if(!linked())change({value:!value(node,'value')});});
    toggle.className='bool-toggle';toggle.setAttribute('role','switch');
    const upstream=document.createElement('span');upstream.className='bool-linked';upstream.textContent=t('From input');fields.append(upstream);
    renderers.push(()=>{
      const label=value(node,'label')||t('Switch');
      name.textContent=label;name.title=label+' · '+t('Double-click to rename');
      toggle.setAttribute('aria-label',label);toggle.setAttribute('aria-checked',String(value(node,'value')===true));
      toggle.hidden=!!linked();upstream.hidden=!toggle.hidden;
    });
    const connectionsChanged=node.onConnectionsChange;
    node.onConnectionsChange=function(...args){connectionsChanged?.apply(this,args);state.refresh();};
  }
  if(RESOLUTION_TYPES.includes(type)||SLIDER_TYPES.includes(type)){
    const modes=document.createElement('div');modes.className='type-switch';
    modes.setAttribute('role','group');modes.setAttribute('aria-label',t('Output type'));panel.append(modes);
    for(const name of (SLIDER_TYPES.includes(type)?['FLOAT','INT']:['INT','STRING'])){
      const choice=button(modes,name,()=>{try{changeOutputType(node,name,globalThis.LiteGraph);}
        catch(error){state.error=error.message;state.refresh();}});
      const active=node.outputs.length===1&&node.outputs[0].type===name;
      choice.classList.toggle('active',active);choice.setAttribute('aria-pressed',String(active));
    }
  }
  if(RESOLUTION_TYPES.includes(type)){
    for(const tier of RESOLUTION_TIERS){
      const fields=row();fields.classList.add('tier-row');
      const select=button(fields,tier.toUpperCase(),()=>change({value:tier}));
      renderers.push(()=>{const on=value(node,'value')===tier;select.classList.toggle('active',on);select.setAttribute('aria-pressed',String(on));});
      input(fields,tier.toUpperCase(),'value_'+tier,type==='VP_Resolution');
    }
  }
  if(type==='VP_Seed'){
    const seed=input(panel,'Seed','value',true);seed.min='0';seed.max=String(Number.MAX_SAFE_INTEGER);seed.step='1';
    const buttons=row();for(const mode of ['fixed','random']){const b=button(buttons,mode==='fixed'?'Fixed':'Random',()=>change({mode}));renderers.push(()=>{b.classList.toggle('active',value(node,'mode')===mode);b.setAttribute('aria-pressed',String(value(node,'mode')===mode));});}
    button(buttons,'New seed',()=>change({value:randomSeed(),mode:'fixed'}));
  }
  if(SLIDER_TYPES.includes(type)){
    const top=row(),slider=document.createElement('input');slider.type='range';slider.setAttribute('aria-label',t('Slider'));top.append(slider);controls.push(slider);
    const number=input(top,'Value','value',true);number.className='number';
    listen(slider,'pointerdown',start);listen(slider,'keydown',start);listen(slider,'input',()=>change({value:Number(slider.value)}));
    for(const event of ['pointerup','pointercancel','keyup','blur'])listen(slider,event,end);
    const bounds=row();for(const [field,label]of [['min','MIN'],['max','MAX'],['step','STEP']]){const holder=document.createElement('label');holder.textContent=t(label);bounds.append(holder);input(holder,label,field,true).step='any';}
    renderers.push(()=>{for(const el of [slider,number]){el.min=String(value(node,'min'));el.max=String(value(node,'max'));el.step=String(value(node,'step'));}slider.value=String(value(node,'value'));});
  }
  if(type==='VP_Prompt'){
    const text=document.createElement('textarea');text.setAttribute('aria-label',t('Prompt'));text.placeholder=t('Enter a prompt…');panel.append(text);controls.push(text);
    listen(text,'focus',start);listen(text,'blur',()=>{end();state.refresh();});
    listen(text,'compositionstart',()=>{state.composing=true;});
    listen(text,'input',()=>{if(!state.composing)change({text:text.value});});
    listen(text,'compositionend',()=>{state.composing=false;change({text:text.value});document.dispatchEvent(new CustomEvent('ps-vplugins:compositionend'));});
    renderers.push(()=>{if(!state.composing&&text.value!==value(node,'text')){const pos=text.selectionStart;text.value=String(value(node,'text')??'');if(document.activeElement===text)text.setSelectionRange(Math.min(pos,text.value.length),Math.min(pos,text.value.length));}});
  }
  if(type==='VP_Batch')for(const i of [1,2,3,4]){
    if(i===1)row();const b=button(panel.lastElementChild,String(i),()=>change({value:i}));renderers.push(()=>{b.classList.toggle('active',value(node,'value')===i);b.setAttribute('aria-pressed',String(value(node,'value')===i));});
  }
  if(isImageType(type)){
    const top=row(),select=document.createElement('select');select.setAttribute('aria-label',t('Image source'));
    for(const slot of SLOTS){const option=document.createElement('option');option.value=slot;option.textContent=slot;select.append(option);}top.append(select);controls.push(select);
    listen(select,'change',()=>{change({slot:select.value},true);state.previewFile();});renderers.push(()=>{select.value=value(node,'slot');});
    const plus=button(top,'+',upload);plus.className='plus';plus.title=t('Upload image');plus.setAttribute('aria-label',t('Upload image'));
  }
  let image=null,dimensions=null,counter=null,preview=null;
  if(media){preview=document.createElement('div');preview.className='preview';image=document.createElement('img');image.alt=t('Image preview');image.draggable=false;image.style.display='none';preview.append(image);panel.append(preview);
    const foot=document.createElement('div');foot.className='foot';counter=document.createElement('span');dimensions=document.createElement('span');foot.append(counter,dimensions);panel.append(foot);
  }
  const error=document.createElement('div');error.className='error';error.setAttribute('role','status');panel.append(error);
  const refresh=state.refresh;state.refresh=()=>{renderers.forEach(fn=>fn());controls.forEach(el=>{el.disabled=!!state.disabled||!!app.canvas?.read_only;});
    error.textContent=state.error||state.graphError||'';error.hidden=!error.textContent;
    if(dimensions)dimensions.textContent=state.image?(state.previewSize??[state.image.naturalWidth,state.image.naturalHeight]).join(' × '):'';
    refresh();};
  // Leave room for the image controls or the multi-result navigation.
  const height=media?224:{VP_Seed:145,VP_Slider:194,VP_SliderFloat:194,VP_SliderInt:194,VP_Prompt:230,VP_Batch:95,VP_Bool:70,VP_Resolution:222,VP_ResolutionString:222}[type];
  const width=media?300:330;
  const initialSize=media?[380,isImageType(type)?315:269]:[width,height];
  let files=[],index=0,navigation;
  // A panel belongs to one live node instance, not a reusable workflow node ID.
  // Vue must remount it when undo reconstructs a node with the same ID.
  const widget=node.addDOMWidget('ps_panel_'+crypto.randomUUID(),'custom',element,{
    serialize:false,hideOnZoom:false,getMinHeight:()=>height,
    ...(media?{}:{getHeight:()=>height})
  });
  // LiteGraph workflow/undo serialization checks the widget property, not options.
  widget.serialize=false;
  // A computeSize override makes the classic renderer allocate a fixed height.
  if(media)widget.computeLayoutSize=()=>({minWidth:width,minHeight:height});
  else widget.computeSize=()=>[width,height];
  // DOM controls handle their own input; the decorative canvas widget must not
  // consume native node dragging when the pointer passes through its background.
  const hitWidget=node.getWidgetOnPos;
  if(media)node.getWidgetOnPos=function(...args){
    const hit=hitWidget?.apply(this,args);
    return hit===widget?undefined:hit;
  };
  // Multiple outputs are selectable without adding a configuration surface.
  const show=()=>{if(counter)counter.textContent=files.length>1?`${index+1} / ${files.length}`:'';if(files[index])state.showPreview(files[index]);};
  return {image,width,height,initialSize,dispose(){end();abort.abort();},setResults(urls){files=urls;index=0;
    if(!navigation&&urls.length>1){navigation=row();button(navigation,'Previous image',()=>{index=(index+files.length-1)%files.length;show();});button(navigation,'Next image',()=>{index=(index+1)%files.length;show();});}
    if(navigation)navigation.hidden=urls.length<2;show();},clear(){files=[];index=0;if(counter)counter.textContent='';if(navigation)navigation.hidden=true;}};
}
