# Relief Transparency (Phase 5 local Groth16 demo)

Educational monorepo for a test-token relief donation and audit prototype. Phase 2 implements the treasury and 3-of-5 approval flow; Phase 3 adds a public dashboard; Phase 4 adds synthetic Poseidon allocations; Phase 5 adds a Circom membership circuit, Groth16 proof and local Solidity verifier integration.

## Safety boundary

- Use local development chains and test tokens only. Never use real funds.
- Never commit private keys, operational secrets, PII, unredacted receipts, or operational private proof inputs. The checked-in Phase 4 vectors contain visibly synthetic test values only.
- `.env.example` contains empty placeholders only. Local Hardhat accounts are for development and must not be reused elsewhere.
- The 3-of-5 policy cannot resist three colluding or compromised approvers. Approver membership is fixed in the MVP, so recovery from lost/compromised signer keys requires a reviewed replacement deployment.
- This prototype is not anonymous, production-ready, professionally audited, or safe for charitable funds. A receipt hash proves byte integrity, not authenticity.

## Requirements

- Windows/PowerShell supported; Node.js `24.11.1` or newer and pnpm `10.26.1`.
- Circom `2.2.3` available on `PATH`.
- snarkjs `0.7.6` and circomlib `2.0.5` are pinned dependencies.

## Install

```powershell
pnpm install --frozen-lockfile
```

## Build and run

```powershell
pnpm build
pnpm dev:web
```

The dashboard is served locally at `http://localhost:3000`. Without deployment variables, it shows a configuration error and disables all writes.

## Test

```powershell
pnpm test
pnpm --filter @relief/web lint
pnpm --filter @relief/web typecheck
pnpm --filter @relief/web test
pnpm --filter @relief/contracts compile
pnpm --filter @relief/contracts test
pnpm --filter @relief/contracts test:unit
pnpm --filter @relief/contracts test:integration
pnpm --filter @relief/circuits compile
pnpm --filter @relief/circuits test:snarkjs
```

The smoke circuit still checks the toolchain. The main circuit and real verifier have separate negative and integration tests. Fast contract unit tests retain `MockVerifier`; `test:integration` also runs the real Groth16 flow against a local Hardhat chain.

## Phase 2 contract rules

- `MockVND` is an owner-minted test ERC-20 with zero decimals. A deployed treasury supports exactly one immutable token address. Donations transfer and attribute tokens in one transaction; direct token transfers remain unattributed.
- Deployment fixes five unique approver addresses and a threshold of three. Admin can manage proposer/guardian roles but cannot change approver membership or transfer treasury tokens outside the proposal flow.
- A proposal stores the campaign root active when it is created. Business fields cannot be edited. Proposal `amount` must be positive and `< 2^64`; donation totals have no 64-bit cap. Expiry must be within 30 days of creation. Pending proposals past expiry are treated as expired by callers/UI.
- Approvers may approve or revoke while a proposal is pending and unexpired. Any account may execute after three active approvals, adequate campaign and actual token balances, and the configured proof check.
- `privacyRequired` is immutable. When true, execution requires the verifier adapter to accept the seven public signals. When false, proof verification is skipped and the deployment must be clearly labeled as a local development mode. Both modes compare proposal signals and reject reused nullifiers.
- Public signal order is `beneficiaryRoot`, `campaignId`, `proposalId`, `payoutAddressAsField`, `amount`, `allocationId`, `nullifier`. EVM addresses are encoded as unsigned 160-bit integers. Every public signal is checked against BN254 Circom scalar field `r`, including the nullifier. Curve base field `q` is not used to validate signals.
- Guardian can pause donations and execution. Only `DEFAULT_ADMIN_ROLE` can unpause. Pause does not give transfer authority. Proposal creation, approvals, revocation and cancellation remain available while paused.
- The local deployment keeps its admin role so it can unpause after an incident. Renouncing every admin would remove that recovery path; any later governance change needs a separate review.
- Receipt commitments are SHA-256 hashes of the exact final redacted file bytes or exact encrypted ciphertext bytes. The contract stores the commitment but cannot verify off-chain content, redaction or real-world authenticity.

If an approver key is suspected compromised, the guardian should pause, the team should stop requesting approvals, inspect pending proposals and on-chain approvals, then plan a reviewed replacement deployment. The fixed approver set has no on-chain key rotation or guaranteed recovery after three keys are lost or compromised. The detailed Phase 2 review is in `docs/phase2-acceptance.md`.

## Local development deployment

Start a Hardhat node in one PowerShell terminal:

```powershell
pnpm --filter @relief/contracts node
```

In another terminal:

```powershell
pnpm --filter @relief/contracts deploy:local
```

The script accepts only local chain ID `31337`, uses Hardhat's local accounts, and prints chain ID, token/treasury addresses, approvers, threshold and privacy mode. It still deploys the legacy `privacyRequired = false` development mode; the Phase 5 real verifier is exercised by automated tests. Do not use those local accounts or this deployment for real assets.

Copy `.env.example` to `apps/web/.env.local`, then fill `NEXT_PUBLIC_CHAIN_ID=31337`, `NEXT_PUBLIC_RPC_URL=http://127.0.0.1:8545`, `NEXT_PUBLIC_TREASURY_ADDRESS` and `NEXT_PUBLIC_TOKEN_ADDRESS` from the deployment output. Leave `NEXT_PUBLIC_VERIFIER_ADDRESS` blank for the local no-proof deployment. Restart `pnpm dev:web` after changing the file. The wallet must select the same chain ID; the dashboard checks RPC chain ID, contract bytecode and treasury token before enabling writes. Check the displayed addresses and transaction details in your wallet before signing.

## Phase 3 dashboard

- Public reads do not require a wallet. Campaign totals, disbursements, remaining accounted balances, proposals and approval counts come from contract reads at one block. Donation, approval, revocation and execution histories come from contract events. The UI flags mismatches between donation totals/approval events and current contract state.
- Connect an EVM wallet for test-chain actions. Donors approve the exact ERC-20 amount and then donate in a separate transaction. Proposers can create campaigns/proposals and cancel pending proposals. Fixed approvers can approve or revoke pending unexpired proposals. The UI disables writes on the wrong chain or if deployment checks fail; contract authorization remains authoritative.
- Proposal creation hashes the exact selected file bytes locally with SHA-256 and sends only the commitment to the contract. Select `public-redacted` for a final redacted file, or `private-encrypted` for final ciphertext. The browser cannot verify redaction or encryption; the operator must do that before selecting the file. The file is never uploaded by this UI.
- After proposal creation the UI downloads a small JSON entry such as `{ "1": { "mode": "public-redacted" } }`. Review it and merge it into `packages/contracts/evidence/receipt-metadata.json` to record the off-chain receipt mode. This metadata has no authority over on-chain amount, approval or commitment. If an entry has not been published, the UI says its mode is unknown. Do not publish unredacted files, private storage paths, names, phone numbers, identity numbers, secrets or keys.
- Anyone with a copy of the redacted or encrypted file can hash it locally and compare it to the on-chain commitment. A matching hash proves byte integrity only, not real-world authenticity. The dashboard never fetches receipt content or PII.
- ZKP is explicitly shown as **pending**. This phase has no proof-generation or execute UI. A local `privacyRequired=false` deployment is visibly labeled no-proof mode; it is only for tests. The presence of an execution event under a mock verifier is not represented as a real verified proof.

Direct RPC event scanning from block zero is suitable for the local demo. Some public RPCs cap log ranges; use a reviewed indexer or paginated log queries before scaling. A malicious RPC can still misreport both reads and events; compare important transactions in an independent explorer/RPC. Metadata URI contents are operator-controlled and must be reviewed before publication. Payout addresses, timing and amounts remain public and linkable.

## Phase 4 synthetic allocation generator

Phase 4 adds an operator-side Poseidon allocation pipeline. It accepts **synthetic test data only**; the JSON input must have `purpose: "synthetic-test-only"` and each allocation must contain exactly `identitySecret`, `campaignId`, `payoutAddress`, `maxAmount`, `allocationId`, and `randomSalt`. Field values in JSON are canonical unsigned decimal strings. JavaScript `number` values, negative values, values at or above the BN254 scalar modulus `r`, zero secrets/salts/IDs/amounts, extra PII fields, mixed campaign IDs and duplicate allocation IDs are rejected. Proposal `amount` and private `maxAmount` are each limited to 64 bits for the later circuit comparator.

Encoding and commitments are fixed as follows:

```text
r (Circom scalar field) = 21888242871839275222246405745257275088548364400416034343698204186575808495617
q (curve base field)   = 21888242871839275222246405745257275088696311157297823662689037894645226208583
payoutAddressAsField = unsigned big-endian integer of the 20 address bytes
leaf = Poseidon(identitySecret, campaignId, payoutAddressAsField,
                maxAmount, allocationId, randomSalt)
nullifier = Poseidon(identitySecret, campaignId, allocationId)
parent = Poseidon(leftChild, rightChild)
```

The tree has depth 8 and up to 256 leaves. Allocations occupy leaves in input order; unused leaf slots are the field value zero. Path index `0` means the current node is left of its sibling, `1` means right. Paths list the leaf-level sibling first and root-level sibling last. All output field values and path indices are decimal strings; array positions and fixture counts are ordinary metadata, not blockchain values. The generated root can be supplied to `createCampaign` or `updateBeneficiaryRoot`. The generator sends no transaction. `ReliefTreasury` now rejects values `>= r` and proposal amounts `>= 2^64`.

From the repository root, run:

```powershell
pnpm --filter @relief/circuits generate:synthetic
pnpm --filter @relief/circuits generate:synthetic -- --input fixtures/synthetic-allocations.json --index 1
pnpm --filter @relief/circuits test:allocations
```

The generator writes `packages/circuits/build/phase4/public.json` (campaign ID, count and root) and `packages/circuits/build/phase4/private.json` (selected synthetic allocation, leaf, nullifier and Merkle path). Both generated files are Git-ignored; `private.json` is **not encrypted** and must remain in a trusted test environment. The CLI does not print secrets, salts, leaves or private paths. Never pass real beneficiary material to this demonstration generator.

The frozen cross-language vector is `packages/circuits/test-vectors/poseidon-depth8.synthetic.json`; its three allocations, leaves, nullifiers, root and selected path are all synthetic. Recreate it with `pnpm --filter @relief/circuits vector:synthetic`, then review any diff. The source input is `packages/circuits/fixtures/synthetic-allocations.json`.

## Phase 5 Groth16 demo

`packages/circuits/circuits/relief_allocation.circom` proves the unchanged Phase 4 six-field Poseidon leaf, depth-8 Merkle path, three-field nullifier, nonzero secret/salt/allocation ID, unsigned 160-bit payout address and positive 64-bit `amount <= maxAmount`. `proposalId` participates in a constrained Poseidon context with the secret and salt, with a nonzero context check. The verifier binds it as a public input, and the treasury checks it against the immutable proposal. The context check can exclude an astronomically rare zero hash; it does not add an off-chain authorization policy. An allocation may be proven for different proposal IDs until its campaign-scoped nullifier is spent.

The circuit declares **exactly seven public inputs and no outputs**. `build/phase5/public.json` is the actual `snarkjs` output, copied to `test-vectors/public.synthetic.json` after validation. Its order is `beneficiaryRoot`, `campaignId`, `proposalId`, `payoutAddressAsField`, `amount`, `allocationId`, `nullifier`. All signals and private fields are canonical decimal strings. `r` is the Circom scalar modulus above; `q` is solely the curve base field and never validates signals. Since Circom field inputs are reduced modulo `r`, `src/proof-input.ts` rejects values `>= r` before witness generation; the treasury also rejects out-of-field public signals.

Run the synthetic demo setup on Windows/PowerShell from the repository root:

```powershell
pnpm --filter @relief/circuits setup:demo
pnpm --filter @relief/circuits test
pnpm --filter @relief/contracts test:real
```

The setup compiles with `--inspect`, generates a fresh power-14 Powers of Tau (16,384 slots for the current 6,703 constraints), contributes locally, prepares phase 2, creates a circuit zkey, contributes again, exports the verification key and unmodified Solidity verifier, calculates/checks a synthetic witness, proves and verifies it, then validates the public signal order and writes `packages/circuits/artifact-manifest.json` with SHA-256 hashes of the circuit source, R1CS, final zkey and verification key. Fresh random entropy is generated in process memory and is not printed or saved. This **single-machine demo trusted setup is insecure for production**; a reviewed multiparty ceremony and a new phase 2 setup are required for any circuit change. Running setup again changes the zkey, verification key, generated verifier, proof fixture and manifest hashes; review all generated diffs together.

`packages/circuits/build/phase5/input.json` contains synthetic private fields and paths; `.ptau`, `.zkey`, `.wtns`, R1CS and build files are Git-ignored. Keep them local. `test-vectors/proof.synthetic.json`, `test-vectors/public.synthetic.json` and `verification_key.json` are public synthetic artifacts suitable for tests. No real beneficiary data, private keys or operational proof inputs belong in this repository. The adapter accepts native `snarkjs proof.json` Fq2 coefficient order and reverses each G2 pair for the generated EVM verifier. Never edit the generated verifier's cryptographic logic by hand.

On the local test run, main-circuit compilation took about 4.9 s, witness calculation 1.14 s, proof generation 1.89 s and proof verification 1.50 s; Powers of Tau phase 2 preparation took 236.44 s. A later proof recheck took 0.73 s for witness calculation, 1.49 s for proving and 1.02 s for verification. The real adapter proof check used 262,647 estimated gas and `executeProposal` used 384,800 gas on Hardhat. Measurements depend on this machine and tool versions. The public dashboard still marks ZKP execution as pending and has no proof generation or execute button.

## Local mock fiat donations (no wallet required)

The new `/donate` and `/admin/payments` pages demonstrate donation requests and manual reconciliation with persistent SQLite. They are **mock-only**: QR payloads are not bank/MoMo payment codes, no real funds are accepted, and confirmed fiat demo totals never change the Treasury token balance. No on-chain fiat recording is implemented yet.

See [local setup, demo script and security boundaries](docs/fiat-donations-local.md). Admin reconciliation requires a server-only random `FIAT_ADMIN_KEY` (at least 32 characters) in `apps/web/.env.local`. SQLite defaults to `apps/web/data/fiat.sqlite` when launched through the web workspace; use an absolute `FIAT_DB_PATH` for a custom location. APIs are restricted to loopback hostnames. Do not publish this local-only demo via a tunnel or reverse proxy.

## Workspace packages

### SePay/BIDV adapter (local tests only)

The local-test webhook adapter is documented in [SePay integration progress](docs/sepay-integration.md). It verifies HMAC over the raw body and records idempotent processing in SQLite. It is disabled by default and rejects Live mode. No SePay endpoint has been published and no real bank payment has been verified. Keep all existing mock-only warnings until the separate Live integration is completed.

- `apps/web`: Next.js + TypeScript public dashboard with viem wallet/RPC integration and local receipt hash checking.
- `packages/contracts`: Hardhat contracts, local deployment script and positive/negative tests.
- `packages/circuits`: Circom smoke and membership circuits, Poseidon tree, synthetic fixtures, demo setup and adversarial proof tests.
- `packages/shared`: shared 3-of-5 constants, public-signal order and strict allocation field/address encoding.

Dependency versions are exact in package manifests and `pnpm-lock.yaml` is the lockfile. Generated build outputs are ignored.
