import { initializeApp } from "firebase/app";
import {
  getAuth,
  onIdTokenChanged,
  signInAnonymously,
  linkWithPopup,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithCredential,
  signInWithEmailAndPassword,
  EmailAuthProvider,
  linkWithCredential,
  createUserWithEmailAndPassword,
  updateProfile,
  sendPasswordResetEmail,
  signOut,
} from "firebase/auth";
const env = import.meta.env;
const config = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};
if (!config.apiKey || !config.projectId || !config.authDomain)
  throw new Error("Firebase sign-in is not configured.");
// Separate SDK persistence keeps a previous anonymous session available after
// logging out of an existing account. Linking upgrades the guest in place.
const guest = getAuth(initializeApp(config, "trial"));
const account = getAuth(initializeApp(config, "account"));
const active = () => account.currentUser || guest.currentUser;
export async function start(publish) {
  await Promise.all([guest.authStateReady(), account.authStateReady()]);
  let version = 0;
  const sync = async () => {
    const current = ++version;
    const user = active();
    let registered = false;
    if (user && !user.isAnonymous) {
      const token = await user.getIdTokenResult();
      registered =
        ["google.com", "password"].includes(token.signInProvider);
    }
    if (current === version) publish(user, registered);
  };
  await sync();
  for (const auth of [account, guest]) onIdTokenChanged(auth, () => sync().catch(() => publish(null, false)));
  let creating;
  async function ensureGuest() {
    if (!active()) await signInAnonymously(guest);
    await sync();
    return active();
  }
  return {
    ensureGuest: () =>
      (creating ??= (
        navigator.locks ? navigator.locks.request("devdna-guest", ensureGuest) : ensureGuest()
      ).finally(() => {
        creating = null;
      })),
    async signInWithGoogle() {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      if (active()?.isAnonymous) {
        try {
          await linkWithPopup(active(), provider);
        } catch (e) {
          if (e.code !== "auth/credential-already-in-use") throw e;
          const credential = GoogleAuthProvider.credentialFromError(e);
          if (!credential) throw e;
          await signInWithCredential(account, credential);
        }
      } else await signInWithPopup(account, provider);
      await active().getIdToken(true);
      await sync();
    },
    async signInWithEmail(email, password) {
      const user = active();
      await signInWithEmailAndPassword(
        user && !user.isAnonymous && user.email === email ? user.auth : account,
        email,
        password,
      );
      await sync();
    },
    async registerWithEmail(email, password, name) {
      const { user } = active()?.isAnonymous
        ? await linkWithCredential(active(), EmailAuthProvider.credential(email, password))
        : await createUserWithEmailAndPassword(account, email, password);
      try { await updateProfile(user,{displayName:name}); }
      finally { await sync(); }
    },
    resetPassword: (email) => sendPasswordResetEmail(account, email),
    async logout() {
      await Promise.all(
        [guest, account].filter((a) => a.currentUser && !a.currentUser.isAnonymous).map((a) => signOut(a)),
      );
      await sync();
    },
  };
}
