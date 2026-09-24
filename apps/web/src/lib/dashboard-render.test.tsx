import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { CampaignCard } from "../app/campaign-card";

test("campaign card renders on-chain totals, balance and mismatch warning", () => {
  const html = renderToStaticMarkup(<CampaignCard campaign={{ id: 1n, metadataURI: "ipfs://synthetic", totalReceived: 500000000n,
    totalDisbursed: 100000000n, remaining: 400000000n, activeBeneficiaryRoot: 1n, createdAt: 1n, active: true, eventDonationTotal: 499000000n }} decimals={0} symbol="rVND" />);
  assert.match(html, /500\.000\.000 rVND/);
  assert.match(html, /100\.000\.000 rVND/);
  assert.match(html, /400\.000\.000 rVND/);
  assert.match(html, /events không khớp/);
});
