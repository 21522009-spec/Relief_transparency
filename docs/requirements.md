# Requirements — Relief Transparency with Multi-sig and Optional Privacy

## 1. Document purpose

This document is the implementation contract for the MVP. Requirements use the keywords **MUST**, **SHOULD** and **MAY** in their conventional meanings:

- **MUST**: required for acceptance.
- **SHOULD**: expected unless a documented technical reason prevents it.
- **MAY**: optional enhancement.

The implementation uses test tokens only and is not authorized for real funds.

## 2. Product objective

Build an EVM-based application where the public can audit donations and relief disbursements, while sensitive donor/beneficiary identity data remains off-chain. Each payout must be represented by an immutable proposal, approved by at least three of five approvers, and—when privacy mode is enabled—validated by a ZK proof of membership in an approved private allocation set.

## 3. Actors

| Actor | Responsibilities |
|---|---|
| Donor | Donate test tokens and view public records |
| Proposer | Create campaigns and disbursement proposals |
| Approver | Approve or revoke approval for pending proposals |
| Guardian | Pause the treasury during an incident; cannot move funds |
| Beneficiary | Control or receive funds at a payout address |
| Operator | Prepare private records, Merkle trees and proof inputs off-chain |
| Auditor | Compare committed records with authorized off-chain evidence |
| Public viewer | Inspect campaigns, proposals, approvals, hashes and transactions |

## 4. Functional requirements

### 4.1 Campaigns and donations

- **FR-CAM-001** The system MUST allow an authorized proposer to create a campaign.
- **FR-CAM-002** A campaign MUST have a unique numeric ID, non-PII metadata URI, creation timestamp, active flag and beneficiary Merkle root.
- **FR-CAM-003** The system MUST allow an authorized role to activate or deactivate a campaign.
- **FR-CAM-004** The system MUST allow an authorized role to update the active beneficiary root.
- **FR-CAM-005** Every root update MUST emit the campaign ID, old root and new root.
- **FR-DON-001** A donor MUST be able to donate a supported ERC-20 token to an active campaign.
- **FR-DON-002** Donation and campaign attribution MUST occur atomically.
- **FR-DON-003** A successful donation MUST emit donor, campaign, token and amount.
- **FR-DON-004** The campaign MUST track total attributed donations and total executed disbursements.
- **FR-DON-005** Zero-value donations MUST be rejected.
- **FR-DON-006** Unsupported tokens MUST be rejected.

### 4.2 Approver configuration

- **FR-MSIG-001** The MVP deployment MUST configure exactly five unique, non-zero approver addresses.
- **FR-MSIG-002** The approval threshold MUST equal three.
- **FR-MSIG-003** An address not in the approver set MUST NOT approve or revoke approval.
- **FR-MSIG-004** Approver membership MUST be immutable after MVP deployment.
- **FR-MSIG-005** The contract MUST expose view functions for approver status, approver list and threshold.

### 4.3 Proposals

- **FR-PROP-001** An authorized proposer MUST be able to create a proposal for an active campaign.
- **FR-PROP-002** A proposal MUST contain campaign ID, token, payout address, amount, receipt commitment, beneficiary-root snapshot, allocation ID, creation time and expiry time.
- **FR-PROP-003** The proposal MUST snapshot the campaign root active at creation.
- **FR-PROP-004** Payout address MUST be non-zero.
- **FR-PROP-005** Proposal amount MUST be greater than zero and less than `2^64` for the circuit comparator. Donation totals are not subject to this 64-bit bound.
- **FR-PROP-006** Expiry MUST be later than creation time and within a documented maximum duration.
- **FR-PROP-007** Proposal fields MUST be immutable after creation.
- **FR-PROP-008** Correcting a proposal MUST require cancellation and creation of a new proposal.
- **FR-PROP-009** Creation MUST emit all non-sensitive values required by the public dashboard.
- **FR-PROP-010** The proposal status MUST support `Pending`, `Executed` and `Cancelled`; the UI MUST derive `Expired` from a pending proposal past its expiry.

### 4.4 Approvals

- **FR-APP-001** An approver MUST be able to approve a pending, unexpired proposal.
- **FR-APP-002** Each approver MUST count at most once per proposal.
- **FR-APP-003** Duplicate approval MUST revert.
- **FR-APP-004** An approver MUST be able to revoke their own approval before execution, cancellation or expiry.
- **FR-APP-005** Revoking a missing approval MUST revert.
- **FR-APP-006** Approval and revocation MUST emit the proposal ID, approver and resulting approval count.
- **FR-APP-007** Approval count MUST equal the number of currently active unique approvals.

### 4.5 Execution

- **FR-EXEC-001** A proposal MUST NOT execute with fewer than three approvals.
- **FR-EXEC-002** A cancelled, executed or expired proposal MUST NOT execute.
- **FR-EXEC-003** Execution MUST fail when the campaign's attributed available balance is insufficient.
- **FR-EXEC-004** Execution MUST fail when the treasury's actual token balance is insufficient.
- **FR-EXEC-005** Each proposal MUST execute at most once.
- **FR-EXEC-006** Successful execution MUST mark state and accounting before external token transfer.
- **FR-EXEC-007** Successful execution MUST emit proposal ID, nullifier, payout address, token and amount.
- **FR-EXEC-008** Any account MAY submit an executable transaction when all required approvals and proof data are present.
- **FR-EXEC-009** Pausing MUST block proposal execution and donations.
- **FR-EXEC-010** Guardian role MUST NOT provide any direct or indirect transfer bypass.

### 4.6 Cancellation and pause

- **FR-CTRL-001** An authorized proposer MUST be able to cancel a pending proposal.
- **FR-CTRL-002** An executed proposal MUST NOT be cancelled.
- **FR-CTRL-003** Guardian MUST be able to pause the system.
- **FR-CTRL-004** Unpause authority MUST be documented and MUST NOT grant transfer authority.
- **FR-CTRL-005** Pause and unpause MUST emit standard events.

### 4.7 Receipt commitments

- **FR-REC-001** Each proposal MUST include a non-zero receipt commitment.
- **FR-REC-002** The commitment MUST represent the exact bytes of either a public redacted file or a private encrypted file.
- **FR-REC-003** The UI MUST identify the receipt mode as `public-redacted` or `private-encrypted` in off-chain metadata.
- **FR-REC-004** The UI SHOULD allow a user with a file to recompute and compare its hash locally.
- **FR-REC-005** The UI MUST state that a matching hash proves integrity, not real-world authenticity.

### 4.8 Merkle commitments and ZKP

- **FR-ZKP-001** Beneficiary identity MUST be represented by a salted commitment, not a direct hash of CCCD or another predictable identifier.
- **FR-ZKP-002** The approved allocation set MUST be represented by a Poseidon-based Merkle root.
- **FR-ZKP-003** The proposal MUST store the root snapshot used for proof verification.
- **FR-ZKP-004** A proof MUST establish Merkle membership without revealing identity secret, salt, maximum amount or Merkle path.
- **FR-ZKP-005** A proof MUST establish that public payout amount is less than or equal to private maximum amount.
- **FR-ZKP-006** A proof MUST bind campaign ID, proposal ID, payout address, amount, allocation ID and nullifier.
- **FR-ZKP-007** The treasury MUST compare every public signal with on-chain proposal data before accepting a proof. Every Circom public signal MUST be less than the BN254 scalar field `r = 21888242871839275222246405745257275088548364400416034343698204186575808495617`; the curve base field `q` MUST NOT be used as the signal bound.
- **FR-ZKP-008** The treasury MUST reject an invalid proof.
- **FR-ZKP-009** The treasury MUST store used nullifiers and reject reuse.
- **FR-ZKP-010** Nullifier derivation MUST bind identity secret, campaign ID and allocation ID.
- **FR-ZKP-011** A root update MUST NOT change the root snapshot of an existing proposal.
- **FR-ZKP-012** Privacy-required mode MUST be immutable for a deployed treasury.

### 4.9 Public dashboard

- **FR-UI-001** The dashboard MUST show campaign metadata, total attributed donations, total disbursed and remaining accounted balance.
- **FR-UI-002** The dashboard MUST show proposal ID, campaign, token, payout address, amount, status, expiry and receipt commitment.
- **FR-UI-003** The dashboard MUST show each public approver address that approved a proposal.
- **FR-UI-004** The dashboard MUST show current count and threshold, for example `2/3` or `3/3`.
- **FR-UI-005** The dashboard MUST show the execution transaction hash for executed proposals.
- **FR-UI-006** The dashboard MUST show ZKP status as required, verified, failed or not applicable.
- **FR-UI-007** The dashboard MUST NOT request or display unredacted PII.
- **FR-UI-008** Write actions MUST be disabled when the connected wallet is on the wrong chain.
- **FR-UI-009** The dashboard MUST derive history from contract events and verify current state with contract reads.
- **FR-UI-010** Known contract errors MUST be presented as understandable messages.

## 5. Privacy requirements

- **PRIV-001** Names, CCCD/passport numbers, phone numbers and home addresses MUST NOT be put on-chain.
- **PRIV-002** Raw receipts containing PII MUST NOT be uploaded to public content-addressed storage.
- **PRIV-003** Secrets, salts, Merkle paths and encryption keys MUST NOT appear in contract calldata, events or public application logs.
- **PRIV-004** Payout addresses SHOULD be created per allocation to reduce linkability.
- **PRIV-005** Off-chain PII MUST be encrypted at rest.
- **PRIV-006** Decryption keys MUST be managed outside the public web application.
- **PRIV-007** Logs MUST redact proof inputs and private storage identifiers.
- **PRIV-008** Test fixtures MUST use synthetic identities only.

## 6. Security requirements

- **SEC-001** Contract code MUST use Solidity 0.8.x checked arithmetic.
- **SEC-002** ERC-20 transfers MUST use OpenZeppelin `SafeERC20`.
- **SEC-003** Execution MUST use reentrancy protection and checks-effects-interactions.
- **SEC-004** Administrative, proposer and guardian permissions MUST use explicit access control.
- **SEC-005** No privileged role MUST have an arbitrary treasury withdrawal function.
- **SEC-006** Zero addresses, duplicate approvers and invalid thresholds MUST be rejected at deployment.
- **SEC-007** Contract state transitions MUST be covered by positive and negative automated tests.
- **SEC-008** Proof public-signal order MUST be shared between circuit, contract and application code.
- **SEC-009** Circuit constraints MUST have negative tests for each bound public input.
- **SEC-010** Secrets and private keys MUST not be committed to version control.
- **SEC-011** `.env.example` MUST contain placeholders only.
- **SEC-012** The deployment script MUST print chain ID and contract addresses for operator verification.
- **SEC-013** The project MUST document that 3-of-5 cannot resist three colluding or compromised approvers.
- **SEC-014** The project MUST document the fixed-approver recovery limitation.
- **SEC-015** The system MUST be run only with test funds.

## 7. Non-functional requirements

- **NFR-001 Reproducibility** A new developer MUST be able to install, compile, test and run the demo by following README commands.
- **NFR-002 Determinism** Dependency versions MUST be locked.
- **NFR-003 Testability** Contract and circuit test suites MUST run without requiring a public blockchain.
- **NFR-004 Usability** The main 3-of-5 demo flow SHOULD be executable from the web UI.
- **NFR-005 Accessibility** Important status must not be communicated by color alone.
- **NFR-006 Auditability** Every state-changing business action MUST emit an event.
- **NFR-007 Performance** Normal dashboard reads SHOULD render within three seconds on a local development machine after RPC response.
- **NFR-008 Proof metrics** The project MUST record circuit constraint count, proof generation time and on-chain verification gas for the test environment.
- **NFR-009 Documentation** Architecture, requirements, threat model and setup instructions MUST remain in the repository.
- **NFR-010 Language** Code identifiers SHOULD be English; the UI MAY be Vietnamese, English or bilingual.

## 8. Required validation and error cases

The implementation MUST reject:

- Empty or zero beneficiary root when privacy is required.
- Zero donation or proposal amount.
- Zero payout or token address.
- Unsupported token.
- Inactive or unknown campaign.
- Proposal expiry in the past.
- Duplicate approval.
- Approval from a non-approver.
- Revocation without prior approval.
- Approval, revocation or cancellation after execution.
- Execution at 0, 1 or 2 approvals.
- Execution after expiry or cancellation.
- Execution with mismatched public signals.
- Invalid proof.
- Reused nullifier.
- Insufficient campaign balance.
- Insufficient actual token balance.
- Execution while paused.

## 9. Demo acceptance scenario

The following scenario MUST succeed end-to-end:

1. Deploy `MockVND`, verifier and treasury locally.
2. Configure five unique approvers and quorum three.
3. Create a campaign with a valid Merkle root.
4. Mint test tokens to a donor.
5. Donate `500,000,000 rVND` to the campaign.
6. Create a proposal for `100,000,000 rVND` with a payout address, allocation ID and receipt commitment.
7. Approver A approves.
8. Approver B approves.
9. Execution is attempted and rejected for insufficient quorum.
10. Approver C approves.
11. Generate a valid proof for an allocation whose private maximum is at least `100,000,000 rVND`.
12. Execute the proposal successfully.
13. Confirm payout balance increased by `100,000,000 rVND`.
14. Confirm campaign totals are received `500,000,000`, disbursed `100,000,000`, remaining `400,000,000`.
15. Attempt to reuse the nullifier and confirm rejection.
16. Confirm the dashboard shows proposal, three approvals, receipt commitment, proof verification and execution transaction.
17. Confirm no PII appears in calldata, events or the dashboard.

## 10. Required automated tests

### Contract tests

- [ ] Deployment validation for approvers and threshold.
- [ ] Role authorization.
- [ ] Supported-token enforcement.
- [ ] Donation and accounting.
- [ ] Proposal validation and root snapshot.
- [ ] Proposal immutability.
- [ ] Duplicate approval and revocation cases.
- [ ] Quorum boundary: 2 fails, 3 succeeds.
- [ ] Cancellation and expiration.
- [ ] Pause and unpause behavior.
- [ ] Double-execution prevention.
- [ ] Public-signal mismatch.
- [ ] Invalid-proof rejection.
- [ ] Nullifier reuse rejection.
- [ ] Insufficient accounting and token balance.
- [ ] Reentrancy attempt.

### Circuit tests

- [ ] Valid witness produces a proof that verifies.
- [ ] Wrong Merkle root fails.
- [ ] Wrong path fails.
- [ ] Amount above private maximum fails.
- [ ] Wrong campaign ID fails.
- [ ] Wrong proposal ID fails.
- [ ] Wrong payout address fails.
- [ ] Wrong allocation ID fails.
- [ ] Wrong nullifier fails.

### UI tests

- [ ] Campaign totals render correctly.
- [ ] Proposal status is computed correctly.
- [ ] Approvals display without duplicates.
- [ ] Wrong-network state disables writes.
- [ ] Contract errors are mapped to readable messages.
- [ ] No PII fields exist in public forms or public data models.

## 11. Definition of done

The MVP is done only when:

- All MUST requirements are implemented or explicitly waived in writing by the project owner.
- Contract and circuit tests pass locally.
- The required end-to-end demo passes.
- No real private key, identity record or unredacted receipt exists in Git history.
- README contains installation, test, circuit setup, deployment and demo instructions.
- Architecture and threat-model documentation match the deployed behavior.
- Known limitations are visible in README and UI.
- A short report includes gas usage, proof-generation time and verification cost.

## 12. Optional enhancements

- Replace the custom treasury with Safe Smart Account.
- Add a timelock/challenge window before execution.
- Add configurable spending caps.
- Add approver rotation through a separate delayed governance path.
- Add IPFS upload for redacted receipts.
- Add an indexer or subgraph.
- Add bilingual Vietnamese/English UI.
- Add hardware-wallet testing.
