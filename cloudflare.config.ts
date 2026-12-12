import { bindings, defineConfig } from "cf/config";
export default defineConfig({
  worker: {
    name: "whoagreeswithme",
    compatibilityDate: "2026-12-01",
    entrypoint: "./worker/index.js",
    workersDev: true,
    domains: ["whoagreeswith.me"],
    env: { ASSETS: bindings.assets() },
    assets: { runWorkerFirst: ["/", "/review", "/card.png"] },
  },
});
