import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PUBLIC_SIGNAL_ORDER } from "@relief/shared";
import { syntheticProofInput } from "./proof-input.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const synthetic = JSON.parse(await readFile(resolve(root, "fixtures/synthetic-allocations.json"), "utf8")) as unknown;
const input = await syntheticProofInput(synthetic);
const out = resolve(root, "build/phase5");
await mkdir(out, { recursive: true });
await writeFile(resolve(out, "input.json"), `${JSON.stringify(input, null, 2)}\n`, { mode: 0o600 });
await writeFile(resolve(out, "expected-public.json"), `${JSON.stringify(PUBLIC_SIGNAL_ORDER.map((key) => input[key]), null, 2)}\n`);
console.log("Synthetic proof input written to ignored build/phase5 (private; do not publish).");
