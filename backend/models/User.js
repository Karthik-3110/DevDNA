const mongoose = require("mongoose");

const topLanguageSchema = new mongoose.Schema(
  {
    name: String,
    percentage: Number,
  },
  { _id: false },
);

const userSchema = new mongoose.Schema(
  {
    githubUsername: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    githubId: {
      type: Number,
      index: true,
    },
    name: String,
    login: String,
    avatar_url: String,
    html_url: String,
    bio: String,
    blog: String,
    location: String,
    company: String,
    twitterUsername: String,
    socialAccounts: { type: [mongoose.Schema.Types.Mixed], default: [] },
    followers: Number,
    following: Number,
    repoCount: Number,
    topSkill: String,
    dna: String,
    topLanguages: [topLanguageSchema],
    activityScore: Number,
    contributionCount: Number,
    contributionSource: String,
    hasRealContributionActivity: Boolean,
    activityCalendar: mongoose.Schema.Types.Mixed,
    repositories: { type: [mongoose.Schema.Types.Mixed], default: [] },
    etag: { type: String, default: "" },
    reposEtag: { type: String, default: "" },
    fetchedAt: { type: Date, default: Date.now },
    lastSyncedAt: { type: Date, default: Date.now },
    syncStatus: { type: String, enum: ["cached", "syncing", "updated", "stale", "failed"], default: "updated" },
    lastSyncError: { type: String, default: "" },
    // Repository-list prefetch bookkeeping. `reposPrefetchCheckedAt` records the
    // last scheduling/check attempt while `reposPrefetchedAt` only advances
    // after a complete, successful metadata write.
    reposPrefetchedAt: { type: Date, default: null, index: true },
    reposPrefetchCheckedAt: { type: Date, default: null },
    reposPrefetchStatus: { type: String, enum: ["idle", "queued", "updated", "partial", "failed"], default: "idle" },
    reposPrefetchError: { type: String, default: "" },
  },
  // updatedAt is the cache freshness marker used by the profile controller.
  { timestamps: true },
);

userSchema.index({ lastSyncedAt: 1, syncStatus: 1 });

module.exports = mongoose.models.User || mongoose.model("User", userSchema);
