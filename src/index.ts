// The HVAC management card for Home Assistant:
// - custom:hvac-management-card, an HVAC to manage, normal or wide
// - custom:hvac-compact-card, the HVAC at a glance
import { restoreDefine } from "./guard-define";
import { HvacManagementCard } from "./cards/hvac-management-card";
import { HvacCompactCard } from "./cards/hvac-compact-card";
import "./editors/hvac-management-card-editor";
import { localizer } from "./localize";

restoreDefine();

declare const HVAC_MANAGEMENT_VERSION: string;

interface CustomCardEntry {
  type: string;
  name: string;
  description: string;
  preview?: boolean;
  documentationURL?: string;
}

const windowWithCards = window as unknown as {
  customCards?: CustomCardEntry[];
};

// The card picker of Home Assistant lists it by its English name, as there
// is no hass to localize with yet
const english = localizer({
  language: "en",
  localize: () => "",
} as unknown as Parameters<typeof localizer>[0]);

const DOCS = "https://github.com/max-lyulchenko/hvac-management-card";

for (const [type, key] of [
  ["hvac-management-card", "hvac-management"],
  ["hvac-compact-card", "hvac-compact"],
]) {
  if (!windowWithCards.customCards?.some((card) => card.type === type)) {
    windowWithCards.customCards ??= [];
    windowWithCards.customCards.push({
      type,
      name: english(`ui.panel.lovelace.editor.card.${key}.name`),
      description: english(`ui.panel.lovelace.editor.card.${key}.description`),
      preview: true,
      documentationURL: DOCS,
    });
  }
}

// eslint-disable-next-line no-console
console.info(
  `%c HVAC-MANAGEMENT-CARD %c ${HVAC_MANAGEMENT_VERSION} `,
  "color: white; background: #1565c0; font-weight: 700",
  "color: #1565c0; background: white; font-weight: 700"
);

export { HvacCompactCard, HvacManagementCard };
