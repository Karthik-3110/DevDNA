import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import DocumentTitle from "./components/DocumentTitle";
import ScrollToTop from "./components/ScrollToTop";
import { Skeleton } from "./components/UIStates";
import AboutPage from "./pages/AboutPage";
import ComparePage from "./pages/ComparePage";
import DashboardPage from "./pages/DashboardPage";
import HomePage from "./pages/HomeHeadPage";

const RepositoryPage = lazy(() => import("./pages/RepositoryPage"));

export default function App() {
  return (
    <>
      <DocumentTitle />
      <ScrollToTop />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/compare" element={<ComparePage />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route
          path="/repository/:owner/:repo"
          element={
            <Suspense
              fallback={
                <div className="mx-auto max-w-7xl space-y-5 p-4 sm:p-8">
                  <Skeleton className="h-48" />
                  <Skeleton className="h-[55vh] min-h-80" />
                </div>
              }
            >
              <RepositoryPage />
            </Suspense>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}
