import { readFile, writeFile } from "node:fs/promises";
import { allocationNullifier, buildAllocationTree } from "./allocations.js";
import { parseSyntheticInput, SYNTHETIC_PURPOSE } from "./fixture.js";

const inputURL = new URL("../fixtures/synthetic-allocations.json", import.meta.url);
const vectorURL = new URL("../test-vectors/poseidon-depth8.synthetic.json", import.meta.url);

async function main() {
  const source = JSON.parse(await readFile(inputURL, "utf8")) as unknown;
  const raw = parseSyntheticInput(source);
  const tree = await buildAllocationTree(raw);
  const selectedIndex = 0;
  const path = tree.pathFor(selectedIndex);
  const vector = {
    schema: "relief-poseidon-depth8-synthetic-v1",
    purpose: SYNTHETIC_PURPOSE,
    encoding: "canonical decimal field strings; EVM address unsigned big-endian 160-bit; level-0 index bit first",
    allocations: raw,
    selectedIndex,
    expected: {
      leaves: tree.leaves.map(String),
      nullifiers: await Promise.all(tree.allocations.map(async (allocation) => String(await allocationNullifier(allocation)))),
      root: String(tree.root),
      pathElements: path.pathElements.map(String),
      pathIndices: path.pathIndices.map(String),
    },
  };
  await writeFile(vectorURL, `${JSON.stringify(vector, null, 2)}\n`);
  console.log("Synthetic reference vector written.");
}

main().catch(() => { console.error("Synthetic reference vector generation failed."); process.exitCode = 1; });
