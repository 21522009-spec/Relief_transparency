import test from "node:test";
import assert from "node:assert/strict";
import { APPROVAL_THRESHOLD, APPROVER_COUNT, PUBLIC_SIGNAL_ORDER } from "../dist/index.js";

test("shared scaffold publishes the documented 3-of-5 signal protocol", () => {
  assert.equal(APPROVAL_THRESHOLD, 3);
  assert.equal(APPROVER_COUNT, 5);
  assert.equal(PUBLIC_SIGNAL_ORDER.length, 7);
});
