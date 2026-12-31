let running = 0;
export function prepare(work) {
  const connection = navigator.connection;
  if (document.hidden || connection?.saveData || /2g|3g/.test(connection?.effectiveType) || running >= 2)
    return;
  running++;
  Promise.resolve()
    .then(work)
    .catch(() => {})
    .finally(() => running--);
}
export const searchIntent = () => {
  prepare(() => import("../pages/DashboardPage"));
  prepare(() => import("./githubApi").then((api) => api.bootstrap()));
};
export const compareIntent = () => prepare(() => import("../pages/ComparePage"));
export const featureIntent = (id) =>
  prepare(() =>
    ({
      code: () => import("../components/CodeViewer"),
      architecture: () => import("../components/ArchitecturePanel"),
      overview: () => import("../components/ReadmeViewer"),
      preview: () => import("../components/LivePreview"),
      analysis: () => import("../components/AnalysisPanel"),
    })[id]?.(),
  );
