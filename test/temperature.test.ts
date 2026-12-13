import { describe, expect, it } from "vitest";
import {
  convertTemperature,
  displayUnit,
  isTemperatureUnit,
  toWatts,
} from "../src/temperature";

describe("displayUnit", () => {
  it("follows Home Assistant on auto", () => {
    expect(displayUnit("auto", "°F")).toBe("°F");
    expect(displayUnit(undefined, "°C")).toBe("°C");
  });
  it("uses a fixed unit", () => {
    expect(displayUnit("fahrenheit", "°C")).toBe("°F");
    expect(displayUnit("celsius", "°F")).toBe("°C");
  });
});

describe("convertTemperature", () => {
  it("converts between °C, °F and K", () => {
    expect(convertTemperature(20, "°C", "°F")).toBe(68);
    expect(convertTemperature(68, "°F", "°C")).toBe(20);
    expect(convertTemperature(293.15, "K", "°C")).toBeCloseTo(20);
  });
  it("leaves the same unit and other units alone", () => {
    expect(convertTemperature(21.5, "°C", "°C")).toBe(21.5);
    expect(convertTemperature(55, "%", "°F")).toBe(55);
  });
  it("knows the temperature units", () => {
    expect(isTemperatureUnit("°F")).toBe(true);
    expect(isTemperatureUnit("%")).toBe(false);
  });
});

describe("toWatts", () => {
  it("converts kW and MW", () => {
    expect(toWatts(1.25, "kW")).toBe(1250);
    expect(toWatts(0.002, "MW")).toBe(2000);
    expect(toWatts(800, "W")).toBe(800);
  });
});
