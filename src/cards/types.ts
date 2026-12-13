import type { LovelaceCardConfig } from "../ha";
import type { TemperatureUnitSetting } from "../temperature";

/**
 * The mode of the card: standard; house keep, which leaves out everything
 * about electricity (the power and the power switch); or engineer, where the
 * power switch is a small tab that slides out before it can be used.
 */
export type CardMode = "standard" | "house_keep" | "engineer";

export const CARD_MODES: readonly CardMode[] = [
  "standard",
  "house_keep",
  "engineer",
];

export type ButtonsSide = "left" | "right";

export const BUTTONS_SIDES: readonly ButtonsSide[] = ["left", "right"];

/** The options of the electricity, which the house keep mode leaves out. */
export const ELECTRICITY_OPTIONS = [
  "power_entity",
  "switch_entity",
  "switch_name",
] as const;

export interface HvacManagementCardConfig extends LovelaceCardConfig {
  /** The climate entity: current temperature, setpoint, more-info dialog */
  entity: string;
  name?: string;
  mode?: CardMode;
  temperature_unit?: TemperatureUnitSetting;
  /** Half the width: 6 columns of a section instead of 12 */
  narrow?: boolean;
  /** Narrow: the side of the switch and the thermostat, one above the other */
  buttons_side?: ButtonsSide;
  /**
   * The target temperature, when it is not the one of the climate entity:
   * a sensor, number or input_number, like a template helper
   */
  target_entity?: string;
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
}

/** The values of the options that are left out of a config. */
export const DEFAULTS = {
  mode: "standard",
  temperature_unit: "auto",
  narrow: false,
  buttons_side: "left",
  show_graph: true,
  graph_hours: 24,
  graph_target: true,
} as const satisfies Partial<HvacManagementCardConfig>;
