// Translations of the cards. Their strings have the keys they would have in
// Home Assistant; other keys (like "state.default.unavailable") come from
// Home Assistant itself.
import type { HomeAssistant, LocalizeFunc } from "./ha";
import be from "./translations/be.json";
import bg from "./translations/bg.json";
import cs from "./translations/cs.json";
import da from "./translations/da.json";
import de from "./translations/de.json";
import el from "./translations/el.json";
import en from "./translations/en.json";
import es from "./translations/es.json";
import et from "./translations/et.json";
import fi from "./translations/fi.json";
import fr from "./translations/fr.json";
import ga from "./translations/ga.json";
import hr from "./translations/hr.json";
import hu from "./translations/hu.json";
import it from "./translations/it.json";
import lt from "./translations/lt.json";
import lv from "./translations/lv.json";
import mt from "./translations/mt.json";
import nl from "./translations/nl.json";
import pl from "./translations/pl.json";
import pt from "./translations/pt.json";
import ro from "./translations/ro.json";
import sk from "./translations/sk.json";
import sl from "./translations/sl.json";
import sv from "./translations/sv.json";
import uk from "./translations/uk.json";

type Strings = Record<string, string>;

const flatten = (object: object, prefix = "", out: Strings = {}): Strings => {
  for (const [key, value] of Object.entries(object)) {
    const name = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") {
      out[name] = value;
    } else {
      flatten(value, name, out);
    }
  }
  return out;
};

// English, Ukrainian, Belarusian and the other official languages of the EU.
// No Russian, by the rule of the project (see AGENTS.md).
export const LANGUAGES: Record<string, Strings> = {
  be: flatten(be),
  bg: flatten(bg),
  cs: flatten(cs),
  da: flatten(da),
  de: flatten(de),
  el: flatten(el),
  en: flatten(en),
  es: flatten(es),
  et: flatten(et),
  fi: flatten(fi),
  fr: flatten(fr),
  ga: flatten(ga),
  hr: flatten(hr),
  hu: flatten(hu),
  it: flatten(it),
  lt: flatten(lt),
  lv: flatten(lv),
  mt: flatten(mt),
  nl: flatten(nl),
  pl: flatten(pl),
  pt: flatten(pt),
  ro: flatten(ro),
  sk: flatten(sk),
  sl: flatten(sl),
  sv: flatten(sv),
  uk: flatten(uk),
};

const format = (
  text: string,
  values?: Record<string, string | number | undefined>
) =>
  values
    ? text.replace(/\{(\w+)\}/g, (match, name) =>
        values[name] !== undefined ? String(values[name]) : match
      )
    : text;

const localizers = new WeakMap<LocalizeFunc, LocalizeFunc>();

/**
 * A localize function for the cards: their own strings in the language of
 * Home Assistant (English when they have no translation), else Home
 * Assistant's.
 */
export const localizer = (hass: HomeAssistant): LocalizeFunc => {
  let localize = localizers.get(hass.localize);
  if (!localize) {
    const strings = LANGUAGES[hass.language?.split("-")[0]] ?? LANGUAGES.en;
    localize = (key, values) => {
      const text = strings[key] ?? LANGUAGES.en[key];
      return text !== undefined
        ? format(text, values)
        : hass.localize(key, values);
    };
    localizers.set(hass.localize, localize);
  }
  return localize;
};
