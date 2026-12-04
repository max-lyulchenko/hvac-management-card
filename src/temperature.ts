// Temperature and power units, kept apart from the card to test them.

export type TemperatureUnit = "°C" | "°F";

/** The unit setting of the card: that of Home Assistant, or a fixed one. */
export type TemperatureUnitSetting = "auto" | "celsius" | "fahrenheit";

/** The unit to show temperatures in. */
export const displayUnit = (
  setting: TemperatureUnitSetting | undefined,
  systemUnit: string
): TemperatureUnit => {
  if (setting === "celsius") {
    return "°C";
  }
  if (setting === "fahrenheit") {
    return "°F";
  }
  return systemUnit === "°F" ? "°F" : "°C";
};

/** Whether a unit of measurement is a temperature unit. */
export const isTemperatureUnit = (unit: unknown): boolean =>
  unit === "°C" || unit === "°F" || unit === "K";

/**
 * A temperature in `from` (°C, °F or K) converted to `to`. Values in other
 * units are left as they are.
 */
export const convertTemperature = (
  value: number,
  from: string,
  to: TemperatureUnit
): number => {
  if (from === to || !isTemperatureUnit(from)) {
    return value;
  }
  const celsius =
    from === "°F"
      ? ((value - 32) * 5) / 9
      : from === "K"
        ? value - 273.15
        : value;
  return to === "°F" ? (celsius * 9) / 5 + 32 : celsius;
};

/** A power in W, from a value in W, kW or MW. */
export const toWatts = (value: number, unit: unknown): number => {
  switch (unit) {
    case "kW":
      return value * 1000;
    case "MW":
      return value * 1000000;
    case "mW":
      return value / 1000;
    default:
      return value;
  }
};
