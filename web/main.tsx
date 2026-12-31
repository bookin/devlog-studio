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
// Safari shows the keyboard's focus frame after a click too, so the styles ask what was used last.
const usedLast = (input: "pointer" | "keyboard") => () => { document.documentElement.dataset.input = input; };
addEventListener("pointerdown", usedLast("pointer"), true);
addEventListener("keydown", (e) => { if (!e.metaKey && !e.ctrlKey && !e.altKey) usedLast("keyboard")(); }, true);

createRoot(document.getElementById("root")!).render(<App />);
