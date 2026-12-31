const path = require("path");

const JS_EXTENSIONS = [".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs"];
const RESOLVABLE_EXTENSIONS = [
  ...JS_EXTENSIONS,
  ".json",
  ".css",
  ".scss",
  ".sass",
  ".vue",
  ".svelte",
  ".py",
  ".java",
  ".go",
  ".rs",
];

/**
 * Mask JavaScript comments and literals while preserving source offsets.
 * Import specifier values are subsequently read from the original source.
 * This is a lightweight static scanner, not a full JavaScript parser.
 */
function maskCommentsAndLiterals(source) {
  const chars = String(source).split("");
  let state = "code";
  let quote = "";
  let escaped = false;

  const blank = (index) => {
    if (chars[index] !== "\n" && chars[index] !== "\r") {
      chars[index] = " ";
    }
  };

  for (let index = 0; index < chars.length; index += 1) {
    const current = source[index];
    const next = source[index + 1];

    if (state === "line-comment") {
      if (current === "\n" || current === "\r") {
        state = "code";
      } else {
        blank(index);
      }
      continue;
    }

    if (state === "block-comment") {
      blank(index);
      if (current === "*" && next === "/") {
        blank(index + 1);
        index += 1;
        state = "code";
      }
      continue;
    }

    if (state === "literal") {
      blank(index);
      if (escaped) {
        escaped = false;
        continue;
      }
      if (current === "\\") {
        escaped = true;
        continue;
      }
      if (current === quote) state = "code";
      continue;
    }

    if (current === "/" && next === "/") {
      blank(index);
      blank(index + 1);
      index += 1;
      state = "line-comment";
      continue;
    }

    if (current === "/" && next === "*") {
      blank(index);
      blank(index + 1);
      index += 1;
      state = "block-comment";
      continue;
    }

    if (current === "'" || current === '"' || current === "`") {
      quote = current;
      blank(index);
      state = "literal";
    }
  }

  return chars.join("");
}

function skipWhitespace(source, start) {
  let index = start;
  while (index < source.length && /\s/.test(source[index])) index += 1;
  return index;
}

function readStringLiteral(source, start) {
  const index = skipWhitespace(source, start);
  const quote = source[index];
  if (quote !== "'" && quote !== '"') return null;

  let value = "";
  let escaped = false;

  for (let cursor = index + 1; cursor < source.length; cursor += 1) {
    const character = source[cursor];

    if (escaped) {
      // Preserve escaped path characters but decode escaped quotes/backslashes.
      value += character;
      escaped = false;
    } else if (character === "\\") {
      escaped = true;
    } else if (character === quote) {
      return value ? { value, end: cursor + 1 } : null;
    } else if (character === "\n" || character === "\r") {
      return null;
    } else {
      value += character;
    }
  }

  return null;
}

function findFromSpecifier(source, mask, start) {
  const limit = Math.min(source.length, start + 5000);
  let cursor = start;

  while (cursor < limit) {
    const semicolon = mask.indexOf(";", cursor);
    const newline = mask.indexOf("\n", cursor);
    const boundaries = [semicolon, newline]
      .filter((value) => value >= 0)
      .sort((a, b) => a - b);
    const boundary = boundaries[0];
    const end = boundary === undefined
      ? limit
      : Math.min(boundary + 1, limit);

    const match = /\bfrom\b/.exec(mask.slice(cursor, end));
    if (match) {
      return readStringLiteral(
        source,
        cursor + match.index + match[0].length
      );
    }

    if (boundary === undefined || semicolon === boundary) {
      return null;
    }

    const nextLine = skipWhitespace(mask, boundary + 1);
    const rest = mask.slice(nextLine, Math.min(mask.length, nextLine + 100));

    // Do not accidentally scan into a following statement.
    if (/^(?:import|export|const|let|var|function|class|return|if|for|while|switch|try|throw)\b/.test(rest)) {
      return null;
    }

    cursor = boundary + 1;
  }

  return null;
}

function parseJavaScriptImports(source, filePath) {
  const mask = maskCommentsAndLiterals(source);
  const records = [];
  const seen = new Set();

  const add = (specifier, kind) => {
    if (!specifier) return;
    const key = `${kind}:${specifier}`;
    if (!seen.has(key)) {
      seen.add(key);
      records.push({ specifier, kind });
    }
  };

  const moduleKeyword = /\b(import|export)\b/g;
  let match;

  while ((match = moduleKeyword.exec(mask))) {
    const keyword = match[1];
    const afterKeyword = skipWhitespace(
      source,
      match.index + keyword.length
    );

    if (keyword === "import") {
      // import.meta is a runtime metadata expression, not a module import.
      if (source.slice(afterKeyword, afterKeyword + 5) === ".meta") {
        continue;
      }

      // import("specifier")
      if (source[afterKeyword] === "(") {
        const dynamic = readStringLiteral(source, afterKeyword + 1);
        if (dynamic) add(dynamic.value, "dynamic-import");
        continue;
      }

      // import "./side-effect.js"
      const sideEffect = readStringLiteral(source, afterKeyword);
      if (sideEffect) {
        add(sideEffect.value, "import");
        continue;
      }
    } else {
      // Only export-from declarations are re-export dependencies.
      // export default/function/class declarations are not imports.
      const afterExport = mask
        .slice(afterKeyword, afterKeyword + 40)
        .trimStart();

      if (
        !(
          afterExport.startsWith("*") ||
          afterExport.startsWith("{") ||
          /^type\s+(?:\*|\{)/.test(afterExport)
        )
      ) {
        continue;
      }
    }

    const from = findFromSpecifier(source, mask, afterKeyword);
    if (from) {
      add(from.value, keyword === "export" ? "re-export" : "import");
    }
  }

  // CommonJS require("specifier") calls.
  const requirePattern = /\brequire\s*\(/g;
  while ((match = requirePattern.exec(mask))) {
    const previous = mask[match.index - 1];
    if (previous === ".") continue;

    const literal = readStringLiteral(
      source,
      match.index + match[0].length
    );

    if (literal) add(literal.value, "require");
  }

  return records;
}

function parseImports(content, filePath) {
  return [
    ...new Set(
      parseImportRecords(content, filePath).map((item) => item.specifier)
    ),
  ];
}

function normalise(value) {
  const normalized = path.posix
    .normalize(String(value || "").replace(/\\/g, "/"))
    .replace(/^\.\//, "");

  // Do not allow imports to escape the repository root.
  if (
    !normalized ||
    normalized === "." ||
    normalized === ".." ||
    normalized.startsWith("../")
  ) {
    return "";
  }

  return normalized.replace(/^\/+/, "");
}

function candidatePaths(base) {
  const normalized = normalise(base);
  if (!normalized) return [];

  // If an extension was explicitly supplied, require that exact file. This
  // avoids quietly resolving a typo to a different source file.
  if (path.posix.extname(normalized)) return [normalized];

  const candidates = [normalized];

  RESOLVABLE_EXTENSIONS.forEach((extension) => {
    candidates.push(`${normalized}${extension}`);
  });

  RESOLVABLE_EXTENSIONS.forEach((extension) => {
    candidates.push(`${normalized}/index${extension}`);
  });

  return [...new Set(candidates)];
}

function resolveAlias(specifier, aliases = {},filePaths) {
  for (const [alias, configuredTargets] of Object.entries(aliases)) {
    const wildcard = alias.endsWith("/*");
    const prefix = wildcard ? alias.slice(0, -1) : alias;

    const matches = wildcard
      ? specifier.startsWith(prefix)
      : specifier === alias || specifier.startsWith(`${alias}/`);

    if (!matches) continue;

    const suffix = wildcard
      ? specifier.slice(prefix.length)
      : specifier.slice(alias.length).replace(/^\//, "");

    const targets = Array.isArray(configuredTargets)
      ? configuredTargets
      : [configuredTargets];

    for (const target of targets) {
      const root = String(target || "").replace(/\*$/, "");
      const resolved = normalise(`${root}${suffix}`);
      if (resolved&&candidatePaths(resolved).some(p=>filePaths.has(p))) return resolved;
    }
  }

  return "";
}

function resolveImport(specifier, sourcePath, filePaths, aliases = {}) {
  if (typeof specifier !== "string" || !specifier.trim()) return "";
  if (!(filePaths instanceof Set)) return "";

  const cleanSpecifier = specifier.trim().replace(/\\/g, "/");
  let base = "";

  if (cleanSpecifier.startsWith(".")) {
    base = normalise(
      path.posix.join(path.posix.dirname(sourcePath), cleanSpecifier)
    );
  } else if (cleanSpecifier.startsWith("/")) {
    base = normalise(cleanSpecifier);
  } else {
    base = resolveAlias(cleanSpecifier, aliases,filePaths);
  }

  if (!base) return "";

  return candidatePaths(base).find((candidate) => filePaths.has(candidate)) || "";
}

function resolveRelativeImport(specifier, sourcePath, filePaths, aliases = {}) {
  return resolveImport(specifier, sourcePath, filePaths, aliases);
}

const MAX_SYMBOLS = 40;

function parseSymbols(content, filePath) {
  if (!content) return [];

  const extension = path.posix.extname(filePath)
    .slice(1)
    .toLowerCase();

  const found = new Map();

  const add = (name, kind) => {
    if (name && !found.has(name) && found.size < MAX_SYMBOLS) {
      found.set(name, { name, kind });
    }
  };

  const scan = (pattern, kind, group = 1) => {
    let match;
    while ((match = pattern.exec(content))) {
      add(
        match[group],
        typeof kind === "function" ? kind(match) : kind
      );
    }
  };

  if (extension === "py") {
    scan(/^\s*class\s+([A-Za-z_]\w*)/gm, "class");
    scan(/^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)/gm, "function");
  } else if (["java", "kt", "kts", "cs", "scala"].includes(extension)) {
    scan(/\b(?:class|interface|enum|record)\s+([A-Z]\w*)/g, "class");
  } else if (extension === "go") {
    scan(/\bfunc\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)/g, "function");
    scan(/\btype\s+([A-Za-z_]\w*)\s+(?:struct|interface)\b/g, "type");
  } else if (extension === "rs") {
    scan(/\b(?:pub\s+)?fn\s+([A-Za-z_]\w*)/g, "function");
    scan(/\b(?:pub\s+)?(?:struct|enum|trait)\s+([A-Za-z_]\w*)/g, "type");
  } else {
    scan(/\bclass\s+([A-Za-z_$][\w$]*)/g, "class");
    scan(/(?:export\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/g, "function");
    scan(/^\s*(?:export\s+)?(?:const|let)\s+([A-Z][\w$]*)\s*=\s*(?:async\s*)?\([^=]*\)\s*=>/gm, "component");
  }

  return [...found.values()];
}

function parseInheritance(content) {
  if (!content) return { extends: [], implements: [] };

  const extendsNames = new Set();
  const implementsNames = new Set();

  for (const match of content.matchAll(
    /\bclass\s+[A-Za-z_$][\w$]*\s+extends\s+([A-Za-z_$][\w$.]*)/g
  )) {
    extendsNames.add(match[1].split(".").pop());
  }

  for (const match of content.matchAll(
    /\bimplements\s+([A-Za-z_$][\w$.,\s]*)/g
  )) {
    match[1]
      .split(",")
      .forEach((name) => implementsNames.add(name.trim().split(".").pop()));
  }

  return {
    extends: [...extendsNames].filter(Boolean),
    implements: [...implementsNames].filter(Boolean),
  };
}

function parseImportRecords(content = "", filePath = "") {
  const extension = path.posix.extname(filePath).toLowerCase();

  // This analyzer currently resolves JS/TS module syntax. It intentionally
  // does not guess relationships for Python/Java/Go/Rust package semantics.
  if (!JS_EXTENSIONS.includes(extension)) return [];

  return parseJavaScriptImports(String(content || ""), filePath);
}

module.exports = {
  parseImports,
  parseImportRecords,
  resolveImport,
  resolveRelativeImport,
  parseSymbols,
  parseInheritance,
  maskCommentsAndLiterals,
};
