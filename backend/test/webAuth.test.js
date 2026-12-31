// Exercise the actual Web SDK adapter with in-process Firebase test doubles.
// No test credentials or alternate authentication branch in the application.
const test = require("node:test");
const assert = require("node:assert/strict");
const { transformSync } = require("esbuild");
const { readFileSync } = require("node:fs");
function fixture() {
  const apps = {},
    events = [];
  function session(auth, uid, provider, verified = true) {
    const user = {
      uid,
      auth,
      email: "dev@example.test",
      emailVerified: verified,
      isAnonymous: provider === "anonymous",
      getIdToken: async () => {},
      reload: async () => {
        user.emailVerified = true;
      },
      getIdTokenResult: async () => ({
        signInProvider: provider,
        claims: { email_verified: user.emailVerified },
      }),
    };
    auth.currentUser = user;
    return { user };
  }
  class GoogleAuthProvider {
    setCustomParameters() {}
    static credentialFromError() {
      return {};
    }
  }
  const sdk = {
    initializeApp: (_, name) => name,
    getAuth: (name) => (apps[name] = { authStateReady: async () => {}, currentUser: null }),
    onIdTokenChanged: (auth, callback) => {
      auth.callback = callback;
    },
    signInAnonymously: async (auth) => {
      events.push("anonymous");
      return session(auth, "guest", "anonymous", false);
    },
    GoogleAuthProvider,
    signInWithPopup: async (auth) => session(auth, "new", "google.com"),
    linkWithPopup: async (user) => session(user.auth, user.uid, "google.com"),
    signInWithCredential: async (auth) => session(auth, "existing", "google.com"),
    signInWithEmailAndPassword: async (auth) => session(auth, "existing", "password"),
    EmailAuthProvider: { credential: () => ({}) },
    linkWithCredential: async (user) => session(user.auth, user.uid, "password", false),
    createUserWithEmailAndPassword: async (auth) => session(auth, "new", "password", false),
    updateProfile:async(user,fields)=>events.push(fields.displayName),
    sendPasswordResetEmail: async () => events.push("reset"),
    signOut: async (auth) => {
      auth.currentUser = null;
    },
  };
  const code = transformSync(readFileSync(require.resolve("../../frontend/src/lib/firebase.js"), "utf8"), {
    format: "cjs",
    define: {
      "import.meta.env": JSON.stringify({
        VITE_FIREBASE_API_KEY: "test",
        VITE_FIREBASE_AUTH_DOMAIN: "test",
        VITE_FIREBASE_PROJECT_ID: "test",
      }),
    },
  }).code;
  const mod = { exports: {} };
  new Function("module", "require", "navigator", code)(mod, () => sdk, {});
  let state;
  const start = () =>
    mod.exports.start((user, registered) => {
      state = { uid: user?.uid, registered };
    });
  return { start, events, sdk, session, apps, state: () => state };
}
test("anonymous creation deduplicates, existing email login restores previous guest on logout", async () => {
  const f = fixture(),
    auth = await f.start();
  await Promise.all([auth.ensureGuest(), auth.ensureGuest()]);
  assert.deepEqual(f.events, ["anonymous"]);
  await auth.signInWithEmail("dev@example.test", "dummy");
  assert.deepEqual(f.state(), { uid: "existing", registered: true });
  await auth.logout();
  assert.deepEqual(f.state(), { uid: "guest", registered: false });
  await auth.resetPassword("dev@example.test");
  assert.equal(f.events.at(-1), "reset");
});
test("email creation and linking immediately grant access", async () => {
  for (const link of [false, true]) {
    const f = fixture(),
      auth = await f.start();
    if (link) await auth.ensureGuest();
    await auth.registerWithEmail("dev@example.test", "dummy","Test Person");
    assert.equal(f.events.at(-1),"Test Person")
    assert.deepEqual(f.state(), { uid: link ? "guest" : "new", registered: true });
  }
});
test("Google sign-in, upgrade, collision and restored registered session", async () => {
  for (const mode of ["new", "link", "existing", "restore"]) {
    const f = fixture();
    if (mode === "restore") f.session(f.apps.account, "restored", "google.com");
    const auth = await f.start();
    if (["link", "existing"].includes(mode)) await auth.ensureGuest();
    if (mode === "existing")
      f.sdk.linkWithPopup = async () => {
        throw Object.assign(new Error(), { code: "auth/credential-already-in-use" });
      };
    if (mode !== "restore") await auth.signInWithGoogle();
    assert.deepEqual(f.state(), {
      uid: { new: "new", link: "guest", existing: "existing", restore: "restored" }[mode],
      registered: true,
    });
    if (mode === "existing") {
      await auth.logout();
      assert.equal(f.state().uid, "guest");
    }
  }
});
test("public data coalesces, survives reload, recovers after gateway error and expires", async (t) => {
  const store = new Map();
  global.window = {
    location: { hostname: "localhost" },
    localStorage: { getItem: (k) => store.get(k), setItem: (k, v) => store.set(k, v) },
  };
  t.after(() => {
    delete global.window;
  });
  let calls = 0;
  t.mock.method(global, "fetch", async () =>
    ++calls === 1 ? Response.json({}, { status: 503 }) : Response.json({ login: "tester" }),
  );
  const storage=await import("../../frontend/src/lib/safeStorage.js")
  function client(){
   const controller=new AbortController(), mod={exports:{}}
   const session={identity:async()=>({getIdToken:async()=>"token"}),subscribe:()=>{},snapshot:()=>({isRegistered:true,currentUser:{uid:"abc"}}),sessionSignal:()=>controller.signal}
   const code=transformSync(readFileSync(require.resolve("../../frontend/src/lib/githubApi.js"),"utf8"),{format:"cjs",define:{"import.meta.env":"{}"}}).code
   new Function("module","require",code)(mod,path=>path.includes("session")?session:storage)
   return mod.exports
  }
  const api=client();
  const [one, two] = await Promise.all([api.fetchProfile("tester"), api.fetchProfile("tester")]);
  assert.equal(one.login, two.login);
  assert.equal(calls, 2);
  const next = client();
  assert.equal((await next.fetchProfile("tester")).login, "tester");
  assert.equal(calls, 2);
  const now = Date.now();
  t.mock.method(Date, "now", () => now + 61000);
  await next.fetchProfile("tester");
  assert.equal(calls, 3);
  const { prepare } = await import("../../frontend/src/lib/intent.js");
  const descriptor = Object.getOwnPropertyDescriptor(global, "navigator");
  Object.defineProperty(global, "navigator", {
    configurable: true,
    value: { connection: { saveData: true } },
  });
  global.document = { hidden: false };
  t.after(() => {
    Object.defineProperty(global, "navigator", descriptor);
    delete global.document;
  });
  prepare(() => calls++);
  navigator.connection.saveData = false;
  navigator.connection.effectiveType = "2g";
  prepare(() => calls++);
  document.hidden = true;
  navigator.connection.effectiveType = "4g";
  prepare(() => calls++);
  await Promise.resolve();
  assert.equal(calls, 3);
});
