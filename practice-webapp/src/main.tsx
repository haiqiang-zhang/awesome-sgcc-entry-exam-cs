import React from "react";
import { createRoot } from "react-dom/client";
import "./shadcn.css";
import { TooltipProvider } from "@/components/ui/tooltip";
import App from "./App";
import { PwaProvider } from "./pwa/PwaProvider";
import "./styles.css";
import "./pwa/viewport.css";

const Provider = import.meta.env.MODE === "native" ? React.Fragment : PwaProvider;

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <TooltipProvider>
      <Provider>
        <App />
      </Provider>
    </TooltipProvider>
  </React.StrictMode>,
);
