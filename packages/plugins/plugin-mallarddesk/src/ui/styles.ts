/** Self-contained styles on the host's theme variables, so the app looks native in any Paperclip install. */
export const styles = `
.mma{--mma-blue:#257de0;--mma-orange:#f47230;--mma-green:#00b894;display:flex;flex-direction:column;gap:24px;color:var(--foreground);font-size:14px;line-height:1.5}
.dark .mma{--mma-blue:#338ced;--mma-orange:#e76624;--mma-green:#00a888}
.mma *{box-sizing:border-box}
.mma h1{font-size:20px;font-weight:600;margin:0}.mma h2{font-size:16px;font-weight:600;margin:0}.mma p{margin:0}
.mma ul{list-style:none;margin:0;padding:0}
.mma-muted{color:var(--muted-foreground)}.mma-small{font-size:12px}.mma-error{color:var(--destructive)}
.mma-row{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.mma-between{justify-content:space-between}.mma-grow{flex:1;min-width:0}
.mma-stack{display:flex;flex-direction:column;gap:16px}.mma-tight{display:flex;flex-direction:column;gap:4px}
.mma button{font:inherit;color:inherit;cursor:pointer}.mma button:disabled{opacity:.5;cursor:default}
.mma-btn{display:inline-flex;align-items:center;gap:6px;min-height:36px;padding:0 14px;border:1px solid var(--border);border-radius:8px;background:transparent;font-weight:500;text-decoration:none;color:inherit;white-space:nowrap}
.mma-btn:hover:not(:disabled){background:var(--accent)}
.mma button.mma-primary{background:var(--primary);color:var(--primary-foreground);border-color:var(--primary)}.mma button.mma-primary:hover:not(:disabled){background:var(--primary);opacity:.9}
.mma button.mma-danger{color:var(--destructive)}.mma-sm{min-height:30px;padding:0 10px;font-size:13px}
.mma button.mma-link{background:none;border:0;padding:0;text-decoration:underline}
.mma :is(button,a,input,textarea,select,[tabindex]):focus-visible{outline:2px solid var(--ring);outline-offset:2px}
.mma :is(input,textarea,select){font:inherit;width:100%;min-height:36px;padding:7px 11px;color:inherit;background:var(--background);border:1px solid var(--input);border-radius:8px}
.mma textarea{resize:vertical}.mma select.mma-auto{width:auto}
.mma label{display:flex;flex-direction:column;gap:4px;font-weight:500}
.mma-tabs{display:flex;gap:20px;border-bottom:1px solid var(--border)}
.mma-tabs button{background:none;border:0;border-bottom:2px solid transparent;margin-bottom:-1px;padding:8px 0;font-weight:500;color:var(--muted-foreground)}
.mma-tabs button[aria-selected=true]{color:var(--foreground);border-color:var(--foreground)}
.mma-card{border:1px solid var(--border);border-radius:12px;background:var(--card);padding:20px;display:flex;flex-direction:column;gap:14px;min-width:0}
.mma-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:16px}.mma-tiles .mma-card{gap:2px}
.mma-number{font-size:30px;font-weight:600;line-height:1.2}
.mma-pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr));gap:16px}
.mma-lines>li{padding:12px 0;border-top:1px solid var(--border)}.mma-lines>li:first-child{border-top:0;padding-top:0}
.mma-text{white-space:pre-wrap;overflow-wrap:anywhere}.mma-clamp{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.mma-bar{display:grid;grid-template-columns:8rem 1fr 3rem;align-items:center;gap:12px;width:100%;padding:6px 8px;border:0;border-radius:6px;background:none;text-align:left}
.mma-bar:hover{background:var(--accent)}.mma-bar i{display:block;height:8px;border-radius:0 3px 3px 0}.mma-bar b{font-weight:400;text-align:right;color:var(--muted-foreground);font-variant-numeric:tabular-nums}
.mma-cut{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mma-chips{display:flex;flex-wrap:wrap;gap:8px}.mma-chip{border:1px solid var(--border);border-radius:999px;background:none;padding:4px 12px}.mma-chip:hover{background:var(--accent)}
.mma-split{display:flex;gap:24px;align-items:flex-start}.mma-split>nav{width:240px;flex-shrink:0}.mma-split>section{flex:1;min-width:0}
.mma-nav{display:flex;align-items:center;gap:8px;width:100%;padding:6px 12px;border:0;border-radius:6px;background:none;text-align:left}.mma-nav:hover,.mma-nav[aria-current]{background:var(--accent)}.mma-nav[aria-current]{font-weight:500}
.mma-svg{display:block;width:100%;height:auto}.mma-svg text{font-size:12px;fill:var(--muted-foreground)}
.mma-tip{position:absolute;top:0;pointer-events:none;border:1px solid var(--border);border-radius:6px;background:var(--popover);color:var(--popover-foreground);padding:4px 8px;font-size:12px}
.mma-board{display:grid;grid-template-columns:repeat(4,minmax(200px,1fr));gap:16px;overflow-x:auto;padding-bottom:4px;align-items:start}
.mma-column{background:var(--muted);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:10px;min-height:120px}
.mma-ticket{border:1px solid var(--border);border-radius:8px;background:var(--card);padding:12px;display:flex;flex-direction:column;gap:8px;overflow-wrap:anywhere}
.mma-ticket .mma-title{background:none;border:0;padding:0;text-align:left;font-weight:500}.mma-ticket .mma-title:hover{text-decoration:underline}
@media(max-width:760px){.mma-split{flex-direction:column}.mma-split>nav{width:100%}}
`;
