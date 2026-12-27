import { useEffect } from "react";
import { useLocation } from "react-router-dom";

const PUBLIC_INDEXABLE = new Set([
  "/terms",
  "/privacy",
  "/personal-data-consent",
  "/data-transfer-consent",
  "/marketing-consent",
]);

const ensureRobotsMeta = () => {
  let el = document.querySelector('meta[name="robots"]');
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute("name", "robots");
    document.head.appendChild(el);
  }
  return el;
};

/** HashRouter cannot emit HTTP 404. Public legal routes may be indexed; app shell is noindex. */
export const RouteRobotsMeta = () => {
  const location = useLocation();
  useEffect(() => {
    const indexable = location.pathname === "/" || PUBLIC_INDEXABLE.has(location.pathname);
    ensureRobotsMeta().setAttribute("content", indexable ? "index,follow" : "noindex,nofollow");
  }, [location.pathname]);
  return null;
};
