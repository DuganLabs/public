import { TEMPORAL_PICKER_CSS, TEMPORAL_PICKER_SOURCE } from './temporal-picker.js';

// Keep the actual form control, its accessible name, validity, constraints
// and wire value. Enhance only single-value controls with a working panel.
export const PICKER_CSS = TEMPORAL_PICKER_CSS + `
[data-bn-picker-face] {
  position:relative; display:block; min-inline-size:0; max-inline-size:100%;
}
[data-bn-picker-host]:has(> [hidden]) { display:none }
/* The backing field still validates and submits but has no native picker hit box. */
[data-bn-picker-face] > [data-bn-picker-control][inert],
[data-bn-picker-face][data-bn-multiline] > select[data-bn-picker-control][inert] + span[aria-hidden="true"] {display:none}
[data-bn-picker-face] > svg {
  position:absolute; z-index:1; inset-inline-end:.8rem; top:50%; transform:translateY(-50%);
  pointer-events:none; inline-size:1.125rem; block-size:1.125rem;
  color:var(--color-text-label-2,currentColor);
}
[data-bn-picker-face] > :disabled + svg {opacity:.6}
[data-bn-picker-face] > button[data-bn-picker-trigger] {
  all:unset; --picker-face-ready:1; position:relative; display:block; box-sizing:border-box;
  inline-size:100%; min-block-size:max(44px,var(--size-target-min,2.75rem));
  padding-block:.625rem; padding-inline:.75rem 2.625rem; text-align:start; font:inherit; color:inherit; cursor:pointer;
  border:1px solid var(--gp-border-control,var(--color-border-separator,GrayText));
  border-radius:var(--radius-control,var(--size-radius-sm,.5rem));
  background:var(--color-fill-tertiary,var(--color-fill-3,Field));
  -webkit-tap-highlight-color:transparent;
}
[data-bn-picker-face] > button[data-bn-picker-trigger]:disabled {opacity:.65;cursor:default}
[data-bn-picker-face] > button[data-bn-picker-trigger][aria-invalid="true"] {
  border-color:var(--color-danger-border,var(--color-danger,Mark));
}
[data-bn-picker-trigger] > [data-bn-picker-value] {
  display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; pointer-events:none;
}
[data-bn-multiline] > [data-bn-picker-trigger] > [data-bn-picker-value] {
  white-space:normal; overflow-wrap:anywhere;
}
[data-bn-picker-face] > button[data-bn-picker-trigger][data-bn-picker-open] {anchor-name:--bn-current-picker}
[data-bn-picker-face] > button[data-bn-picker-trigger]:focus-visible {
  outline:2px solid var(--color-focus-ring,var(--color-tint-strong,currentColor));outline-offset:-2px;
}
[data-bn="picker-panel"] {
  --picker-accent:var(--glass-ink,var(--color-tint-strong,var(--color-text-link,currentColor)));
  --picker-rule:var(--glass-rim,var(--color-border,var(--color-border-separator,GrayText)));
  --picker-fill:var(--glass-fill,var(--color-tint-fill,var(--color-fill-3,Canvas)));
  position:fixed; inset:auto; margin:0; padding:.375rem; box-sizing:border-box;
  /* Read final geometry even when a host changes transition durations. */
  transition-property:none;
  border:1px solid var(--picker-rule); border-radius:var(--size-radius-lg,1rem);
  background:var(--glass-surface,var(--color-surface,var(--color-background-grouped-2,Canvas)));
  color:var(--glass-ink,var(--color-text-label,CanvasText)); font:inherit; font-family:var(--glass-sans,inherit); line-height:1.35;
  text-align:start; box-shadow:var(--glass-lift,0 .5rem 2rem rgb(0 0 0 / .16));
  z-index:2147483646; overflow:auto; overscroll-behavior:contain;
  max-inline-size:calc(100vw - 1rem); max-block-size:min(28rem, calc(100vh - 1rem));
  max-block-size:min(28rem, calc(100dvh - 1rem));
}
[data-bn="picker-panel"][role="dialog"] {inline-size:21rem;padding:.75rem;max-block-size:calc(100vh - 1rem);max-block-size:calc(100dvh - 1rem)}
[data-bn="picker-panel"][data-placement="anchor"] {
  position-anchor:--bn-current-picker;
  top:calc(anchor(bottom) + .375rem);left:anchor(left);
  position-try-fallbacks:flip-block,flip-inline,flip-block flip-inline;
}
[data-bn="picker-panel"] [role="option"] {
  display:flex; align-items:center; justify-content:space-between; gap:.625rem;
  min-block-size:max(44px,2.75rem); padding:.5rem .75rem; border-radius:.625rem;
  box-sizing:border-box; overflow-wrap:anywhere; cursor:pointer; font-size:1rem;
}
[data-bn="picker-panel"] [role="option"] svg {flex:none;color:var(--picker-accent)}
[data-bn="picker-panel"] [role="option"][aria-selected="true"] {font-weight:600}
[data-bn="picker-panel"] [data-option-label] {
  display:flex; flex:1; min-inline-size:0; align-items:baseline; flex-wrap:wrap; gap:.125rem .75rem;
}
[data-bn="picker-panel"] [data-option-label] small {
  color:var(--glass-muted,var(--color-text-label-2,currentColor)); font-size:.875rem; font-weight:400;
}
[data-bn="picker-panel"] [data-option-label="inline"] small {margin-inline-start:auto}
[data-bn="picker-panel"] [data-option-label="stack"] {display:grid; font-weight:600}
[data-bn="picker-panel"] [role="option"][aria-disabled="true"] {color:var(--color-text-label-2,GrayText);cursor:default}
[data-bn="picker-panel"] [role="group"] > small {display:block;color:var(--color-text-label-2);font-weight:600;padding:.625rem .75rem .25rem}
[data-bn="picker-panel"] [role="option"][data-active] {background:var(--picker-fill)}
[data-bn="picker-panel"][data-keyboard] [role="option"][data-active] {box-shadow:inset 0 0 0 2px var(--picker-accent)}
@media(hover:hover) {
  [data-bn="picker-panel"] [role="option"]:not([aria-disabled]):hover {background:var(--picker-fill)}
}
@media(forced-colors:active){
  [data-bn="picker-panel"] [role="option"][data-active]{outline:2px solid Highlight;outline-offset:-2px}
  [data-bn="picker-panel"]{border-color:CanvasText}
}
`;

// Both Worker and static hosts emit the same trusted, self-contained browser
// program. No interpolation of submitted values, markup or tenant data.
export const bnPickerSource = () => String.raw`;(function installBaseNativePickers(){
'use strict';
` + TEMPORAL_PICKER_SOURCE + String.raw`
const selector='select:not([multiple]):not([size]),input[type="date"],input[type="time"],input[type="datetime-local"]';
const doc=document;
if(doc.documentElement.hasAttribute('data-bn-pickers') || !('inert' in HTMLElement.prototype))return;
doc.documentElement.setAttribute('data-bn-pickers','');
const fields=new WeakMap(),triggers=new WeakMap(),unavailable=new WeakSet();
let current=null, serial=0;
const temporalPrompt={date:'Choose a date',time:'Choose a time','datetime-local':'Choose a date and time'};
function icon(name){
  const ns='http://www.w3.org/2000/svg', svg=doc.createElementNS(ns,'svg'), use=doc.createElementNS(ns,'use');
  for(const [key,value] of Object.entries({viewBox:'0 0 24 24',width:'18',height:'18',fill:'none',stroke:'currentColor','stroke-width':'2','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false'}))svg.setAttribute(key,value);
  use.setAttribute('href','#bn-icon-'+name);
  svg.append(use);
  return svg;
}
function nameOf(input){
  const refs=(input.getAttribute('aria-labelledby')||'').split(/\s+/).map(id=>doc.getElementById(id)?.textContent).filter(Boolean).join(' ');
  if(refs)return refs;
  if(input.getAttribute('aria-label'))return input.getAttribute('aria-label');
  const label=(fields.get(input)?.labels[0]?.node || input.labels?.[0])?.cloneNode(true);
  label?.querySelectorAll('select,input,svg,button,[aria-hidden="true"],[data-bn-picker-error]').forEach(n=>n.remove());
  return label?.textContent?.trim() || input.name || input.type;
}
function setOpen(trigger,open){
  trigger.toggleAttribute('data-bn-picker-open',open);
  if(trigger.getAttribute('role')==='combobox')trigger.setAttribute('aria-expanded',String(open));
}
function close(restore=false){
  if(!current)return;
  const {entry,trigger,panel,dispose}=current;
  current=null;
  dispose.abort();
  panel.remove();
  trigger.removeAttribute('aria-activedescendant');
  setOpen(trigger,false);
  sync(entry);
  if(restore && trigger.isConnected)trigger.focus({preventScroll:true});
}
function position({panel,input,trigger}){
  if(!input.isConnected || !trigger.getClientRects().length ||
      input.matches(':disabled,[readonly]')){
    close();return;
  }
  const b=trigger.getBoundingClientRect(), v=window.visualViewport;
  const x=(v?.offsetLeft||0)+8,y=(v?.offsetTop||0)+8;
  const width=(v?.width||innerWidth)-16, height=(v?.height||innerHeight)-16;
  const style=panel.style;
  style.left='';style.top='';style.maxWidth=width+'px';
  if(input.tagName==='SELECT'){
    style.width=Math.max(b.width,232)+'px';
    // Keep the trigger visible on long lists. Only overlap it on very
    // short viewports where neither side has room for three choices.
    const room=Math.floor(Math.max(b.top-y,y+height-b.bottom)-6);
    style.maxHeight='min(28rem, '+(room>=146?Math.min(room,height):height)+'px)';
  }else style.maxHeight=height+'px';
  if(CSS.supports('position-anchor','--bn-current-picker') && CSS.supports('top','anchor(bottom)') && CSS.supports('position-try-fallbacks','flip-block')){
    panel.dataset.placement='anchor';
    const p=panel.getBoundingClientRect();
    if(p.left>=x-1&&p.right<=x+width+1&&p.top>=y-1&&p.bottom<=y+height+1&&
      (Math.abs(p.top-b.bottom)<=9 || Math.abs(p.bottom-b.top)<=9))return;
  }
  // Clamp the same panel to the visible viewport if anchors are unsupported,
  // a zoomed window clips it, or neither side has enough space.
  panel.dataset.placement='viewport';
  const w=panel.offsetWidth,h=panel.offsetHeight;
  const left=getComputedStyle(input).direction==='rtl'?b.right-w:b.left;
  const top=b.bottom+6+h<=y+height?b.bottom+6:b.top-6-h>=y?b.top-6-h:y+(height-h)/2;
  style.left=Math.max(x,Math.min(left,x+width-w))+'px';
  style.top=Math.max(y,Math.min(top,y+height-h))+'px';
}
// Keep the active item clear of the panel edge without moving the page or
// the dialog that owns the picker.
function reveal(panel,node){
  if(!panel.contains(node))return;
  const box=node.getBoundingClientRect(),p=panel.getBoundingClientRect();
  if(box.bottom>p.bottom-6)panel.scrollTop+=box.bottom-p.bottom+6;
  else if(box.top<p.top+6)panel.scrollTop+=box.top-p.top-6;
}
function choices(state,commit){
  const {input,panel}=state;
  const entries=[], groups=new Map();
  let active=-1, prefix='', time=0;
  const move=(index)=>{
    if(!entries.length)return;
    entries[active]?.node.removeAttribute('data-active');
    active=Math.min(entries.length-1,Math.max(0,index));
    const {node}=entries[active];node.setAttribute('data-active','');
    state.trigger.setAttribute('aria-activedescendant',node.id);
    reveal(panel,node);
  };
  for(const option of input.options){
    const group=option.closest('optgroup');
    if(option.hidden || group?.hidden)continue;
    let parent=panel;
    if(group){
      if(!groups.has(group)){
        const container=doc.createElement('div'), title=doc.createElement('small');
        container.setAttribute('role','group');container.setAttribute('aria-label',group.label);
        title.textContent=group.label;title.setAttribute('aria-hidden','true');
        container.append(title);groups.set(group,container);panel.append(container);
      }
      parent=groups.get(group);
    }
    const node=doc.createElement('div');
    node.id=panel.id+'-item-'+option.index;
    node.setAttribute('role','option');
    node.setAttribute('aria-selected',String(option.selected));
    const {bnOptionTitle:title,bnOptionDetail:secondary}=option.dataset;
    if(title && secondary){
      const label=doc.createElement('span'), detail=doc.createElement('small');
      label.setAttribute('data-option-label',option.hasAttribute('data-bn-option-stacked')?'stack':'inline');
      label.textContent=title;
      detail.textContent=secondary;
      label.append(detail);node.append(label);
      node.setAttribute('aria-label',option.label);
    }else node.textContent=option.label;
    if(option.selected)node.append(icon('check'));
    parent.append(node);
    if(option.disabled||group?.disabled){node.setAttribute('aria-disabled','true');continue;}
    const index=entries.length;
    const terms=[option.label,secondary].filter(Boolean).map(text=>text.toLocaleLowerCase());
    entries.push({node,option,terms});
    node.addEventListener('click',()=>commit(option));
    if(option.selected)active=index;
  }
  if(!entries.length){
    const empty=doc.createElement('div');empty.textContent='No available choices';
    empty.setAttribute('role','status');panel.append(empty);
  }
  const match=(text,start)=>{
    for(let i=0;i<entries.length;i++){
      const j=(start+i)%entries.length;
      if(entries[j].terms.some(term=>term.startsWith(text))){move(j);return true}
    }
    return false;
  };
  state.key=e=>{
    const key=e.key;
    if(key==='Tab'){close();return}
    if(e.isComposing||e.metaKey||e.ctrlKey)return;
    const now=Date.now();
    if(now-time>=650||key.startsWith('Arrow')||['Home','End','PageDown','PageUp'].includes(key))prefix='';
    panel.setAttribute('data-keyboard','');
    if(key==='ArrowDown'||key==='ArrowUp')move(active+(key==='ArrowDown'?1:-1));
    else if(key==='Home'||key==='End')move(key==='Home'?0:entries.length-1);
    else if(key==='PageDown'||key==='PageUp')move(active+(key==='PageDown'?5:-5));
    // A space inside a name is search text. Only explicit confirmation
    // may update the underlying select or run dependent change handlers.
    else if(key==='Enter'||(key===' '&&!prefix)){if(entries[active])commit(entries[active].option)}
    else if(key.length===1&&!e.altKey&&!e.metaKey&&!e.ctrlKey){
      const letter=key.toLocaleLowerCase();
      if(prefix && match(prefix+letter,Math.max(active,0)))prefix+=letter;
      else if(!prefix||prefix===letter){match(letter,active+1);prefix=letter}
      time=now;
    }else return;
    e.preventDefault();e.stopPropagation();
  };
  state.activate=()=>move(active);
  // Keep virtual focus on the combobox while the list is being read.
  panel.addEventListener('mousedown',e=>e.preventDefault());
}
function open(entry,event){
  const {input,trigger}=entry;
  if(current?.input===input){close(true);return}
  close();
  trigger.focus({preventScroll:true});
  const panel=doc.createElement('div'), select=input.tagName==='SELECT';
  const state={entry,input,trigger,panel,dispose:new AbortController()};
  const {signal}=state.dispose;
  current=state;
  panel.dataset.bn='picker-panel';
  if(input.type==='datetime-local')panel.setAttribute('data-date-time','');
  panel.id='bn-picker-'+(++serial);
  panel.setAttribute('role',select?'listbox':'dialog');
  panel.setAttribute('aria-label',nameOf(input));
  setOpen(trigger,true);
  trigger.setAttribute('aria-controls',panel.id);
  if(typeof panel.showPopover==='function')panel.setAttribute('popover','manual');
  (input.closest('dialog[open]')||doc.body).append(panel);
  if(panel.hasAttribute('popover')){
    try{panel.showPopover({source:trigger})}
    catch{panel.removeAttribute('popover')}
  }
  const commit=value=>{
    if(current!==state)return;
    if(!input.isConnected||input.matches(':disabled,[readonly]')){close();return}
    const before=select?input.selectedIndex:input.value;
    if(select){
      if(value.closest('select')!==input||value.matches(':disabled')||value.hidden||value.closest('optgroup')?.hidden){close(true);return}
      input.selectedIndex=value.index;
    }else input.value=value;
    close(true);
    if(before!==(select?input.selectedIndex:input.value)){
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.dispatchEvent(new Event('change',{bubbles:true}));
    }
  };
  let initial;
  if(select){
    if(event.type==='keydown')panel.setAttribute('data-keyboard','');
    choices(state,commit);
  }
  else initial=renderTemporalPicker({input,panel,commit,cancel:()=>close(true),icon});
  position(state);
  if(!current)return;
  if(select)state.activate();
  else {
    initial?.focus({preventScroll:true});
    // After a tap, Alt+Down can leave the browser in pointer modality.
    // Only bridge that first keyboard focus. Never change page-wide focus rules.
    if(event.type==='keydown'&&initial===doc.activeElement&&!initial.matches(':focus-visible')){
      initial.setAttribute('data-keyboard-open','');
      const clear=()=>initial.removeAttribute('data-keyboard-open');
      initial.addEventListener('blur',clear,{once:true,signal});
      panel.addEventListener('pointerdown',clear,{once:true,capture:true,signal});
    }
    reveal(panel,doc.activeElement);
  }
  if(select && event?.key && !['Enter',' ','ArrowUp','ArrowDown'].includes(event.key))state.key(event);
  let frame=0,resized=false;
  const refresh=e=>{
    if(e.type==='resize')resized=true;
    if(!frame)frame=requestAnimationFrame(()=>{
      frame=0;
      if(current!==state)return;
      position(state);
      // Rotation and the on-screen keyboard can hide current focus. Ordinary
      // scrolling must leave the user's chosen part of the panel in view.
      if(resized&&current===state)reveal(panel,select?panel.querySelector('[data-active]'):doc.activeElement);
      resized=false;
    });
  };
  window.addEventListener('resize',refresh,{signal});
  window.visualViewport?.addEventListener('resize',refresh,{signal});
  window.visualViewport?.addEventListener('scroll',refresh,{signal});
  doc.addEventListener('scroll',e=>{if(!panel.contains(e.target))refresh(e)},{capture:true,signal});
}
function control(el){
  const entry=triggers.get(el);
  return entry && !entry.input.matches(':disabled,[readonly]') ? entry.input : null;
}
doc.addEventListener('pointerdown',e=>{
  if(current&&!current.panel.contains(e.target)&&current.trigger!==e.target&&
     current.trigger!==e.target.closest?.('label')?.control)close();
},true);
doc.addEventListener('click',e=>{
  // A label added after mounting can still refer to the field. Route that
  // click too, without stealing events from interactive label descendants.
  const label=e.target.closest?.('label');
  const source=control(e.target) || (fields.has(e.target) ? e.target :
    !e.target.closest?.('a,button,input,select,textarea,[contenteditable]') && label?.control);
  const entry=fields.get(source);
  if(!entry)return;
  e.preventDefault();
  if(control(entry.trigger))open(entry,e);
},true);
doc.addEventListener('focusin',e=>{
  if(current&&current.trigger!==e.target&&!current.panel.contains(e.target))close();
  const entry=triggers.get(e.target);
  if(entry)sync(entry);
},true);
doc.addEventListener('keydown',e=>{
  const input=control(e.target);
  if(current){
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true);return}
    if(input===current.input&&current.key){current.key(e);return}
    if(e.key==='Tab'&&current.panel.contains(e.target)){
      const items=[...current.panel.querySelectorAll('button,input,select,[tabindex]')].filter(n=>!n.disabled&&n.tabIndex>=0&&n.getClientRects().length);
      if(e.target===items[e.shiftKey?0:items.length-1]){
        e.preventDefault();close(true);
      }
    }
    return;
  }
  if(!input||e.metaKey||e.ctrlKey||e.isComposing)return;
  if(['Enter',' '].includes(e.key)||e.altKey&&e.key==='ArrowDown'||input.tagName==='SELECT'&&
    (['ArrowDown','ArrowUp','Home','End','PageUp','PageDown'].includes(e.key)||e.key.length===1)){
    e.preventDefault();e.stopPropagation();open(fields.get(input),e);
  }
},true);
function copy(node,name,value){
  if(value===null||value==='')node.removeAttribute(name);
  else if(node.getAttribute(name)!==value)node.setAttribute(name,value);
}
function sync(entry){
  const {input,trigger,value}=entry;
  const single=input.tagName==='SELECT';
  if(trigger.disabled!==input.disabled)trigger.disabled=input.disabled;
  copy(trigger,'aria-labelledby',input.getAttribute('aria-labelledby'));
  copy(trigger,'aria-label',nameOf(input));
  if(current?.entry!==entry)copy(trigger,'aria-controls',input.getAttribute('aria-controls'));
  const required=input.required?'true':input.getAttribute('aria-required');
  if(single)copy(trigger,'aria-required',required);
  if(entry.error && (input.validity.valid||!input.willValidate)){
    entry.error.remove();entry.error=null;
  }else if(entry.error && entry.error.textContent!==input.validationMessage){
    entry.error.textContent=input.validationMessage;
  }
  copy(trigger,'aria-invalid',entry.error?'true':input.getAttribute('aria-invalid'));
  // Buttons do not support aria-required. Include the required state in the accessible description.
  copy(trigger,'aria-describedby',[value.id,required==='true'?entry.requiredHint?.id:null,input.getAttribute('aria-describedby'),entry.error?.id].filter(Boolean).join(' '));
  let text=single?input.selectedOptions[0]?.label:input.value;
  if(!single && text){
    // Format the local wall-clock value without a time-zone shift.
    const date=input.type!=='time',time=input.type!=='date';
    const stamp=new Date((date?text:'1970-01-01T'+text)+(time?'':'T00:00')+'Z');
    if(Number.isFinite(+stamp)){
      const options={timeZone:'UTC',...(date?{year:'numeric',month:'long',day:'numeric'}:{}),
        ...(time?{hour:'numeric',minute:'numeric',...(text.split(':').length>2?{second:'numeric'}:{})}:{})};
      try{text=stamp.toLocaleString(input.closest('[lang]')?.lang||undefined,options)}catch{}
    }
  }
  const display=text||(!single && (input.getAttribute('placeholder')||temporalPrompt[input.type]))||'';
  if(value.textContent!==display)value.textContent=display;
}
function refreshField(e){
  const entry=fields.get(e.target);
  if(entry)sync(entry);
}
function mirrorValue(entry){
  const {input}=entry;
  const single=input.tagName==='SELECT';
  const prototype=single?HTMLSelectElement.prototype:HTMLInputElement.prototype;
  const restore=[];
  const install=(key,descriptor,member,update)=>{
    Object.defineProperty(input,key,{...descriptor,[member]:update,configurable:true});
    restore.push(()=>{
      if(Object.getOwnPropertyDescriptor(input,key)?.[member]===update)delete input[key];
    });
  };
  // Programmatic assignments, native steps and application writes do not emit change.
  for(const key of single?['value','selectedIndex']:['value','valueAsDate','valueAsNumber']){
    if(Object.hasOwn(input,key))continue;
    const descriptor=Object.getOwnPropertyDescriptor(prototype,key);
    if(!descriptor?.set)continue;
    install(key,descriptor,'set',function(value){descriptor.set.call(this,value);if(this===input)sync(entry)});
  }
  if(!single)for(const key of ['stepUp','stepDown']){
    if(Object.hasOwn(input,key))continue;
    const descriptor=Object.getOwnPropertyDescriptor(prototype,key);
    if(typeof descriptor?.value!=='function')continue;
    install(key,descriptor,'value',function(...args){
      const result=descriptor.value.apply(this,args);
      if(this===input)sync(entry);
      return result;
    });
  }
  return ()=>restore.forEach(remove=>remove());
}
doc.addEventListener('input',refreshField,true);
doc.addEventListener('change',refreshField,true);
doc.addEventListener('invalid',e=>{
  const entry=fields.get(e.target);
  if(!entry)return;
  // Inert controls still participate in constraint validation. Present the
  // browser's localized error at the trigger instead of focusing the field.
  e.preventDefault();
  const {input,trigger,face}=entry;
  if(!entry.error){
    entry.error=doc.createElement('small');
    entry.error.id='bn-picker-error-'+(++serial);
    entry.error.setAttribute('data-bn-picker-error','');
    entry.error.setAttribute('role','alert');
    face.after(entry.error);
  }
  entry.error.textContent=input.validationMessage;
  sync(entry);
  if(!input.form || [...input.form.elements].find(n=>n.willValidate&&!n.validity.valid)===input)trigger.focus();
},true);
doc.addEventListener('reset',e=>{
  close();
  queueMicrotask(()=>{
    if(e.defaultPrevented)return;
    for(const input of e.target.elements){
      const entry=fields.get(input);
      if(entry){entry.error?.remove();entry.error=null;sync(entry)}
    }
  });
},true);
doc.addEventListener('submit',()=>close(),true);
function detach(entry){
  const {input,face,trigger,created,graphic,hidden,tab}=entry;
  if(current?.entry===entry)close();
  fields.delete(input);triggers.delete(trigger);
  entry.restoreValue?.();
  for(const {node,original} of entry.labels){
    if(node.htmlFor===trigger.id)copy(node,'for',original);
  }
  trigger.remove();graphic?.remove();entry.error?.remove();
  input.inert=false;
  input.removeAttribute('data-bn-picker-control');
  copy(input,'aria-hidden',hidden);
  copy(input,'tabindex',tab);
  if(created)face.replaceWith(...face.childNodes);
  else if(!entry.hadFace)face.removeAttribute('data-bn-picker-face');
}
function enhance(input){
  let entry=fields.get(input);
  const eligible=input.isConnected && input.matches(selector) && !input.matches('[readonly],[hidden]') &&
    !input.closest('[data-bn="picker-panel"],[data-bn-picker="native"]');
  if(entry){
    if(eligible && input.parentElement===entry.face && entry.trigger.parentElement===entry.face && entry.type===input.type){
      sync(entry);return;
    }
    detach(entry);
  }
  if(!eligible||input.inert||unavailable.has(input))return;
  const single=input.tagName==='SELECT';
  if(!single&&!['date','time','datetime-local'].includes(input.type)){
    const hint={date:'YYYY-MM-DD',time:'HH:mm','datetime-local':'YYYY-MM-DDTHH:mm'};
    if(!input.placeholder)input.placeholder=hint[input.getAttribute('type')]||'';
    return;
  }
  const parent=input.parentElement;
  if(!parent)return;
  const focused=doc.activeElement===input;
  const created=!parent.matches('[data-bn="select"][data-variant="native"],[data-bn-picker-face]');
  const face=created?doc.createElement('span'):parent;
  const trigger=doc.createElement('button'),value=doc.createElement('span');
  trigger.type='button';
  trigger.id='bn-picker-trigger-'+(++serial);
  trigger.setAttribute('data-bn-picker-trigger','');
  trigger.setAttribute('aria-haspopup',single?'listbox':'dialog');
  if(single)trigger.setAttribute('role','combobox');
  else trigger.setAttribute('aria-keyshortcuts','Alt+ArrowDown');
  setOpen(trigger,false);
  if(input.hasAttribute('tabindex'))trigger.tabIndex=input.tabIndex;
  value.id='bn-picker-value-'+(++serial);
  value.setAttribute('data-bn-picker-value','');
  trigger.append(value);
  const requiredHint=single?null:doc.createElement('span');
  if(requiredHint){
    requiredHint.id=value.id+'-required';requiredHint.hidden=true;requiredHint.textContent='Required';
    trigger.append(requiredHint);
  }
  const labels=Array.from(input.labels||[],node=>({node,original:node.getAttribute('for')}));
  entry={input,trigger,face,created,value,requiredHint,labels,type:input.type,hadFace:face.hasAttribute('data-bn-picker-face'),
    hidden:input.getAttribute('aria-hidden'),tab:input.getAttribute('tabindex')};
  sync(entry);
  if(created){
    face.setAttribute('data-bn-picker-host','');
    input.before(face);face.append(input);
  }
  face.setAttribute('data-bn-picker-face','');
  if(!face.querySelector('svg')){
    entry.graphic=icon(single?'down':input.type==='time'?'clock':'calendar');
    face.append(entry.graphic);
  }
  face.append(trigger);
  // Only retire the native interaction once both the button and its sheet
  // are available. A missing stylesheet must leave a usable native field.
  if(getComputedStyle(trigger).getPropertyValue('--picker-face-ready').trim()!=='1'){
    unavailable.add(input);detach(entry);
    if(focused)input.focus({preventScroll:true});
    return;
  }
  fields.set(input,entry);triggers.set(trigger,entry);
  for(const {node} of labels)node.htmlFor=trigger.id;
  input.setAttribute('data-bn-picker-control','');
  input.inert=true;
  entry.restoreValue=mirrorValue(entry);
  input.tabIndex=-1;
  if(focused)trigger.focus({preventScroll:true});
  input.setAttribute('aria-hidden','true');
}
function scan(root){
  if(root.matches?.(selector))enhance(root);
  root.querySelectorAll?.(selector).forEach(enhance);
}
function mount(){
  scan(doc);
  const observer=new MutationObserver(changes=>{
    for(const change of changes){
      const parent=change.target;
      if(current&&current.input.contains(parent))close();
      if(change.type==='attributes'){
        if(change.attributeName==='data-bn-picker')scan(parent);
        else if(fields.has(parent)||parent.matches(selector))enhance(parent);
      }
      const select=parent.closest?.('select');
      if(fields.has(select))sync(fields.get(select));
      for(const node of change.removedNodes)if(node.nodeType===1){
        if(triggers.has(node))enhance(triggers.get(node).input);
        if(fields.has(node))enhance(node);
        for(const field of node.querySelectorAll('[data-bn-picker-control]'))enhance(field);
      }
      for(const node of change.addedNodes)if(node.nodeType===1&&node.isConnected)scan(node);
    }
    if(current&&(!current.input.isConnected||current.input.matches(':disabled,[readonly]')||
        !current.trigger.getClientRects().length))close();
  });
  observer.observe(doc.body,{childList:true,subtree:true,attributes:true,attributeFilter:[
    'hidden','disabled','readonly','required','multiple','size','type','data-bn-picker','selected','value',
    'aria-label','aria-labelledby','aria-required','aria-invalid','aria-describedby','placeholder','lang'
  ]});
}
if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',mount,{once:true});
else mount();
})();`;
