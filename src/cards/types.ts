import type { LovelaceCardConfig } from "../ha";
import type { TemperatureUnitSetting } from "../temperature";

/**
 * The layout of the card: normal (half a section, the graph above the
 * readings), wide (the full section, the graph beside them) or compact (half
 * a section, the temperature at a glance).
 */
export type CardLayout = "normal" | "wide" | "compact";

/** The share of the card width the temperature graph takes. */
export type GraphWidth = "half" | "two_thirds" | "three_quarters";

export interface HvacManagementCardConfig extends LovelaceCardConfig {
  /** The climate entity: current temperature, setpoint, more-info dialog */
  entity: string;
  name?: string;
  layout?: CardLayout;
  temperature_unit?: TemperatureUnitSetting;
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
  graph_width?: GraphWidth;
  /** Also draw the setpoint of the climate entity */
  graph_target?: boolean;
}

/** The values of the options that are left out of a config. */
export const DEFAULTS = {
  layout: "normal",
  temperature_unit: "auto",
  show_graph: true,
  graph_hours: 24,
  graph_width: "three_quarters",
  graph_target: true,
} as const satisfies Partial<HvacManagementCardConfig>;

export const GRAPH_WIDTHS: Record<GraphWidth, string> = {
  half: "50%",
  two_thirds: "66.667%",
  three_quarters: "75%",
};
