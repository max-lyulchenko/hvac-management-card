import type { LovelaceCardConfig } from "../ha";
import type { TemperatureUnitSetting } from "../temperature";

/**
 * The mode of the card: standard, a whole section wide; or narrow, half a
 * section wide, with the names of the readings left out.
 */
export type CardMode = "standard" | "narrow";

export const CARD_MODES: readonly CardMode[] = ["standard", "narrow"];

export type ButtonsSide = "left" | "right";

export const BUTTONS_SIDES: readonly ButtonsSide[] = ["left", "right"];

/**
 * The temperature line: straight between the readings, a curve through them,
 * or a curve through their averages.
 */
export type GraphSmoothing = "off" | "light" | "strong";

export const GRAPH_SMOOTHING: readonly GraphSmoothing[] = [
  "off",
  "light",
  "strong",
];

export interface HvacManagementCardConfig extends LovelaceCardConfig {
  /** The climate entity: current temperature, setpoint, more-info dialog */
  entity: string;
  name?: string;
  mode?: CardMode;
  temperature_unit?: TemperatureUnitSetting;
  /** The side of the switch and the thermostat, one above the other */
  buttons_side?: ButtonsSide;
  /** A power sensor of the HVAC, shown in W */
  power_entity?: string;
  /** A sensor apart from the HVAC, like a room thermometer */
  external_entity?: string;
  external_name?: string;
  /** A switch that powers the HVAC on and off */
  switch_entity?: string;
  switch_name?: string;
  show_graph?: boolean;
  graph_hours?: number;
  /** Also draw the setpoint of the climate entity */
  graph_target?: boolean;
  /** How smooth the temperature line is drawn */
  graph_smoothing?: GraphSmoothing;
}

/** The values of the options that are left out of a config. */
export const DEFAULTS = {
  mode: "standard",
  temperature_unit: "auto",
  buttons_side: "left",
  show_graph: true,
  graph_hours: 24,
  graph_target: true,
  graph_smoothing: "light",
} as const satisfies Partial<HvacManagementCardConfig>;
