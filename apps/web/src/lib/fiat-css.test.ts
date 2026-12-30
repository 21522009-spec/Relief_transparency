import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const read = (relativePath: string) => readFileSync(resolve(process.cwd(), relativePath), "utf8");
const referencedClasses = (source: string) => [...source.matchAll(/styles\.([A-Za-z_][A-Za-z0-9_]*)/g)].map((match) => match[1]);
const definedClasses = (source: string) => new Set([...source.matchAll(/\.([A-Za-z_][A-Za-z0-9_-]*)/g)].map((match) => match[1]));

test("fiat route CSS modules define every class referenced by their pages", () => {
  const routes = [
    {
      name: "donate",
      page: read("src/app/donate/page.tsx"),
      css: read("src/app/donate/donate.module.css"),
      dynamic: [],
    },
    {
      name: "admin payments",
      page: read("src/app/admin/payments/page.tsx"),
      css: read("src/app/admin/payments/payments.module.css"),
      dynamic: ["pending", "confirmed", "rejected"],
    },
  ];

  for (const route of routes) {
    const defined = definedClasses(route.css);
    const required = new Set([...referencedClasses(route.page), ...route.dynamic]);
    const missing = [...required].filter((className) => !defined.has(className));
    assert.deepEqual(missing, [], `${route.name} CSS is missing referenced classes`);
  }
});
