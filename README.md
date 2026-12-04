# HVAC Management Card

An advanced HVAC management card for Home Assistant dashboards.

The card brings an HVAC together in one place:

- a graph of the room temperature (with the target and an external sensor),
  on 1/2, 2/3 or 3/4 of the card width;
- the current temperature, in °C or °F whatever Home Assistant uses;
- an external sensor, like a room thermometer;
- the power the HVAC draws, in W;
- a thermostat button with the target temperature, which opens the usual
  climate dialog;
- a switch that powers the HVAC on and off.

It comes in two sizes, set with `size`:

- **Normal** (default): half a section (12 grid columns), the graph above the
  readings.
- **Wide**: the full section, the graph beside the readings.

Everything can be set in the card editor.

## Install

### HACS

1. HACS → ⋮ → **Custom repositories** → add
   `https://github.com/max-lyulchenko/hvac-management-card`, type **Dashboard**.
2. Install **HVAC Management Card** and reload the browser.

### By hand

Copy `hvac-management-card.js` from the latest release to `config/www/` and
add it as a dashboard resource: `/local/hvac-management-card.js`, type
**JavaScript module**.

## Configuration

```yaml
type: custom:hvac-management-card
entity: climate.living_room
name: Living room
size: wide
temperature_unit: celsius
target_entity: sensor.hvac_target_temperature
power_entity: sensor.heat_pump_power
external_entity: sensor.living_room_temperature
external_name: Living room
switch_entity: switch.heat_pump
switch_name: Heat pump
graph_width: three_quarters
graph_hours: 24
```

| Option             | Default          | Description                                                    |
| ------------------ | ---------------- | -------------------------------------------------------------- |
| `entity`           | (required)       | A `climate` entity                                             |
| `name`             | entity name      | The title                                                      |
| `size`             | `normal`         | `normal` (half a section) or `wide` (the full section)         |
| `temperature_unit` | `auto`           | `auto` (as in Home Assistant), `celsius` or `fahrenheit`       |
| `target_entity`    | climate target   | The target temperature: a `sensor`, `number` or `input_number` |
| `power_entity`     |                  | A power sensor (W, kW or MW), shown in W                       |
| `external_entity`  |                  | Another sensor; converted to the unit above if a temperature   |
| `external_name`    | entity name      | The label of the external sensor                               |
| `switch_entity`    |                  | A `switch` or `input_boolean` that powers the HVAC on and off  |
| `switch_name`      | entity name      | The label of the switch                                        |
| `show_graph`       | `true`           | Show the temperature graph                                     |
| `graph_width`      | `three_quarters` | `half`, `two_thirds` or `three_quarters` of the card           |
| `graph_hours`      | `24`             | Hours of history in the graph (1–168)                          |
| `graph_target`     | `true`           | Draw the target temperature                                    |
| `graph_external`   | `true`           | Draw the external sensor, when it is a temperature             |

### The target temperature entity

By default the card reads the target from the climate entity (its
`temperature` attribute). Some HVACs do not report a usable target, or keep
it somewhere else, like the setpoint of a separate controller. Then make a
synthetic entity for it and set it as `target_entity`. The card reads its
state as the target, draws its history in the graph and shows it on the
thermostat button; the button still opens the climate dialog.

**A template sensor (UI)**: Settings → Devices & services → Helpers →
**Create helper** → **Template** → **Template a sensor**:

- Name: `HVAC target temperature`
- State template: `{{ state_attr('climate.living_room', 'temperature') }}`
  (or any template that gives the setpoint)
- Unit of measurement: `°C` (or `°F`), Device class: **Temperature**,
  State class: **Measurement**

**A template sensor (YAML)**, in `configuration.yaml`:

```yaml
template:
  - sensor:
      - name: HVAC target temperature
        unique_id: hvac_target_temperature
        unit_of_measurement: "°C"
        device_class: temperature
        state_class: measurement
        state: "{{ state_attr('climate.living_room', 'temperature') }}"
        availability: "{{ state_attr('climate.living_room', 'temperature') is number }}"
```

**A target you set yourself**: a **Number** helper (`input_number`, say 7–35
in steps of 0.5, unit `°C`), used by your own automations to drive the HVAC.

The entity's unit is used to convert it (°C, °F or K); without a unit, the
card takes Home Assistant's temperature unit. Its history needs the recorder,
which is on by default.

### Layout

A wide card takes the full width of a section; give the section two or
more columns for the graph and the controls to sit side by side. A normal
card takes half that, so it fills a one-column section or sits next to
another card in a two-column one. On a card narrower than 420 px the graph
goes above the rest. Either can be resized in the dashboard editor.

## Compact card

`custom:hvac-compact-card` shows the HVAC at a glance, one section column
wide: the power switch in the top left corner, the current temperature in
the middle, the thermostat (target temperature, opens the climate dialog) in
the top right corner, the power below, and a graph of the temperature along
the bottom.

```yaml
type: custom:hvac-compact-card
entity: climate.living_room
target_entity: sensor.hvac_target_temperature
power_entity: sensor.heat_pump_power
switch_entity: switch.heat_pump
```

It takes the options of the management card, except `size`, the external
sensor and the graph layout ones (`graph_width`, `graph_target`,
`graph_external`).

## Development

```sh
npm install
npm run dev     # builds on change, serves http://localhost:5051/hvac-management-card.js
npm test        # vitest
npm run lint    # prettier + tsc
npm run build   # dist/hvac-management-card.js
```

### Starting the demo

The card is tried out in the demo of a Home Assistant frontend fork, which
loads it from `npm run dev` as a dashboard resource and shows it in the
Climate section. The workspace expects the projects side by side:

```
HADev\
  hass-frontend\          the frontend fork, demo on http://localhost:8090
  din-rail-cards\         npm run dev on port 5050
  hvac-management-card\   npm run dev on port 5051
  start-demo.cmd          the launcher
  start-demo.ps1
```

On Windows, double-click `HADev\start-demo.cmd` (or run it from a terminal).
It:

1. checks for Node.js and pnpm,
2. installs the dependencies of a project whose `node_modules` is missing
   (`start-demo.cmd -Install` reinstalls them all),
3. starts each card dev server and the demo in its own window, skipping any
   that already runs on its port,
4. opens http://localhost:8090 once the demo answers. The first build takes
   a few minutes.

Edit the card, save, then reload the browser: `npm run dev` rebuilds on every
change. Close the windows to stop the servers.

By hand, the same thing is:

```sh
cd hvac-management-card && npm run dev
cd din-rail-cards && npm run dev
cd hass-frontend && node node_modules/gulp/bin/gulp.js develop-demo
```

Start gulp from a path with an uppercase drive letter (`D:\`, not `d:\`).
Otherwise the frontend build bundles modules twice. If the card shows as
"Custom element doesn't exist", its dev server isn't running. Check
http://localhost:5051/hvac-management-card.js.

## License

Apache License 2.0. Contains code adapted from the
[Home Assistant frontend](https://github.com/home-assistant/frontend); see
[NOTICE](NOTICE).
