// custom:hvac-compact-card: the HVAC at a glance, one section column wide.
// The switch in the top left corner, the current temperature in the middle,
// the thermostat (target) in the top right corner, the power below and a
// graph of the temperature along the bottom. It shares the history, units
// and formats of the management card.
import { mdiFlash, mdiPower, mdiThermostat } from "@mdi/js";
import type { HassEntity } from "home-assistant-js-websocket";
import { css, html, nothing, svg } from "lit";
import { customElement } from "lit/decorators.js";
import type { HomeAssistant, LovelaceGridOptions } from "../ha";
import {
  createEntityNotFoundWarning,
  findEntities,
  stateColorCss,
  STATES_OFF,
  toggleEntity,
  UNAVAILABLE,
} from "../ha";
import { linePath, pointsSince, yRange } from "../history";
import { localizer } from "../localize";
import type { TemperatureUnit } from "../temperature";
import { convertTemperature, toWatts } from "../temperature";
import { HvacManagementCard, MODE_ICONS } from "./hvac-management-card";
import type { HvacManagementCardConfig } from "./types";
import { DEFAULTS } from "./types";

const HOUR = 3600000;

@customElement("hvac-compact-card")
export class HvacCompactCard extends HvacManagementCard {
  public static getStubConfig(
    hass: HomeAssistant,
    entities: string[],
    entitiesFallback: string[]
  ): HvacManagementCardConfig {
    const [entity] = findEntities(hass, 1, entities, entitiesFallback, [
      "climate",
    ]);
    return { type: "custom:hvac-compact-card", entity: entity ?? "" };
  }

  public getCardSize(): number {
    return 3;
  }

  public getGridOptions(): LovelaceGridOptions {
    return { columns: 12, rows: "auto", min_columns: 6 };
  }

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

    return html`
      <ha-card style="--hvac-color: ${stateColorCss(stateObj)}">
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
                this.hass.config.unit_system.temperature,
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
        ${this._renderPowerRow()}
        ${showGraph ? this._renderSparkline(unit) : html`<div class="end"></div>`}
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

  private _renderPowerRow() {
    const entityId = this._config!.power_entity;
    if (!entityId) {
      return nothing;
    }
    const stateObj = this.hass!.states[entityId];
    const watts = stateObj
      ? toWatts(Number(stateObj.state), stateObj.attributes.unit_of_measurement)
      : NaN;
    return html`<button class="power" @click=${() => this._moreInfo(entityId)}>
      <ha-svg-icon
        class=${watts > 0 ? "on" : ""}
        .path=${mdiFlash}
      ></ha-svg-icon>
      ${
        isNaN(watts)
          ? "—"
          : `${new Intl.NumberFormat(this.hass!.language, {
              maximumFractionDigits: 0,
            }).format(watts)} W`
      }
    </button>`;
  }

  private _renderSparkline(unit: TemperatureUnit) {
    const end = Math.max(this._now, Date.now() - 1000);
    const start = end - this._hours() * HOUR;
    const systemUnit = this.hass!.config.unit_system.temperature;
    const points = pointsSince(this._history.current, start).map((point) => ({
      t: point.t,
      v: convertTemperature(point.v, systemUnit, unit),
    }));
    const [low, high] = yRange([points]);
    const line = linePath(points, start, end, low, high);
    const x0 = points.length
      ? ((Math.max(points[0].t, start) - start) / (end - start)) * 100
      : 0;
    return html`<svg
      class="spark"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
    >
      ${
        line
          ? svg`<path class="fill" d="${line}V100H${x0}Z"></path>
            <path class="line" d=${line}></path>`
          : nothing
      }
    </svg>`;
  }

  static styles = css`
    ha-card {
      display: flex;
      flex-direction: column;
      overflow: hidden;
      --current-color: var(--blue-color, #2196f3);
    }
    .warning {
      color: var(--warning-color);
      padding: 16px;
    }
    button {
      font: inherit;
      color: inherit;
      border: none;
      background: none;
      cursor: pointer;
      padding: 0;
    }
    .top {
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      align-items: start;
    }
    .corner,
    .corner-space {
      justify-self: start;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
      min-width: 56px;
      padding: 8px 10px;
      background: var(--secondary-background-color);
      border-radius: 0 0 var(--ha-border-radius-lg, 12px) 0;
    }
    .corner-space {
      visibility: hidden;
    }
    .corner.thermostat {
      justify-self: end;
      border-radius: 0 0 0 var(--ha-border-radius-lg, 12px);
    }
    .corner ha-svg-icon {
      --mdc-icon-size: 20px;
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
    .temperature {
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 8px 4px 0;
      min-width: 0;
    }
    .name {
      font-size: 13px;
      color: var(--secondary-text-color);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 100%;
    }
    .value {
      font-size: 32px;
      line-height: 1.2;
      white-space: nowrap;
    }
    .power {
      align-self: center;
      display: flex;
      align-items: center;
      gap: 4px;
      margin-top: 8px;
      padding: 4px 8px;
      border-radius: var(--ha-border-radius-md, 10px);
      font-size: 16px;
      font-weight: 500;
    }
    .power:hover {
      background: var(--secondary-background-color);
    }
    .power ha-svg-icon {
      --mdc-icon-size: 20px;
      color: var(--secondary-text-color);
    }
    .power ha-svg-icon.on {
      color: var(--amber-color, #ffc107);
    }
    .spark {
      display: block;
      width: 100%;
      height: 56px;
      margin-top: 8px;
    }
    .spark .line {
      fill: none;
      stroke: var(--current-color);
      stroke-width: 2;
      vector-effect: non-scaling-stroke;
    }
    .spark .fill {
      fill: var(--current-color);
      opacity: 0.15;
    }
    .end {
      height: 12px;
    }
  `;
}

declare global {
  interface HTMLElementTagNameMap {
    "hvac-compact-card": HvacCompactCard;
  }
}
