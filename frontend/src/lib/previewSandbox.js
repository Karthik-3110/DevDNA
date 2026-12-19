/*
 * previewSandbox.js
 * -----------------
 * Assembles the HTML document that runs a preview bundle.
 *
 * Isolation model:
 *   - The document is loaded into an iframe with sandbox="allow-scripts" only.
 *     That gives it an opaque origin, so it cannot read the DevDNA application's
 *     DOM, cookies, localStorage or session.
 *   - A Content-Security-Policy blocks every network destination except the one
 *     CDN origin that serves pinned package code. connect-src is 'none', so
 *     repository code cannot call an API even if it tries.
 *   - fetch, XMLHttpRequest, WebSocket, EventSource and navigator.sendBeacon are
 *     replaced with local mocks, so data-fetching components still mount.
 *   - No token, connection string or environment secret is ever placed in this
 *     document; the bundle is compiled with only NODE_ENV and inert import.meta
 *     values substituted.
 */

export const FRAME_CHANNEL = "devdna-preview";
export const HOST_CHANNEL = "devdna-preview-host";

const CDN_ORIGIN = "https://esm.sh";
const TAILWIND_CDN = "https://cdn.tailwindcss.com";

// Prevents an inline script from being terminated early by source that happens
// to contain a closing script tag inside a string.
function escapeForInlineScript(text = "") {
  return String(text).replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");
}

function contentSecurityPolicy(useTailwind) {
  const scriptSources = ["'unsafe-inline'", "'unsafe-eval'", CDN_ORIGIN, useTailwind ? TAILWIND_CDN : ""].filter(Boolean).join(" ");
  return [
    "default-src 'none'",
    `script-src ${scriptSources}`,
    "style-src 'unsafe-inline'",
    "img-src data: blob:",
    "font-src data:",
    "media-src data: blob:",
    // No network access of any kind from repository code.
    "connect-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    "frame-src 'none'",
    "object-src 'none'",
  ].join("; ");
}

// Deliberately avoid assigning a font, foreground, background, padding or
// layout to the repository document. Those are application concerns and must
// come from its global CSS. The status rule is scoped to our temporary loader.
const HOST_STYLES = `html,body,#root{min-height:100%;margin:0}
#root{box-sizing:border-box}
#devdna-status{padding:24px;color:#64748b;font:13px/1.6 system-ui,sans-serif}`;

// Console forwarding, error reporting and the network mocks. Runs before the
// bundle so nothing escapes unobserved.
function hostRuntimeScript(props) {
  return `(function(){
  var CHANNEL=${JSON.stringify(FRAME_CHANNEL)};
  function send(type,payload){try{parent.postMessage({channel:CHANNEL,type:type,payload:payload||{}},'*')}catch(e){}}
  window.__DEVDNA_PREVIEW_PROPS__=${escapeForInlineScript(JSON.stringify(props || {}))};
  window.addEventListener('message',function(event){
    var data=event.data;
    if(!data||data.channel!==${JSON.stringify(HOST_CHANNEL)}||data.type!=='theme')return;
    var theme=data.payload&&data.payload.theme==='dark'?'dark':'light';
    document.documentElement.classList.toggle('dark',theme==='dark');
    document.documentElement.setAttribute('data-theme',theme);
  });
  function stringify(value){
    if(typeof value==='string')return value;
    if(value instanceof Error)return value.message;
    try{return JSON.stringify(value)}catch(e){return String(value)}
  }
  ['log','info','warn','error','debug'].forEach(function(level){
    var original=console[level];
    console[level]=function(){
      var args=Array.prototype.slice.call(arguments);
      send('console',{level:level,message:args.map(stringify).join(' ')});
      if(original)original.apply(console,args);
    };
  });
  window.addEventListener('error',function(event){
    send('error',{message:String(event.message||'Script error'),stack:String((event.error&&event.error.stack)||''),source:String(event.filename||'')});
  });
  window.addEventListener('unhandledrejection',function(event){
    var reason=event.reason||{};
    send('error',{message:String(reason.message||reason),stack:String(reason.stack||'')});
  });

  // Network mocks: components that fetch on mount still render, but nothing
  // leaves the sandbox.
  window.fetch=function(input){
    var url=String((input&&input.url)||input||'');
    send('network',{url:url});
    return Promise.resolve(new Response('{}',{status:200,statusText:'OK',headers:{'Content-Type':'application/json'}}));
  };
  function MockXHR(){this.readyState=0;this.status=0;this.response='';this.responseText='';}
  MockXHR.prototype.open=function(method,url){this._url=String(url||'');this.readyState=1;};
  MockXHR.prototype.setRequestHeader=function(){};
  MockXHR.prototype.abort=function(){};
  MockXHR.prototype.getAllResponseHeaders=function(){return ''};
  MockXHR.prototype.addEventListener=function(type,handler){this['on'+type]=handler};
  MockXHR.prototype.send=function(){
    var self=this;send('network',{url:self._url||''});
    setTimeout(function(){
      self.readyState=4;self.status=200;self.response='{}';self.responseText='{}';
      if(self.onreadystatechange)self.onreadystatechange();
      if(self.onload)self.onload();
    },0);
  };
  window.XMLHttpRequest=MockXHR;
  window.WebSocket=function(url){send('network',{url:String(url||'')});this.close=function(){};this.send=function(){};};
  window.EventSource=function(url){send('network',{url:String(url||'')});this.close=function(){};};
  if(window.navigator)window.navigator.sendBeacon=function(){return false};
})();`;
}

/*
 * Builds the complete preview document.
 *   code       the ES module produced by the backend bundler
 *   css        stylesheet extracted from the repository's own imports
 *   importMap  version-pinned package URLs from the repository's package.json
 *   props      initial props for the first render
 */
export function buildSandboxDocument({ code = "", css = "", importMap = {}, props = {}, component = "Component", useTailwind = false, theme = "light" } = {}) {
  const map = escapeForInlineScript(JSON.stringify({ imports: importMap }));
  const tailwind = useTailwind ? `<script src="${TAILWIND_CDN}"></script>` : "";
  const selectedTheme = theme === "dark" ? "dark" : "light";

  return `<!doctype html>
<html lang="en" class="${selectedTheme === "dark" ? "dark" : ""}" data-theme="${selectedTheme}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy(useTailwind)}">
<title>${String(component).replace(/[<>&"]/g, "")} preview</title>
<style>${HOST_STYLES}</style>
${css ? `<style>${css.replace(/<\/style/gi, "<\\/style")}</style>` : ""}
<script type="importmap">${map}</script>
<script>${hostRuntimeScript(props)}</script>
${tailwind}
</head>
<body>
<div id="root"><p id="devdna-status">Loading preview…</p></div>
<script type="module">
${escapeForInlineScript(code)}
</script>
</body>
</html>`;
}

// Opens the same document in a new tab. The document is nested inside another
// sandboxed iframe so it keeps its opaque origin instead of inheriting the
// application's origin through the blob URL.
export function openSandboxInNewTab(document_, component = "Component") {
  const encoded = String(document_).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const shell = `<!doctype html><html><head><meta charset="utf-8"><title>${String(component).replace(/[<>&"]/g, "")} preview</title><style>html,body,iframe{height:100%;width:100%;margin:0;border:0}</style></head><body><iframe sandbox="allow-scripts" referrerpolicy="no-referrer" srcdoc="${encoded}"></iframe></body></html>`;
  const url = URL.createObjectURL(new Blob([shell], { type: "text/html" }));
  window.open(url, "_blank", "noopener,noreferrer");
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// Tailwind utility classes are generated at runtime rather than compiled, so the
// preview only loads the CDN when the repository actually uses Tailwind.
export function detectsTailwind({ css = "", packages = [], warnings = [] } = {}) {
  return (
    /@tailwind|@apply|--tw-|tailwindcss/i.test(css) ||
    packages.some((item) => /tailwind/i.test(item.name || "")) ||
    warnings.some((item) => /tailwind/i.test(item))
  );
}
