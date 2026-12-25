/** Languages for the text the developer reads: the interface and the agent's working notes. */
export type WorkingLanguage = "en" | "ru";
export const WORKING_LANGUAGES: WorkingLanguage[] = ["en", "ru"];
/** Each language in itself, for a choice the reader can find in any interface language. */
export const WORKING_LANGUAGE_LABEL: Record<WorkingLanguage, string> = { en: "English", ru: "Русский" };
const NAME: Record<WorkingLanguage, string> = { en: "English", ru: "Russian" };

export const isWorkingLanguage = (value: unknown): value is WorkingLanguage => WORKING_LANGUAGES.some((l) => l === value);

/** Tells the agent which texts are for the developer and which are for the public. Empty for English, which both share. */
export function languageRule(language: WorkingLanguage = "en"): string {
  if (language === "en") return "";
  const name = NAME[language];
  return `
Languages: the developer works in ${name}.
- Write in natural ${name} what the developer reads: every field of a suggestion or topic (title, hook, summary, whyItMatters, suggestedShots, unsupported), questions and why they matter, shot requests, and the reasons for proposed edits. Keep code names, file paths, commands and product names as they are.${language === "ru" ? " Word sentences about the developer so that they don't show a gender: \"получилось\", \"пришлось\", \"теперь работает\", not \"я сделал\"." : ""}
- Write in English what gets published: scripts, narration, on-screen text, articles, post texts, their titles and descriptions. A task that names its languages comes first.
- Topics, notes and answers can be in ${name}. Take their facts, and never leave ${name} words in an English text.`;
}
