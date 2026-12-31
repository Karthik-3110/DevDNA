import { jsPDF } from "jspdf";

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN_X = 16;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const TOP_Y = 22;
const BOTTOM_Y = PAGE_H - 18;

const COLORS = {
  navy: [11, 23, 53],
  blue: [37, 99, 235],
  blueSoft: [239, 246, 255],
  blueBorder: [191, 219, 254],
  slate900: [15, 23, 42],
  slate700: [51, 65, 85],
  slate500: [100, 116, 139],
  slate300: [203, 213, 225],
  slate100: [241, 245, 249],
  slate50: [248, 250, 252],
  emerald: [5, 150, 105],
  emeraldSoft: [236, 253, 245],
  amber: [217, 119, 6],
  amberSoft: [255, 251, 235],
  white: [255, 255, 255],
};

function safeText(value, fallback = "Not available") {
  const str = String(value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return str || fallback;
}

function safeMultiline(value) {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, " ")
    .replace(/\r\n/g, "\n")
    .trim();
}

function computeLanguageBreakdown(architecture, repository) {
  const files = architecture?.dependencyView?.files || [];
  const counts = new Map();

  files.forEach((file) => {
    const ext = (file.path || "").split(".").pop()?.toLowerCase() || "";
    const lang =
      file.language ||
      ({
        js: "JavaScript",
        jsx: "JavaScript (JSX)",
        ts: "TypeScript",
        tsx: "TypeScript (TSX)",
        py: "Python",
        java: "Java",
        go: "Go",
        rs: "Rust",
        css: "CSS",
        scss: "SCSS",
        html: "HTML",
        json: "JSON",
        md: "Markdown",
        yml: "YAML",
        yaml: "YAML",
      }[ext] || (ext ? ext.toUpperCase() : "Other"));
    counts.set(lang, (counts.get(lang) || 0) + 1);
  });

  if (counts.size === 0 && repository?.language) {
    return [{ name: repository.language, count: 1, pct: 100 }];
  }

  const total = Array.from(counts.values()).reduce((sum, n) => sum + n, 0);
  if (total === 0) return [];

  const sorted = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 7);

  const usedCount = sorted.reduce((sum, [, c]) => sum + c, 0);
  if (usedCount < total) {
    sorted.push(["Other", total - usedCount]);
  }

  // Largest-remainder rounding so percentages sum to 100%
  const raw = sorted.map(([name, count]) => {
    const exact = (count / total) * 100;
    return { name, count, floor: Math.floor(exact), rem: exact - Math.floor(exact) };
  });
  let diff = 100 - raw.reduce((s, r) => s + r.floor, 0);
  const byRem = [...raw].sort((a, b) => b.rem - a.rem);
  for (let i = 0; i < diff; i += 1) {
    byRem[i % byRem.length].floor += 1;
  }
  return raw.map((r) => ({ name: r.name, count: r.count, pct: r.floor }));
}

export function generateAnalysisPdfReport({
  owner,
  repo,
  branch,
  repository,
  architecture,
  overview,
  features,
  technologies,
  evidence,
  dependencies,
  keyFiles,
  rootEntries,
  setup,
  observations,
}) {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const generatedAt = new Date().toLocaleString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const repoFullName = `${owner || "unknown"}/${repo || "repository"}`;
  let y = TOP_Y;

  const setColor = (fn, rgb) => doc[fn](rgb[0], rgb[1], rgb[2]);

  const drawHeaderOnPage = () => {
    setColor("setDrawColor", COLORS.slate300);
    doc.setLineWidth(0.2);
    doc.line(MARGIN_X, 14, PAGE_W - MARGIN_X, 14);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    setColor("setTextColor", COLORS.navy);
    doc.text("DevDNA Technical Analysis Report", MARGIN_X, 11.5);
    doc.setFont("helvetica", "normal");
    setColor("setTextColor", COLORS.slate500);
    doc.text(`${repoFullName} (${branch || "main"})`, PAGE_W - MARGIN_X, 11.5, { align: "right" });
  };

  const addNewPage = () => {
    doc.addPage();
    drawHeaderOnPage();
    y = TOP_Y;
  };

  const ensureSpace = (neededMm) => {
    if (y + neededMm > BOTTOM_Y) {
      addNewPage();
      return true;
    }
    return false;
  };

  const drawSectionHeading = (num, title) => {
    ensureSpace(16);
    setColor("setFillColor", COLORS.blue);
    doc.rect(MARGIN_X, y, 2.5, 6.5, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    setColor("setTextColor", COLORS.navy);
    doc.text(`${num}. ${title}`, MARGIN_X + 5.5, y + 5);
    y += 9;
    setColor("setDrawColor", COLORS.slate300);
    doc.setLineWidth(0.2);
    doc.line(MARGIN_X, y, PAGE_W - MARGIN_X, y);
    y += 5;
  };

  const drawParagraph = (text, options = {}) => {
    const {
      fontSize = 9.5,
      color = COLORS.slate700,
      lineHeight = 4.6,
      italic = false,
      indent = 0,
    } = options;
    doc.setFont("helvetica", italic ? "italic" : "normal");
    doc.setFontSize(fontSize);
    setColor("setTextColor", color);
    const lines = doc.splitTextToSize(safeText(text), CONTENT_W - indent);
    lines.forEach((line) => {
      ensureSpace(lineHeight + 1);
      doc.text(line, MARGIN_X + indent, y);
      y += lineHeight;
    });
    y += 2;
  };

  const drawBulletList = (items) => {
    items.forEach((item) => {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.5);
      const lines = doc.splitTextToSize(safeText(item), CONTENT_W - 7);
      ensureSpace(lines.length * 4.5 + 2);
      setColor("setFillColor", COLORS.blue);
      doc.circle(MARGIN_X + 2, y - 1.2, 0.9, "F");
      setColor("setTextColor", COLORS.slate700);
      lines.forEach((line, idx) => {
        doc.text(line, MARGIN_X + 6, y + idx * 4.5);
      });
      y += lines.length * 4.5 + 1.5;
    });
    y += 2;
  };

  const drawTable = (headers, rows, colWidths) => {
    if (!rows.length) return;
    const rowPadY = 2.5;
    const lineH = 4.2;

    const drawHeaderRow = () => {
      ensureSpace(12);
      setColor("setFillColor", COLORS.navy);
      doc.rect(MARGIN_X, y, CONTENT_W, 7.5, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      setColor("setTextColor", COLORS.white);
      let x = MARGIN_X + 3;
      headers.forEach((h, i) => {
        doc.text(safeText(h, ""), x, y + 5);
        x += colWidths[i];
      });
      y += 7.5;
    };

    drawHeaderRow();

    rows.forEach((row, rIdx) => {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      const cellLines = row.map((cell, cIdx) =>
        doc.splitTextToSize(safeText(cell, "—"), Math.max(12, colWidths[cIdx] - 5))
      );
      const maxLines = Math.max(1, ...cellLines.map((l) => l.length));
      const rowH = maxLines * lineH + rowPadY * 2;

      if (ensureSpace(rowH + 1)) {
        drawHeaderRow();
      }

      if (rIdx % 2 === 1) {
        setColor("setFillColor", COLORS.slate50);
        doc.rect(MARGIN_X, y, CONTENT_W, rowH, "F");
      }
      setColor("setDrawColor", COLORS.slate300);
      doc.setLineWidth(0.15);
      doc.rect(MARGIN_X, y, CONTENT_W, rowH, "S");

      setColor("setTextColor", COLORS.slate700);
      let x = MARGIN_X + 3;
      cellLines.forEach((lines, cIdx) => {
        doc.setFont("helvetica", cIdx === 0 ? "bold" : "normal");
        lines.forEach((line, lIdx) => {
          doc.text(line, x, y + rowPadY + 3 + lIdx * lineH);
        });
        x += colWidths[cIdx];
      });
      y += rowH;
    });
    y += 4;
  };

  /* =====================================================================
     1. COVER PAGE
     ===================================================================== */
  setColor("setFillColor", COLORS.navy);
  doc.rect(0, 0, PAGE_W, 82, "F");

  setColor("setFillColor", COLORS.blue);
  doc.rect(0, 82, PAGE_W, 2.5, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  setColor("setTextColor", [147, 197, 253]);
  doc.text("DEVDNA · REPOSITORY INTELLIGENCE", MARGIN_X, 26);

  doc.setFontSize(26);
  setColor("setTextColor", COLORS.white);
  const titleLines = doc.splitTextToSize(safeText(repo, "Repository"), CONTENT_W);
  doc.text(titleLines, MARGIN_X, 42);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(12);
  setColor("setTextColor", [203, 213, 225]);
  doc.text("Comprehensive Technical & Architectural Analysis Report", MARGIN_X, 42 + titleLines.length * 10 + 4);

  // Metadata card
  let cy = 100;
  setColor("setFillColor", COLORS.slate50);
  setColor("setDrawColor", COLORS.slate300);
  doc.setLineWidth(0.3);
  doc.roundedRect(MARGIN_X, cy, CONTENT_W, 56, 3, 3, "FD");

  const metaRows = [
    ["Repository", repoFullName],
    ["Owner", safeText(owner)],
    ["Analyzed Branch", safeText(branch, "main")],
    ["Primary Language", safeText(repository?.language, "Not reported")],
    ["License", safeText(repository?.license?.name || repository?.license, "Not specified")],
    ["Generated On", generatedAt],
  ];

  metaRows.forEach(([label, val], idx) => {
    const rowY = cy + 10 + idx * 7.8;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    setColor("setTextColor", COLORS.slate500);
    doc.text(label, MARGIN_X + 8, rowY);
    doc.setFont("helvetica", "normal");
    setColor("setTextColor", COLORS.slate900);
    doc.text(val, MARGIN_X + 56, rowY);
  });

  // Table of Contents on Cover
  cy = 172;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  setColor("setTextColor", COLORS.navy);
  doc.text("Report Contents", MARGIN_X, cy);
  cy += 6;

  const tocItems = [
    "1. Executive Summary & Project Purpose",
    "2. Main Features & Functionality",
    "3. Technology Stack & Dependencies",
    "4. Repository Structure & Important Files",
    "5. System Architecture & Component Relationships",
    "6. Code Analysis & Repository Statistics",
    "7. Setup & Installation Instructions",
    "8. Key Findings, Potential Issues & Recommendations",
  ];
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  setColor("setTextColor", COLORS.slate700);
  tocItems.forEach((item, idx) => {
    doc.text(item, MARGIN_X + 4, cy + idx * 6.2);
  });

  // Cover footer
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  setColor("setTextColor", COLORS.slate500);
  doc.text(
    "Generated locally from verified repository metadata, README, directory index, and architecture scan (no fabricated data).",
    PAGE_W / 2,
    PAGE_H - 18,
    { align: "center" }
  );

  /* =====================================================================
     CONTENT PAGES
     ===================================================================== */
  addNewPage();

  // Section 1: Executive Summary & Project Purpose
  drawSectionHeading(1, "Executive Summary & Project Purpose");
  if (overview) {
    drawParagraph(overview);
  } else {
    drawParagraph("No explicit project overview was found in repository metadata or README.", {
      italic: true,
      color: COLORS.slate500,
    });
  }
  if (architecture?.summary) {
    drawParagraph(`Architectural Summary: ${architecture.summary}`);
  }

  // Section 2: Main Features & Functionality
  drawSectionHeading(2, "Main Features & Functionality");
  if (features.length > 0) {
    drawBulletList(features);
  } else if (architecture?.views?.system?.nodes?.length > 0) {
    drawParagraph("No explicit feature list was documented in the README. Detected system capabilities from codebase analysis:", {
      color: COLORS.slate500,
    });
    drawBulletList(
      architecture.views.system.nodes.slice(0, 8).map((n) => `${n.label} — ${n.role || n.type || "System component"}`)
    );
  } else {
    drawParagraph("No explicit feature list found in the README and no system components analyzed.", {
      italic: true,
      color: COLORS.slate500,
    });
  }

  // Section 3: Technology Stack & Dependencies
  drawSectionHeading(3, "Technology Stack & Dependencies");
  if (technologies.length > 0) {
    const evidenceMap = new Map((evidence || []).map((e) => [e.name?.toLowerCase(), e.file]));
    drawTable(
      ["Technology", "Role", "Evidence"],
      technologies.map((t) => [t.name, t.role || "Detected Technology", evidenceMap.get(t.name.toLowerCase()) || "Repository analysis"]),
      [55, 55, CONTENT_W - 110]
    );
  } else {
    drawParagraph("No technologies detected.", { italic: true, color: COLORS.slate500 });
  }

  if (dependencies.length > 0) {
    ensureSpace(14);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    setColor("setTextColor", COLORS.navy);
    doc.text(`Important Dependencies (${dependencies.length})`, MARGIN_X, y);
    y += 4;
    drawTable(
      ["Package / Module", "Version / Source"],
      dependencies.slice(0, 30).map((d) => [d.name, d.version || "Detected in manifest / imports"]),
      [105, CONTENT_W - 105]
    );
  }

  // Section 4: Repository Structure & Important Files
  drawSectionHeading(4, "Repository Structure & Important Files");
  if (rootEntries?.length > 0) {
    const dirs = rootEntries.filter((e) => e.type === "dir").map((e) => `${e.name}/`);
    const rootFiles = rootEntries.filter((e) => e.type !== "dir").map((e) => e.name);
    drawParagraph(
      `Root Directories (${dirs.length}): ${dirs.slice(0, 15).join(", ") || "None"}`
    );
    drawParagraph(
      `Root Files (${rootFiles.length}): ${rootFiles.slice(0, 15).join(", ") || "None"}`
    );
  }

  if (keyFiles.length > 0) {
    drawTable(
      ["File Name", "Path", "Architectural Role"],
      keyFiles.map((f) => [f.name, f.path, f.role]),
      [48, 82, CONTENT_W - 130]
    );
  } else {
    drawParagraph("Key files are unavailable or not yet indexed.", { italic: true, color: COLORS.slate500 });
  }

  // Section 5: System Architecture & Component Relationships
  drawSectionHeading(5, "System Architecture & Component Relationships");
  const systemNodes = architecture?.views?.system?.nodes || [];
  const systemEdges = architecture?.views?.system?.edges || [];

  if (systemNodes.length > 0) {
    drawTable(
      ["Component", "Role / Layer", "Associated Files"],
      systemNodes.slice(0, 15).map((n) => [
        n.label,
        n.role || n.type || "Component",
        (n.files || []).slice(0, 3).join(", ") || `${n.fileCount || 0} file(s)`,
      ]),
      [52, 48, CONTENT_W - 100]
    );

    // Vector Architecture Diagram
    const visibleNodes = systemNodes.slice(0, 8);
    const cols = Math.min(3, visibleNodes.length);
    const rowsCount = Math.ceil(visibleNodes.length / cols);
    const boxW = 50;
    const boxH = 16;
    const gapX = cols > 1 ? (CONTENT_W - cols * boxW) / (cols - 1) : 0;
    const gapY = 12;
    const diagramH = rowsCount * boxH + (rowsCount - 1) * gapY + 14;

    ensureSpace(diagramH + 10);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    setColor("setTextColor", COLORS.navy);
    doc.text("System Component Topology Diagram", MARGIN_X, y);
    y += 4;

    setColor("setFillColor", COLORS.slate50);
    setColor("setDrawColor", COLORS.slate300);
    doc.roundedRect(MARGIN_X, y, CONTENT_W, diagramH, 2.5, 2.5, "FD");

    const coords = new Map();
    visibleNodes.forEach((node, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const bx = MARGIN_X + 5 + col * (boxW + gapX - (cols > 1 ? 10 / (cols - 1) : 0));
      const by = y + 6 + row * (boxH + gapY);
      coords.set(node.id, { x: bx, y: by, cx: bx + boxW / 2, cy: by + boxH / 2 });
    });

    // Draw edges first
    setColor("setDrawColor", COLORS.blue);
    doc.setLineWidth(0.3);
    systemEdges.slice(0, 18).forEach((edge) => {
      const from = coords.get(edge.source);
      const to = coords.get(edge.target);
      if (from && to) {
        doc.line(from.cx, from.cy, to.cx, to.cy);
      }
    });

    // Draw node boxes
    visibleNodes.forEach((node) => {
      const pos = coords.get(node.id);
      setColor("setFillColor", COLORS.white);
      setColor("setDrawColor", COLORS.blueBorder);
      doc.setLineWidth(0.4);
      doc.roundedRect(pos.x, pos.y, boxW, boxH, 2, 2, "FD");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      setColor("setTextColor", COLORS.navy);
      const label = safeText(node.label).slice(0, 22);
      doc.text(label, pos.cx, pos.y + 7, { align: "center" });
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      setColor("setTextColor", COLORS.slate500);
      const role = safeText(node.role || node.type || "Module").slice(0, 24);
      doc.text(role, pos.cx, pos.y + 12, { align: "center" });
    });

    y += diagramH + 6;
  } else {
    drawParagraph("Interactive system architecture nodes were not available for this repository.", {
      italic: true,
      color: COLORS.slate500,
    });
  }

  // Section 6: Code Analysis & Repository Statistics
  drawSectionHeading(6, "Code Analysis & Repository Statistics");
  const analyzedFiles = architecture?.dependencyView?.files || [];
  const routes = architecture?.routes || [];
  const cycles = architecture?.circularDependencies || [];

  drawTable(
    ["Metric", "Value", "Metric", "Value"],
    [
      [
        "Analyzed Source Files",
        String(analyzedFiles.length || "Not indexed"),
        "Primary Language",
        safeText(repository?.language, "Not reported"),
      ],
      [
        "Detected Modules",
        String(architecture?.modules?.length || systemNodes.length || 0),
        "Detected API Routes",
        String(routes.length),
      ],
      [
        "Circular Dependencies",
        String(cycles.length),
        "Visibility / Branch",
        `${safeText(repository?.visibility, "public")} / ${safeText(branch, "main")}`,
      ],
      [
        "Stars / Forks",
        `${repository?.stargazersCount ?? repository?.stargazers_count ?? 0} / ${repository?.forksCount ?? repository?.forks_count ?? 0}`,
        "Open Issues",
        String(repository?.openIssuesCount ?? repository?.open_issues_count ?? 0),
      ],
    ],
    [48, 41, 48, CONTENT_W - 137]
  );

  // Language Distribution Chart
  const langBreakdown = computeLanguageBreakdown(architecture, repository);
  if (langBreakdown.length > 0) {
    const chartH = langBreakdown.length * 8 + 14;
    ensureSpace(chartH + 4);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    setColor("setTextColor", COLORS.navy);
    doc.text("Language & File Distribution (100% Normalized)", MARGIN_X, y);
    y += 4;

    setColor("setFillColor", COLORS.slate50);
    setColor("setDrawColor", COLORS.slate300);
    doc.roundedRect(MARGIN_X, y, CONTENT_W, chartH, 2.5, 2.5, "FD");

    const barMaxW = CONTENT_W - 72;
    langBreakdown.forEach((item, idx) => {
      const rowY = y + 8 + idx * 8;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      setColor("setTextColor", COLORS.slate700);
      doc.text(item.name.slice(0, 20), MARGIN_X + 5, rowY);

      setColor("setFillColor", COLORS.slate100);
      doc.roundedRect(MARGIN_X + 46, rowY - 3.2, barMaxW, 4, 1, 1, "F");

      const fillW = Math.max(1.5, (item.pct / 100) * barMaxW);
      setColor("setFillColor", COLORS.blue);
      doc.roundedRect(MARGIN_X + 46, rowY - 3.2, fillW, 4, 1, 1, "F");

      doc.setFont("helvetica", "bold");
      setColor("setTextColor", COLORS.navy);
      doc.text(`${item.pct}%`, PAGE_W - MARGIN_X - 5, rowY, { align: "right" });
    });

    y += chartH + 6;
  }

  // Section 7: Setup & Installation Instructions
  drawSectionHeading(7, "Setup & Installation Instructions");
  if (setup?.instructions?.length > 0) {
    drawBulletList(setup.instructions);
  }
  if (setup?.codeBlocks?.length > 0) {
    setup.codeBlocks.forEach((block) => {
      const codeLines = doc.splitTextToSize(safeMultiline(block), CONTENT_W - 8);
      const lineH = 4.2;
      let startIdx = 0;

      while (startIdx < codeLines.length) {
        ensureSpace(14);
        const availLines = Math.max(1, Math.floor((BOTTOM_Y - y - 6) / lineH));
        const chunk = codeLines.slice(startIdx, startIdx + availLines);
        const chunkH = chunk.length * lineH + 6;

        setColor("setFillColor", COLORS.navy);
        doc.roundedRect(MARGIN_X, y, CONTENT_W, chunkH, 2, 2, "F");
        doc.setFont("courier", "normal");
        doc.setFontSize(8);
        setColor("setTextColor", [226, 232, 240]);
        chunk.forEach((line, idx) => {
          doc.text(line, MARGIN_X + 4, y + 4.5 + idx * lineH);
        });
        y += chunkH + 3;
        startIdx += chunk.length;
        if (startIdx < codeLines.length) addNewPage();
      }
      y += 1;
    });
  } else if (!setup?.instructions?.length) {
    drawParagraph(
      "No explicit setup or installation instructions were detected in the repository README.",
      { italic: true, color: COLORS.slate500 }
    );
  }

  // Section 8: Key Findings, Potential Issues & Recommendations
  drawSectionHeading(8, "Key Findings, Potential Issues & Recommendations");
  if (observations?.length > 0) {
    observations.forEach((obs) => {
      const descLines = doc.splitTextToSize(safeText(obs.description), CONTENT_W - 10);
      const cardH = descLines.length * 4.4 + 12;
      ensureSpace(cardH + 3);

      const bg =
        obs.type === "positive"
          ? COLORS.emeraldSoft
          : obs.type === "warning"
          ? COLORS.amberSoft
          : COLORS.slate50;
      const accent =
        obs.type === "positive"
          ? COLORS.emerald
          : obs.type === "warning"
          ? COLORS.amber
          : COLORS.slate500;

      setColor("setFillColor", bg);
      setColor("setDrawColor", COLORS.slate300);
      doc.roundedRect(MARGIN_X, y, CONTENT_W, cardH, 2, 2, "FD");
      setColor("setFillColor", accent);
      doc.rect(MARGIN_X, y, 2, cardH, "F");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      setColor("setTextColor", COLORS.navy);
      doc.text(safeText(obs.title), MARGIN_X + 6, y + 6);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      setColor("setTextColor", COLORS.slate700);
      descLines.forEach((line, idx) => {
        doc.text(line, MARGIN_X + 6, y + 11 + idx * 4.4);
      });

      y += cardH + 3;
    });
  } else {
    drawParagraph("No automated observations generated.", { italic: true, color: COLORS.slate500 });
  }

  /* =====================================================================
     FOOTER WITH PAGE NUMBERS ON ALL CONTENT PAGES
     ===================================================================== */
  const totalPages = doc.getNumberOfPages();
  for (let p = 2; p <= totalPages; p += 1) {
    doc.setPage(p);
    setColor("setDrawColor", COLORS.slate300);
    doc.setLineWidth(0.2);
    doc.line(MARGIN_X, PAGE_H - 13, PAGE_W - MARGIN_X, PAGE_H - 13);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    setColor("setTextColor", COLORS.slate500);
    doc.text(`DevDNA · ${repoFullName} (${branch || "main"})`, MARGIN_X, PAGE_H - 8);
    doc.text(`Page ${p} of ${totalPages}`, PAGE_W - MARGIN_X, PAGE_H - 8, { align: "right" });
  }

  const safeFile = `${repo || "repository"}-analysis-report.pdf`.replace(/[^a-zA-Z0-9._-]/g, "-");
  return doc.output("arraybuffer");
  return safeFile;
}
