const Usage = require("../models/GuestUsage");
const { randomUUID } = require("node:crypto");
const { githubRequest } = require("./githubService");
const { isDatabaseConnected } = require("../config/db");
function limit(name, fallback) {
  const n = Number(process.env[name]);
  return Number.isSafeInteger(n) && n > 0 ? n : fallback;
}
const searchLimit = limit("GUEST_PROFILE_SEARCH_LIMIT", 3);
const comparisons = limit("GUEST_COMPARISON_LIMIT", 1);
function fail(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}
function handle(fn) {
  return (req, res, next) =>
    Promise.resolve()
      .then(() => fn(req, res, next))
      .catch((e) => {
        if (res.headersSent) return next(e);
        if (e.status && /^[A-Z_]+$/.test(e.code))
          return res.status(e.status).json({ code: e.code, message: e.message });
        if (e.status === 404)
          return res.status(404).json({ code: "RESOURCE_NOT_FOUND", message: "Resource not found." });
        return res
          .status(503)
          .json({ code: "SERVICE_UNAVAILABLE", message: "Temporarily unavailable. Please try again." });
      });
}
let admin;
const checks = new Map();
function verify(token) {
  if (!admin) {
    const { initializeApp, cert } = require("firebase-admin/app");
    const { getAuth } = require("firebase-admin/auth");
    const {
      FIREBASE_PROJECT_ID: projectId,
      FIREBASE_CLIENT_EMAIL: clientEmail,
      FIREBASE_PRIVATE_KEY: key,
    } = process.env;
    if (!projectId || !clientEmail || !key) throw fail(503, "AUTH_UNAVAILABLE", "Sign-in is not configured.");
    admin = getAuth(
      initializeApp({ credential: cert({ projectId, clientEmail, privateKey: key.replace(/\\n/g, "\n") }) }),
    );
  }
  // Signatures and expiration are checked every time. Bound the extra
  // account lookup for revocation to one per token per 30 seconds.
  const digest=require("node:crypto").createHash("sha256").update(token).digest("hex");
  const entry=checks.get(digest);
  if(entry?.until>Date.now())return admin.verifyIdToken(token);
  if(entry?.pending)return entry.pending;
  const pending=admin.verifyIdToken(token,true).then(claims=>{
    if(checks.size>=1000)checks.delete(checks.keys().next().value);
    checks.set(digest,{until:Math.min(claims.exp*1000,Date.now()+30000)});
    return claims;
  },error=>{checks.delete(digest);throw error});
  checks.set(digest,{pending});
  return pending;
}
const identity = (verifyToken = verify) =>
  handle(async (req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    const token = /^Bearer ([^\s]+)$/i.exec(req.get("Authorization") || "")?.[1];
    if (!token) throw fail(401, "AUTH_REQUIRED", "Sign in or restore your guest session.");
    let claims;
    try {
      claims = await verifyToken(token);
    } catch (e) {
      if (
        !/^auth\/(argument-error|invalid-id-token|id-token-expired|id-token-revoked|user-disabled|user-not-found|invalid-credential)$/.test(
          e.code,
        )
      )
        throw e;
      throw fail(401, "AUTH_REQUIRED", "Please sign in again.");
    }
    const provider = claims.firebase?.sign_in_provider;
    const guest = provider === "anonymous";
    if (
      !claims.uid ||
      (!guest && !["password", "google.com"].includes(provider))
    )
      throw fail(403, "UNSUPPORTED_IDENTITY", "Use a supported sign-in method.");
    req.user = { uid: claims.uid, provider, guest };
    next();
  });
function registered(req, res, next) {
  if (req.user.guest)
    return res
      .status(403)
      .json({ code: "REGISTERED_ACCOUNT_REQUIRED", message: "Please sign in to continue." });
  next();
}
function db() {
  if (!isDatabaseConnected())
    throw fail(503, "CREDITS_UNAVAILABLE", "Unable to check credits. Please retry.");
  return Usage;
}
async function init(uid) {
  try {
    await db().updateOne(
      { _id: uid },
      { $setOnInsert: { searches: [], comparisons: [] } },
      { upsert: true, timestamps: false },
    );
  } catch (e) {
    if (e.code !== 11000) throw e;
  }
}
function balance(doc){
 const done=(doc?.searches||[]).filter(item=>item.completedAt);
 return {searchRemaining:Math.max(0,searchLimit-done.length),comparisonRemaining:Math.max(0,comparisons-(doc?.comparisons?.length||0)),authorizedProfiles:[...new Set(done.map(row=>row.username))]};
}
async function usage(uid){
 return balance(await db().findById(uid).select("searches comparisons.key").lean());
}
const validName=value=>typeof value==="string"&&/^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}$/i.test(value);
const profileAccess=handle(async(req,res,next)=>{
 const username=req.params.username;
 if(!validName(username))throw fail(400,"INVALID_USERNAME","Enter a valid GitHub username.");
 if(req.user.guest&&!await db().exists({_id:req.user.uid,searches:{$elemMatch:{username:username.toLowerCase(),completedAt:{$exists:true}}}})){
   throw fail(403,"PROFILE_SEARCH_REQUIRED","Search this username first to open its dashboard.");
 }
 next()
});
async function search(uid,key,username,work){
 await init(uid);
 const lease=randomUUID();
 const now=new Date();
 // Keep completed actions forever. Prune only abandoned reservations.
 await db().updateOne({_id:uid,"searches.expires":{$lte:now}},{$pull:{searches:{expires:{$lte:now}}}});
 const acquired=await db().updateOne({_id:uid,"searches.key":{$ne:key},["searches."+(searchLimit-1)]:{$exists:false}},
 {$push:{searches:{key,username,lease,expires:new Date(+now+120000)}}});
 if(!acquired.modifiedCount){
   const doc=await db().findById(uid).select("searches comparisons.key").lean();
   const prior=doc.searches.find(row=>row.key===key);
   if(prior&&prior.username!==username)throw fail(409,"ACTION_CONFLICT","Start a new search.");
   if(prior?.completedAt)return {profile:await work(),credits:balance(doc)};
   if(!balance(doc).searchRemaining)throw fail(403,"SEARCH_LIMIT_REACHED","Sign in to search more profiles.");
   throw fail(409,"SEARCH_PENDING","A search is still in progress.");
 }
 const filter={_id:uid,"searches.lease":lease};
 try{
   const profile=await work();
   const doc=await db().findOneAndUpdate(filter,{$set:{"searches.$.completedAt":new Date()},$unset:{"searches.$.lease":1,"searches.$.expires":1}},{returnDocument:"after",projection:{searches:1,"comparisons.key":1}}).lean();
   if(!doc)throw fail(409,"RESERVATION_EXPIRED","Please retry the search.");
   return {profile,credits:balance(doc)};
 }catch(error){
   await Usage.updateOne(filter,{$pull:{searches:{lease}}}).catch(()=>{});
   throw error
 }
}
const repository = () =>
  handle(async (req, res, next) => {
    const { owner, repo } = req.params;
    if (!/^[a-z0-9][a-z0-9-]{0,38}$/i.test(owner) || !/^(?!\.{1,2}$)[\w.-]{1,100}$/.test(repo))
      throw fail(400, "INVALID_REPOSITORY", "Invalid repository.");
    const info = await githubRequest(
      "/repos/" + owner + "/" + repo,
      {},
      { priority: "interactive", includeTopics: true, requireFresh: true },
    );
    if (!info?.id || info.private !== false || (info.visibility && info.visibility !== "public"))
      throw fail(404, "RESOURCE_NOT_FOUND", "Repository not found.");
    req.publicRepository = info;
    next();
  });
async function compare(uid, key, pair, work) {
  await init(uid);
  const lease = randomUUID();
  const reserved = await db().updateOne(
    {
      _id: uid,
      "comparisons.key": { $ne: key },
      ["comparisons." + (comparisons - 1)]: { $exists: false },
      $or: [{ "pending.lease": { $exists: false } }, { "pending.expires": { $lte: new Date() } }],
    },
    { $set: { pending: { lease, expires: new Date(Date.now() + 120000) } } },
  );
  if (!reserved.modifiedCount) {
    const doc = await db().findById(uid).lean();
    const prior = doc.comparisons.find((c) => c.key === key);
    if (prior?.pair === pair) return prior.profiles;
    if (doc.comparisons.length >= comparisons)
      throw fail(403, "COMPARISON_LIMIT_REACHED", "Sign in for more comparisons.");
    throw fail(409, "COMPARISON_PENDING", "Comparison already requested.");
  }
  const filter = { _id: uid, "pending.lease": lease };
  try {
    const profiles = await work();
    const result = await db().updateOne(filter, {
      $push: { comparisons: { key, pair, profiles } },
      $unset: { pending: 1 },
    });
    if (!result.modifiedCount) throw fail(409, "RESERVATION_EXPIRED", "Please retry the comparison.");
    return profiles;
  } catch (e) {
    await Usage.updateOne(filter, { $unset: { pending: 1 } }).catch(() => {});
    throw e;
  }
}
module.exports = { handle, fail, identity, registered, repository, usage, search, profileAccess, validName, compare };
