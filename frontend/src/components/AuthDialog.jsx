import {useRef,useEffect,useState} from "react"
import {X,Eye,EyeOff,Loader2} from "lucide-react"
import BrandLogo from "./BrandLogo"
import {useAuth} from "./Auth"
import {authMessage} from "../lib/session"
import "@fontsource/poppins/latin-400.css"
import "@fontsource/poppins/latin-600.css"
import "./auth.css"

const prompts={
 repo:["Sign in to explore this repository","Explore source code, visualize architecture, preview projects and chat with repositories."],
 search:["You’ve used your three free searches","Sign in to continue your search and explore unlimited profiles."],
 compare:["You’ve used your free comparison","Sign in to compare more developers."],
 login:["Welcome back","Sign in to explore repositories and access your personal workspace."],
 register:["Create your account","Explore repositories and save your conversations."],
 reset:["Reset your password","Enter your email to request a password reset link."]
}
function GoogleIcon(){
 return <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.6 12.25c0-.78-.07-1.52-.2-2.25H12v4.26h5.94a5.1 5.1 0 0 1-2.2 3.35v2.77h3.56c2.1-1.93 3.3-4.78 3.3-8.13"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.3-2.62l-3.56-2.77C12.6 19.7 7.16 18.45 5.7 14.1H2v2.84A11 11 0 0 0 12 23"/><path fill="#FBBC05" d="M5.7 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2A11 11 0 0 0 2 16.94Z"/><path fill="#EA4335" d="M12 5.3c1.62 0 3.06.56 4.2 1.66l3.14-3.14A10.6 10.6 0 0 0 12 1 11 11 0 0 0 2 7.06L5.7 9.9A6.6 6.6 0 0 1 12 5.3"/></svg>
}
export default function AuthDialog({feature,close}){
 const auth=useAuth(),ref=useRef(),lock=useRef(false)
 const [mode,setMode]=useState("login"),[visible,show]=useState(false),[message,setMessage]=useState(""),[busy,setBusy]=useState("")
 const login=mode==="login",register=mode==="register",reset=mode==="reset"
 const [heading,description]=prompts[login&&feature in prompts?feature:mode]
 useEffect(()=>{
 const node=ref.current,previous=document.activeElement
 node.showModal()
 return ()=>{node.close();previous?.focus?.({preventScroll:true})}
 },[])
 useEffect(()=>{ref.current.querySelector("input")?.focus({preventScroll:true})},[mode])
 function change(next){setMessage("");show(false);setMode(next)}
 async function run(which,fn){
 if(lock.current)return
 lock.current=true;setBusy(which);setMessage("")
 try{await fn();if(reset)setMessage("Check your inbox for a password reset link.")}
 catch(e){setMessage(authMessage(e))}
 finally{lock.current=false;setBusy("")}
 }
 function submit(e){
 e.preventDefault()
 const {fullName,email,password,confirmPassword}=e.currentTarget.elements
 const invalid=(field,text)=>{setMessage(text);field.focus()}
 if(register&&!fullName.value.trim())return invalid(fullName,"Enter your full name.")
 if(!email.value.trim()||!email.validity.valid)return invalid(email,"Enter a valid email address.")
 const address=email.value.trim()
 if(reset)return run(mode,()=>auth.resetPassword(address))
 if(!password.value)return invalid(password,"Enter your password.")
 if(register&&password.value.length<6)return invalid(password,"Use at least six characters.")
 if(register&&password.value!==confirmPassword.value)return invalid(confirmPassword,"Passwords don’t match.")
 run(mode,()=>register?auth.registerWithEmail(address,password.value,fullName.value.trim()):auth.signInWithEmail(address,password.value))
 }
 const link="text-cyan-300 hover:underline"
 const button="flex h-11 w-full items-center justify-center gap-2 rounded-lg text-sm font-semibold transition disabled:opacity-60 "
 return <dialog ref={ref} aria-labelledby="access-heading" onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===ref.current)close()}} className="dna-access m-auto w-[min(28rem,94vw)] max-h-[94dvh] rounded-2xl border border-[#294366] bg-[#08152f] text-white shadow-2xl">
 <form noValidate onSubmit={submit} className="relative min-h-[min(36rem,85dvh)] p-5 text-xs sm:p-7">
 <button type="button" aria-label="Close" onClick={close} className="absolute right-4 top-4 p-2 text-slate-400 hover:text-white"><X size={19}/></button>
 <div className="flex items-center gap-3"><BrandLogo className="size-10"/><span className="font-mono text-[10px] tracking-[.2em] text-cyan-300">DEVELOPER ACCESS</span></div>
 <h2 id="access-heading" className="mt-5 text-2xl font-semibold">{heading}</h2>
 <p className="mb-5 mt-2 text-[13px] leading-5 text-slate-300">{description}</p>
 <fieldset disabled={!!busy} className="space-y-3">
 {!reset&&<><button type="button" onClick={()=>run("google",auth.signInWithGoogle)} className={button+"border border-[#38567d] bg-[#102443] hover:border-cyan-400"}><GoogleIcon/>{busy==="google"?"Signing you in…":"Continue with Google"}</button>
 <div className="flex items-center gap-3 py-1 font-mono text-[10px] tracking-widest text-slate-400"><hr className="flex-1 border-slate-700"/>{login&&feature?"Sign in with email":"OR CONTINUE WITH EMAIL"}<hr className="flex-1 border-slate-700"/></div></>}
 {register&&<label>Full name<input name="fullName" autoComplete="name" maxLength={100}/></label>}
 <label>Email address<input type="email" name="email" autoComplete="email" required/></label>
 {!reset&&<div className="relative"><label>Password<input name="password" type={visible?"text":"password"} autoComplete={register?"new-password":"current-password"}/></label>
 <button type="button" aria-label={visible?"Hide password":"Show password"} className="absolute bottom-0 right-0 p-3 text-slate-300 hover:text-cyan-300" onClick={()=>show(!visible)}>{visible?<EyeOff size={17}/>:<Eye size={17}/>}</button></div>}
 {register&&<label>Confirm password<input name="confirmPassword" type={visible?"text":"password"} autoComplete="new-password"/></label>}
 {login&&<button type="button" onClick={()=>change("reset")} className={link+" block ml-auto"}>Forgot password?</button>}
 {message&&<p role="alert" className="text-cyan-100">{message}</p>}
 <button className={button+"bg-blue-600 hover:bg-blue-500"}>{busy&&busy!=="google"?<><Loader2 size={16} className="animate-spin"/>{reset?"Sending link…":register?"Creating account…":"Signing you in…"}</>:reset?"Send reset link":register?"Create account":"Sign In"}</button>
 <p className="pt-2 text-center text-slate-300">{login?"Don’t have an account? ":register?"Already have an account? ":""}<button type="button" className={link} onClick={()=>change(login?"register":"login")}>{login?"Create account":"Back to sign in"}</button></p>
 </fieldset></form></dialog>
}
