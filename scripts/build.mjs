// Builds dist/hvac-management-card.js, the one file Home Assistant loads.
//   --watch  rebuild it on every change
//   --serve  also serve it at http://localhost:5051/hvac-management-card.js,
//            for the demo of the Home Assistant frontend (see the README)
import { context } from "esbuild";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
// A release build takes its version from the tag
const version = process.env.VERSION || pkg.version;
const serve = process.argv.includes("--serve");
const watch = serve || process.argv.includes("--watch");
// 5050 is din-rail-cards, so both can run at once
const PORT = Number(process.env.PORT) || 5051;

const ctx = await context({
  entryPoints: ["src/index.ts"],
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: !watch,
  sourcemap: watch ? "inline" : false,
  legalComments: "none",
  outfile: "dist/hvac-management-card.js",
  define: {
    HVAC_MANAGEMENT_VERSION: JSON.stringify(watch ? `${version}-dev` : version),
  },
  logLevel: "info",
});

if (watch) {
  await ctx.watch();
}
if (serve) {
  // The demo runs on another port, so it needs CORS to load the module
  await ctx.serve({ port: PORT, servedir: "dist", cors: { origin: "*" } });
  console.log(`Serving http://localhost:${PORT}/hvac-management-card.js`);
}
if (!watch) {
  await ctx.rebuild();
  await ctx.dispose();
}
