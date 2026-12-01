const test = require("node:test");
const assert = require("node:assert/strict");

const { buildImportMap } = require("../utils/preview/importMap");

test("Firebase app and auth share one @firebase/app and @firebase/component registry in importMap", () => {
  const pkg = JSON.stringify({
    dependencies: {
      react: "^18.3.1",
      "react-dom": "^18.3.1",
      firebase: "^10.12.2",
      "lucide-react": "^0.400.0",
    },
  });

  const result = buildImportMap(["react", "firebase/app", "firebase/auth", "lucide-react"], pkg);

  assert.equal(result.unresolved.length, 0);
  assert.ok(result.imports["firebase/app"].includes("firebase@10.12.2/app"));
  assert.ok(result.imports["firebase/auth"].includes("firebase@10.12.2/auth"));

  // Both firebase/app and firebase/auth must externalize @firebase/app, @firebase/component, and @firebase/util
  // and pin deps=firebase@10.12.2 so they never load duplicate Firebase SDK instances.
  for (const key of ["firebase/app", "firebase/auth"]) {
    assert.ok(result.imports[key].includes("@firebase/app"), `${key} must externalize @firebase/app`);
    assert.ok(result.imports[key].includes("@firebase/component"), `${key} must externalize @firebase/component`);
    assert.ok(result.imports[key].includes("deps=firebase@10.12.2"), `${key} must pin deps=firebase@10.12.2`);
  }

  // Shared Firebase internals must be mapped once in the import map.
  assert.ok(result.imports["@firebase/app"]);
  assert.ok(result.imports["@firebase/component"]);
  assert.ok(result.imports["@firebase/util"]);

  // Non-Firebase packages still externalize react and react-dom without duplicate React.
  assert.ok(result.imports["lucide-react"].includes("external=react,react-dom"));
});

test("Non-Firebase components do not emit unnecessary Firebase entries in importMap", () => {
  const pkg = JSON.stringify({
    dependencies: {
      react: "^19.0.0",
      "react-dom": "^19.0.0",
      "lucide-react": "^0.400.0",
    },
  });

  const result = buildImportMap(["react", "lucide-react"], pkg);

  assert.equal(result.unresolved.length, 0);
  assert.equal(result.imports["@firebase/app"], undefined);
  assert.equal(result.imports["firebase/app"], undefined);
  assert.equal(result.imports["react"], "https://esm.sh/react@19.0.0");
  assert.equal(result.imports["react-dom/client"], "https://esm.sh/react-dom@19.0.0/client?deps=react@19.0.0");
});
