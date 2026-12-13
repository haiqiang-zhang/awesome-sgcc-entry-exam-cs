import React from "react";
import { createRoot } from "react-dom/client";
import "./shadcn.css";
import { TooltipProvider } from "@/components/ui/tooltip";
import App from "./App";
import { PwaProvider } from "./pwa/PwaProvider";
import "./styles.css";
import "./pwa/viewport.css";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <TooltipProvider>
      <PwaProvider>
        <App />
      </PwaProvider>
    </TooltipProvider>
  </React.StrictMode>,
);
