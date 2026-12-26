import { describe, expect, it } from "vitest";
import { deletingSection, helpEmail, languageAsked, type Part, publicPages, publicText } from "@/core/publicPages";
import catalog from "@/words/shared.es.json";

const shape = (part: Part) => (typeof part === "string" ? "text" : "see" in part ? `see ${part.page}#${part.section}` : "steps" in part ? `steps ${part.steps.length}` : `points ${part.points.length}`);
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

  // The app says these once the account, booking and Today work of this cycle is merged. From then on each one is checked.
  it("name the buttons of the account the way the app shows them", () => {
    const words = catalog as Record<string, unknown>;
    const text = (language: "en" | "es") => JSON.stringify(publicPages.map((page) => publicText[page][language]));
    const named = [
      "Email me a code", "Forgot password?", "I cannot open my email", "Ways to sign in", "Shared devices", "Switch person", "Account",
      "Leave the salon", "Delete account", "Delete my account", "Book next visit",
    ];
    for (const name of named) {
      expect(text("en")).toContain(name);
      if (words[name]) expect(text("es")).toContain(words[name]);
    }
  });

  it("tell how an account is deleted under one address, and lead there from Privacy and Terms", () => {
    for (const language of ["en", "es"] as const) {
      expect(publicText.help[language].sections.filter((section) => section.id === deletingSection)).toHaveLength(1);
      for (const page of ["privacy", "terms"] as const) {
        const parts = publicText[page][language].sections.flatMap((section) => section.parts);
        expect(parts.some((part) => typeof part !== "string" && "see" in part && part.page === "help" && part.section === deletingSection)).toBe(true);
      }
    }
  });

  it("no longer say that there are no passwords, and write the help address in one place", () => {
    const everything = JSON.stringify(publicText);
    expect(everything).not.toMatch(/no password|no hay contraseña/i);
    expect(everything).not.toContain(helpEmail);
    expect(everything).not.toMatch(/velani/i);
  });

  it("open in the language of the address, or else the browser's", () => {
    expect(languageAsked("es", "en-US")).toBe("es");
    expect(languageAsked("en", "es-PR,es;q=0.9")).toBe("en");
    expect(languageAsked(undefined, "es-PR,es;q=0.9")).toBe("es");
    expect(languageAsked("fr", "fr-FR")).toBe("en");
    expect(languageAsked(undefined, null)).toBe("en");
  });
});
