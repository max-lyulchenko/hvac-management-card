// custom:hvac-management-card: a climate entity with a graph of its
// temperature, and around it the power the HVAC draws, an external sensor,
// a thermostat button (the more-info dialog of the climate entity) and a
// switch that powers the HVAC on and off.
import {
  mdiFan,
  mdiFire,
  mdiFlash,
  mdiPower,
  mdiPowerOff,
  mdiSnowflake,
  mdiThermometer,
  mdiThermostat,
  mdiThermostatAuto,
  mdiWaterPercent,
} from "@mdi/js";
import type { HassEntity } from "home-assistant-js-websocket";
import type { PropertyValues } from "lit";
import { css, html, LitElement, nothing, svg } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type {
  HomeAssistant,
  LovelaceCard,
  LovelaceCardEditor,
  LovelaceGridOptions,
} from "../ha";
import {
  createEntityNotFoundWarning,
  findEntities,
  fireEvent,
  hasConfigChanged,
  stateColorCss,
  STATES_OFF,
  toggleEntity,
  UNAVAILABLE,
} from "../ha";
import type { CompressedState, Point } from "../history";
import {
  linePath,
  mergePoints,
  pointsSince,
  toPoints,
  valueAt,
  yRange,
} from "../history";
import { localizer } from "../localize";
import type { TemperatureUnit } from "../temperature";
import {
  convertTemperature,
  displayUnit,
  isTemperatureUnit,
  toWatts,
} from "../temperature";
import type { CardLayout, HvacManagementCardConfig } from "./types";
import { compactStyles } from "./compact-styles";
import { DEFAULTS, GRAPH_WIDTHS } from "./types";

const HOUR = 3600000;

const MODE_ICONS: Record<string, string> = {
  heat: mdiFire,
  cool: mdiSnowflake,
  heat_cool: mdiThermostatAuto,
  auto: mdiThermostatAuto,
  dry: mdiWaterPercent,
  fan_only: mdiFan,
  off: mdiPowerOff,
};

/** A message of history/stream. */
interface HistoryMessage {
  states: Record<string, CompressedState[]>;
}

/** The series of the graph, in the units of their entities. */
interface History {
  current: Point[];
  target: Point[];
}

/** A line of the graph. */
interface GraphSeries {
  key: keyof History;
  label: string;
  points: Point[];
  stepped?: boolean;
}

const EMPTY_HISTORY: History = { current: [], target: [] };

@customElement("hvac-management-card")
export class HvacManagementCard extends LitElement implements LovelaceCard {
  public static async getConfigElement(): Promise<LovelaceCardEditor> {
    await import("../editors/hvac-management-card-editor");
    return document.createElement(
      "hvac-management-card-editor"
    ) as LovelaceCardEditor;
  }

  public static getStubConfig(
    hass: HomeAssistant,
    entities: string[],
    entitiesFallback: string[]
  ): HvacManagementCardConfig {
    const [entity] = findEntities(hass, 1, entities, entitiesFallback, [
      "climate",
    ]);
    return { type: "custom:hvac-management-card", entity: entity ?? "" };
  }

  @property({ attribute: false }) public hass?: HomeAssistant;

  @state() protected _config?: HvacManagementCardConfig;

  @state() protected _history: History = EMPTY_HISTORY;

  // The time under the pointer on the graph
  @state() private _hoverTime?: number;

  // Moves the graph on while no new values come
  @state() protected _now = Date.now();

  private _unsubscribe?: Promise<(() => Promise<void>) | undefined>;

  // The entities and hours of the history subscription
  private _subscriptionKey = "";

  private _clock?: number;

  public setConfig(config: HvacManagementCardConfig): void {
    if (!config.entity || !config.entity.startsWith("climate.")) {
      throw new Error("Specify a climate entity");
    }
    this._config = config;
  }

  public getCardSize(): number {
    return { compact: 6, normal: 8, wide: 5 }[this._layout()] ?? 8;
  }

  // Wide: the full section, the graph beside the readings. Normal: half of
  // it, where the graph goes above the readings. Compact: half of it, the
  // temperature at a glance.
  public getGridOptions(): LovelaceGridOptions {
    if (this._layout() === "compact") {
      // Six rows, up to twelve (four times the three of a short card)
      return {
        columns: 12,
        rows: 6,
        min_columns: 6,
        min_rows: 3,
        max_rows: 12,
      };
    }
    return {
      columns: this._layout() === "wide" ? "full" : 12,
      rows: "auto",
      min_columns: 6,
    };
  }

  private _layout(): CardLayout {
    return this._config?.layout ?? DEFAULTS.layout;
  }

  public connectedCallback(): void {
    super.connectedCallback();
    this._clock = window.setInterval(() => {
      this._now = Date.now();
    }, 60000);
    this._subscribeHistory();
  }

  public disconnectedCallback(): void {
    super.disconnectedCallback();
    clearInterval(this._clock);
    this._unsubscribeHistory();
  }

  protected shouldUpdate(changedProps: PropertyValues): boolean {
    if ([...changedProps.keys()].some((key) => key !== "hass")) {
      return true;
    }
    if (hasConfigChanged(this, changedProps)) {
      return true;
    }
    const oldHass = changedProps.get("hass") as HomeAssistant | undefined;
    return (
      !oldHass ||
      this._entityIds().some(
        (entityId) => oldHass.states[entityId] !== this.hass!.states[entityId]
      )
    );
  }

  protected updated(changedProps: PropertyValues): void {
    super.updated(changedProps);
    if (changedProps.has("_config") || changedProps.has("hass")) {
      this._subscribeHistory();
    }
  }

  // --- Rendering ------------------------------------------------------------------

  protected render() {
    if (!this._config || !this.hass) {
      return nothing;
    }
    const localize = localizer(this.hass);
    const stateObj = this.hass.states[this._config.entity] as
      HassEntity | undefined;
    if (!stateObj) {
      return html`<ha-card class="warning">
        ${createEntityNotFoundWarning(localize, this.hass.config)}
        (${this._config.entity})
      </ha-card>`;
    }

    if (this._layout() === "compact") {
      return this._renderCompact(stateObj);
    }

    const config = this._config;
    const unit = this._unit();
    const name =
      config.name ?? stateObj.attributes.friendly_name ?? stateObj.entity_id;
    const showGraph = config.show_graph ?? DEFAULTS.show_graph;
    const graphWidth =
      GRAPH_WIDTHS[config.graph_width ?? DEFAULTS.graph_width] ??
      GRAPH_WIDTHS.three_quarters;
    const action = stateObj.attributes.hvac_action;

    return html`
      <ha-card
        style="--hvac-color: ${stateColorCss(stateObj)}; --graph-width: ${graphWidth}"
      >
        <div class="header">
          <span class="name">${name}</span>
          <span class="state">
            ${
              action
                ? (this.hass.formatEntityAttributeValue?.(
                    stateObj,
                    "hvac_action"
                  ) ?? action)
                : this.hass.formatEntityState(stateObj)
            }
          </span>
        </div>
        <div class=${showGraph ? "body" : "body no-graph"}>
          ${showGraph ? this._renderGraph(unit) : nothing}
          <div class="side">
            <button
              class="reading main"
              @click=${() => this._moreInfo(config.entity)}
            >
              <span class="label"
                >${localize("ui.panel.lovelace.cards.hvac-management.current")}</span
              >
              <span class="value big"
                >${this._formatTemperature(
                  stateObj.attributes.current_temperature,
                  this.hass.config.unit_system.temperature,
                  unit
                )}</span
              >
            </button>
            ${this._renderExternal(unit)} ${this._renderPower()}
            <div class="buttons">
              ${this._renderThermostat(stateObj, unit)} ${this._renderSwitch()}
            </div>
          </div>
        </div>
      </ha-card>
    `;
  }

  private _renderExternal(unit: TemperatureUnit) {
    const entityId = this._config!.external_entity;
    if (!entityId) {
      return nothing;
    }
    const stateObj = this.hass!.states[entityId];
    const label =
      this._config!.external_name ??
      stateObj?.attributes.friendly_name ??
      entityId;
    const sensorUnit = stateObj?.attributes.unit_of_measurement;
    let value: string;
    if (!stateObj) {
      value = "—";
    } else if (isTemperatureUnit(sensorUnit)) {
      value = this._formatTemperature(
        Number(stateObj.state),
        sensorUnit as string,
        unit
      );
    } else {
      value = this.hass!.formatEntityState(stateObj);
    }
    return html`<button
      class="reading"
      @click=${() => this._moreInfo(entityId)}
    >
      <ha-svg-icon class="external" .path=${mdiThermometer}></ha-svg-icon>
      <span class="label">${label}</span>
      <span class="value">${value}</span>
    </button>`;
  }

  private _renderPower() {
    const entityId = this._config!.power_entity;
    if (!entityId) {
      return nothing;
    }
    const localize = localizer(this.hass!);
    const stateObj = this.hass!.states[entityId];
    const watts = stateObj
      ? toWatts(Number(stateObj.state), stateObj.attributes.unit_of_measurement)
      : NaN;
    const value = isNaN(watts)
      ? "—"
      : `${new Intl.NumberFormat(this.hass!.language, {
          maximumFractionDigits: 0,
        }).format(watts)} W`;
    return html`<button
      class="reading"
      @click=${() => this._moreInfo(entityId)}
    >
      <ha-svg-icon
        class=${watts > 0 ? "power on" : "power"}
        .path=${mdiFlash}
      ></ha-svg-icon>
      <span class="label"
        >${localize("ui.panel.lovelace.cards.hvac-management.power")}</span
      >
      <span class="value">${value}</span>
    </button>`;
  }

  private _renderThermostat(stateObj: HassEntity, unit: TemperatureUnit) {
    const localize = localizer(this.hass!);
    const target = this._targetText(stateObj, unit);
    const off = stateObj.state === "off" || stateObj.state === UNAVAILABLE;
    return html`<button
      class=${off ? "action thermostat" : "action thermostat on"}
      .title=${localize("ui.panel.lovelace.cards.hvac-management.thermostat")}
      @click=${() => this._moreInfo(this._config!.entity)}
    >
      <ha-svg-icon
        .path=${MODE_ICONS[stateObj.state] ?? mdiThermostat}
      ></ha-svg-icon>
      <span class="action-value">${target}</span>
      <span class="action-label"
        >${this.hass!.formatEntityState(stateObj)}</span
      >
    </button>`;
  }

  /** The target temperature, from its own entity or the climate entity. */
  protected _targetText(stateObj: HassEntity, unit: TemperatureUnit): string {
    const attributes = stateObj.attributes;
    const systemUnit = this.hass!.config.unit_system.temperature;
    const targetEntity = this._config!.target_entity;
    const target = targetEntity
      ? this._formatTemperature(
          Number(this.hass!.states[targetEntity]?.state),
          this._targetUnit(),
          unit
        )
      : typeof attributes.temperature === "number"
        ? this._formatTemperature(attributes.temperature, systemUnit, unit)
        : typeof attributes.target_temp_low === "number" &&
            typeof attributes.target_temp_high === "number"
          ? `${this._formatNumber(
              convertTemperature(attributes.target_temp_low, systemUnit, unit)
            )}–${this._formatTemperature(
              attributes.target_temp_high,
              systemUnit,
              unit
            )}`
          : this.hass!.formatEntityState(stateObj);
    return target;
  }

  private _renderSwitch() {
    const entityId = this._config!.switch_entity;
    if (!entityId) {
      return nothing;
    }
    const stateObj = this.hass!.states[entityId];
    const available = stateObj && stateObj.state !== UNAVAILABLE;
    const on = available && !STATES_OFF.includes(stateObj.state);
    const label =
      this._config!.switch_name ??
      stateObj?.attributes.friendly_name ??
      entityId;
    return html`<button
      class=${on ? "action switch on" : "action switch"}
      style=${stateObj ? `--switch-color: ${stateColorCss(stateObj)}` : ""}
      .title=${label}
      .disabled=${!available}
      @click=${() => toggleEntity(this.hass!, entityId)}
    >
      <ha-svg-icon .path=${mdiPower}></ha-svg-icon>
      <span class="action-value"
        >${stateObj ? this.hass!.formatEntityState(stateObj) : "—"}</span
      >
      <span class="action-label">${label}</span>
    </button>`;
  }

  private _renderGraph(unit: TemperatureUnit) {
    const localize = localizer(this.hass!);
    const end = Math.max(this._now, Date.now() - 1000);
    const start = end - this._hours() * HOUR;
    const series = this._graphSeries(start, unit);

    const [low, high] = yRange(series.map((line) => line.points));
    const tick = Math.max(1, Math.ceil((high - low) / 4));
    const ticks: number[] = [];
    for (let value = high; value >= low; value -= tick) {
      ticks.push(value);
    }
    const y = (value: number) => 100 - ((value - low) / (high - low)) * 100;
    const hoverX =
      this._hoverTime !== undefined
        ? ((this._hoverTime - start) / (end - start)) * 100
        : undefined;

    return html`<div class="graph">
      <div class="legend">
        ${series.map(
          (line) =>
            html`<span class="key ${line.key}">
              <span class="swatch"></span>${line.label}
            </span>`
        )}
      </div>
      <div class="plot-area">
        <div class="y-axis">
          ${ticks.map(
            (value) =>
              html`<span style="top: ${y(value)}%"
                >${this._formatNumber(value)}°</span
              >`
          )}
        </div>
        <div
          class="plot"
          @pointermove=${(ev: PointerEvent) => this._hover(ev, start, end)}
          @pointerleave=${() => {
            this._hoverTime = undefined;
          }}
        >
          <svg viewBox="0 0 100 100" preserveAspectRatio="none">
            ${ticks.map(
              (value) =>
                svg`<line class="grid" x1="0" x2="100" y1=${y(value)} y2=${y(value)}></line>`
            )}
            ${series.map(
              (line) =>
                svg`<path class="line ${line.key}" d=${linePath(
                  line.points,
                  start,
                  end,
                  low,
                  high,
                  line.stepped
                )}></path>`
            )}
            ${
              hoverX !== undefined
                ? svg`<line class="cursor" x1=${hoverX} x2=${hoverX} y1="0" y2="100"></line>`
                : nothing
            }
          </svg>
          ${this._renderTooltip(series, unit, hoverX)}
          ${
            series[0].points.length === 0
              ? html`<div class="empty">
                  ${localize("ui.panel.lovelace.cards.hvac-management.no_history")}
                </div>`
              : nothing
          }
        </div>
      </div>
      <div class="x-axis">
        <span>${this._formatTime(start)}</span>
        <span>${this._formatTime((start + end) / 2)}</span>
        <span>${localize("ui.panel.lovelace.cards.hvac-management.now")}</span>
      </div>
    </div>`;
  }

  /** The lines of the graph from `start` on, in `unit`. */
  private _graphSeries(start: number, unit: TemperatureUnit): GraphSeries[] {
    const localize = localizer(this.hass!);
    const config = this._config!;
    const systemUnit = this.hass!.config.unit_system.temperature;
    const toUnit = (from: string) => (points: Point[]) =>
      pointsSince(points, start).map((point) => ({
        t: point.t,
        v: convertTemperature(point.v, from, unit),
      }));

    const series: GraphSeries[] = [
      {
        key: "current",
        label: localize("ui.panel.lovelace.cards.hvac-management.current"),
        points: toUnit(systemUnit)(this._history.current),
      },
    ];
    if (config.graph_target ?? DEFAULTS.graph_target) {
      series.push({
        key: "target",
        label: localize("ui.panel.lovelace.cards.hvac-management.target"),
        points: toUnit(config.target_entity ? this._targetUnit() : systemUnit)(
          this._history.target
        ),
        stepped: true,
      });
    }
    return series;
  }

  /** The values of `series` at the time under the pointer. */
  private _renderTooltip(
    series: GraphSeries[],
    unit: TemperatureUnit,
    hoverX: number | undefined
  ) {
    if (this._hoverTime === undefined) {
      return nothing;
    }
    return html`<div
      class=${hoverX! > 50 ? "tooltip left" : "tooltip"}
      style="left: ${hoverX}%"
    >
      <div class="time">${this._formatTime(this._hoverTime)}</div>
      ${series.map((line) => {
        const value = valueAt(line.points, this._hoverTime!);
        return html`<div class="key ${line.key}">
          <span class="swatch"></span>${line.label}:
          ${value === undefined ? "—" : `${this._formatNumber(value)} ${unit}`}
        </div>`;
      })}
    </div>`;
  }

  // --- Compact layout -----------------------------------------------------------
  // The style of the user's draft: the switch in the top left corner, the
  // current temperature in the middle, the thermostat (target) in the top
  // right corner, then the external sensor and the power, and the graph
  // filling the bottom of the card, edge to edge.

  private _renderCompact(stateObj: HassEntity) {
    const localize = localizer(this.hass!);
    const config = this._config!;
    const unit = this._unit();
    const name =
      config.name ?? stateObj.attributes.friendly_name ?? stateObj.entity_id;
    const off = stateObj.state === "off" || stateObj.state === UNAVAILABLE;
    const showGraph = config.show_graph ?? DEFAULTS.show_graph;

    return html`
      <ha-card class="compact" style="--hvac-color: ${stateColorCss(stateObj)}">
        <div class="top">
          ${this._renderCornerSwitch()}
          <button
            class="temperature"
            @click=${() => this._moreInfo(config.entity)}
          >
            <span class="name">${name}</span>
            <span class="value"
              >${this._formatTemperature(
                stateObj.attributes.current_temperature,
                this.hass!.config.unit_system.temperature,
                unit
              )}</span
            >
          </button>
          <button
            class=${off ? "corner thermostat" : "corner thermostat on"}
            .title=${localize(
              "ui.panel.lovelace.cards.hvac-management.thermostat"
            )}
            @click=${() => this._moreInfo(config.entity)}
          >
            <ha-svg-icon
              .path=${MODE_ICONS[stateObj.state] ?? mdiThermostat}
            ></ha-svg-icon>
            <span class="corner-value"
              >${this._targetText(stateObj, unit)}</span
            >
          </button>
        </div>
        ${this._renderCompactReadings(unit)}
        ${
          showGraph
            ? this._renderCompactGraph(unit)
            : html`<div class="end"></div>`
        }
      </ha-card>
    `;
  }

  private _renderCornerSwitch() {
    const entityId = this._config!.switch_entity;
    if (!entityId) {
      return html`<span class="corner-space"></span>`;
    }
    const stateObj = this.hass!.states[entityId];
    const available = stateObj && stateObj.state !== UNAVAILABLE;
    const on = available && !STATES_OFF.includes(stateObj.state);
    const label =
      this._config!.switch_name ??
      stateObj?.attributes.friendly_name ??
      entityId;
    return html`<button
      class=${on ? "corner switch on" : "corner switch"}
      style=${stateObj ? `--switch-color: ${stateColorCss(stateObj)}` : ""}
      .title=${label}
      .disabled=${!available}
      @click=${() => toggleEntity(this.hass!, entityId)}
    >
      <ha-svg-icon .path=${mdiPower}></ha-svg-icon>
      <span class="corner-value"
        >${stateObj ? this.hass!.formatEntityState(stateObj) : "—"}</span
      >
    </button>`;
  }

  private _renderCompactReadings(unit: TemperatureUnit) {
    const config = this._config!;
    if (!config.external_entity && !config.power_entity) {
      return nothing;
    }
    let external: unknown = nothing;
    if (config.external_entity) {
      const entityId = config.external_entity;
      const stateObj = this.hass!.states[entityId];
      const sensorUnit = stateObj?.attributes.unit_of_measurement;
      const label =
        config.external_name ?? stateObj?.attributes.friendly_name ?? entityId;
      const value = !stateObj
        ? "—"
        : isTemperatureUnit(sensorUnit)
          ? this._formatTemperature(
              Number(stateObj.state),
              sensorUnit as string,
              unit
            )
          : this.hass!.formatEntityState(stateObj);
      external = html`<button
        class="chip"
        .title=${label}
        @click=${() => this._moreInfo(entityId)}
      >
        <ha-svg-icon class="external" .path=${mdiThermometer}></ha-svg-icon>
        <span class="chip-label">${label}</span>
        <span class="chip-value">${value}</span>
      </button>`;
    }
    let power: unknown = nothing;
    if (config.power_entity) {
      const entityId = config.power_entity;
      const stateObj = this.hass!.states[entityId];
      const watts = stateObj
        ? toWatts(
            Number(stateObj.state),
            stateObj.attributes.unit_of_measurement
          )
        : NaN;
      power = html`<button
        class="chip"
        @click=${() => this._moreInfo(entityId)}
      >
        <ha-svg-icon
          class=${watts > 0 ? "power on" : "power"}
          .path=${mdiFlash}
        ></ha-svg-icon>
        <span class="chip-value"
          >${
            isNaN(watts)
              ? "—"
              : `${new Intl.NumberFormat(this.hass!.language, {
                  maximumFractionDigits: 0,
                }).format(watts)} W`
          }</span
        >
      </button>`;
    }
    return html`<div class="readings">${external}${power}</div>`;
  }

  private _renderCompactGraph(unit: TemperatureUnit) {
    const end = Math.max(this._now, Date.now() - 1000);
    const start = end - this._hours() * HOUR;
    const series = this._graphSeries(start, unit);
    const [low, high] = yRange(series.map((line) => line.points));
    const current = series[0].points;
    const currentPath = linePath(current, start, end, low, high);
    const x0 = current.length
      ? ((Math.max(current[0].t, start) - start) / (end - start)) * 100
      : 0;
    const hoverX =
      this._hoverTime !== undefined
        ? ((this._hoverTime - start) / (end - start)) * 100
        : undefined;
    return html`<div
      class="spark-area"
      @pointermove=${(ev: PointerEvent) => this._hover(ev, start, end)}
      @pointerleave=${() => {
        this._hoverTime = undefined;
      }}
    >
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        ${
          currentPath
            ? svg`<path class="fill" d="${currentPath}V100H${x0}Z"></path>`
            : nothing
        }
        ${[...series]
          .reverse()
          .map(
            (line) =>
              svg`<path class="line ${line.key}" d=${linePath(
                line.points,
                start,
                end,
                low,
                high,
                line.stepped
              )}></path>`
          )}
        ${
          hoverX !== undefined
            ? svg`<line class="cursor" x1=${hoverX} x2=${hoverX} y1="0" y2="100"></line>`
            : nothing
        }
      </svg>
      <span class="spark-label high">${this._formatNumber(high)}°</span>
      <span class="spark-label low">${this._formatNumber(low)}°</span>
      ${this._renderTooltip(series, unit, hoverX)}
    </div>`;
  }

  // --- History --------------------------------------------------------------------

  protected _hours(): number {
    const hours = Number(this._config?.graph_hours ?? DEFAULTS.graph_hours);
    return hours > 0 ? Math.min(hours, 168) : DEFAULTS.graph_hours;
  }

  /** The unit of the target entity: its own, else that of Home Assistant. */
  protected _targetUnit(): string {
    const unit =
      this.hass!.states[this._config!.target_entity!]?.attributes
        .unit_of_measurement;
    return isTemperatureUnit(unit)
      ? (unit as string)
      : this.hass!.config.unit_system.temperature;
  }

  private _subscribeHistory(): void {
    if (!this.hass || !this._config || !this.isConnected) {
      return;
    }
    const config = this._config;
    const entityIds = [config.entity];
    if (
      config.target_entity &&
      (config.graph_target ?? DEFAULTS.graph_target)
    ) {
      entityIds.push(config.target_entity);
    }
    const show = config.show_graph ?? DEFAULTS.show_graph;
    const hours = this._hours();
    const key = show ? `${entityIds.join(",")}|${hours}` : "";
    if (key === this._subscriptionKey) {
      return;
    }
    this._unsubscribeHistory();
    this._subscriptionKey = key;
    if (!key) {
      return;
    }
    const start = Date.now() - hours * HOUR;
    this._unsubscribe = this.hass.connection
      .subscribeMessage<HistoryMessage>(
        (message) => {
          // Messages of a stream being closed may still come
          if (key === this._subscriptionKey) {
            this._addHistory(message, config, start);
          }
        },
        {
          type: "history/stream",
          entity_ids: entityIds,
          start_time: new Date(start).toISOString(),
          minimal_response: false,
          no_attributes: false,
          significant_changes_only: false,
        }
      )
      .catch((err) => {
        // eslint-disable-next-line no-console
        console.warn("hvac-management-card: no history", err);
        return undefined;
      });
  }

  private _unsubscribeHistory(): void {
    this._unsubscribe?.then((unsubscribe) => unsubscribe?.());
    this._unsubscribe = undefined;
    this._subscriptionKey = "";
    this._history = EMPTY_HISTORY;
  }

  private _addHistory(
    message: HistoryMessage,
    config: HvacManagementCardConfig,
    subscribedFrom: number
  ): void {
    // Keep only what the graph can show, as the stream goes on
    const since = Math.max(subscribedFrom, Date.now() - this._hours() * HOUR);
    const add = (
      points: Point[],
      rows?: CompressedState[],
      attribute?: string
    ) =>
      rows
        ? pointsSince(mergePoints(points, toPoints(rows, attribute)), since)
        : points;
    const climateRows = message.states[config.entity];
    // The target: from its own entity, else from the climate entity
    const targetRows = config.target_entity
      ? message.states[config.target_entity]
      : climateRows;
    this._history = {
      current: add(this._history.current, climateRows, "current_temperature"),
      target: add(
        this._history.target,
        targetRows,
        config.target_entity ? undefined : "temperature"
      ),
    };
    this._now = Date.now();
  }

  // --- Actions and formats ---------------------------------------------------------

  private _hover(ev: PointerEvent, start: number, end: number): void {
    const box = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    const fraction = Math.min(
      1,
      Math.max(0, (ev.clientX - box.left) / box.width)
    );
    this._hoverTime = start + fraction * (end - start);
  }

  protected _moreInfo(entityId: string): void {
    fireEvent(this, "hass-more-info", { entityId });
  }

  private _entityIds(): string[] {
    const config = this._config!;
    return [
      config.entity,
      config.target_entity,
      config.power_entity,
      config.external_entity,
      config.switch_entity,
    ].filter((entityId): entityId is string => Boolean(entityId));
  }

  protected _unit(): TemperatureUnit {
    return displayUnit(
      this._config!.temperature_unit,
      this.hass!.config.unit_system.temperature
    );
  }

  protected _formatNumber(value: number): string {
    return new Intl.NumberFormat(this.hass!.language, {
      maximumFractionDigits: 1,
    }).format(value);
  }

  protected _formatTemperature(
    value: unknown,
    from: string,
    to: TemperatureUnit
  ): string {
    return typeof value === "number" && !isNaN(value)
      ? `${this._formatNumber(convertTemperature(value, from, to))} ${to}`
      : "—";
  }

  private _formatTime(time: number): string {
    const options: Intl.DateTimeFormatOptions =
      this._hours() > 24
        ? { weekday: "short", hour: "2-digit", minute: "2-digit" }
        : { hour: "2-digit", minute: "2-digit" };
    return new Date(time).toLocaleTimeString(this.hass!.language, options);
  }

  static styles = [
    compactStyles,
    css`
      ha-card {
        padding: 12px 16px 16px;
        display: flex;
        flex-direction: column;
        gap: 12px;
        container-type: inline-size;
        --current-color: var(--blue-color, #2196f3);
        --target-color: var(--orange-color, #ff9800);
        --external-color: var(--green-color, #4caf50);
      }
      .warning {
        color: var(--warning-color);
      }
      .header {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: 8px;
      }
      .name {
        font-weight: 500;
        font-size: 16px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .state {
        color: var(--hvac-color);
        font-size: 14px;
        white-space: nowrap;
      }
      .body {
        display: flex;
        gap: 12px;
        align-items: stretch;
      }
      .graph {
        flex: 0 0 calc(var(--graph-width) - 6px);
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .side {
        flex: 1 1 0;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .no-graph .side {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
      }
      @container (max-width: 420px) {
        .body {
          flex-direction: column;
        }
        .graph {
          flex-basis: auto;
        }
        .side {
          display: grid;
          grid-template-columns: 1fr 1fr;
        }
        .side .main,
        .side .buttons {
          grid-column: 1 / -1;
        }
      }

      /* Graph */
      .legend {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 12px;
        font-size: 12px;
        color: var(--secondary-text-color);
      }
      .key {
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }
      .swatch {
        width: 12px;
        height: 3px;
        border-radius: 2px;
        background: var(--key-color);
      }
      .current {
        --key-color: var(--current-color);
      }
      .target {
        --key-color: var(--target-color);
      }
      .external {
        --key-color: var(--external-color);
      }
      .plot-area {
        flex: 1;
        display: flex;
        min-height: 150px;
      }
      .y-axis {
        position: relative;
        width: 30px;
        flex: none;
        font-size: 11px;
        color: var(--secondary-text-color);
      }
      .y-axis span {
        position: absolute;
        right: 4px;
        transform: translateY(-50%);
      }
      .plot {
        position: relative;
        flex: 1;
        min-width: 0;
        touch-action: pan-y;
      }
      svg {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        overflow: visible;
      }
      .grid {
        stroke: var(--divider-color);
        stroke-width: 1;
        vector-effect: non-scaling-stroke;
      }
      .line {
        fill: none;
        stroke: var(--key-color);
        stroke-width: 2;
        stroke-linejoin: round;
        vector-effect: non-scaling-stroke;
      }
      .line.target {
        stroke-dasharray: 4 3;
        stroke-width: 1.5;
      }
      .cursor {
        stroke: var(--secondary-text-color);
        stroke-width: 1;
        vector-effect: non-scaling-stroke;
      }
      .tooltip {
        position: absolute;
        top: 0;
        transform: translateX(8px);
        padding: 6px 8px;
        border-radius: 8px;
        background: var(--card-background-color, white);
        box-shadow: var(--ha-card-box-shadow, 0 2px 6px rgba(0, 0, 0, 0.25));
        border: 1px solid var(--divider-color);
        font-size: 12px;
        white-space: nowrap;
        pointer-events: none;
        z-index: 1;
      }
      .tooltip.left {
        transform: translateX(calc(-100% - 8px));
      }
      .tooltip .key {
        display: flex;
      }
      .tooltip .time {
        font-weight: 500;
        margin-bottom: 2px;
      }
      .empty {
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--secondary-text-color);
        font-size: 12px;
      }
      .x-axis {
        display: flex;
        justify-content: space-between;
        padding-left: 30px;
        font-size: 11px;
        color: var(--secondary-text-color);
      }

      /* Readings and buttons */
      button {
        font: inherit;
        color: inherit;
        border: none;
        cursor: pointer;
        text-align: start;
      }
      .reading {
        display: grid;
        grid-template-columns: auto 1fr;
        grid-template-areas: "icon label" "icon value";
        align-items: center;
        column-gap: 8px;
        padding: 6px 8px;
        border-radius: var(--ha-border-radius-md, 10px);
        background: none;
      }
      .reading:hover {
        background: var(--secondary-background-color);
      }
      .reading ha-svg-icon {
        grid-area: icon;
        --mdc-icon-size: 20px;
        color: var(--key-color, var(--secondary-text-color));
      }
      .reading .label {
        grid-area: label;
      }
      .reading .value {
        grid-area: value;
      }
      .reading.main {
        grid-template-columns: 1fr;
        grid-template-areas: "label" "value";
      }
      .power {
        --key-color: var(--secondary-text-color);
      }
      .power.on {
        --key-color: var(--amber-color, #ffc107);
      }
      .label {
        color: var(--secondary-text-color);
        font-size: 12px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .value {
        font-size: 16px;
        font-weight: 500;
        white-space: nowrap;
      }
      .value.big {
        font-size: 28px;
        font-weight: 400;
        line-height: 1.2;
      }
      .buttons {
        margin-top: auto;
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(90px, 1fr));
        gap: 6px;
      }
      .action {
        display: grid;
        grid-template-columns: auto 1fr;
        grid-template-areas: "icon value" "icon label";
        align-items: center;
        column-gap: 6px;
        padding: 8px;
        border-radius: var(--ha-border-radius-md, 10px);
        background: var(--secondary-background-color);
        min-width: 0;
      }
      .action ha-svg-icon {
        grid-area: icon;
        --mdc-icon-size: 22px;
      }
      .action-value {
        grid-area: value;
        font-weight: 500;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .action-label {
        grid-area: label;
        font-size: 11px;
        opacity: 0.8;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .thermostat.on ha-svg-icon {
        color: var(--hvac-color);
      }
      .switch.on {
        background: var(--switch-color);
        color: var(--text-primary-color, white);
      }
      .action:disabled {
        cursor: default;
        opacity: 0.5;
      }
    `,
  ];
}

declare global {
  interface HTMLElementTagNameMap {
    "hvac-management-card": HvacManagementCard;
  }
}
