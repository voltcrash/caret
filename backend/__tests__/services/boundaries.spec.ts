import { describe, expect, it } from "vite-plus/test";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

describe("service ownership", () => {
  it("keeps policies and services independent of HTTP frameworks", () => {
    const violations: string[] = [];
    for (const dir of ["services", "policies"]) {
      const root = resolve(__dirname, "../../src", dir);
      for (const name of readdirSync(root, {
        recursive: true,
        encoding: "utf8",
      })) {
        if (!name.endsWith(".ts")) continue;
        const source = readFileSync(resolve(root, name), "utf8");
        if (
          /from ["'][^"']*(?:\/api\/|\/middlewares\/|solid-start)|\bHttpRequest\b/.test(
            source,
          )
        ) {
          violations.push(`${dir}/${name}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
