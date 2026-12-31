import {
  createContext,
  useContext,
  useSyncExternalStore,
  useState,
  useEffect,
  useRef,
  lazy,
  Suspense,
} from "react";
import { snapshot, subscribe, init, marker, returning } from "../lib/session";
const Dialog = lazy(() => import("./AuthDialog"));
const Auth = createContext(null);
export const useAuth = () => useContext(Auth);
export function AuthProvider({ children }) {
  const state = useSyncExternalStore(subscribe, snapshot);
  const [modal, setModal] = useState(null);
  const action = useRef();
  function prompt(feature = "", resume) {
    init().catch(() => {});
    action.current = resume;
    setModal({ feature });
  }
  function dismiss(){
    const node=document.querySelector("dialog.dna-access")
    if(!node||matchMedia("(prefers-reduced-motion: reduce)").matches)return close()
    action.current=null
    node.animate([{opacity:1},{opacity:0,transform:"translateY(5px)"}],{duration:110,fill:"forwards"}).finished.then(close,()=>{})
  }
  function close() {
    action.current = null;
    setModal(null);
  }
  useEffect(() => {
    const restore = () => init().catch(() => {});
    if (returning) restore();
    const listen = (e) => {
      if (e.key === marker) restore();
    };
    window.addEventListener("storage", listen);
    return () => window.removeEventListener("storage", listen);
  }, []);
  useEffect(() => {
    if (state.isRegistered && modal) {
      const resume = action.current;
      close();
      resume?.();
    }
  }, [state.isRegistered, modal]);
  useEffect(() => {
    if (!state.currentUser?.isAnonymous) return;
    const refresh = () => import("../lib/githubApi").then((m) => m.refreshCredits()).catch(() => {});
    if(returning)refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [state.currentUser?.uid, state.isRegistered]);
  const call =
    (name) =>
    (...args) =>
      init().then((sdk) => sdk[name](...args));
  const value = {
    ...state,
    prompt,
    logout: call("logout"),
    signInWithGoogle: call("signInWithGoogle"),
    signInWithEmail: call("signInWithEmail"),
    registerWithEmail: call("registerWithEmail"),
    resetPassword: call("resetPassword"),

  };
  return (
    <Auth.Provider value={value}>
      {children}
      {modal && (
        <Suspense fallback={null}>
          <Dialog feature={modal.feature} close={dismiss} />
        </Suspense>
      )}
    </Auth.Provider>
  );
}
function Avatar({user}){
 const [failed,setFailed]=useState(false);
 const initials=(user.displayName||user.email?.split("@")[0]||"D").trim().split(/\s+/).slice(0,2).map(w=>w[0]).join("").toUpperCase()
 return <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-full border border-cyan-400/40 bg-[#102749] text-sm font-semibold text-cyan-200 transition group-hover:border-cyan-300 sm:size-10">{user.photoURL&&!failed?<img src={user.photoURL} referrerPolicy="no-referrer" alt="" onError={()=>setFailed(true)} className="size-full object-cover"/>:initials}</span>
}
export function Account(){
 const {currentUser:user,isRegistered,prompt,logout,credits,authLoading}=useAuth()
 const [open,setOpen]=useState(false)
 const box=useRef(),toggle=useRef(),exit=useRef()
 useEffect(()=>{
 if(!open)return
 const outside=e=>{if(!box.current?.contains(e.target))setOpen(false)}
 document.addEventListener("pointerdown",outside)
 return ()=>document.removeEventListener("pointerdown",outside)
 },[open])
 useEffect(()=>setOpen(false),[user?.uid,isRegistered])
 const usage=credits||(!user&&!authLoading?{searchRemaining:3,comparisonRemaining:1}:null)
 return <div ref={box} className="relative flex shrink-0 items-center gap-3 text-xs text-white" onBlur={e=>{if(!box.current.contains(e.relatedTarget))setOpen(false)}} onKeyDown={e=>{
 if(e.key==="Escape"){toggle.current?.focus();setOpen(false)}
 if(e.key==="ArrowDown"&&isRegistered){e.preventDefault();setOpen(true);requestAnimationFrame(()=>exit.current?.focus())}
 if(e.key==="ArrowUp")toggle.current?.focus()
 }}>
 {isRegistered?<><button className="group rounded-full focus-visible:ring-2 focus-visible:ring-cyan-300" ref={toggle} aria-label="Account" aria-expanded={open} onClick={()=>setOpen(!open)}><Avatar user={user} key={user.uid}/></button>
 {open&&<div className="absolute right-0 top-12 z-50 w-64 max-w-[80vw] rounded-xl border border-[#263d60] bg-[#08152f] p-4 shadow-xl">
 <div className="flex items-center gap-3"><Avatar user={user}/><div className="min-w-0 break-words"><strong>{user.displayName||"Developer"}</strong><p className="mt-1 text-slate-300">{user.email}</p></div></div>
 <button ref={exit} className="mt-4 w-full border-t border-slate-700 pt-3 text-left text-cyan-300 hover:text-white" onClick={()=>{setOpen(false);logout().catch(()=>window.alert("Could not sign out. Try again."))}}>Sign out</button></div>}</>:<>
 {usage&&<span className="hidden font-mono text-cyan-200 xl:inline" title="Free guest searches and comparisons remaining">{usage.searchRemaining} search{usage.searchRemaining===1?"":"es"} · {usage.comparisonRemaining} compare</span>}
 <button className="border border-[#263d60] px-3 py-2 font-semibold text-cyan-300 transition hover:border-cyan-400" onClick={()=>prompt()}>Sign In</button></>}
 </div>
}
