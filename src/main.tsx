import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import "./styles/theme.css";
import "./styles/opening.css";
import "./styles/archive.css";
import "./styles/steam.css";
import "./styles/memory-core.css";
import "./styles/terminal.css";
import "./styles/scope.css";
import "./styles/instruments.css";
import "./styles/steam-record.css";
import "./styles/game-profile.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Registration is optional: installation or storage failures must not block Auth.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  void navigator.serviceWorker
    .register(`${import.meta.env.BASE_URL}sw.js`, {
      scope: import.meta.env.BASE_URL,
      updateViaCache: "none",
    })
    .catch(() => undefined);
}
