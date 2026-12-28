import { TEMPORAL_PICKER_CSS, TEMPORAL_PICKER_SOURCE } from './temporal-picker.js';

// Keep the actual form control, its accessible name, validity, constraints
// and wire value. Enhance only single-value controls with a working panel.
export const PICKER_CSS = TEMPORAL_PICKER_CSS + `
[data-bn-picker-face] {
  position:relative; display:block; min-inline-size:0; max-inline-size:100%;
}
[data-bn-picker-host]:has(> [hidden]) { display:none }
[data-bn-picker-face] > :is(input, select)[data-bn-picker-control] {
  appearance:none; min-inline-size:0; max-inline-size:100%; inline-size:100%;
  box-sizing:border-box; min-block-size:max(44px,var(--size-target-min,2.75rem));
  padding-inline-end:2.625rem; background-image:none; cursor:pointer; text-overflow:ellipsis;
}
[data-bn-picker-face] > select[data-bn-picker-control]:not([multiple]):not([size]) {background-image:none}
[data-bn-picker-face] > :is(input,select)[data-bn-picker-control] {-webkit-tap-highlight-color:transparent}
[data-bn-picker-face] > input[data-bn-picker-control]::-webkit-calendar-picker-indicator {display:none}
[data-bn-picker-face] > select[data-bn-picker-control]::picker-icon {display:none}
[data-bn-picker-face] > svg {
  position:absolute; inset-inline-end:.8rem; top:50%; transform:translateY(-50%); pointer-events:none;
  inline-size:1.125rem; block-size:1.125rem; color:var(--color-text-label-2,currentColor);
}
[data-bn-picker-face] > :disabled + svg {opacity:.6}
[data-bn-picker-face] > :disabled {cursor:default}
[data-bn-picker-control][data-bn-picker-open] {anchor-name:--bn-current-picker}
[data-bn-picker-control]:focus-visible {
  outline:2px solid var(--color-focus-ring,var(--color-tint-strong,currentColor));outline-offset:2px;
}
/* The focus stroke shares the field edge, including inside a control
   that already changes border color on focus. */
[data-bn-picker-face] > select[data-bn-picker-control]:focus-visible {outline-offset:-2px}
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
let current=null, serial=0;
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
  const label=input.labels?.[0]?.cloneNode(true);
  label?.querySelectorAll('select,input,svg,button').forEach(n=>n.remove());
  return label?.textContent?.trim() || input.name || input.type;
}
// Only the single select is a combobox. Temporal inputs keep their native
// semantics and point at a named dialog while it is open. CSS anchoring
// uses the same state for both without imposing a role on either control.
function setOpen(input,open){
  input.toggleAttribute('data-bn-picker-open',open);
  if(input.tagName==='SELECT')input.setAttribute('aria-expanded',String(open));
}
function close(restore=false){
  if(!current)return;
  const {input,panel,dispose,controls}=current;
  current=null;
  dispose.abort();
  panel.remove();
  input.removeAttribute('aria-activedescendant');
  if(controls===null)input.removeAttribute('aria-controls');
  else input.setAttribute('aria-controls',controls);
  setOpen(input,false);
  if(restore && input.isConnected)input.focus({preventScroll:true});
}
function position({panel,input}){
  if(!input.isConnected || !input.getClientRects().length || input.matches(':disabled,[readonly]')){
    close();return;
  }
  const b=input.getBoundingClientRect(), v=window.visualViewport;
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
    input.setAttribute('aria-activedescendant',node.id);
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
function open(input,event){
  if(current?.input===input){close(true);return}
  close();
  input.focus({preventScroll:true});
  const panel=doc.createElement('div'), select=input.tagName==='SELECT';
  const state={input,panel,dispose:new AbortController(),controls:input.getAttribute('aria-controls')};
  const {signal}=state.dispose;
  current=state;
  panel.dataset.bn='picker-panel';
  if(input.type==='datetime-local')panel.setAttribute('data-date-time','');
  panel.id='bn-picker-'+(++serial);
  panel.setAttribute('role',select?'listbox':'dialog');
  panel.setAttribute('aria-label',nameOf(input));
  setOpen(input,true);
  input.setAttribute('aria-controls',panel.id);
  if(typeof panel.showPopover==='function')panel.setAttribute('popover','manual');
  (input.closest('dialog[open]')||doc.body).append(panel);
  if(panel.hasAttribute('popover')){
    try{panel.showPopover({source:input})}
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
  return el?.matches?.(selector) && el.hasAttribute('data-bn-picker-control') &&
    !el.matches(':disabled,[readonly]') ? el : null;
}
doc.addEventListener('pointerdown',e=>{
  if(current&&!current.panel.contains(e.target)&&current.input!==e.target)close();
  // WebKit suppresses the tap's click if touch pointerdown is cancelled.
  // Cancel the compatibility mousedown and click instead.
  if(e.pointerType!=='touch' && e.button===0 && control(e.target))e.preventDefault();
},true);
doc.addEventListener('mousedown',e=>{
  if(e.button===0 && control(e.target))e.preventDefault();
},true);
doc.addEventListener('click',e=>{
  const input=control(e.target);
  if(input){e.preventDefault();open(input,e)}
},true);
doc.addEventListener('focusin',e=>{
  if(current&&current.input!==e.target&&!current.panel.contains(e.target))close();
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
    e.preventDefault();e.stopPropagation();open(input,e);
  }
},true);
doc.addEventListener('reset',()=>close(),true);
doc.addEventListener('submit',()=>close(),true);
function enhance(input){
  if(input.closest('[data-bn="picker-panel"]'))return;
  // A responsive host can detach a select to display tabs, then mount
  // the same element in a new position. Only an intact face can be reused.
  if(input.hasAttribute('data-bn-picker-control') && input.parentElement?.hasAttribute('data-bn-picker-face'))return;
  const single=input.tagName==='SELECT';
  if(!single&&input.type==='text'){
    const hint={date:'YYYY-MM-DD',time:'HH:mm','datetime-local':'YYYY-MM-DDTHH:mm'};
    if(!input.placeholder)input.placeholder=hint[input.getAttribute('type')]||'';
    return;
  }
  const parent=input.parentElement;
  if(!parent)return;
  const existing=parent.matches('[data-bn="select"][data-variant="native"],[data-bn-picker-face]');
  const face=existing?parent:doc.createElement('span');
  if(!existing){
    const focused=doc.activeElement===input;
    face.setAttribute('data-bn-picker-host','');
    input.before(face);face.append(input);
    if(focused)input.focus({preventScroll:true});
  }
  face.setAttribute('data-bn-picker-face','');
  input.setAttribute('data-bn-picker-control','');
  input.setAttribute('aria-haspopup',single?'listbox':'dialog');
  setOpen(input,false);
  if(!single)input.setAttribute('aria-keyshortcuts','Alt+ArrowDown');
  if(!face.querySelector('svg'))face.append(icon(single?'down':input.type==='time'?'clock':'calendar'));
}
function scan(root){
  if(root.matches?.(selector))enhance(root);
  root.querySelectorAll?.(selector).forEach(enhance);
}
function mount(){
  if(doc.documentElement.hasAttribute('data-bn-pickers'))return;
  doc.documentElement.setAttribute('data-bn-pickers','');
  scan(doc);
  const observer=new MutationObserver(changes=>{
    for(const change of changes){
      const parent=change.target;
      if(parent.isConnected && parent.hasAttribute?.('data-bn-picker-host') &&
         !parent.querySelector(':scope > [data-bn-picker-control]'))parent.remove();
      for(const node of change.addedNodes)if(node.nodeType===1&&node.isConnected)scan(node);
      if(current&&current.input.contains(change.target))close();
    }
    if(current&&(!current.input.isConnected||current.input.matches(':disabled,[readonly]')||
        !current.input.getClientRects().length))close();
  });
  observer.observe(doc.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','disabled','readonly']});
}
if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',mount,{once:true});
else mount();
})();`;
