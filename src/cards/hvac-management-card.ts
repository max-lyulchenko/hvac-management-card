// custom:hvac-management-card, in the style of the user's draft: the switch
// that powers the HVAC in the top left corner, the current temperature in the
// middle, the thermostat (target temperature, opens the climate dialog) in the
// top right corner, then the external sensor and the power, and a graph of
// the temperature filling the bottom of the card, edge to edge.
import { mdiFlash, mdiPower, mdiThermometer } from "@mdi/js";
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
  averageInSlots,
  mergePoints,
  pointsSince,
  toPoints,
  valueAt,
  yRange,
  placeLabels,
  fitRange,
  valueExtent,
} from "../history";
import { localizer } from "../localize";
import type { TemperatureUnit } from "../temperature";
import {
  convertTemperature,
  displayUnit,
  isTemperatureUnit,
  toWatts,
} from "../temperature";
import type { HvacManagementCardConfig } from "./types";
import { DEFAULTS } from "./types";

const HOUR = 3600000;

// The height of a label of the graph, in px
const LABEL_HEIGHT = 12;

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

  // The width of the card, for as many points in the graph as it can show
  @state() private _width = 0;

  private _resizeObserver?: ResizeObserver;

  // The height of the graph, to keep its labels apart
  @state() private _graphHeight = 0;

  private _graphObserver?: ResizeObserver;

  private _observedGraph?: Element;

  public setConfig(config: HvacManagementCardConfig): void {
    if (!config.entity || !config.entity.startsWith("climate.")) {
      throw new Error("Specify a climate entity");
    }
    this._config = config;
  }

  public getCardSize(): number {
    return 2;
  }

  // A whole section, or half of it in narrow mode; two rows, up to four
  public getGridOptions(): LovelaceGridOptions {
    const narrow = this._config?.mode === "narrow";
    return {
      columns: narrow ? 6 : 12,
      rows: 2,
      min_columns: narrow ? 3 : 6,
      min_rows: 2,
      max_rows: 4,
    };
  }

  public connectedCallback(): void {
    super.connectedCallback();
    this._clock = window.setInterval(() => {
      this._now = Date.now();
    }, 60000);
    this._subscribeHistory();
    this._resizeObserver = new ResizeObserver(([entry]) => {
      const width = Math.round(entry.contentRect.width);
      if (Math.abs(width - this._width) > 8) {
        this._width = width;
      }
    });
    this._resizeObserver.observe(this);
  }

  public disconnectedCallback(): void {
    super.disconnectedCallback();
    clearInterval(this._clock);
    this._resizeObserver?.disconnect();
    this._graphObserver?.disconnect();
    this._observedGraph = undefined;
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
    // Follow the height of the graph, which is drawn anew with the card
    const graph = this.shadowRoot?.querySelector(".spark-area") ?? undefined;
    if (graph !== this._observedGraph) {
      this._graphObserver ??= new ResizeObserver(([entry]) => {
        const height = Math.round(entry.contentRect.height);
        if (height !== this._graphHeight) {
          this._graphHeight = height;
        }
      });
      this._graphObserver.disconnect();
      if (graph) {
        this._graphObserver.observe(graph);
      }
      this._observedGraph = graph;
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

    const config = this._config;
    const unit = this._unit();
    const name =
      config.name ?? stateObj.attributes.friendly_name ?? stateObj.entity_id;
    const off = stateObj.state === "off" || stateObj.state === UNAVAILABLE;
    const showGraph = config.show_graph ?? DEFAULTS.show_graph;
    const narrow = config.mode === "narrow";
    const side = config.buttons_side ?? DEFAULTS.buttons_side;
    const powerSwitch = this._renderCornerSwitch();
    const thermostat = html`<button
      class=${off ? "corner thermostat" : "corner thermostat on"}
      .title=${localize("ui.panel.lovelace.cards.hvac-management.thermostat")}
      @click=${() => this._moreInfo(config.entity)}
    >
      <ha-svg-icon .path=${mdiThermometer}></ha-svg-icon>
      <span class="corner-value">${this._targetText(stateObj, unit)}</span>
    </button>`;
    // The switch above the thermostat, on one side
    const buttons = html`<div class="side">${powerSwitch}${thermostat}</div>`;
    return html`
      <ha-card
        class=${narrow ? `narrow side-${side}` : `side-${side}`}
        style="--hvac-color: ${stateColorCss(stateObj)}"
      >
        ${side === "left" ? buttons : nothing}
        <div class="middle">
          <button class="head" @click=${() => this._temperatureDetails()}>
            <span class="name">${name}</span>
            <span class="value"
              >${this._formatTemperature(
                stateObj.attributes.current_temperature,
                this.hass.config.unit_system.temperature,
                unit
              )}</span
            >
          </button>
          ${this._renderReadings(unit)}
          ${showGraph ? this._renderGraph(unit) : nothing}
        </div>
        ${side === "right" ? buttons : nothing}
      </ha-card>
    `;
  }

  /**
   * The target temperature of the climate entity, with as many decimals as
   * its step, like the thermostat of Home Assistant: 21.0 °C, 70 °F.
   */
  protected _targetText(stateObj: HassEntity, unit: TemperatureUnit): string {
    const attributes = stateObj.attributes;
    const systemUnit = this.hass!.config.unit_system.temperature;
    const digits = this._targetDigits(stateObj, unit);
    const format = (value: number) =>
      new Intl.NumberFormat(this.hass!.language, {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      }).format(convertTemperature(value, systemUnit, unit));
    return typeof attributes.temperature === "number"
      ? `${format(attributes.temperature)} ${unit}`
      : typeof attributes.target_temp_low === "number" &&
          typeof attributes.target_temp_high === "number"
        ? `${format(attributes.target_temp_low)}–${format(
            attributes.target_temp_high
          )} ${unit}`
        : this._stateText(stateObj);
  }

  /** The decimals of the target: from the step of the climate entity. */
  private _targetDigits(stateObj: HassEntity, unit: TemperatureUnit): number {
    const systemUnit = this.hass!.config.unit_system.temperature;
    if (unit !== systemUnit) {
      return unit === "°F" ? 0 : 1;
    }
    const step =
      Number(stateObj.attributes.target_temp_step) ||
      (systemUnit === "°F" ? 1 : 0.5);
    return step % 1 === 0 ? 0 : 1;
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

    // The temperature: from the external temperature sensor when one is set,
    // else from the climate entity
    const external = config.external_entity;
    const series: GraphSeries[] = [
      {
        key: "current",
        label: external
          ? (config.external_name ??
            this.hass!.states[external]?.attributes.friendly_name ??
            external)
          : localize("ui.panel.lovelace.cards.hvac-management.current"),
        points: toUnit(external ? this._externalUnit() : systemUnit)(
          this._history.current
        ),
      },
    ];
    if (config.graph_target ?? DEFAULTS.graph_target) {
      series.push({
        key: "target",
        label: localize("ui.panel.lovelace.cards.hvac-management.target"),
        points: toUnit(systemUnit)(this._history.target),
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
          ${value === undefined ? "—" : `${this._formatSeriesValue(line.key, value, unit)} ${unit}`}
        </div>`;
      })}
    </div>`;
  }

  /** A value of the graph: the target with the decimals of the button. */
  private _formatSeriesValue(
    key: keyof History,
    value: number,
    unit: TemperatureUnit
  ): string {
    const stateObj = this.hass!.states[this._config!.entity];
    if (key !== "target" || !stateObj) {
      return this._formatNumber(value);
    }
    const digits = this._targetDigits(stateObj, unit);
    return new Intl.NumberFormat(this.hass!.language, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value);
  }

  // --- Parts ----------------------------------------------------------------------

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
        >${stateObj ? this._stateText(stateObj) : this._notAvailable()}</span
      >
    </button>`;
  }

  private _renderReadings(unit: TemperatureUnit) {
    const config = this._config!;
    const showPower = Boolean(config.power_entity);
    if (!config.external_entity && !showPower) {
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
        ? this._notAvailable()
        : isTemperatureUnit(sensorUnit)
          ? this._formatTemperature(
              Number(stateObj.state),
              sensorUnit as string,
              unit
            )
          : this._stateText(stateObj);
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
    if (showPower) {
      const entityId = config.power_entity!;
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
              ? this._notAvailable()
              : `${new Intl.NumberFormat(this.hass!.language, {
                  maximumFractionDigits: 0,
                }).format(watts)} W`
          }</span
        >
      </button>`;
    }
    return html`<div class="readings">${external}${power}</div>`;
  }

  private _renderGraph(unit: TemperatureUnit) {
    const end = Math.max(this._now, Date.now() - 1000);
    const start = end - this._hours() * HOUR;
    const series = this._graphSeries(start, unit);
    // With the target drawn, whole degrees around both lines; without it,
    // the scale fits the temperature
    const fitted = !(this._config!.graph_target ?? DEFAULTS.graph_target);
    const [low, high] = fitted
      ? fitRange(series[0].points)
      : yRange(series.map((line) => line.points));
    // Smoothing only changes how the temperature is drawn; the tooltip keeps
    // the readings. The readings are averaged in slots of time, one per 6 px
    // of the card (light) or 16 px (strong), then drawn as a curve.
    const smoothing = this._config!.graph_smoothing ?? DEFAULTS.graph_smoothing;
    const slots =
      smoothing === "off"
        ? 0
        : Math.max(
            12,
            Math.round((this._width || 400) / (smoothing === "strong" ? 16 : 6))
          );
    const path = (line: GraphSeries) =>
      linePath(
        slots && !line.stepped
          ? averageInSlots(line.points, start, end, slots)
          : line.points,
        start,
        end,
        low,
        high,
        line.stepped,
        smoothing !== "off"
      );
    const current = series[0].points;
    const currentPath = path(series[0]);
    const x0 = current.length
      ? ((Math.max(current[0].t, start) - start) / (end - start)) * 100
      : 0;
    const hoverX =
      this._hoverTime !== undefined
        ? ((this._hoverTime - start) / (end - start)) * 100
        : undefined;
    return html`<div
      class="spark-area"
      @click=${() => this._temperatureDetails()}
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
              svg`<path class="line ${line.key}" d=${path(line)}></path>`
          )}
        ${
          hoverX !== undefined
            ? svg`<line class="cursor" x1=${hoverX} x2=${hoverX} y1="0" y2="100"></line>`
            : nothing
        }
      </svg>
      ${this._renderLabels(series, unit, low, high)}
      ${this._renderTooltip(series, unit, hoverX)}
    </div>`;
  }

  /**
   * The labels of the graph, each at the height of its value: the max and
   * the min of the temperature, and the target. Kept apart from each other.
   */
  private _renderLabels(
    series: GraphSeries[],
    unit: TemperatureUnit,
    low: number,
    high: number
  ) {
    const labels: { key: string; value: number; text: string }[] = [];
    const extent = valueExtent(series[0].points);
    if (extent) {
      const [min, max] = extent;
      const maxText = `${this._formatNumber(max)}°`;
      const minText = `${this._formatNumber(min)}°`;
      labels.push({ key: "high", value: max, text: maxText });
      if (minText !== maxText) {
        labels.push({ key: "low", value: min, text: minText });
      }
    }
    const target = series.find((line) => line.key === "target")?.points;
    if (target?.length) {
      const value = target[target.length - 1].v;
      labels.push({
        key: "target",
        value,
        text: `${this._formatSeriesValue("target", value, unit)}°`,
      });
    }
    // Before the graph is measured, a usual height
    const height = this._graphHeight || 60;
    // 2 px clear of the top and the bottom of the card
    const tops = placeLabels(
      labels.map((label) => ((high - label.value) / (high - low)) * height - 2),
      height - 4,
      LABEL_HEIGHT
    );
    return labels.map(
      (label, i) =>
        html`<span
          class="spark-label ${label.key}"
          style="top: ${tops[i] + 2}px"
          >${label.text}</span
        >`
    );
  }

  // --- History --------------------------------------------------------------------

  protected _hours(): number {
    const hours = Number(this._config?.graph_hours ?? DEFAULTS.graph_hours);
    return hours > 0 ? Math.min(hours, 168) : DEFAULTS.graph_hours;
  }

  /** The unit of the external sensor: its own, else that of Home Assistant. */
  private _externalUnit(): string {
    const unit =
      this.hass!.states[this._config!.external_entity!]?.attributes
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
    if (config.external_entity) {
      entityIds.push(config.external_entity);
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
    // The temperature: the state of the external sensor, else the current
    // temperature of the climate entity
    this._history = {
      current: config.external_entity
        ? add(this._history.current, message.states[config.external_entity])
        : add(this._history.current, climateRows, "current_temperature"),
      target: add(this._history.target, climateRows, "temperature"),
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

  /**
   * The details of the temperature: the external temperature sensor, else
   * the climate entity. Opened from the temperature at the top and the graph.
   */
  private _temperatureDetails(): void {
    this._moreInfo(this._config!.external_entity || this._config!.entity);
  }

  protected _moreInfo(entityId: string): void {
    fireEvent(this, "hass-more-info", { entityId });
  }

  private _entityIds(): string[] {
    const config = this._config!;
    return [
      config.entity,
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
      : this._notAvailable();
  }

  /** N/A: shown for a reading that is unavailable, unknown or not a number. */
  protected _notAvailable(): string {
    return localizer(this.hass!)(
      "ui.panel.lovelace.cards.hvac-management.not_available"
    );
  }

  /** The state of an entity as Home Assistant shows it, or N/A. */
  protected _stateText(stateObj: HassEntity): string {
    return stateObj.state === UNAVAILABLE || stateObj.state === "unknown"
      ? this._notAvailable()
      : this.hass!.formatEntityState(stateObj);
  }

  private _formatTime(time: number): string {
    const options: Intl.DateTimeFormatOptions =
      this._hours() > 24
        ? { weekday: "short", hour: "2-digit", minute: "2-digit" }
        : { hour: "2-digit", minute: "2-digit" };
    return new Date(time).toLocaleTimeString(this.hass!.language, options);
  }

  static styles = css`
    ha-card {
      /* Fills the rows the card is given in a sections view */
      height: 100%;
      container-type: inline-size;
      box-sizing: border-box;
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) auto;
      /* One row, exactly as high as the card: the buttons and the graph
         share it, and nothing runs under the bottom edge */
      grid-template-rows: minmax(0, 1fr);
      overflow: hidden;
      padding: 0;
      --current-color: var(--blue-color, #2196f3);
      --target-color: var(--orange-color, #ff9800);
      --external-color: var(--green-color, #4caf50);
    }
    button {
      font: inherit;
      color: inherit;
      border: none;
      background: none;
      cursor: pointer;
      padding: 0;
      text-align: start;
    }
    .corner,
    .corner-space {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 2px;
      min-width: 64px;
      padding: 8px 10px;
      box-sizing: border-box;
      background: var(--secondary-background-color);
      border-radius: 0 var(--ha-border-radius-lg, 12px)
        var(--ha-border-radius-lg, 12px) 0;
    }
    .corner-space {
      visibility: hidden;
    }
    .corner.thermostat {
      border-radius: var(--ha-border-radius-lg, 12px) 0 0
        var(--ha-border-radius-lg, 12px);
    }
    .corner ha-svg-icon {
      --mdc-icon-size: 22px;
    }
    .corner-value {
      font-size: 13px;
      font-weight: 500;
      white-space: nowrap;
    }
    .thermostat.on ha-svg-icon {
      color: var(--hvac-color);
    }
    .switch.on {
      background: var(--switch-color);
      color: var(--text-primary-color, white);
    }
    .corner:disabled {
      cursor: default;
      opacity: 0.5;
    }
    .middle {
      display: flex;
      flex-direction: column;
      min-width: 0;
      padding-top: 6px;
    }
    .head {
      display: flex;
      justify-content: center;
      align-items: baseline;
      gap: 8px;
      padding: 0 8px;
      min-width: 0;
    }
    .name {
      font-weight: 400;
      font-size: 13px;
      color: var(--secondary-text-color);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      min-width: 0;
    }
    .value {
      font-weight: 400;
      font-size: 24px;
      line-height: 1.2;
      white-space: nowrap;
    }
    .readings {
      display: flex;
      justify-content: center;
      flex-wrap: wrap;
      gap: 0 8px;
      padding: 0 4px;
    }
    .chip {
      display: flex;
      align-items: center;
      gap: 4px;
      min-width: 0;
      padding: 1px 6px;
      border-radius: var(--ha-border-radius-md, 10px);
    }
    .chip:hover {
      background: var(--secondary-background-color);
    }
    .chip ha-svg-icon {
      --mdc-icon-size: 16px;
      flex: none;
      color: var(--key-color, var(--secondary-text-color));
    }
    .chip-label {
      font-size: 12px;
      color: var(--secondary-text-color);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .chip-value {
      font-size: 13px;
      font-weight: 500;
      white-space: nowrap;
    }
    .spark-area {
      position: relative;
      flex: 1 1 0;
      min-height: 32px;
      margin-top: 2px;
      touch-action: pan-y;
      cursor: pointer;
    }
    /* The graph is short: the values open upwards, over the readings */
    .spark-area .tooltip {
      top: auto;
      bottom: 0;
    }
    .fill {
      fill: var(--current-color);
      opacity: 0.15;
    }
    .spark-label {
      position: absolute;
      left: 4px;
      font-size: 10px;
      line-height: 12px;
      padding: 0 2px;
      border-radius: 3px;
      color: var(--secondary-text-color);
      /* Readable over the lines */
      background: color-mix(
        in srgb,
        var(--card-background-color, white) 80%,
        transparent
      );
      pointer-events: none;
    }
    .spark-label.target {
      color: var(--target-color);
    }
    /* The labels on the side away from the buttons */
    .side-left .spark-label {
      left: auto;
      right: 4px;
    }
    /* Narrow mode: half the width; smaller corners, the names left out */
    .narrow .corner,
    .narrow .corner-space {
      min-width: 0;
      padding: 6px 4px;
    }
    ha-card.side-left {
      grid-template-columns: auto minmax(0, 1fr);
    }
    ha-card.side-right {
      grid-template-columns: minmax(0, 1fr) auto;
    }
    /* The two buttons share the height half and half; as wide in both
       modes, 9.92% of a whole section */
    .side {
      display: grid;
      grid-auto-rows: minmax(0, 1fr);
      gap: 2px;
      width: 9.92cqw;
      min-width: 47px;
    }
    .narrow .side {
      width: 19.85cqw;
      min-width: 38px;
    }
    .side .corner,
    .side .corner-space {
      min-width: 0;
      min-height: 0;
      overflow: hidden;
    }
    .side-left .side .corner,
    .side-left .side .corner-space {
      justify-self: start;
      width: 100%;
      border-radius: 0 var(--ha-border-radius-lg, 12px)
        var(--ha-border-radius-lg, 12px) 0;
    }
    .side-right .side .corner,
    .side-right .side .corner-space {
      justify-self: end;
      width: 100%;
      border-radius: var(--ha-border-radius-lg, 12px) 0 0
        var(--ha-border-radius-lg, 12px);
    }
    .narrow .corner ha-svg-icon {
      --mdc-icon-size: 18px;
    }
    .narrow .corner-value {
      font-size: 11px;
    }
    .narrow .head {
      flex-direction: column;
      align-items: center;
      gap: 0;
      padding: 0 4px;
    }
    .narrow .name {
      font-size: 11px;
      max-width: 100%;
    }
    .narrow .value {
      font-size: 18px;
    }
    .narrow .chip-label {
      display: none;
    }
    .narrow .chip {
      padding: 1px 2px;
    }
    .narrow .chip-value {
      font-size: 11px;
    }
    .warning {
      color: var(--warning-color);
      padding: 16px;
    }

    /* Graph */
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
    .power {
      --key-color: var(--secondary-text-color);
    }
    .power.on {
      --key-color: var(--amber-color, #ffc107);
    }
    svg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      overflow: visible;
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
  `;
}

declare global {
  interface HTMLElementTagNameMap {
    "hvac-management-card": HvacManagementCard;
  }
}
