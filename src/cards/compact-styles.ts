// The styles of the compact layout of the card, scoped to ha-card.compact
// so they do not touch the normal and wide layouts.
import { css } from "lit";

export const compactStyles = css`
  ha-card.compact {
    /* Fills the rows the card is given in a sections view */
    height: 100%;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    padding: 0;
    gap: 0;
    --current-color: var(--blue-color, #2196f3);
  }
  ha-card.compact button {
    font: inherit;
    color: inherit;
    border: none;
    background: none;
    cursor: pointer;
    padding: 0;
  }
  ha-card.compact .top {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: start;
  }
  ha-card.compact .corner,
  ha-card.compact .corner-space {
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
  ha-card.compact .corner-space {
    visibility: hidden;
  }
  ha-card.compact .corner.thermostat {
    justify-self: end;
    border-radius: 0 0 0 var(--ha-border-radius-lg, 12px);
  }
  ha-card.compact .corner ha-svg-icon {
    --mdc-icon-size: 20px;
  }
  ha-card.compact .corner-value {
    font-size: 13px;
    font-weight: 500;
    white-space: nowrap;
  }
  ha-card.compact .thermostat.on ha-svg-icon {
    color: var(--hvac-color);
  }
  ha-card.compact .switch.on {
    background: var(--switch-color);
    color: var(--text-primary-color, white);
  }
  ha-card.compact .corner:disabled {
    cursor: default;
    opacity: 0.5;
  }
  ha-card.compact .temperature {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 8px 4px 0;
    min-width: 0;
  }
  ha-card.compact .name {
    font-weight: 400;
    font-size: 13px;
    color: var(--secondary-text-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
  }
  ha-card.compact .value {
    font-weight: 400;
    font-size: 32px;
    line-height: 1.2;
    white-space: nowrap;
  }
  ha-card.compact .readings {
    display: flex;
    justify-content: center;
    flex-wrap: wrap;
    gap: 4px 12px;
    margin-top: 6px;
    padding: 0 8px;
  }
  ha-card.compact .chip {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    padding: 4px 8px;
    border-radius: var(--ha-border-radius-md, 10px);
  }
  ha-card.compact .chip:hover {
    background: var(--secondary-background-color);
  }
  ha-card.compact .chip ha-svg-icon {
    --mdc-icon-size: 20px;
    flex: none;
    color: var(--key-color, var(--secondary-text-color));
  }
  ha-card.compact .chip-label {
    font-size: 13px;
    color: var(--secondary-text-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  ha-card.compact .chip-value {
    font-size: 16px;
    font-weight: 500;
    white-space: nowrap;
  }
  ha-card.compact .spark-area {
    position: relative;
    flex: 1 1 160px;
    min-height: 60px;
    margin-top: 8px;
    touch-action: pan-y;
  }
  ha-card.compact .fill {
    fill: var(--current-color);
    opacity: 0.15;
  }
  ha-card.compact .spark-label {
    position: absolute;
    left: 8px;
    font-size: 11px;
    color: var(--secondary-text-color);
    pointer-events: none;
  }
  ha-card.compact .spark-label.high {
    top: 0;
  }
  ha-card.compact .spark-label.low {
    bottom: 4px;
  }
  ha-card.compact .end {
    height: 12px;
  }
`;
