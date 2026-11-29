import { useEffect } from "react";
import { useLocation } from "react-router-dom";

/**
 * ScrollToTop
 * 
 * Globally resets scroll position to the top of the window and any
 * scrollable root containers on every route navigation.
 * Preserves anchor/hash-based navigation when a hash target exists.
 */
export default function ScrollToTop() {
  const { pathname, search, hash } = useLocation();

  useEffect(() => {
    // If navigating to an on-page anchor (e.g. #section-id), let browser/element scroll handle it
    if (hash) {
      const element = document.getElementById(hash.replace(/^#/, ""));
      if (element) {
        element.scrollIntoView();
        return;
      }
    }

    // Immediately reset window scroll position without smooth scrolling animation
    window.scrollTo({
      top: 0,
      left: 0,
      behavior: "instant",
    });

    // Reset document element and body scroll in case html/body was scrolled
    if (document.documentElement) {
      document.documentElement.scrollTop = 0;
      document.documentElement.scrollLeft = 0;
    }
    if (document.body) {
      document.body.scrollTop = 0;
      document.body.scrollLeft = 0;
    }

    // Reset common root or nested scroll containers
    const root = document.getElementById("root");
    if (root && root.scrollTop > 0) {
      root.scrollTop = 0;
    }

    const scrollContainers = document.querySelectorAll("[data-scroll-container], main");
    scrollContainers.forEach((container) => {
      if (container && container.scrollTop > 0) {
        container.scrollTop = 0;
      }
    });
  }, [pathname, search, hash]);

  return null;
}
