import { workerData, parentPort } from "node:worker_threads";
const { owner, repo, data, kind } = workerData;
const bytes =
  kind === "analysis"
    ? (await import("./analysisPdfReport.mjs")).generateAnalysisPdfReport({ ...data, owner, repo })
    : await (
        await import("./architecturePdfExport.mjs")
      ).exportArchitectureVectorPdf("", data.nodes, data.edges, data.title, data.options);
parentPort.postMessage(bytes, [bytes]);
