import { lazy, Suspense } from "react";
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
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/repository/:owner/:repo" element={<RepositoryPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </>
  );
}
