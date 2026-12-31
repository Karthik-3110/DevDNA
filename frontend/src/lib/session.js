import { safeGetItem, safeSetItem } from "./safeStorage.js";
export const marker = "devdna:restore";
export const returning = !!safeGetItem(marker);
let state = {
  currentUser: null,
  isRegistered: false,
  status: returning?"initializing":"signedOut", isGuest: false,
  isAuthenticated: false,
  authLoading: returning,
  credits: null,
};
const listeners = new Set();
let ready,
  controller = new AbortController();
export const snapshot = () => state;
export const sessionSignal = () => controller.signal;
export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function update(changes) {
  state = { ...state, ...changes };
  listeners.forEach((fn) => fn());
}
function publish(user, registered) {
  if (user && !safeGetItem(marker)) safeSetItem(marker, "1");
  const changed = state.currentUser?.uid !== user?.uid || state.isRegistered !== registered;
  if (changed) {
    controller.abort();
    controller = new AbortController();
  }
  update({
    currentUser: user,
    isRegistered: registered,
    isAuthenticated: registered,
    isGuest: Boolean(user?.isAnonymous), status: registered?"authenticated":!user?"signedOut":user.isAnonymous?"guest":"error",
    authLoading: false,
    ...(changed ? { credits: null } : {}),
  });
}
export function init() {
  return (ready ??= import("./firebase.js")
    .then((m) => m.start(publish))
    .catch((error) => {
      ready = null;
      update({ authLoading: false,status:"error" });
      throw error;
    }));
}
export async function identity(create=false) {
 try {
 const sdk=await init();
 if(create&&!state.currentUser)await sdk.ensureGuest();
 }catch(error){update({status:"error"});throw new Error(authMessage(error))}
 if(!state.isGuest&&!state.isRegistered)throw new Error("Search for this profile or sign in to continue.");
 return state.currentUser
}
export function authMessage(e){
 return ({
 "auth/invalid-credential":"Check your email address and password.",
 "auth/email-already-in-use":"This email is already registered. Try signing in.",
 "auth/popup-closed-by-user":"Google sign-in was cancelled.",
 "auth/popup-blocked":"Allow pop-ups for Google sign-in.",
 "auth/weak-password":"Choose a stronger password.",
 "auth/network-request-failed":"Check your connection and try again.",
 "auth/too-many-requests":"Please wait a few minutes before trying again.",
 "auth/admin-restricted-operation":"Guest access is unavailable. Please sign in.",
 "auth/operation-not-allowed":"This sign-in method is unavailable. Please try another."
 })[e.code]||"Unable to authenticate. Please try again."
}
export function setCredits(credits) {
  update({ credits });
}
