# Demo ZKP UI — synthetic, local only

## Status

UI supports loading snarkjs proof.json + public.json and requesting execution.
Parsing is not cryptographic verification. The treasury eth_call simulation must
succeed before the wallet is requested to sign. The mined transaction must succeed
before the UI reports success. No private witness/secret upload or browser proof
generation is implemented. The RPC receives proof/public signals for simulation.

## Prepare (from repository root)

Keep a local Hardhat node running, then deploy an additional isolated demo treasury:

```powershell
pnpm --filter @relief/contracts exec hardhat run scripts/deploy-zkp-demo.ts --network localhost
```

This creates new contracts, campaign7, proposal1, synthetic token funding and 2/3
approvals. It never resets the chain. Each run creates another deployment; avoid
rerunning unnecessarily. The proposal expires after24hours of chain time.

Set apps/web/.env.local NEXT_PUBLIC_TOKEN_ADDRESS, NEXT_PUBLIC_TREASURY_ADDRESS and
NEXT_PUBLIC_VERIFIER_ADDRESS from THAT run's output (verifier is the adapter).
Keep NEXT_PUBLIC_CHAIN_ID=31337 and the local RPC. Restart the web process after
changing config; rebuild if using production start. Do not copy addresses printed
by a run without --network localhost: that chain is temporary and disappears.

## Wallet walkthrough (not yet browser-verified)

1. Open local dashboard and confirm privacyRequired deployment and correct addresses.
2. Connect a test wallet on31337. Proposal1 should show2/3approvals, execute disabled.
3. Select thirdApprover account printed by the script; approve proposal1 yourself.
   Never use real funded wallets or publish private keys.
4. Once3/3appears, select packages/circuits/test-vectors/proof.synthetic.json and
   public.synthetic.json in the proposal form. They match this fixed demo proposal.
5. Click the check/sign button, review wallet destination and transaction, then sign.
6. Confirm successful transaction, proposal executed, reduced campaign balance and
   execution event. Input files alone must never cause a success claim.

## Negative cases

- Before step3:2/3cannot execute.
- Wrong chain:write controls disabled; changing account/chain before send aborts.
- Change a public signal:local matching check or contract rejects.
- Change proof coordinates while retaining valid JSON:contract simulation rejects
  (not all changed coordinates stay on the curve).
- Expired/cancelled/executed/paused proposal must not execute. Contract enforces
  final conditions even if the UI snapshot becomes stale.
- Replay nullifier:covered by real-verifier.integration.ts; browser end-to-end
  verification still required, do not label completed solely from these tests.

No-proof deployments intentionally do not expose this ZKP execute form.
The HTTPS donor proxy currently excludes the blockchain dashboard; never expose
Hardhat RPC publicly to make a remote demo work. Public-chain ZKP demonstration
requires a separate testnet/RPC plan.
