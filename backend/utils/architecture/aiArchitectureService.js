const { GoogleGenAI } = require("@google/genai");

const validKey = (value) => {
  const key = String(value || "").trim();
  return Boolean(key) && !/your_gemini_api_key|placeholder|demo_key/i.test(key);
};

function getGeminiClient() {
  const apiKey = String(process.env.GEMINI_API_KEY || "").trim();
  return validKey(apiKey) ? new GoogleGenAI({ apiKey, apiVersion: "v1beta" }) : null;
}

function isSensitivePath(filePath = "") {
  return /(^|\/)\.env(?:\.|$)|secret|credential|private[_-]?key|\.pem$|\.key$/i.test(String(filePath));
}

function buildCompactContext({ owner, repo, branch, analysis, files = [] }) {
  const readme = files.find((f) => /(^|\/)readme(?:\.|$)/i.test(f.path || "") && !isSensitivePath(f.path));
  const readmeSnippet = readme ? String(readme.content || "").slice(0, 1500) : "";

  const nodes = (analysis?.views?.system?.nodes || []).map((n) => ({
    id: n.id,
    label: n.label,
    type: n.type,
    role: n.role,
    files: (n.files || []).filter((p) => !isSensitivePath(p)).slice(0, 8),
  }));

  const edges = (analysis?.views?.system?.edges || []).map((e) => ({
    source: e.source,
    target: e.target,
    relationship: e.relationship || "imports",
    importCount: e.importCount || 1,
  }));

  return {
    repository: `${owner}/${repo}`,
    branch,
    technologies: (analysis?.technologies || []).slice(0, 20),
    nodes,
    edges,
    readmeSnippet,
  };
}

function validateAiArchitecture(raw, analysis, validFilePaths = new Set()) {
  if (!raw || typeof raw !== "object") return null;

  const systemNodes = analysis?.views?.system?.nodes || [];
  const validNodeIds = new Set(systemNodes.map((n) => n.id));
  const nodeLabelById = new Map(systemNodes.map((n) => [n.id, n.label]));

  const summary = typeof raw.summary === "string" ? raw.summary.trim().slice(0, 800) : "";

  const componentDescriptions = {};
  if (raw.componentDescriptions && typeof raw.componentDescriptions === "object") {
    for (const [nodeId, desc] of Object.entries(raw.componentDescriptions)) {
      if (validNodeIds.has(nodeId) && typeof desc === "string" && desc.trim()) {
        componentDescriptions[nodeId] = desc.trim().slice(0, 400);
      }
    }
  }

  const workflows = [];
  if (Array.isArray(raw.workflows)) {
    for (const wf of raw.workflows.slice(0, 6)) {
      if (!wf || typeof wf !== "object" || !wf.name) continue;
      const steps = Array.isArray(wf.steps)
        ? wf.steps
            .filter((s) => s && validNodeIds.has(s.nodeId))
            .map((s) => ({
              nodeId: s.nodeId,
              label: nodeLabelById.get(s.nodeId) || s.nodeId,
              action: String(s.action || "").trim().slice(0, 140),
              files: Array.isArray(s.files)
                ? s.files.filter((fp) => validFilePaths.has(fp) && !isSensitivePath(fp)).slice(0, 4)
                : [],
            }))
        : [];
      if (steps.length >= 2) {
        workflows.push({
          id: String(wf.id || wf.name).toLowerCase().replace(/[^a-z0-9_-]/g, "-"),
          name: String(wf.name).trim().slice(0, 80),
          description: String(wf.description || "").trim().slice(0, 240),
          confidence: "inferred",
          source: "ai",
          steps,
        });
      }
    }
  }

  const dataFlows = [];
  if (Array.isArray(raw.dataFlows)) {
    for (const df of raw.dataFlows.slice(0, 12)) {
      if (!df || !validNodeIds.has(df.from) || !validNodeIds.has(df.to) || df.from === df.to) continue;
      dataFlows.push({
        from: df.from,
        to: df.to,
        label: String(df.label || "sends data to").trim().slice(0, 60),
        condition: String(df.condition || "").trim().slice(0, 80),
        confidence: "inferred",
        source: "ai",
      });
    }
  }

  return {
    source: "ai",
    confidence: "inferred",
    generatedAt: new Date().toISOString(),
    summary,
    componentDescriptions,
    workflows,
    dataFlows,
  };
}

async function generateAiArchitecture({ owner, repo, branch, analysis, files = [] }) {
  const ai = getGeminiClient();
  if (!ai) return null;

  const systemNodes = analysis?.views?.system?.nodes || [];
  if (!systemNodes.length) return null;

  const context = buildCompactContext({ owner, repo, branch, analysis, files });
  const validFilePaths = new Set(files.map((f) => f.path).filter(Boolean));

  const prompt = [
    "You are an expert software architect analyzing a GitHub repository.",
    "Use ONLY the provided verified node IDs, file paths, technologies, and README.",
    "Never invent node IDs or file paths.",
    "Return valid JSON matching this schema:",
    "{",
    '  "summary": "2-3 sentence beginner-friendly overview of how this repository works",',
    '  "componentDescriptions": { "<validNodeId>": "1-2 sentence plain-English role" },',
    '  "workflows": [{ "id": "slug", "name": "Workflow name", "description": "Short summary", "steps": [{ "nodeId": "<validNodeId>", "action": "What happens here" }] }],',
    '  "dataFlows": [{ "from": "<validNodeId>", "to": "<validNodeId>", "label": "short verb", "condition": "optional condition e.g. cache miss" }]',
    "}",
    "",
    `Repository context:\n${JSON.stringify(context)}`,
  ].join("\n");

  try {
    const response = await ai.models.generateContent({
      model: process.env.GEMINI_MODEL || "gemini-2.5-flash",
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: {
        responseMimeType: "application/json",
        temperature: 0.1,
        maxOutputTokens: 1536,
        thinkingConfig: { thinkingBudget: 0 },
      },
    });
    const text = response?.text || response?.candidates?.[0]?.content?.parts?.map((p) => p?.text || "").join("") || "";
    if (!text.trim()) return null;
    const parsed = JSON.parse(text);
    return validateAiArchitecture(parsed, analysis, validFilePaths);
  } catch {
    return null;
  }
}

module.exports = {
  generateAiArchitecture,
  validateAiArchitecture,
  buildCompactContext,
  isSensitivePath,
};
