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
  GRAPH_SMOOTHING,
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
    buttons_side: optional(enums([...BUTTONS_SIDES])),
    power_entity: optional(string()),
    // No longer used: the target is that of the climate entity
    target_entity: optional(string()),
    external_entity: optional(string()),
    external_name: optional(string()),
    switch_entity: optional(string()),
    switch_name: optional(string()),
    show_graph: optional(boolean()),
    graph_hours: optional(number()),
    graph_target: optional(boolean()),
    graph_smoothing: optional(enums([...GRAPH_SMOOTHING])),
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
            selector: {
              entity: { domain: "sensor", device_class: "temperature" },
            },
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
          {
            name: "graph_smoothing",
            selector: {
              select: {
                mode: "dropdown",
                options: GRAPH_SMOOTHING.map((value) => ({
                  value,
                  label: localize(`${KEY}.graph_smoothings.${value}`),
                })),
              },
            },
          },
        ],
      },
    ] as const satisfies (HaFormSchema & Record<string, unknown>)[]
);

type Field = SchemaUnion<ReturnType<typeof schema>>;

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
      .schema=${schema(localize)}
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
      case "external_entity":
      case "temperature_unit":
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
