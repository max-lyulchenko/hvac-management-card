# hvac-management-card

## Languages

- **No Russian.** Never add `src/translations/ru.json`, a `ru` entry in
  `LANGUAGES` (`src/localize.ts`), or Russian text anywhere in the project.
  `test/translations.test.ts` fails if a Russian translation appears.
- The card is translated into English, Ukrainian, Belarusian and the other
  official languages of the EU (`src/translations/*.json`, one file per
  language). `en.json` is the reference: every file has exactly its keys, which
  the same test checks. Add a new string to every file.
- Code, comments, commit messages and documentation are in English.
