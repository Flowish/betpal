import "./polyfills";
import "./styles.css";
import { StrictMode, lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";

// App is loaded after the Buffer polyfill is installed.
const App = lazy(() => import("./App"));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Suspense fallback={<p className="center muted">Loading…</p>}>
      <App />
    </Suspense>
  </StrictMode>,
);
