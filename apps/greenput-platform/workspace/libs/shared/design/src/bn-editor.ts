/** A reflowing editor with a side-by-side summary and grouped actions. */
export const BN_EDITOR_CSS = `
[data-bn-settings],[data-bn-settings-panel],[data-bn-settings-tabs],[data-bn-editor],[data-bn-editor] *{min-inline-size:0}
[data-bn-settings-panel]:has([data-bn-editor]){align-content:start;align-self:start}
[data-bn-editor]{container-type:inline-size;display:grid;gap:var(--gp-space-5);overflow-wrap:anywhere}
[data-bn-editor] :is(h2,h3,p,ul,ol){margin:0}
[data-bn-editor] [hidden]{display:none}
[data-bn-editor] :is(form,section,aside,header,fieldset){display:grid;align-content:start;gap:var(--gp-space-3)}
[data-bn-editor] fieldset{margin:0;padding:0;border:0}
[data-bn-editor] [data-bn-editor-body]{display:grid;gap:var(--gp-space-5);align-items:start}
[data-bn-editor] [data-bn-editor-actions]{display:flex;align-items:center;flex-wrap:wrap;gap:var(--gp-space-2)}
[data-bn-editor] :is([data-bn-button],input){min-height:44px;max-width:100%;font-size:1rem}
[data-bn-editor] input:not([type=checkbox]){inline-size:100%}
[data-bn-editor] :is(iframe,textarea,select,pre){max-inline-size:100%;box-sizing:border-box}
[data-bn-editor] pre{white-space:pre-wrap;overflow-wrap:anywhere}
[data-bn-editor-group]{border-block-start:1px solid var(--gp-rule)}
[data-bn-editor-group]>summary{display:list-item;padding-block:var(--gp-space-3);font-weight:600;cursor:pointer;min-block-size:44px}
[data-bn-editor-group]>section{padding-block-end:var(--gp-space-3)}
[data-bn-editor-group] [data-bn-editor-group]{margin-block-start:var(--gp-space-3)}
[data-bn-editor] [data-bn-editor]:has(>[data-bn-editor-group]){gap:var(--gp-space-2)}
[data-bn-editor] iframe{border:0}
[data-bn-editor] [data-bn-editor-row]{display:flex;flex-wrap:wrap;align-items:end;gap:var(--gp-space-2)}
[data-bn-editor-row]>[data-bn-field]{flex:1 1 12rem}
[data-bn-editor] [data-bn-editor-list]{display:grid;list-style:none;padding:0;gap:var(--gp-space-3)}
[data-bn-editor-list]>li{display:grid;gap:var(--gp-space-1);padding-block:var(--gp-space-3);border-block-start:1px solid var(--gp-rule)}
[data-bn-editor-list] button[data-bn-button]{padding-inline:.6rem;font-size:var(--gp-text-sm)}
[data-bn-editor] aside{background:var(--gp-surface-sunk);border:1px solid var(--gp-rule);padding:var(--gp-space-4);border-radius:var(--gp-radius-lg)}
[data-bn-editor] aside ul{padding-inline-start:1.15rem;line-height:1.6}
[data-bn-editor] [data-bn-kicker]{font:600 var(--gp-text-sm)/1.35 var(--gp-font-body,inherit);color:var(--gp-text-muted)}
[data-bn-editor] [data-bn-secondary]{color:var(--gp-text-muted);line-height:1.5}
[data-bn-editor] a{color:var(--gp-primary-text);text-underline-offset:.2em;display:inline-flex;align-items:center;min-block-size:44px}
[data-bn-editor] [role=alert]{color:var(--gp-danger-text,var(--gp-text));font-weight:600}
@container(min-width:43rem){[data-bn-editor-body]{grid-template-columns:minmax(0,1.45fr) minmax(0,1fr)}}
@media(max-width:40rem){[data-bn-settings-panel]:has([data-bn-editor]){padding:var(--gp-space-3)}}
`;
