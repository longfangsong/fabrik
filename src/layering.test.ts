import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

/** What each layer may import: other layers, and whether anything outside this repository. */
const LAYERS: Record<string, { layers: string[]; external: boolean }> = {
  domain: { layers: ["domain"], external: false },
  infra: { layers: ["infra", "domain"], external: true },
  application: { layers: ["application", "domain", "infra"], external: true },
};

/** infra 只能用 domain 的类型；唯一的例外是从数据库重建 Work 实体。 */
const DOMAIN_VALUES_IN_INFRA = new Set(["infra/persistence/works.ts"]);

const src = import.meta.dirname;

for (const [layer, allowed] of Object.entries(LAYERS)) {
  test(`${layer} only imports what its layer may use`, () => {
    const files = globSync(`${layer}/**/*.ts`, { cwd: src }).filter((file) => !file.endsWith(".test.ts"));
    assert.ok(files.length > 0);

    for (const file of files) {
      const imports = readFileSync(path.join(src, file), "utf8").matchAll(/^import (type )?[^;]*?from "([^"]+)";/gm);
      for (const [, typeOnly, target = ""] of imports) {
        if (!target.startsWith(".")) {
          assert.ok(allowed.external, `${file} imports ${target}`);
          continue;
        }
        const targetLayer = path.join(path.dirname(file), target).split(path.sep)[0] ?? "";
        assert.ok(allowed.layers.includes(targetLayer), `${file} imports ${target}`);
        if (layer === "infra" && targetLayer === "domain" && !DOMAIN_VALUES_IN_INFRA.has(file)) {
          assert.ok(typeOnly !== undefined, `${file} imports more than types from ${target}`);
        }
      }
    }
  });
}
