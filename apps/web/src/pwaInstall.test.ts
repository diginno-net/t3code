// oxlint-disable effecttsgo/node-builtin-import -- a plain test that reads checked-in static files.
import * as NodeFS from "node:fs";

import { describe, expect, it } from "vite-plus/test";

const webRoot = new URL("../", import.meta.url);
const read = (path: string) => NodeFS.readFileSync(new URL(path, webRoot), "utf8");

describe("PWA install metadata", () => {
  it("requests the manifest with cookies so it loads behind an auth proxy", () => {
    expect(read("index.html")).toMatch(
      /<link rel="manifest" href="\/manifest\.webmanifest" crossorigin="use-credentials" \/>/,
    );
  });

  it("ships every manifest icon, including maskable ones for Android", () => {
    const manifest = JSON.parse(read("public/manifest.webmanifest")) as {
      icons: ReadonlyArray<{ src: string; purpose?: string }>;
    };
    for (const icon of manifest.icons) {
      expect(NodeFS.existsSync(new URL(`public${icon.src}`, webRoot)), icon.src).toBe(true);
    }
    expect(manifest.icons.some((icon) => icon.purpose === "maskable")).toBe(true);
  });
});
