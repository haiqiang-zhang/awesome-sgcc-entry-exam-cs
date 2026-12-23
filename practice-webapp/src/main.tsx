import React from "react";
import { createRoot } from "react-dom/client";
import "./shadcn.css";
import { TooltipProvider } from "@/components/ui/tooltip";
import App from "./App";
import { NativeQuestionLinks } from "./components/NativeQuestionLinks";
import { PwaProvider } from "./pwa/PwaProvider";
import "./styles.css";
import "./pwa/viewport.css";
import "./mac-window.css";

// The same native bundle also runs in Android WebView and Windows Electron.
if (
  import.meta.env.MODE === "native" &&
  navigator.userAgent.includes("Electron/") &&
  navigator.userAgent.includes("Macintosh")
) {
  document.documentElement.classList.add("mac-desktop");
}

const Provider = import.meta.env.MODE === "native" ? React.Fragment : PwaProvider;

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <TooltipProvider>
      <Provider>
        <App />
        {import.meta.env.MODE === "native" && <NativeQuestionLinks />}
      </Provider>
    </TooltipProvider>
  </React.StrictMode>,
);
