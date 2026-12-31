const assert = require("node:assert/strict");
const test = require("node:test");
const { buildArchitecture } = require("../utils/architecture/architectureBuilder");
const { architectureCacheKey } = require("../utils/architecture/repositoryScanner");

function analyse(files) { return buildArchitecture(files.map(([path, content]) => ({ path, content, size: content.length }))); }

test("architecture uses confirmed imports, resolves aliases, and preserves import direction", () => {
  const result = analyse([
    ["package.json", JSON.stringify({ dependencies: { react: "1", vue: "1" } })],
    ["tsconfig.json", JSON.stringify({ compilerOptions: { baseUrl: ".", paths: { "@/*": ["src/*"] } } })],
    ["src/App.jsx", "import React from 'react'; import Dashboard from '@/Dashboard'; export default Dashboard;"],
    ["src/Dashboard.jsx", "export default function Dashboard() {}"],
  ]);
  assert.deepEqual(result.technologies.sort(), ["JavaScript", "React"]);
  assert.equal(result.technologyEvidence.some((item) => item.name === "Vue" && item.confidence === "declared"), true);
  assert.equal(result.dependencies.length, 1);
  assert.equal(result.dependencies[0].importSource, "src/App.jsx");
  assert.equal(result.dependencies[0].resolvedTarget, "src/Dashboard.jsx");
  assert.equal(result.dependencyView.files.find((file) => file.path === "src/Dashboard.jsx").fanIn, 1);
  assert.equal(result.dependencyView.files.find((file) => file.path === "src/App.jsx").fanOut, 1);
});

test("records missing local imports, CommonJS and dynamic imports without inventing files", () => {
  const result = analyse([
    ["src/a.js", "const b = require('./b'); import('./c'); import './missing';"],
    ["src/b.js", "module.exports = {};"],
    ["src/c.js", "export default 1;"],
  ]);
  assert.equal(result.dependencies.length, 2);
  assert.equal(result.dependencies.some((edge) => edge.resolvedTarget === "src/b.js"), true);
  assert.equal(result.dependencies.some((edge) => edge.resolvedTarget === "src/c.js"), true);
  assert.deepEqual(result.unresolvedImports.map((item) => item.specifier), ["./missing"]);
  assert.equal(result.files.some((file) => /missing/.test(file.path)), false);
});

test("only actual cycles and evidence-backed system nodes are emitted", () => {
  const result = analyse([
    ["backend/routes/repositoryRoutes.js", "const controller = require('../controllers/repositoryController');"],
    ["backend/controllers/repositoryController.js", "const route = require('../routes/repositoryRoutes');"],
    ["README.md", "Vue Django Gemini MongoDB OpenAI"],
  ]);
  assert.equal(result.technologies.includes("Vue"), false);
  assert.equal(result.technologies.includes("Django"), false);
  assert.equal(result.metrics.circularDependencies, 1);
  assert.equal(result.views.system.nodes.some((node) => node.label === "User"), false);
  assert.equal(result.views.system.edges.every((edge) => edge.relationship === "imports"), true);
});

test("architecture cache keys are versioned and branch specific", () => {
  const main = architectureCacheKey("octo", "repo", "main", "abc1234");
  const feature = architectureCacheKey("octo", "repo", "feature", "abc1234");
  assert.match(main, /^architecture:v\d+:/);
  assert.notEqual(main, feature);
});

test("AST evidence ignores comments, captures re-exports, local HTTP matches, services and line numbers without values",()=>{
 const result=analyse([
 ["frontend/App.jsx","// require('./fake')\nfetch('/api/posts?secret=hidden')"],
 ["backend/server.js","const posts=require('./routes/posts'); app.use('/api',posts)"],
 ["backend/routes/posts.js","router.get('/posts',list); export {list} from '../services'"],
 ["backend/services/index.js","import mongoose from 'mongoose';mongoose.connect(process.env.MONGO_URI); const password='hidden'"],
 ["backend/.env","SECRET=hidden"],
 ["backend/credentials.json",'{"secret":"hidden"}']
 ])
 const http=result.views.system.edges.find(e=>e.relationship.startsWith("HTTP"))
 assert.equal(http.evidence[0].line,2)
 assert.equal(http.evidence[0].imported,"backend/routes/posts.js")
 assert.equal(result.dependencies.find(d=>d.importKind==="re-export").resolvedTarget,"backend/services/index.js")
 assert.ok(result.views.system.nodes.some(n=>n.label==="MongoDB"))
 assert.equal(result.environmentNames[0].name,"MONGO_URI")
 assert.doesNotMatch(JSON.stringify(result),/hidden|fake|credentials.json/)
})
test("Python relative and package imports resolve, missing modules remain unlinked",()=>{
 const result=analyse([["app/main.py","from . import service\nimport app.views\nfrom .missing import nope"],["app/service.py",""],["app/views/__init__.py",""],["requirements.txt","fastapi==1.0"]])
 assert.deepEqual(result.dependencies.map(d=>d.resolvedTarget),["app/service.py","app/views/__init__.py"])
 assert.equal(result.unresolvedImports.length,1)
 assert.ok(result.technologyEvidence.some(e=>e.name==="fastapi"&&e.confidence==="declared"))
})
test("changing commit and configuration invalidates analysis",()=>{
 const key=sha=>architectureCacheKey("org","repo","main",sha)
 const previous=process.env.SNAPSHOT_MAX_FILES
 const original=key("abc")
 try{
 assert.notEqual(key("def"),original)
 process.env.SNAPSHOT_MAX_FILES="452"
 assert.notEqual(key("abc"),original)
 }finally{if(previous===undefined)delete process.env.SNAPSHOT_MAX_FILES;else process.env.SNAPSHOT_MAX_FILES=previous}
})
test("prompt filters redact credential formats and sensitive paths",()=>{
 const {redact,sensitivePath}=require("../utils/aiSafety")
 assert.ok(sensitivePath("prod/service-account.json"))
 assert.doesNotMatch(redact("api_key='hidden'\nmongodb://user:hidden@db\nBearer hidden"),/hidden/)
})

test("wide and cyclic graph lanes do not overlap in either orientation",async()=>{
 const {graphLayout}=await import("../../frontend/src/lib/graphLayout.js")
 const nodes=Array.from({length:60},(_,i)=>({id:String(i),type:i<40?"frontend":"service"}))
 const edges=[{source:"0",target:"1"},{source:"1",target:"0"},{source:"3",target:"4"}]
 for(const direction of ["LR","TB"]){
  const arranged=graphLayout(nodes,edges,{direction,semanticLayers:direction==="TB"})
  for(const a of arranged)for(const b of arranged)if(a!==b)assert.ok(Math.abs(a.position.x-b.position.x)>=210||Math.abs(a.position.y-b.position.y)>=110)
 }
})
test("architecture UI exposes only the two implemented views",()=>{
 const source=require("node:fs").readFileSync(require.resolve("../../frontend/src/components/ArchitecturePanel.jsx"),"utf8")
 assert.match(source,/System Overview/)
 assert.match(source,/Dependency View/)
 assert.doesNotMatch(source,/mermaid|requestFlow|dataFlow/i)
})
