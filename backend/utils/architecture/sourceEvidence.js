const path=require("node:path").posix
function pythonImports(text){
 const imports=[]
 // Preserve line numbers when removing module docstrings.
 const clean=text.replace(/"""[\s\S]*?"""|'{3}[\s\S]*?'{3}/g,s=>s.replace(/[^\n]/g," "))
 for(const [i,row] of clean.split("\n").entries()){
 const match=row.match(/^\s*(?:from\s+([\w.]+)\s+)?import\s+([^#;]+)/)
 if(!match)continue
 for(const item of match[2].replace(/[()]/g,"").split(",")){
 const name=item.trim().split(/\s+/)[0]
 if(!name)continue
 const base=match[1]||""
 const specifier=base+(base&&!base.endsWith(".")?".":"")+name
 imports.push({kind:"python",specifier,base,line:i+1})
 }
 }
 return imports
}
function pythonTarget(record,file,files){
 for(const spec of [record.specifier,record.base].filter(Boolean)){
 const dots=spec.match(/^\.+/)?.[0].length||0
 const part=spec.slice(dots).replaceAll(".","/")
 const roots=dots?[path.join(path.dirname(file),"../".repeat(dots-1))]:["","src"]
 for(const root of roots){
 const base=path.join(root,part)
 for(const candidate of [base+".py",path.join(base,"__init__.py")])
 if(files.has(candidate)&&candidate!==file)return candidate
 }
 }
 return ""
}
const literal=node=>node?.type==="StringLiteral"?node.value:node?.type==="TemplateLiteral"&&!node.expressions.length?node.quasis[0].value.cooked:null
function analyzeSource(text,file){
 const imports=[],calls=[],environment=new Set(), bindings=new Map()
 const result={imports,calls,environment}, members=new Map()
 if(file.endsWith(".py"))return {...result,imports:pythonImports(text)}
 if(!/\.[cm]?[jt]sx?$/i.test(file))return result
 let tree
 try{
 tree=require("@babel/parser").parse(String(text),{sourceType:"unambiguous",attachComment:false,plugins:["decorators-legacy",...(/\.ts$/.test(file)?[]:["jsx"]),...(/\.tsx?$/.test(file)?["typescript"]:[])]})
 }catch{return {...result,failed:true}}
 const stack=[tree.program]
 while(stack.length){
 const node=stack.pop(),line=node.loc?.start.line
 for(const value of Object.values(node)){
 if(Array.isArray(value)){for(let j=value.length-1;j>=0;j--)if(value[j]?.type)stack.push(value[j])}
 else if(value?.type)stack.push(value)
 }
 function add(specifier,kind,local){
 if(!specifier||!/^[\w@./#~:+-]+$/.test(specifier)||specifier.includes("://"))return
 imports.push({specifier,kind,line})
 if(local)bindings.set(local,specifier)
 }
 if(node.type==="ImportDeclaration"){
   add(literal(node.source),"import",node.specifiers[0]?.local.name)
   for(const spec of node.specifiers)if(spec.imported?.name)members.set(spec.local.name,literal(node.source)+"."+spec.imported.name)
 }
 if(node.type.startsWith("Export")&&node.source)add(literal(node.source),"re-export")
 if(node.type==="VariableDeclarator"&&node.init?.callee?.name==="require"){
 const pkg=literal(node.init.arguments[0])
 if(node.id.name)bindings.set(node.id.name,pkg)
 for(const spec of node.id.properties||[])if(spec.value?.name)members.set(spec.value.name,pkg+"."+spec.key.name)
 }
 if(node.type==="MemberExpression"&&node.object?.property?.name==="env"&&
 (node.object.object?.name==="process"||node.object.object?.type==="MetaProperty")&&node.property.name)environment.add(node.property.name)
 if(!["CallExpression","NewExpression"].includes(node.type))continue
 const fn=node.callee,obj=fn.object?.name,method=fn.property?.name,arg=node.arguments[0],value=literal(arg)
 if(fn.type==="Import"||fn.name==="require")add(value,fn.name||"dynamic-import")
 const verbs=["get","post","put","delete","patch"]
 if(obj&&["app","router","server"].includes(obj)&&value?.startsWith("/")){
 if(method==="use")calls.push({kind:"mount",path:value,binding:node.arguments[1]?.name,line})
 if(verbs.includes(method))calls.push({kind:"route",path:value,method,line,obj})
 }
 if(fn.name==="fetch"||(bindings.get(obj)==="axios"&&verbs.includes(method))){
 const verb=fn.name==="fetch"?(node.arguments[1]?literal(node.arguments[1]?.properties?.find(p=>p.key?.name==="method")?.value)?.toLowerCase(): "get"):method
 if(value?.startsWith("/")&&!value.startsWith("//")&&verb)calls.push({kind:"client",path:value.split(/[?#]/)[0],method:verb,line})
 if(/^https:\/\//.test(value))calls.push({kind:"service",label:"External HTTPS API",line})
 }
 const service=({ "mongoose.connect":"MongoDB","firebase/auth.getAuth":"Firebase Authentication","firebase-admin/auth.getAuth":"Firebase Admin","redis.createClient":"Redis","@google/genai.GoogleGenAI":"Gemini","bullmq.Worker":"BullMQ" })[members.get(fn.name)||bindings.get(obj)+"."+method]
 if(service)calls.push({kind:"service",label:service,line})
 }
 for(const call of calls)if(call.kind==="mount")call.specifier=bindings.get(call.binding)
 return result
}
function connect(system,records,dependencies){
 const group=new Map(system.nodes.flatMap(n=>n.files.map(f=>[f,n.id])))
 const calls=records.flatMap(({file,analysis})=>analysis.calls.map(call=>({...call,file})))
 const mounts=calls.filter(c=>c.kind==="mount").map(c=>({...c,target:dependencies.find(d=>d.importSource===c.file&&d.importSpecifier===c.specifier)?.resolvedTarget}))
 const routes=calls.filter(c=>c.kind==="route").flatMap(c=>{
 const parents=mounts.filter(m=>m.target===c.file)
 return parents.length?parents.map(m=>({...c,path:path.join(m.path,c.path),mount:m.file,mountLine:m.line})):c.obj!=="router"?[c]:[]
 })
 function link(call,target,relationship,extra){
 const source=group.get(call.file)
 if(!source||!target||source===target)return
 const id="call-"+source+"-"+target
 let edge=system.edges.find(e=>e.id===id)
 if(!edge){edge={id,source,target,relationship,flowType:"runtime",confidence:"inferred",evidence:[]};system.edges.push(edge)}
 edge.evidence.push({importer:call.file,line:call.line,...extra})
 edge.evidenceCount=edge.evidence.length
 }
 for(const call of calls){
 if(call.kind==="client"){
 const matches=routes.filter(r=>r.method===call.method&&r.path===call.path)
 if(matches.length!==1)continue
 const route=matches[0]
 link(call,group.get(route.file),"HTTP (static match)",{method:call.method,imported:route.file,targetLine:route.line,mount:route.mount,mountLine:route.mountLine})
 }
 if(call.kind==="service"){
 const id="service-"+call.label.replace(/\W/g,"")
 if(!system.nodes.some(n=>n.id===id))system.nodes.push({id,label:call.label,type:"external",role:"Detected client call",files:[]})
 link(call,id,"client call",{technology:call.label})
 }
 }
}
module.exports={analyzeSource,pythonTarget,connect}
