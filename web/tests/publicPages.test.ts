import { describe, expect, it } from "vitest";
import { languageAsked, type Part, publicPages, publicText } from "@/core/publicPages";
import catalog from "@/words/shared.es.json";

const shape = (part: Part) => (typeof part === "string" ? "text" : "steps" in part ? `steps ${part.steps.length}` : `points ${part.points.length}`);
const outline = (page: (typeof publicPages)[number], language: "en" | "es") => publicText[page][language].sections.map((section) => section.parts.map(shape));

describe("the pages anyone can read", () => {
  it("say the same in both languages, part by part", () => {
    for (const page of publicPages) expect(outline(page, "es")).toEqual(outline(page, "en"));
  });

  it("the help names each button the way the app shows it, in both languages", () => {
    const words = catalog as Record<string, unknown>;
    const [english, spanish] = (["en", "es"] as const).map((language) => JSON.stringify(publicText.help[language]));
    const named = [
      "More", "Hours", "Services and prices", "Team", "Invite someone", "Calendar", "New appointment", "Book", "Today", "Book and check in",
      "Check in", "Confirm price", "Start grooming", "Mark ready", "Not paying now", "Changes to review", "ATH Móvil",
    ];
    for (const name of named) {
      expect(english).toContain(name);
      expect(spanish).toContain(words[name]);
    }
  });

  it("open in the language of the address, or else the browser's", () => {
    expect(languageAsked("es", "en-US")).toBe("es");
    expect(languageAsked("en", "es-PR,es;q=0.9")).toBe("en");
    expect(languageAsked(undefined, "es-PR,es;q=0.9")).toBe("es");
    expect(languageAsked("fr", "fr-FR")).toBe("en");
    expect(languageAsked(undefined, null)).toBe("en");
  });
});
