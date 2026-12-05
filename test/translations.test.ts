import { describe, expect, it } from "vitest";
import { LANGUAGES } from "../src/localize";

declare global {
  interface ImportMeta {
    glob<T>(
      pattern: string,
      options: { eager: true; import: "default" }
    ): Record<string, T>;
  }
}

// Every translation file, by language code
const FILES = Object.fromEntries(
  Object.entries(
    import.meta.glob<object>("../src/translations/*.json", {
      eager: true,
      import: "default",
    })
  ).map(([path, strings]) => [path.replace(/^.*\/|\.json$/g, ""), strings])
);

const keys = (object: object, prefix = ""): string[] =>
  Object.entries(object).flatMap(([key, value]) =>
    typeof value === "string"
      ? [`${prefix}${key}`]
      : keys(value, `${prefix}${key}.`)
  );

describe("translations", () => {
  for (const [language, strings] of Object.entries(FILES)) {
    it(`${language} has the same strings as en`, () => {
      expect(keys(strings).sort()).toEqual(keys(FILES.en).sort());
    });
  }

  it("are all loaded by the card", () => {
    expect(Object.keys(LANGUAGES).sort()).toEqual(Object.keys(FILES).sort());
  });

  // The rule of the project: no Russian (see AGENTS.md)
  it("have no Russian", () => {
    expect(Object.keys(FILES)).not.toContain("ru");
    expect(Object.keys(LANGUAGES)).not.toContain("ru");
  });
});
