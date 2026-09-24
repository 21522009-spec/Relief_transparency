import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { generateFixture } from "./fixture.js";

const packageRoot = fileURLToPath(new URL("..", import.meta.url));

async function main() {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== "--input" && arg !== "--index" && arg.startsWith("--"))) {
    throw new Error("unsupported option");
  }
  const inputFlag = args.indexOf("--input");
  const indexFlag = args.indexOf("--index");
  const inputPath = inputFlag >= 0 ? args[inputFlag + 1] : "fixtures/synthetic-allocations.json";
  const indexText = indexFlag >= 0 ? args[indexFlag + 1] : "0";
  if (!inputPath || !/^(0|[1-9][0-9]*)$/.test(indexText ?? "")) throw new TypeError("invalid CLI arguments");
  const selectedIndex = Number(indexText);
  if (!Number.isSafeInteger(selectedIndex)) throw new RangeError("allocation index is too large");
  const input = JSON.parse(await readFile(resolve(process.cwd(), inputPath), "utf8")) as unknown;
  const fixture = await generateFixture(input, selectedIndex);
  const outputDirectory = resolve(packageRoot, "build", "phase4");
  await mkdir(outputDirectory, { recursive: true });
  await writeFile(resolve(outputDirectory, "public.json"), `${JSON.stringify(fixture.publicOutput, null, 2)}\n`, { mode: 0o644 });
  await writeFile(resolve(outputDirectory, "private.json"), `${JSON.stringify(fixture.privateOutput, null, 2)}\n`, { mode: 0o600 });
  console.log("Generated synthetic Phase 4 public and private fixtures.");
}

main().catch(() => { console.error("Synthetic fixture generation failed. Check the input schema and file paths."); process.exitCode = 1; });
