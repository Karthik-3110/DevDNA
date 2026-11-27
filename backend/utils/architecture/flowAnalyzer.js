function has(files, expression) { return files.some((file) => expression.test(file.path) || expression.test(file.content)); }
function node(id, label, type, role, extra = {}) { return { id, label, type, role, confidence: extra.confidence || "high", ...extra }; }
function edge(source, target, relationship, confidence = "high") { return { id: `${source}-${target}`, source, target, relationship, confidence }; }

function buildApplicationFlow({ files, technologies, entries, components }) {
  const frontend = components.has("frontend") || technologies.some((item) => ["React", "Next.js", "Vue", "Angular"].includes(item));
  const backend = components.has("backend") || technologies.some((item) => ["Express", "FastAPI", "Django", "Spring Boot", "Fastify", "Koa"].includes(item));
  const clientApi = has(files, /\/api\//i);
  const serverApi = has(files, /(?:app|router)\.(?:use|get|post|put|delete|patch)\s*\(/i);
  const controllerFile = files.find((file) => /controllers?\//i.test(file.path));
  const logicFile = files.find((file) => /(?:utils?|services?|analy[sz]er|processor)\//i.test(file.path));
  const database = technologies.find((item) => ["MongoDB", "PostgreSQL", "Firebase", "Prisma", "Sequelize"].includes(item));
  const external = technologies.find((item) => ["GitHub API", "Firebase"].includes(item));
  const dashboardFile = files.find((file) => /(?:dashboard|home|profile|app)\.(jsx|tsx|js|ts)$/i.test(file.path));
  const nodes = []; const edges = [];
  const add = (item) => { nodes.push(item); return item.id; };
  let previous = "";
  if (frontend) previous = add(node("flow-start", "Start", "start", "Application entry", { confidence: "medium" }));
  if (frontend) { const id = add(node("flow-user", "User", "user", "Uses the detected web interface", { confidence: "medium" })); if (previous) edges.push(edge(previous, id, "starts")); previous = id; }
  if (frontend) { const entry = entries.find((item) => /\.(jsx|tsx)$/i.test(item.path)) || dashboardFile; const id = add(node("flow-frontend", technologies.includes("React") ? "React Frontend" : "Frontend", "frontend", "Presentation layer", { path: entry?.path || "", confidence: entry ? "high" : "medium" })); if (previous) edges.push(edge(previous, id, "uses")); previous = id; }
  if (clientApi && serverApi) { const id = add(node("flow-api", "API Request", "api", "Detected /api request boundary", { confidence: "high" })); if (previous) edges.push(edge(previous, id, "request")); previous = id; }
  if (backend) { const entry = entries.find((item) => /(?:server|app|main|index)\.(js|ts|py|go|java)$/i.test(item.path)); const id = add(node("flow-backend", technologies.find((item) => ["Express", "FastAPI", "Django", "Spring Boot", "Fastify", "Koa"].includes(item)) || "Backend", "backend", "Backend application", { path: entry?.path || "", confidence: entry ? "high" : "medium" })); if (previous) edges.push(edge(previous, id, "handles")); previous = id; }
  if (controllerFile) { const id = add(node("flow-controller", "Controller", "controller", "Handles detected route requests", { path: controllerFile.path })); if (previous) edges.push(edge(previous, id, "dispatches")); previous = id; }
  if (logicFile) { const id = add(node("flow-logic", /analy[sz]er/i.test(logicFile.path) ? "Analyzer" : "Business Logic", "logic", "Processes application data", { path: logicFile.path })); if (previous) edges.push(edge(previous, id, "processes")); previous = id; }
  const sources = [];
  if (database) sources.push(node("flow-database", database, "database", "Detected data technology"));
  if (external && external !== database) sources.push(node("flow-external", external, "external", "Detected external service"));
  const returnSources = [];
  if (sources.length === 1) { const id = add(sources[0]); if (previous) edges.push(edge(previous, id, "uses")); previous = id; returnSources.push(id); }
  if (sources.length > 1) { sources.forEach((source) => { const id = add(source); if (previous) edges.push(edge(previous, id, "uses")); returnSources.push(id); }); }
  if (frontend && backend && (clientApi || serverApi)) { const response = add(node("flow-response", "Response", "response", "Returns the detected API result", { confidence: "medium" })); (returnSources.length ? returnSources : [previous]).filter(Boolean).forEach((source) => edges.push(edge(source, response, "returns", "medium"))); const result = add(node("flow-result", dashboardFile ? "Frontend Dashboard" : "Frontend UI", "frontend", "Displays the result", { path: dashboardFile?.path || "", confidence: dashboardFile ? "high" : "medium" })); edges.push(edge(response, result, "renders", "medium")); add(node("flow-end", "End", "end", "User-facing result", { confidence: "medium" })); edges.push(edge(result, "flow-end", "completes", "medium")); }
  return { nodes, edges };
}

module.exports = { buildApplicationFlow };
