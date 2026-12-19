const path = require("path");

const ENTRY_NAMES = /^(main|index|app|server)\.(js|jsx|mjs|cjs|ts|tsx|py|java|go|rs|cs)$/i;

function findEntryPoints(files) {
  return files
    .filter((file) => ENTRY_NAMES.test(path.posix.basename(file.path)))
    .sort((left, right) => {
      const score = (file) => (/^(src|app|server|backend|frontend|client)\//.test(file.path) ? 2 : 0) + (/server|main|app/i.test(path.posix.basename(file.path)) ? 1 : 0);
      return score(right) - score(left) || left.path.localeCompare(right.path);
    })
    .slice(0, 8)
    .map((file) => ({ path: file.path, label: path.posix.basename(file.path) }));
}

module.exports = { findEntryPoints };
