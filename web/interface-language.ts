import { isWorkingLanguage, type WorkingLanguage } from "../shared/languages";
import { createTranslator } from "../shared/translate";

const KEY = "devlog.interfaceLanguage";
const ATTRIBUTES = ["title", "placeholder", "aria-label", "alt"];

/** The language chosen in this browser, or else the browser's own. */
export function interfaceLanguage(): WorkingLanguage {
  try { const saved = localStorage.getItem(KEY); if (isWorkingLanguage(saved)) return saved; } catch { /* not available */ }
  return navigator.language.toLowerCase().startsWith("ru") ? "ru" : "en";
}
/** Remembers the language and loads the page again, so every text starts from its original. */
export function setInterfaceLanguage(language: WorkingLanguage) {
  try { localStorage.setItem(KEY, language); } catch { /* not persisted */ }
  location.reload();
}

/**
 * Translates the page on top of React: texts are looked up as they appear, so components stay in English
 * and a string without a translation shows in English. Text the reader types is never touched.
 */
export async function startInterfaceTranslation() {
  const language = interfaceLanguage();
  if (language === "en") return;
  const { RU } = await import("./ru");
  const translate = createTranslator(RU);
  document.documentElement.lang = language;

  const skipped = (el: Element | null) => !!el?.closest("textarea, script, style, code, pre:not(.job-dock-log), [contenteditable]");
  const text = (node: Text) => {
    if (skipped(node.parentElement)) return;
    const next = translate(node.data);
    if (next !== node.data) node.data = next;
  };
  const attributes = (el: Element) => {
    for (const name of ATTRIBUTES) {
      const value = el.getAttribute(name);
      if (!value) continue;
      const next = translate(value);
      if (next !== value) el.setAttribute(name, next);
    }
  };
  const all = (root: Node) => {
    if (root instanceof Text) return text(root);
    if (!(root instanceof Element)) return;
    attributes(root);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) if (node instanceof Text) text(node); else attributes(node as Element);
  };
  new MutationObserver((changes) => {
    for (const change of changes) {
      if (change.type === "childList") change.addedNodes.forEach(all);
      else if (change.type === "characterData") text(change.target as Text);
      else attributes(change.target as Element);
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES });
  all(document.body);

  // Browser dialogs aren't part of the page.
  const confirm = window.confirm.bind(window), alert = window.alert.bind(window);
  window.confirm = (message) => confirm(translate(String(message ?? "")));
  window.alert = (message) => alert(translate(String(message ?? "")));
}
