import assert from "node:assert/strict";
import { test } from "node:test";
import { hashFile, matchingHash } from "./receipt";

test("SHA-256 hashes exact local bytes and compares commitment", async () => {
  const hash = await hashFile(new File(["abc"], "synthetic-redacted.txt"));
  assert.equal(hash, "0xba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(matchingHash(hash, hash), true);
  assert.equal(matchingHash(hash, `0x${"0".repeat(64)}`), false);
});
