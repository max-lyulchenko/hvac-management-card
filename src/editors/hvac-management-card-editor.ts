import { mdiChartLine, mdiFlash, mdiPower } from "@mdi/js";
import { html, LitElement, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import memoizeOne from "memoize-one";
import {
  assert,
  assign,
  boolean,
  enums,
  number,
  object,
  optional,
  string,
} from "superstruct";
import type { HvacManagementCardConfig } from "../cards/types";
import {
  BUTTONS_SIDES,
  CARD_MODES,
  DEFAULTS,
  ELECTRICITY_OPTIONS,
} from "../cards/types";
import type {
  HaFormSchema,
  HomeAssistant,
  LocalizeFunc,
  LovelaceCardEditor,
  SchemaUnion,
} from "../ha";
import { baseLovelaceCardConfig, ensureEditorElements, fireEvent } from "../ha";
import { localizer } from "../localize";

const cardConfigStruct = assign(
  baseLovelaceCardConfig,
  object({
    entity: string(),
    name: optional(string()),
    mode: optional(enums([...CARD_MODES])),
    temperature_unit: optional(enums(["auto", "celsius", "fahrenheit"])),
    narrow: optional(boolean()),
    buttons_side: optional(enums([...BUTTONS_SIDES])),
    target_entity: optional(string()),
    power_entity: optional(string()),
    external_entity: optional(string()),
    external_name: optional(string()),
    switch_entity: optional(string()),
    switch_name: optional(string()),
    show_graph: optional(boolean()),
    graph_hours: optional(number()),
    graph_target: optional(boolean()),
  })
);

const KEY = "ui.panel.lovelace.editor.card.hvac-management";

const schema = memoizeOne(
  (localize: LocalizeFunc) =>
    [
      {
        name: "entity",
        required: true,
        selector: { entity: { domain: "climate" } },
      },
      {
        name: "target_entity",
        selector: {
          entity: { domain: ["sensor", "number", "input_number"] },
        },
      },
      { name: "name", selector: { text: {} } },
      {
        name: "mode",
        selector: {
          select: {
            mode: "box",
            options: CARD_MODES.map((value) => ({
              value,
              label: localize(`${KEY}.modes.${value}`),
            })),
          },
        },
      },
      {
        name: "temperature_unit",
        selector: {
          select: {
            mode: "dropdown",
            options: ["auto", "celsius", "fahrenheit"].map((value) => ({
              value,
              label: localize(`${KEY}.temperature_units.${value}`),
            })),
          },
        },
      },
      { name: "narrow", selector: { boolean: {} } },
      {
        name: "buttons_side",
        selector: {
          select: {
            mode: "box",
            options: BUTTONS_SIDES.map((value) => ({
              value,
              label: localize(`${KEY}.buttons_sides.${value}`),
            })),
          },
        },
      },
      {
        name: "sensors",
        type: "expandable",
        flatten: true,
        iconPath: mdiFlash,
        schema: [
          {
            name: "power_entity",
            selector: {
              entity: { domain: "sensor", device_class: "power" },
            },
          },
          {
            name: "external_entity",
            selector: { entity: { domain: "sensor" } },
          },
          { name: "external_name", selector: { text: {} } },
        ],
      },
      {
        name: "power_switch",
        type: "expandable",
        flatten: true,
        iconPath: mdiPower,
        schema: [
          {
            name: "switch_entity",
            selector: {
              entity: { domain: ["switch", "input_boolean"] },
            },
          },
          { name: "switch_name", selector: { text: {} } },
        ],
      },
      {
        name: "graph",
        type: "expandable",
        flatten: true,
        iconPath: mdiChartLine,
        schema: [
          { name: "show_graph", selector: { boolean: {} } },
          {
            name: "graph_hours",
            selector: {
              number: {
                min: 1,
                max: 168,
                mode: "box",
                unit_of_measurement: "h",
              },
            },
          },
          { name: "graph_target", selector: { boolean: {} } },
        ],
      },
    ] as const satisfies (HaFormSchema & Record<string, unknown>)[]
);

type Field = SchemaUnion<ReturnType<typeof schema>>;

// Leaves out the fields named in `hidden`; an expandable left empty goes too
const without = (
  fields: readonly HaFormSchema[],
  hidden: readonly string[]
): HaFormSchema[] =>
  fields
    .filter((field) => !hidden.includes(field.name))
    .map((field) =>
      field.schema ? { ...field, schema: without(field.schema, hidden) } : field
    )
    .filter((field) => !field.schema || field.schema.length > 0);

// House keep leaves out the power and the power switch; the side of the
// buttons is only for the narrow card
const visibleSchema = memoizeOne(
  (full: ReturnType<typeof schema>, houseKeep: boolean, narrow: boolean) =>
    without(full, [
      ...(houseKeep ? ELECTRICITY_OPTIONS : []),
      ...(narrow ? [] : ["buttons_side"]),
    ])
);

@customElement("hvac-management-card-editor")
export class HvacManagementCardEditor
  extends LitElement
  implements LovelaceCardEditor
{
  @property({ attribute: false }) public hass?: HomeAssistant;

  @state() private _config?: HvacManagementCardConfig;

  public setConfig(config: HvacManagementCardConfig): void {
    assert(config, cardConfigStruct);
    this._config = config;
  }

  public connectedCallback(): void {
    super.connectedCallback();
    ensureEditorElements().then(() => this.requestUpdate());
  }

  protected render() {
    if (!this.hass || !this._config) {
      return nothing;
    }
    const localize = localizer(this.hass);
    return html`<ha-form
      .hass=${this.hass}
      .data=${{ ...DEFAULTS, ...this._config }}
      .schema=${visibleSchema(
        schema(localize),
        (this._config.mode ?? DEFAULTS.mode) === "house_keep",
        this._config.narrow ?? DEFAULTS.narrow
      )}
      .computeLabel=${this._computeLabel}
      .computeHelper=${this._computeHelper}
      @value-changed=${this._valueChanged}
    ></ha-form>`;
  }

  private _valueChanged(ev: CustomEvent): void {
    // Leave out what is empty or the default, to keep the YAML short
    const config = { ...ev.detail.value } as Record<string, unknown>;
    for (const [key, value] of Object.entries(config)) {
      if (
        value === "" ||
        value === undefined ||
        DEFAULTS[key as keyof typeof DEFAULTS] === value
      ) {
        delete config[key];
      }
    }
    fireEvent(this, "config-changed", { config });
  }

  private _computeLabel = (field: Field) => {
    const localize = localizer(this.hass!);
    switch (field.name) {
      case "entity":
        return localize("ui.panel.lovelace.editor.card.generic.entity");
      case "name":
        return localize("ui.panel.lovelace.editor.card.generic.name");
      default:
        return localize(`${KEY}.${field.name}`);
    }
  };

  private _computeHelper = (field: Field) => {
    const localize = localizer(this.hass!);
    switch (field.name) {
      case "mode":
      case "target_entity":
      case "external_entity":
      case "temperature_unit":
      case "narrow":
      case "buttons_side":
        return localize(`${KEY}.helpers.${field.name}`);
      default:
        return undefined;
    }
  };
}

declare global {
  interface HTMLElementTagNameMap {
    "hvac-management-card-editor": HvacManagementCardEditor;
  }
}
