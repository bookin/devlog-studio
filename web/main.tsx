import React from "react";
import { createRoot } from "react-dom/client";
import extensions from "virtual:devlog-extensions";
import { App } from "./App";
import { startInterfaceTranslation } from "./interface-language";
import { installExtension } from "../video/extensions";
import "./globals.css";
import "./styles.css";

extensions.forEach(installExtension);

void startInterfaceTranslation();
createRoot(document.getElementById("root")!).render(<App />);
