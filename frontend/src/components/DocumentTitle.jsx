import { useEffect } from "react";
import { matchPath, useLocation } from "react-router-dom";

export function getDocumentTitle(pathname, search) {
  if (pathname === "/") return "DevDNA | Home";
  if (pathname === "/compare") return "DevDNA | Compare";
  if (pathname === "/about") return "DevDNA | About";

  if (pathname === "/dashboard") {
    const params = new URLSearchParams(search);
    const rawUser = (params.get("user") || "octocat").trim().replace(/^@/, "");
    return rawUser ? `DevDNA | @${rawUser}` : "DevDNA | @octocat";
  }

  const repoMatch = matchPath("/repository/:owner/:repo", pathname);
  if (repoMatch?.params?.owner && repoMatch?.params?.repo) {
    const owner = decodeURIComponent(repoMatch.params.owner);
    const repo = decodeURIComponent(repoMatch.params.repo);
    return `DevDNA | ${owner}/${repo}`;
  }

  return "DevDNA";
}

export default function DocumentTitle() {
  const { pathname, search } = useLocation();

  useEffect(() => {
    document.title = getDocumentTitle(pathname, search);
  }, [pathname, search]);

  return null;
}
