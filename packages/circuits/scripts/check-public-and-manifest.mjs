import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const readJson = (path) => JSON.parse(readFileSync(resolve(root, path), "utf8"));
const actual = readJson("test-vectors/public.synthetic.json");
const buildPublic = readJson("build/phase5/public.json");
const expected = readJson("build/phase5/expected-public.json");
if (!Array.isArray(actual) || actual.length !== 7 || JSON.stringify(actual) !== JSON.stringify(expected) ||
    JSON.stringify(buildPublic) !== JSON.stringify(actual)) {
  throw new Error("Groth16 public signals differ from the frozen seven-signal protocol order");
}
const files = {
  circuitSource: "circuits/relief_allocation.circom",
  r1cs: "build/relief_allocation.r1cs",
  finalZkey: "build/phase5/relief_final.zkey",
  verificationKey: "verification_key.json",
};
const r1csInfo = execFileSync(process.execPath, [resolve(root, "../../node_modules/snarkjs/cli.js"), "r1cs", "info", resolve(root, files.r1cs)], { encoding: "utf8" });
const countMatch = r1csInfo.match(/# of Constraints:\s+(\d+)/);
const constraints = countMatch ? Number(countMatch[1]) : NaN;
if (!Number.isSafeInteger(constraints) || constraints >= 2 ** 14 * 0.8) {
  throw new Error("R1CS does not fit power 14 with at least 20% spare slots");
}
const sha256 = Object.fromEntries(Object.entries(files).map(([name, path]) =>
  [name, createHash("sha256").update(readFileSync(resolve(root, path))).digest("hex")]));
const manifest = {
  schema: "relief-phase5-demo-artifacts-v1",
  curve: "bn128",
  scalarField: "21888242871839275222246405745257275088548364400416034343698204186575808495617",
  constraints,
  powersOfTauPower: 14,
  publicSignalOrder: ["beneficiaryRoot", "campaignId", "proposalId", "payoutAddressAsField", "amount", "allocationId", "nullifier"],
  sha256,
  setup: "demo-only, fresh local entropy; not a production ceremony",
};
const manifestPath = resolve(root, "artifact-manifest.json");
if (process.argv.includes("--check")) {
  const frozen = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (JSON.stringify(frozen) !== JSON.stringify(manifest)) throw new Error("artifact manifest hashes or protocol data have changed");
  console.log("Public signal order and artifact manifest hashes match.");
} else {
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log("Public signal order checked; SHA-256 manifest written.");
}
