import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "infima/dist/css/default/default.css";
// Optional fonts for the style panel: self-hosted, and a browser downloads them only once they are used.
import "@fontsource-variable/source-serif-4/wght.css";
import "@fontsource/ibm-plex-sans/latin-400.css";
import "@fontsource/ibm-plex-sans/latin-400-italic.css";
import "@fontsource/ibm-plex-sans/latin-500.css";
import "@fontsource/ibm-plex-sans/latin-600.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "./styles.css";
import { applyStyle, loadStyle } from "./styleOptions";

applyStyle(loadStyle()); // before the first render, so the page does not restyle as it appears

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
