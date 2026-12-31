const path = require("path");

const SOURCE_EXTENSIONS = new Set(["js", "jsx", "ts", "tsx", "mjs", "cjs", "py", "java", "kt", "kts", "cs", "go", "rs", "rb", "php", "swift", "scala", "html", "htm", "css", "scss", "vue", "svelte", "c", "cpp", "h", "hpp", "dart", "json"]);
const IGNORED_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "mp4", "mov", "zip", "gz", "pdf", "exe", "dll", "so", "class", "map", "lock", "woff", "woff2", "ttf", "ico"]);
const MANIFESTS = new Set(["package.json", "requirements.txt", "pyproject.toml", "pom.xml", "build.gradle", "build.gradle.kts", "settings.gradle", "settings.gradle.kts", "go.mod", "cargo.toml", "composer.json", "gemfile", "dockerfile", "docker-compose.yml", "docker-compose.yaml", "render.yaml", "vercel.json", "netlify.toml", "fly.toml", "procfile", "nginx.conf", "serverless.yml", "serverless.yaml"]);

function extensionOf(filePath) {
  return path.posix.extname(filePath).slice(1).toLowerCase();
}

function languageFor(filePath) {
  const extension = extensionOf(filePath);
  return ({ js: "JavaScript", jsx: "JavaScript", mjs: "JavaScript", cjs: "JavaScript", ts: "TypeScript", tsx: "TypeScript", py: "Python", java: "Java", kt: "Kotlin", kts: "Kotlin", cs: "C#", go: "Go", rs: "Rust", rb: "Ruby", php: "PHP", swift: "Swift", scala: "Scala", html: "HTML", htm: "HTML", css: "CSS", scss: "CSS", vue: "Vue", svelte: "Svelte", c: "C", cpp: "C++", h: "C", hpp: "C++", dart: "Dart", json: "JSON" })[extension] || "";
}

function isManifest(filePath) {
  const base = path.posix.basename(filePath).toLowerCase();
  return MANIFESTS.has(base) || /^\.env(?:\.|$)/.test(base);
}

function isAnalyzable(file) {
  const base = path.posix.basename(file.path).toLowerCase();
  const extension = extensionOf(file.path);
  if(/^\.env(?:\.|$)/.test(base))return false;
  const config = /(^|\/)(\.github\/workflows\/|k8s\/|kubernetes\/|terraform\/|\.dockerignore$|\.gitlab-ci\.ya?ml$)/i.test(file.path);
  return !IGNORED_EXTENSIONS.has(extension) && (SOURCE_EXTENSIONS.has(extension) || isManifest(file.path) || config || /^readme(?:\.|$)/.test(base));
}

function roleForPath(filePath, isDirectory = false) {
  const parts = filePath.toLowerCase().split("/");
  const name = parts.at(-1) || "";
  const all = `${filePath}`.toLowerCase();
  if (/^(server|app|main|index)\.(js|jsx|ts|tsx|py|java|go|rs|cs)$/.test(name)) return "Entry point";
  if (/routes?|router/.test(all)) return "Routes";
  if (/controllers?/.test(all)) return "Controller";
  if (/services?/.test(all)) return "Service";
  if (/models?|schemas?|entities?/.test(all)) return "Data model";
  if (/components?/.test(all)) return "UI component";
  if (/pages?|views?/.test(all)) return "Page or view";
  if (/config|settings|\.env|docker/.test(all)) return "Configuration";
  if (/utils?|helpers?|lib/.test(all)) return "Utility";
  if (isDirectory) return "Folder";
  return "Source file";
}

function componentForPath(filePath) {
  const value = filePath.toLowerCase();
  if (/(^|\/)(client|frontend|web|ui)(\/|$)/.test(value) || /\.(jsx|tsx)$/.test(value)) return "frontend";
  if (/(^|\/)(server|backend|api)(\/|$)/.test(value) || /(^|\/)(routes?|controllers?|services?|models?)(\/|$)/.test(value)) return "backend";
  if (/(^|\/)(config|settings)(\/|$)/.test(value) || /(^|\/)\.env/.test(value)) return "configuration";
  return "application";
}

function priority(file){
 if(isManifest(file)||/(^|\/)(tsconfig|jsconfig)\.json$/.test(file))return 100;
 if(roleForPath(file)==="Entry point")return 90;
 if(/^(Routes|Controller|Service|Data model|Configuration)$/.test(roleForPath(file)))return 80;
 return /\.(?:[cm]?[jt]sx?|py|go|rs|java)$/i.test(file)?60:10
}
module.exports = {priority, componentForPath, extensionOf, isAnalyzable, isManifest, languageFor, roleForPath };
