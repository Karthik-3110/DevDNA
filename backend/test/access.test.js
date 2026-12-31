const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const mongoose = require("mongoose");
const { identity, registered, usage, search, compare } = require("../services/access");
const Chat = require("../models/ChatConversation");
const Usage = require("../models/GuestUsage");
const { randomUUID } = require("node:crypto");

async function server(t, app) {
  const instance = app.listen(0, "127.0.0.1");
  await new Promise((r) => instance.once("listening", r));
  t.after(() => instance.close());
  return "http://127.0.0.1:" + instance.address().port;
}
test("only password and Google identities get registered access", async (t) => {
  const app = express();
  app.get(
    "/",
    identity(async (token) => {
      if (["id-token-expired", "id-token-revoked", "user-disabled", "argument-error"].includes(token))
        throw Object.assign(new Error(), { code: "auth/" + token });
      return {
        uid: "real",
        email_verified: token !== "unverified",
        firebase: { sign_in_provider: token === "unverified" ? "password" : token },
      };
    }),
    registered,
    (req, res) => res.json(req.user),
  );
  const url = await server(t, app);
  for (const [token, status] of Object.entries({
    "": 401,
    "id-token-expired": 401,
    "id-token-revoked": 401,
    "user-disabled": 401,
    "argument-error": 401,
    anonymous: 403,
    unverified: 200,
    custom: 403,
    password: 200,
    "google.com": 200,
  })) {
    const result = await fetch(url + "/?isAuthenticated=true&uid=fake", {
      headers: token ? { Authorization: "Bearer " + token } : {},
    });
    assert.equal(result.status, status, token);
    assert.match(result.headers.get("cache-control"), /no-store/);
    if (status === 200) assert.equal((await result.json()).uid, "real");
  }
});
test("all repository routes reject absent credentials, including direct downloads", async (t) => {
  const app = express();
  app.use(require("../routes/repositoryRoutes"));
  const url = await server(t, app);
  for (const path of [
    "",
    "/preview",
    "/contents",
    "/branches",
    "/chat/status",
    "/architecture",
    "/sync",
    "/activity",
    "/download",
    "/download/file",
    "/download/folder",
    "/chat/conversations",
    "/report",
    "/open",
    "/chat/stream",
    "/readme-summary",
  ]) {
    const result = await fetch(url + "/a/b" + path, {
      method: ["/open", "/chat/stream", "/report", "/readme-summary"].includes(path) ? "POST" : "GET",
    });
    assert.equal(result.status, 401, path);
  }
});
test("credit storage failure is recoverable and fails closed", async () => {
  await assert.rejects(usage("guest"), { status: 503, code: "CREDITS_UNAVAILABLE" });
});
test("guest access matrix denies preview, AI, reports, legacy chat and writes before any GitHub work", async (t) => {
  const app = express();
  const access = require("../services/access");
  t.mock.method(access, "identity", () =>
    identity(async () => ({ uid: "guest", firebase: { sign_in_provider: "anonymous" } })),
  );
  delete require.cache[require.resolve("../routes/repositoryRoutes")];
  app.use(require("../routes/repositoryRoutes"));
  const url = await server(t, app);
  for (const op of [
    "GET /a/b/preview",
    "GET /a/b/chat/conversations",
    "GET /chat/id",
    "POST /a/b/chat",
    "POST /a/b/chat/stream",
    "PATCH /a/b/chat/conversations/id",
    "DELETE /a/b/chat/conversations/id",
    "POST /a/b/report",
    "POST /a/b/readme-summary",
  ]) {
    const [method, path] = op.split(" ");
    const result = await fetch(url + path, { method, headers: { Authorization: "Bearer test" } });
    assert.equal(result.status, 403, path);
    assert.equal((await result.json()).code, "REGISTERED_ACCOUNT_REQUIRED");
  }
});
test(
  "isolated local MongoDB credit races, replay and private conversation queries",
  { skip: !process.env.DEVDNA_TEST_MONGO },
  async (t) => {
    const uri = process.env.DEVDNA_TEST_MONGO;
    assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/$/);
    await mongoose.connect(uri, { dbName: "devdna_test_" + randomUUID().replaceAll("-", "") });
    t.after(async () => {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    });
    await Promise.all([Chat.init(), Usage.init()]);
    await t.test("successful searches are idempotent, concurrent, bounded and preserve legacy records",async()=>{
 const uid=randomUUID()
 await Usage.collection.insertOne({_id:uid,repositories:["old"]})
 const run=(key=randomUUID())=>search(uid,key,"org",async()=>({login:"org"}))
 await assert.rejects(search(uid,randomUUID(),"bad",async()=>{throw Error("missing")}))
 assert.equal((await usage(uid)).searchRemaining,3)
 const key=randomUUID()
 await run(key);await run(key)
 assert.equal((await usage(uid)).searchRemaining,2)
 const results=await Promise.allSettled(Array.from({length:10},()=>run()))
 assert.equal(results.filter(r=>r.status==="fulfilled").length,2)
 await assert.rejects(run(),{code:"SEARCH_LIMIT_REACHED"})
 assert.deepEqual((await Usage.collection.findOne({_id:uid})).repositories,["old"])
 await run(key)
 assert.deepEqual(await usage(uid),{searchRemaining:0,authorizedProfiles:["org"],comparisonRemaining:1})
    })
    await t.test(
      "failed comparison releases, simultaneous requests execute once and replay is bound to input",
      async () => {
        const uid = randomUUID();
        let calls = 0;
        await assert.rejects(
          compare(uid, "fail", "a/b", async () => {
            throw new Error("Failed");
          }),
          /Failed/,
        );
        assert.equal((await usage(uid)).comparisonRemaining, 1);
        const work = async () => {
          calls++;
          await new Promise((r) => setTimeout(r, 25));
          return [{ login: "a" }, { login: "b" }];
        };
        const results = await Promise.allSettled(
          Array.from({ length: 10 }, () => compare(uid, "key", "a/b", work)),
        );
        assert.ok(results.some((r) => r.status === "fulfilled"));
        assert.equal((await compare(uid, "key", "a/b", work))[0].login, "a");
        await assert.rejects(compare(uid, "key", "a/c", work), { code: "COMPARISON_LIMIT_REACHED" });
        await assert.rejects(compare(uid, "next", "a/b", work), { code: "COMPARISON_LIMIT_REACHED" });
        assert.equal(calls, 1);
        assert.equal((await usage(uid)).comparisonRemaining, 0);
      },
    );
    await t.test("other users and ownerless records are inaccessible, including AI context", async () => {
      const rag = require("../services/repositoryRagService");
      const scope = { owner: "org", repository: "repo", branch: "main" };
      const row = {
        ...scope,
        conversationId: "a",
        ownerUid: "A",
        messages: [{ role: "user", content: "secret" }],
      };
      await Chat.create(row);
      await Chat.collection.insertOne({ ...scope, conversationId: "legacy", messages: row.messages });
      assert.equal((await rag.listConversations("A", "org", "repo", "main")).length, 1);
      assert.equal((await rag.listConversations("B", "org", "repo", "main")).length, 0);
      assert.equal((await rag.getConversation("A", "a")).messages[0].content, "secret");
      for (const [uid, id] of [
        ["B", "a"],
        ["A", "legacy"],
      ]) {
        await assert.rejects(rag.getConversation(uid, id), { status: 404 });
        await assert.rejects(rag.renameConversation(uid, "org", "repo", "main", id, "bad"), { status: 404 });
        await assert.rejects(rag.deleteConversation(uid, "org", "repo", "main", id), { status: 404 });
        await assert.rejects(
          rag.streamAnswer({ ...scope, ownerUid: uid, conversationId: id, question: "read" }),
          { status: 404 },
        );
      }
      await assert.rejects(
        rag.streamAnswer({ ...scope, branch: "other", ownerUid: "A", conversationId: "a" }),
        { status: 404 },
      );
      assert.equal(await Chat.countDocuments(), 2);
    });

    await t.test("Gemini adapter creates and appends only the signed-in owner's messages", async (t) => {
      const rag = require("../services/repositoryRagService");
      const prompts = [];
      const original = process.env.GEMINI_API_KEY;
      process.env.GEMINI_API_KEY = "local-test";
      t.after(() => {
        if (original === undefined) delete process.env.GEMINI_API_KEY;
        else process.env.GEMINI_API_KEY = original;
      });
      t.mock.method(require("@google/genai"), "GoogleGenAI", function () {
        this.models = {
          generateContentStream: async function* ({ contents }) {
            prompts.push(contents);
            yield { text: "local answer" };
          },
        };
      });
      const ask = (ownerUid, question, conversationId) =>
        rag.streamAnswer({
          ownerUid,
          owner: "org",
          repository: "demo",
          branch: "main",
          question,
          conversationId,
          context: {},
          onToken() {},
        });
      const first = await ask("A", "private question");
      await ask("A", "follow-up", first.conversationId);
      await assert.rejects(ask("B", "unrelated", first.conversationId), { status: 404 });
      await ask("B", "different topic");
      assert.equal((await rag.getConversation("A", first.conversationId)).messages.length, 4);
      assert.match(JSON.stringify(prompts[1]), /private question/);
      assert.doesNotMatch(JSON.stringify(prompts[2]), /private question/);
    });
    await t.test("HTTP permissions, private downloads, warm cache and scoped chat", async (t) => {
      const access = require("../services/access");
      const github = require("../services/githubService");
      const repo = {
        id: 100,
        private: false,
        visibility: "public",
        owner: { login: "org" },
        name: "demo",
        default_branch: "main",
      };
      const real = global.fetch;
      t.mock.method(global, "fetch", async (url, ...rest) => {
        if (!String(url).startsWith("https://api.github.com/")) return real(url, ...rest);
        const path = new URL(url).pathname;
        const body = path.endsWith("/private")
          ? { ...repo, private: true }
          : path.endsWith("/contents")
            ? [{ name: "README.md", path: "README.md", type: "file" }]
            : path.includes("/contents/")
              ? {
                  type: "file",
                  content: "SGVsbG8=",
                  encoding: "base64",
                  name: "README.md",
                  path: "README.md",
                }
              : path.includes("/search/")
                ? { total_count: 5 }
                : path.endsWith("/social_accounts")
                  ? []
                  : path.startsWith("/users/")
                    ? { id: 23, login: path.split("/")[2], public_repos: 1 }
                    : repo;
        return Response.json(body);
      });
      t.mock.method(access, "identity", () =>
        identity(async (uid) => ({
          uid,
          email_verified: true,
          firebase: { sign_in_provider: uid === "anon" ? "anonymous" : "password" },
        })),
      );
      for (const name of ["repositoryRoutes", "sessionRoutes","userRoutes"])
        delete require.cache[require.resolve("../routes/" + name)];
      const app = express();
      app.use(express.json());
      app.use("/api/repos", require("../routes/repositoryRoutes"));
      app.use("/api/users", require("../routes/userRoutes"));
      app.use("/api", require("../routes/sessionRoutes"));
      const base = await server(t, app);
      async function request(path, uid = "anon", body) {
        const r = await fetch(base + "/api/" + path, {
          method: body ? "POST" : "GET",
          headers: { Authorization: "Bearer " + uid, "Content-Type": "application/json" },
          body: body && JSON.stringify(body),
        });
        const data = Buffer.from(await r.arrayBuffer());
        return { status: r.status, cache: r.headers.get("cache-control"), data: data.toString() };
      }
      const User = require("../models/User");
      await User.create({
        githubUsername: "org",
        login: "org",
        githubId: 3,
        reposPrefetchStatus: "updated",
        reposPrefetchedAt: new Date(),
        repositories: [repo, { ...repo, private: true, name: "hidden" }],
      });
      const Snapshot = require("../models/RepositorySnapshot");
      await Snapshot.create({
        owner: "org",
        repository: "demo",
        branch: "main",
        commitSha: "abcd",
        status: "ready",
        syncedAt: new Date(),
        files: Array.from({ length: 300 }, (_, i) => ({ path: i + ".js", size: 4000 })),
      });
      const { architectureCacheKey } = require("../utils/architecture/repositoryScanner");
      await github.cacheDerived(architectureCacheKey("org", "demo", "main", "abcd"), { views: {} });
      const root = "repos/org/demo";
      assert.equal((await request("users/org")).status,403);
      assert.equal((await request("users/org/repos")).status,403);
      const action=()=>request("search","anon",{username:"org",key:randomUUID()})
      assert.equal((await request("search","anon",{username:"!!",key:randomUUID()})).status,400)
      assert.equal((await action()).status,200)
      assert.equal((await request("users/org")).status, 200);
      assert.equal(JSON.parse((await request("users/org/repos")).data).repositories.length, 1);
      for (const path of ["", "/contents", "/architecture", "/sync", "/download/file", "/branches"])
        assert.equal((await request(root + path)).status, 403, path);
      assert.equal((await request("repos/org/private/open", "A", {})).status, 404);
      assert.equal((await usage("anon")).searchRemaining,2)
      assert.equal((await action()).status,200)
      assert.equal((await action()).status,200)
      assert.equal((await action()).status,403)
      assert.equal((await request("users/org")).status,200)
      assert.equal((await request(root+"/open","anon",{uid:"A"})).status,403)
      assert.equal((await request(root+"/open","A",{})).status,200)
      assert.equal((await request(root+"/contents?path=README.md&branch=main","A")).status,200)
      assert.equal((await request(root+"/architecture?branch=main","A")).status,200)
      for (const method of ["chat", "chat/stream"]) {
        const denied = await request(root + "/" + method, "B", {
          ownerUid: "A",
          conversationId: "a",
          branch: "main",
          question: "secret",
        });
        assert.equal(denied.status, 404);
        assert.match(denied.cache, /no-store/);
      }
      for (const [kind, data] of [
        [
          "analysis",
          {
            repository: repo,
            branch: "main",
            overview: "Demo",
            features: [],
            technologies: [],
            dependencies: [],
            keyFiles: [],
            observations: [],
          },
        ],
        [
          "architecture",
          {
            nodes: [{ id: "1", position: { x: 0, y: 0 }, data: { label: "Main" } }],
            edges: [],
            title: "Demo",
          },
        ],
      ]) {
        const pdf = await request(root + "/report", "A", { kind, data });
        assert.equal(pdf.status, 200, pdf.data.slice(0, 100));
        assert.equal(pdf.data.slice(0, 4), "%PDF");
        assert.match(pdf.cache, /no-store/);
      }
      const body = { first: "org", second: "test", key: randomUUID() };
      assert.equal((await request("compare", "anon", body)).status, 200);
      assert.equal((await request("compare", "anon", body)).status, 200);
      assert.equal((await request("compare", "anon", { ...body, key: randomUUID() })).status, 403);
      assert.equal((await request("compare", "A", body)).status, 200);
      if (process.env.DEVDNA_BENCH) {
        const start = performance.now();
        assert.equal((await request("users/fresh","A")).status, 200);
        console.log("First local fixture profile", performance.now() - start);
        for (const path of [
          "users/org",
          "users/org/repos",
          root,
          root + "/contents?branch=main",
          root + "/contents?branch=main&path=README.md",
          root + "/contents?branch=main&path=index.js",
          root + "/architecture?branch=main",
          root + "/chat/conversations?branch=main",
          "mongo",
        ]) {
          const times = [];
          for (let i = 0; i < 21; i++) {
            const started = performance.now();
            if (path === "mongo")
              await User.findOne({ githubUsername: "org" }).select("-repositories").lean();
            else assert.equal((await request(path, path.startsWith("users/") ? "anon" : "A")).status, 200);
            if (i) times.push(performance.now() - started);
          }
          times.sort((a, b) => a - b);
          console.log("BENCH", path, times[9], times[18]);
        }
        console.log("BENCH", JSON.stringify(github.getGitHubDiagnostics()));
      }
    });
  },
);
