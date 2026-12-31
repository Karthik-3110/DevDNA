// Minimal in-memory MongoDB shim for unit/integration tests that must not
// require a live Atlas connection. It implements only the query/update
// operators used by DevDNA's cache and durable job services.

const mongoose = require("mongoose");
const User = require("../../models/User");
const GitHubCache = require("../../models/GitHubCache");
const BackgroundJob = require("../../models/BackgroundJob");
const RepositorySyncState = require("../../models/RepositorySyncState");
const ResourceSyncState = require("../../models/ResourceSyncState");
const RepositorySnapshot = require("../../models/RepositorySnapshot");

const COLLECTIONS = {
  users: User,
  githubcaches: GitHubCache,
  backgroundjobs: BackgroundJob,
  repositorysyncstates: RepositorySyncState,
  resourcesyncstates: ResourceSyncState,
  repositorysnapshots: RepositorySnapshot,
};

const store = Object.fromEntries(Object.keys(COLLECTIONS).map((name) => [name, []]));
let sequence = 0;

function reset() {
  for (const name of Object.keys(store)) store[name] = [];
}

function toComparable(value) {
  if (value instanceof Date) return value.getTime();
  return value;
}

function equals(actual, expected) {
  if (expected === null || expected === undefined) return actual === null || actual === undefined;
  if (actual instanceof Date || expected instanceof Date) {
    const a = toComparable(actual);
    const b = toComparable(expected);
    return a === b;
  }
  return actual === expected;
}

function compare(actual, expected) {
  const a = toComparable(actual);
  const b = toComparable(expected);
  if (a === undefined || a === null || b === undefined || b === null) return NaN;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b));
}

function matchesCondition(value, condition) {
  if (condition && typeof condition === "object" && !(condition instanceof Date) && !Array.isArray(condition)) {
    const keys = Object.keys(condition);
    if (keys.some((key) => key.startsWith("$"))) {
      return keys.every((key) => {
        const operand = condition[key];
        switch (key) {
          case "$or": return operand.some((part) => matchesCondition(value, part));
          case "$and": return operand.every((part) => matchesCondition(value, part));
          case "$in": return Array.isArray(operand) && operand.some((item) => equals(value, item));
          case "$nin": return Array.isArray(operand) && !operand.some((item) => equals(value, item));
          case "$ne": return !equals(value, operand);
          case "$eq": return equals(value, operand);
          case "$lt": return compare(value, operand) < 0;
          case "$lte": return compare(value, operand) <= 0;
          case "$gt": return compare(value, operand) > 0;
          case "$gte": return compare(value, operand) >= 0;
          case "$exists": return Boolean(operand) === (value !== undefined && value !== null);
          case "$regex": return new RegExp(operand, condition.$options || "").test(String(value ?? ""));
          case "$options": return true;
          default: return true;
        }
      });
    }
    return Boolean(value) && typeof value === "object"
      && Object.entries(condition).every(([key, part]) => matchesCondition(value[key], part));
  }
  return equals(value, condition);
}

function getPath(doc, key) {
  return String(key).split(".").reduce((value, part) => (value && typeof value === "object" ? value[part] : undefined), doc);
}

function matches(doc, filter = {}) {
  return Object.entries(filter || {}).every(([key, condition]) => {
    if (key === "$or") return condition.some((part) => matches(doc, part));
    if (key === "$and") return condition.every((part) => matches(doc, part));
    return matchesCondition(getPath(doc, key), condition);
  });
}

function assign(target, values) {
  for (const [key, value] of Object.entries(values || {})) {
    if (key === "_id" || key === "__v") continue;
    target[key] = value;
  }
}

function applyUpdate(target, update, isInsert) {
  const isOperatorUpdate = update && typeof update === "object" && Object.keys(update).some((key) => key.startsWith("$"));
  const parts = isOperatorUpdate ? update : { $set: update };
  if (parts.$setOnInsert && isInsert) assign(target, parts.$setOnInsert);
  if (parts.$set) assign(target, parts.$set);
  if (parts.$inc) {
    for (const [key, amount] of Object.entries(parts.$inc)) {
      target[key] = Number(target[key] || 0) + Number(amount || 0);
    }
  }
  if (parts.$unset) {
    for (const key of Object.keys(parts.$unset)) delete target[key];
  }
}

function projection(fields, doc) {
  if (!fields || !doc) return doc;
  if (typeof fields === "object") {
    const slices = Object.entries(fields).filter(([,v])=>Number.isInteger(v?.$slice));
    if(slices.length){
      doc={...doc};
      for(const [key,{$slice:n}] of slices)if(Array.isArray(doc[key]))doc[key]=n>=0?doc[key].slice(0,n):doc[key].slice(n);
    }
    const included = Object.entries(fields).filter(([, value]) => value === 1 || value === true || Number.isInteger(value?.$slice)).map(([key]) => key);
    if (included.length) return Object.fromEntries(included.filter((key) => key in doc).map((key) => [key, doc[key]]));
    const excluded = Object.entries(fields).filter(([, value]) => value === 0 || value === false).map(([key]) => key);
    return Object.fromEntries(Object.entries(doc).filter(([key]) => !excluded.includes(key)));
  }
  const tokens = String(fields).trim().split(/\s+/).filter(Boolean);
  const excluded = tokens.filter((token) => token.startsWith("-")).map((token) => token.slice(1));
  const included = tokens.filter((token) => !token.startsWith("-"));
  if (excluded.length && !included.length) {
    return Object.fromEntries(Object.entries(doc).filter(([key]) => !excluded.includes(key)));
  }
  if (included.length) {
    return Object.fromEntries(included.filter((key) => key in doc).map((key) => [key, doc[key]]));
  }
  return doc;
}

function sortDocs(docs, sorter) {
  if (!sorter) return docs;
  const entries = Object.entries(sorter);
  return [...docs].sort((a, b) => {
    for (const [key, direction] of entries) {
      const cmp = compare(a[key], b[key]);
      if (cmp !== 0) return cmp * (Number(direction) === -1 ? -1 : 1);
    }
    return 0;
  });
}

function makeQuery(execute) {
  let fields = null;
  let sorter = null;
  let limit = null;
  const query = {
    select(value) { fields = value; return query; },
    lean() { return query; },
    sort(value) { sorter = value; return query; },
    limit(value) { limit = value; return query; },
    catch(reject) { return query.then(undefined, reject); },
    then(resolve, reject) {
      try {
        let result = execute();
        if (Array.isArray(result)) {
          result = sortDocs(result, sorter);
          if (limit) result = result.slice(0, limit);
          return Promise.resolve(result.map((doc) => projection(fields, doc))).then(resolve, reject);
        }
        return Promise.resolve(result ? projection(fields, result) : null).then(resolve, reject);
      } catch (error) {
        return Promise.reject(error);
      }
    },
  };
  return query;
}

function collectionFor(model) {
  const entry = Object.entries(COLLECTIONS).find(([, candidate]) => candidate === model);
  if (!entry) throw new Error("Model is not registered in fakeMongo");
  return store[entry[0]];
}

function install(mock) {
  const originalReadyStateDescriptor = Object.getOwnPropertyDescriptor(mongoose.connection, "readyState");
  const originalDbDescriptor = Object.getOwnPropertyDescriptor(mongoose.connection, "db");
  Object.defineProperty(mongoose.connection, "readyState", { value: 1, configurable: true });
  // Models compiled lazily during a test need conn.db.collection() to exist,
  // even though all queries are intercepted by the in-memory shim.
  Object.defineProperty(mongoose.connection, "db", {
    value: { collection: () => ({}) },
    configurable: true,
  });

  for (const model of Object.values(COLLECTIONS)) {
    const docs = () => collectionFor(model);

    mock.method(model, "findOne", (filter = {}) => makeQuery(() => docs().find((doc) => matches(doc, filter)) || null));
    mock.method(model, "find", (filter = {}) => makeQuery(() => docs().filter((doc) => matches(doc, filter))));

    mock.method(model, "findOneAndUpdate", (filter = {}, update = {}, options = {}) => makeQuery(() => {
      const existing = docs().find((doc) => matches(doc, filter));
      if (existing) {
        const before = { ...existing };
        applyUpdate(existing, update, false);
        existing.updatedAt = new Date();
        return options.new || options.returnDocument==="after" ? existing : before;
      }
      if (!options.upsert) return null;
      const inserted = { _id: new mongoose.Types.ObjectId(), createdAt: new Date(), updatedAt: new Date() };
      for (const [key, value] of Object.entries(filter)) {
        if (!key.startsWith("$") && value && typeof value !== "object" && !(value instanceof Date)) inserted[key] = value;
      }
      applyUpdate(inserted, update, true);
      docs().push(inserted);
      return options.new || options.returnDocument==="after" ? inserted : null;
    }));

    mock.method(model, "updateOne", async (filter = {}, update = {}) => {
      const existing = docs().find((doc) => matches(doc, filter));
      if (!existing) return { acknowledged: true, matchedCount: 0, modifiedCount: 0 };
      applyUpdate(existing, update, false);
      existing.updatedAt = new Date();
      return { acknowledged: true, matchedCount: 1, modifiedCount: 1 };
    });

    mock.method(model, "updateMany", async (filter = {}, update = {}) => {
      let modifiedCount = 0;
      for (const doc of docs()) {
        if (matches(doc, filter)) {
          applyUpdate(doc, update, false);
          modifiedCount += 1;
        }
      }
      return { acknowledged: true, modifiedCount };
    });

    mock.method(model, "deleteOne", async (filter = {}) => {
      const index = docs().findIndex((doc) => matches(doc, filter));
      if (index < 0) return { acknowledged: true, deletedCount: 0 };
      docs().splice(index, 1);
      return { acknowledged: true, deletedCount: 1 };
    });

    mock.method(model, "deleteMany", async (filter = {}) => {
      const keep = docs().filter((doc) => !matches(doc, filter));
      const deletedCount = docs().length - keep.length;
      store[Object.entries(COLLECTIONS).find(([, candidate]) => candidate === model)[0]] = keep;
      return { acknowledged: true, deletedCount };
    });

    mock.method(model, "create", async (doc) => {
      if (doc.key !== undefined && docs().some((item) => item.key === doc.key)) {
        throw Object.assign(new Error("Duplicate key"), { code: 11000 });
      }
      const inserted = { _id: new mongoose.Types.ObjectId(), createdAt: new Date(), updatedAt: new Date(), ...doc };
      docs().push(inserted);
      return inserted;
    });
  }

  return () => {
    if (originalReadyStateDescriptor) Object.defineProperty(mongoose.connection, "readyState", originalReadyStateDescriptor);
    else delete mongoose.connection.readyState;
    if (originalDbDescriptor) Object.defineProperty(mongoose.connection, "db", originalDbDescriptor);
    else delete mongoose.connection.db;
  };
}

module.exports = {
  COLLECTIONS,
  reset,
  install,
  store,
  nextId: () => `fake-${++sequence}`,
};
