# Phase 2 acceptance — treasury contracts

Scope: the ERC-20 test token, campaign/donation accounting, fixed 3-of-5 approval policy, proposals, execution, cancellation, pause, events, and the verifier interface. This review applies the priority in `requirements.md` and `threat-model.md`. The real Circom circuit, Groth16 verifier, off-chain private records, and dashboard remain outside Phase 2.

## Validation

| Command | Result |
|---|---|
| `pnpm --filter @relief/contracts compile` | Pass; Solidity 0.8.28 |
| `pnpm --filter @relief/contracts test:unit` | Pass; 21 tests including the Phase 1 placeholder |
| `pnpm --filter @relief/contracts test:integration` | Pass; 1 local contract flow with `MockVerifier` |
| `pnpm test` | Pass; unit, integration, shared and Circom smoke suites |
| `pnpm --filter @relief/contracts typecheck` | Pass |

The integration flow deploys `MockVND`, `MockVerifier` and `ReliefTreasury`, donates 500,000,000 rVND, rejects execution at two approvals, executes a 100,000,000 rVND payout at three approvals, checks the 400,000,000 rVND remainder, reconstructs public events, and rejects nullifier reuse. `MockVerifier` is a configurable test double, so this result does not validate a ZK proof.

## Functional requirements in the Phase 2 contract boundary

`Done` means the contract behavior is implemented and exercised by a unit or integration test. `Partial` identifies a requirement with an off-chain or later-phase part.

| ID | Status | Code and evidence |
|---|---|---|
| FR-CAM-001 | Done | `createCampaign`, proposer role test |
| FR-CAM-002 | Partial | ID, URI, timestamp, active flag and root stored; non-PII URI content requires operator review |
| FR-CAM-003 | Done | `setCampaignStatus`, inactive campaign test |
| FR-CAM-004 | Done | `updateBeneficiaryRoot`, root tests |
| FR-CAM-005 | Done | `BeneficiaryRootUpdated` old/new root event test |
| FR-DON-001 | Done | `donate` supports the immutable test-token address, donation test |
| FR-DON-002 | Done | transfer and attribution share one transaction; short-credit token rollback test |
| FR-DON-003 | Done | `DonationReceived` event, unit/integration tests |
| FR-DON-004 | Done | campaign `totalReceived`, `totalDisbursed`, remaining balance tests |
| FR-DON-005 | Done | zero donation reverts |
| FR-DON-006 | Done | unsupported/zero token reverts |
| FR-MSIG-001 | Done | constructor accepts exactly five addresses; duplicate/zero tests |
| FR-MSIG-002 | Done | constructor requires threshold 3; invalid-threshold test |
| FR-MSIG-003 | Done | non-approver approve/revoke tests |
| FR-MSIG-004 | Done | approver mapping/list written only in constructor; no rotation method |
| FR-MSIG-005 | Done | `isApprover`, `getApprovers`, `APPROVAL_THRESHOLD` views |
| FR-PROP-001 | Done | proposer-only `createProposal` for active campaign; authorization tests |
| FR-PROP-002 | Done | `Proposal` stores all specified fields; snapshot test |
| FR-PROP-003 | Done | root captured at creation; old/new root test |
| FR-PROP-004 | Done | zero payout reverts |
| FR-PROP-005 | Done | zero and `>= 2^64` proposal amounts revert; `2^64 - 1` executes with sufficient accounting |
| FR-PROP-006 | Done | expiry after creation and within 30 days; invalid and boundary tests |
| FR-PROP-007 | Done | no business-field mutation method; before/after approval comparison |
| FR-PROP-008 | Done | cancellation is terminal; new proposal uses new ID |
| FR-PROP-009 | Done | `ProposalCreated` emits public business fields; integration checks receipt commitment |
| FR-PROP-010 | Partial | contract stores Pending/Executed/Cancelled; deriving Expired in UI remains later work |
| FR-APP-001 | Done | pending/unexpired checks; expiry tests |
| FR-APP-002 | Done | per-proposal approval mapping; unique-vote tests |
| FR-APP-003 | Done | duplicate approval reverts |
| FR-APP-004 | Done | own approval revocation before terminal/expiry; tests |
| FR-APP-005 | Done | missing approval reverts |
| FR-APP-006 | Done | approval/revocation events include resulting count; tests |
| FR-APP-007 | Done | five votes, revocations and reapproval count invariant test |
| FR-EXEC-001 | Done | 0/1/2 approvals fail; 3 succeed |
| FR-EXEC-002 | Done | executed, cancelled and expired rejection tests |
| FR-EXEC-003 | Done | insufficient attributed balance test, including multiple proposals |
| FR-EXEC-004 | Done | insufficient actual token balance test |
| FR-EXEC-005 | Done | second execution reverts |
| FR-EXEC-006 | Done | status/accounting written before `SafeERC20` transfer; reentry and transfer-failure rollback tests |
| FR-EXEC-007 | Done | `ProposalExecuted` fields checked in unit/integration tests |
| FR-EXEC-008 | Done at contract boundary | outsider submits successful execution after quorum; actual proof generation remains later work |
| FR-EXEC-009 | Done | donation and execution blocked by pause; state/balance snapshot test |
| FR-EXEC-010 | Done | guardian has no withdrawal path; guardian execution below quorum reverts |
| FR-CTRL-001 | Done | proposer-only cancellation of pending proposal |
| FR-CTRL-002 | Done | executed proposal cannot be cancelled |
| FR-CTRL-003 | Done | guardian-only pause |
| FR-CTRL-004 | Done | admin-only unpause, documented in README; no transfer authority |
| FR-CTRL-005 | Done | OpenZeppelin `Paused`/`Unpaused` event tests |
| FR-REC-001 | Done | nonzero receipt commitment required |

Receipt byte preparation and verification (FR-REC-002 through 005), the UI (FR-UI-001 through 010), and full private-allocation proofs (FR-ZKP-001 through 012) are not accepted in this Phase 2 review. The contract already stores the root snapshot (FR-ZKP-003/011), checks public proposal signals before calling the verifier (FR-ZKP-007 contract part), rejects a verifier `false` result (FR-ZKP-008 interface part), rejects reused nullifiers (FR-ZKP-009), and fixes privacy mode at deployment (FR-ZKP-012). Real proof soundness, nullifier derivation and circuit bindings remain unverified.

## Security requirements and threat-model invariants

| Control | Status and evidence |
|---|---|
| SEC-001/002/003 | Solidity 0.8.28, `SafeERC20`, `nonReentrant`, effects before transfer; reentry and rollback tests |
| SEC-004/005/006 | Explicit roles, no arbitrary withdrawal method, deployment validation tests |
| SEC-007 | Positive and negative state-transition tests plus one integrated local flow |
| SEC-008/009 | Shared signal-order list and Solidity ordering exist; circuit binding/negative tests remain later work |
| SEC-010/011 | No private-key or PII fixture values in current changes; `.env.example` is placeholders only |
| SEC-012 | Local deploy script prints chain ID and contract addresses |
| SEC-013/014/015 | README documents 3-of-5 collusion, fixed-member recovery and test-only use |
| Invariant 1 | Approval count equals active unique approvals; five-vote/revocation test |
| Invariant 2 | Proposal business fields never change; snapshot comparison test |
| Invariant 3 | Executed/Cancelled terminal; rejection tests |
| Invariant 4 | Double execution rejected |
| Invariant 5 | Reused nullifier rejected in unit and integration tests |
| Invariant 6 | Multiple-proposal accounting never exceeds donations |
| Invariant 7 | No direct treasury withdrawal; guardian bypass rejection test |
| Invariant 8 | Pause preserves proposal, campaign, nullifier and token balance; snapshot test |
| Invariant 9 | Root update preserves existing proposal snapshot |
| Invariant 10 | Failed proof, insufficient funds and outgoing transfer failure leave state unchanged |

Threat-model contract scenarios T-04, T-05, T-06, T-07, T-14, T-17, T-23, T-24 and T-25 have explicit tests. Insider collusion and signer compromise at or above quorum remain accepted risks. ZKP, off-chain data and frontend scenarios await their respective phases.

## Remaining technical debt

1. Replace `MockVerifier` with a reviewed generated verifier and adapter. The constructor currently accepts any contract address as verifier; deployment must verify bytecode/artifact hashes before enabling privacy-required mode.
2. Build and test the actual Poseidon Merkle circuit, amount bound, proposal binding, nullifier derivation, public-signal encoding, setup artifacts and proof/gas metrics. The current integration is not a ZKP acceptance test.
3. Validate non-PII metadata and exact receipt bytes in the off-chain operator flow. A contract cannot infer whether URI content or a receipt is sensitive or authentic.
4. Implement UI receipt-mode labels, event/state reconciliation and wrong-network controls in the later frontend phase.
5. Add property/fuzz testing and an external security review before any deployment beyond a classroom local chain. Fixed approvers require replacement deployment for key recovery.
