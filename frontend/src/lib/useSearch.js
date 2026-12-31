import {useRef,useState,useEffect} from "react"
import {useNavigate} from "react-router-dom"
import {useAuth} from "../components/Auth"
export function useSearch(onError,onSuccess){
 const {prompt}=useAuth(),navigate=useNavigate(),attempt=useRef(),active=useRef()
 const [loading,setLoading]=useState(false)
 useEffect(()=>()=>active.current?.abort(),[])
 async function submit(name){
 if(active.current)return
 const username=name.toLowerCase()
 if(attempt.current?.username!==username)attempt.current={username,key:crypto.randomUUID()}
 const controller=active.current=new AbortController()
 setLoading(true)
 onError("")
 import("../pages/DashboardPage").catch(()=>{})
 try{
 const api=await import("./githubApi")
 const profile=await api.searchProfile(username,attempt.current.key,controller.signal)
 controller.signal.throwIfAborted()
 attempt.current=null
 onSuccess?.(profile)
 navigate("/dashboard?user="+encodeURIComponent(username))
 }catch(e){
 if(e.code==="SEARCH_LIMIT_REACHED")prompt("search",()=>submit(username))
 else if(e.name!=="AbortError")onError(e.response?.data?.message||(/sign in|authenticate/i.test(e.message)?e.message:"Could not find this profile. Please try again."))
 }finally{active.current=null;setLoading(false)}
 }
 return [loading,submit]
}
