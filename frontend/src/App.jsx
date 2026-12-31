import SiteLayout from "./components/SiteLayout";
import {useAuth} from "./components/Auth";
import { useRef,useEffect,lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import DocumentTitle from "./components/DocumentTitle";
import ScrollToTop from "./components/ScrollToTop";
import { Skeleton } from "./components/UIStates";
import HomePage from "./pages/HomeHeadPage";

const AboutPage = lazy(() => import("./pages/AboutPage"));
const ComparePage = lazy(() => import("./pages/ComparePage"));
const DashboardPage = lazy(() => import("./pages/DashboardPage"));
const RepositoryPage = lazy(() => import("./pages/RepositoryPage"));

function PageFallback() {
  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 pt-24 sm:p-8 sm:pt-28">
      <Skeleton className="h-44" />
      <Skeleton className="h-[52vh] min-h-72" />
    </div>
  );
}

export default function App() {
  return (
    <>
      <DocumentTitle />
      <ScrollToTop />
      <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/compare" element={<ComparePage />} />
          <Route path="/dashboard" element={<DashboardGate />} />
          <Route path="/repository/:owner/:repo" element={<RepositoryGate />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </>
  );
}

function DashboardGate(){
 const {currentUser,authLoading,isRegistered}=useAuth()
 // Retain the public profile during a guest upgrade. Remount on logout/account switch.
 const previous=useRef(),generation=useRef(0)
 if(previous.current&&previous.current!==currentUser?.uid)generation.current++
 previous.current=isRegistered?currentUser.uid:null
 return authLoading?<PageFallback/>:<DashboardPage key={generation.current}/>
}
function RepositoryGate(){
 const {currentUser,authLoading,isRegistered,prompt}=useAuth()
 const asked=useRef(false)
 useEffect(()=>{
 if(!authLoading&&!isRegistered&&!asked.current){asked.current=true;prompt("repo")}
 },[isRegistered,authLoading,prompt])
 if(authLoading)return <PageFallback/>
 return isRegistered?<RepositoryPage key={currentUser.uid}/>:<SiteLayout><div className="py-40 text-center"><button className="bg-blue-600 px-5 py-3 text-white" onClick={()=>prompt("repo")}>Sign in to explore this repository</button></div></SiteLayout>
}
