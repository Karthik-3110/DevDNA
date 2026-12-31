const router = require("express").Router();
const { identity, handle, usage, compare, fail, search,validName } = require("../services/access");
const { getUserProfile } = require("../controllers/userController");
router.get("/bootstrap", (_req, res) => res.json({ usernameMaxLength: 39, service: "DevDNA" }));
router.get(
  "/session",
  identity(),
  handle(async (req, res) => res.json(req.user.guest ? await usage(req.user.uid) : { registered: true })),
);
async function profile(username, ip, summaryOnly=true) {
  // Reuse the profile controller's cache, rate limit and durable prefetch.
  let status = 200;
  const result = await getUserProfile(
    { params: { username }, query: {}, ip },
    {
      status(value) {
        status = value;
        return this;
      },
      json(value) {
        return value;
      },
    },
  );
  if (status !== 200 || !result?.login)
    throw fail(status === 200 ? 502 : status, "PROFILE_FAILED", result?.message || "Profile unavailable.");
  if(!summaryOnly)return result;
  const { activityCalendar, ...summary } = result;
  return summary;
}
router.post("/search",identity(),handle(async(req,res)=>{
 const {username,key}=req.body||{};
 if(!validName(username)||typeof key!=="string"||!/^[-a-z0-9]{16,64}$/i.test(key))throw fail(400,"INVALID_INPUT","Enter a valid GitHub username.");
 const name=username.toLowerCase();
 const work=async()=>{
   const data=await profile(name,req.ip,false);
   if(req.aborted||res.destroyed)throw fail(400,"CANCELLED","Request cancelled.");
   return data;
 };
 res.json(req.user.guest?await search(req.user.uid,key,name,work):{profile:await work()});
}));
router.post(
  "/compare",
  identity(),
  handle(async (req, res) => {
    const { first, second, key } = req.body || {};
    if (
      ![first,second].every(validName) ||
      first.toLowerCase() === second.toLowerCase() ||
      typeof key !== "string" ||
      !/^[-a-z0-9]{16,64}$/i.test(key)
    )
      throw fail(400, "INVALID_INPUT", "Enter two different GitHub usernames.");
    const work = async () => {
      const profiles = await Promise.all([profile(first, req.ip), profile(second, req.ip)]);
      if (req.aborted || res.destroyed) throw fail(400, "CANCELLED", "Request cancelled.");
      return profiles;
    };
    const profiles = req.user.guest
      ? await compare(req.user.uid, key, (first + "/" + second).toLowerCase(), work)
      : await work();
    res.json({ profiles, credits:req.user.guest?await usage(req.user.uid):undefined });
  }),
);
module.exports = router;
