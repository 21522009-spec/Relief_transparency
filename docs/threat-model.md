# Threat Model — Relief Transparency with Multi-sig and Optional Privacy

## 1. Purpose and scope

This threat model covers the educational MVP described in `architecture.md` and `requirements.md`.

In scope:

- `ReliefTreasury` and verifier contracts.
- Multi-signature approval workflow.
- Circom circuit and Groth16 setup/artifacts.
- Dashboard, wallet interactions and RPC usage.
- Off-chain beneficiary data, receipts and Merkle-tree generation.
- Deployment/configuration process.

Out of scope:

- Security of banks or fiat settlement.
- Physical coercion of participants.
- Government identity-database integrity.
- Mainnet-grade operational security.
- Determining whether a real-world invoice or disaster claim is truthful.

This project MUST use synthetic records and test tokens only.

## 2. Security objectives

### Funds safety

- No single person can transfer treasury assets.
- A payout requires an immutable proposal and at least three active approvals.
- A payout cannot execute twice.
- A private allocation cannot be reused through the same nullifier.

### Integrity

- Proposal fields cannot change after approval begins.
- Receipt bytes can be checked against their on-chain commitment.
- Dashboard data can be independently reconstructed from blockchain state and events.
- Circuit public inputs match the executed proposal.

### Privacy

- PII, secrets, salts, Merkle paths and encryption keys remain off-chain.
- Public observers learn eligibility validity but not beneficiary identity or private maximum amount.

### Availability

- The treasury remains usable while at least three of five approvers are available.
- Guardian can pause execution during a credible incident.
- Loss of up to two approver keys does not immediately destroy liveness.

## 3. Assets

| Asset | Sensitivity | Required protection |
|---|---:|---|
| Treasury test-token balance | High | Integrity, authorization, availability |
| Approver private keys | Critical | Confidentiality and non-exportability |
| Beneficiary identity records | Critical | Confidentiality and integrity |
| Identity secrets and salts | Critical | Confidentiality |
| Receipt originals | High | Confidentiality and integrity |
| Receipt commitments | Public | Integrity and availability |
| Merkle leaves and paths | High | Confidentiality |
| Merkle roots | Public | Integrity |
| Proving key | Medium/High | Integrity and availability |
| Verification key/verifier bytecode | Public | Integrity |
| Deployment addresses/config | High | Integrity |
| Dashboard event history | Public | Integrity and availability |

## 4. Actors and trust assumptions

### Trusted with limited authority

- Proposer: trusted to prepare proposals, not trusted to transfer funds alone.
- Individual approver: trusted for one vote, not trusted alone.
- Guardian: trusted to pause, not trusted to move funds.
- Operator: trusted to prepare accurate private records; cryptography does not prove their real-world truth.
- Auditor: trusted with decrypted evidence when granted access.

### Untrusted

- Public internet users.
- RPC endpoints.
- Public storage gateways.
- Browser extensions other than the user's chosen wallet.
- Any single proposer, approver or guardian acting alone.
- Frontend content until compared with wallet and contract state.

### Explicit trust assumptions

- At least three of five approvers do not collude maliciously.
- Fewer than three approver keys are compromised simultaneously.
- The circuit and verifier are generated from reviewed source.
- At least one honest participant contributes to the Groth16 setup, if a multi-party ceremony is used.
- Off-chain onboarding correctly maps real beneficiaries to private allocation records.
- Users verify wallet transaction details before signing.

## 5. Trust boundaries

```text
[User wallet/private key]
         |
         | signed transaction
         v
================ Browser boundary ================
[Dashboard] ---- RPC ---- [RPC provider]
         |                    |
         v                    v
================ Chain boundary ==================
[ReliefTreasury] ---- call ---- [Verifier]
         |
         v
      [ERC-20]

================ Private-data boundary ===========
[Encrypted beneficiary DB] -- [Merkle/proof tools]
         |
         +-- encrypted/redacted receipt storage
```

Data crossing a trust boundary MUST be validated. The dashboard is not an authority; contract state is authoritative for on-chain behavior.

## 6. Attacker profiles

1. Opportunistic external attacker with public blockchain and website access.
2. Phisher or malware operator targeting an approver wallet.
3. Malicious proposer attempting to create misleading payouts.
4. One or two colluding insiders below quorum.
5. Three or more colluding insiders at or above quorum.
6. Malicious or compromised operator with access to private beneficiary records.
7. Supply-chain attacker modifying dependencies, circuit artifacts or deployment addresses.
8. Curious public observer performing identity correlation and metadata analysis.

## 7. Mandatory scenario A — Insider collusion

### Scenario

Multiple authorized participants cooperate to direct treasury funds to an unauthorized payout address, approve false evidence or censor legitimate relief.

### Below-quorum collusion: one or two approvers

Expected security property:

- One or two approvers cannot execute a proposal.
- They may create noise, approve malicious proposals or refuse to participate, but 3-of-5 prevents transfer without another signer.

Controls:

- On-chain unique approval tracking.
- Threshold fixed to three.
- Proposal fields immutable.
- Public proposal and approval events.
- ZKP must bind payout details to a pre-approved private allocation.

Residual risks:

- Two malicious approvers may delay decisions or socially engineer a third signer.
- A malicious operator can insert a false beneficiary into the private approved set before root publication.
- Public transparency detects evidence of action but does not automatically prevent poor judgment.

### At-or-above-quorum collusion: three or more approvers

Impact:

- Three malicious approvers satisfy the multi-signature rule.
- If they also control or coordinate with the operator, they may approve a fraudulent private allocation and produce a valid proof.
- They can approve malicious governance or operational actions available to approvers.

MVP mitigations:

- Choose approvers from independent stakeholder groups.
- Publish proposal details and receipt commitment before execution.
- Preserve immutable event history for accountability.
- Guardian pause can stop execution if invoked before payout.
- Use a separate payout address per allocation and clear dashboard warnings.

Recommended post-MVP controls:

- Timelock/challenge window between quorum and execution.
- Daily and per-proposal spending caps.
- Independent root attestation by an auditor.
- Safe Guard or audited policy module.
- Higher threshold for large payouts.
- Organizational approval outside the blockchain.

Accepted residual risk:

> A 3-of-5 multi-sig cannot cryptographically prevent three authorized signers from colluding. The MVP demonstrates this limitation rather than claiming to solve it.

### Censorship and liveness

- With three available honest approvers, two refusing insiders cannot block execution indefinitely.
- Three unavailable or refusing approvers prevent quorum and freeze payouts.
- The fixed membership MVP has no on-chain recovery and requires migration to a new deployment.

## 8. Mandatory scenario B — Key compromise

### One compromised approver key

Impact:

- Attacker can submit one approval or revoke that owner's approval.
- Attacker cannot execute alone.
- Attacker may use the legitimate address to increase social credibility.

Controls:

- 3-of-5 threshold.
- Hardware wallet recommended.
- Separate devices/accounts for approvers.
- Wallet transaction inspection.
- Monitoring for unexpected approvals.
- Guardian pause after detection.

Response:

1. Notify all approvers.
2. Pause the treasury.
3. Identify pending proposals approved by the compromised address.
4. Because membership is fixed in MVP, deploy a replacement treasury and migrate only through a separately reviewed process.
5. Mark the old deployment as deprecated in the UI.

### Two compromised approver keys

Impact:

- Attacker remains below quorum but is one signature away from execution.
- Phishing or collusion against a third signer becomes the primary risk.

Controls:

- Immediate pause.
- Independent manual verification of every proposal.
- Do not ask the remaining signers to approve any proposal until incident review finishes.

### Three compromised approver keys

Impact:

- Attacker reaches quorum and may execute eligible malicious proposals.
- Multi-sig no longer protects funds.

Controls and limitations:

- Guardian pause helps only if detection occurs before execution and the attacker does not control unpause authority.
- A future timelock creates a response window.
- A future spending cap limits immediate loss.
- Key separation and hardware wallets reduce correlated compromise.

Accepted residual risk:

> Compromise of three approver keys is equivalent to compromise of the authorization policy. There is no guaranteed on-chain recovery in the fixed-membership MVP.

### Proposer or guardian key compromise

- Proposer compromise allows malicious proposal creation but not execution without quorum and valid proof.
- Guardian compromise can cause denial of service by pausing.
- Guardian MUST NOT have transfer authority.
- Unpause authority and incident procedure MUST be documented.

## 9. Threat register

Likelihood and impact are qualitative for the course MVP.

| ID | Threat | Likelihood | Impact | Required controls | Residual risk |
|---|---|---:|---:|---|---|
| T-01 | Three insiders collude | Medium | Critical | Independent approvers, public events, ZKP, pause | Quorum collusion remains possible |
| T-02 | One approver key compromised | Medium | Medium | 3-of-5, monitoring, hardware wallet, pause | Attacker gains one valid vote |
| T-03 | Three approver keys compromised | Low | Critical | Key separation, hardware wallets, future timelock/caps | Total authorization compromise |
| T-04 | Malicious proposer changes payout after approval | Medium | Critical | Immutable proposal fields | Correction requires new proposal |
| T-05 | Duplicate approval counted twice | Medium | High | Per-proposal mapping and tests | Contract bug risk |
| T-06 | Proposal executed twice | Medium | Critical | Mark executed before transfer, reentrancy guard | Contract bug risk |
| T-07 | Reentrant or non-standard token | Medium | High | Token allowlist, SafeERC20, nonReentrant | Allowed token may still be flawed |
| T-08 | Frontend substitutes contract/address | Medium | Critical | Chain/address display, verified deployment config | User may ignore wallet details |
| T-09 | Malicious RPC lies about reads | Medium | Medium | Cross-check transaction receipts/state, configurable RPC | UI may temporarily mislead |
| T-10 | Direct hash of CCCD is brute-forced | High | High | Random secret and salt, Poseidon commitment | Metadata may still identify user |
| T-11 | Receipt is replaced | Medium | High | Hash exact redacted/ciphertext bytes | Original content may still be false |
| T-12 | Raw PII uploaded to IPFS | Medium | Critical | Redaction/encryption gate and operator checklist | Public IPFS data may be irreversible |
| T-13 | Merkle path or secret logged | Medium | High | Log redaction, local proof generation | Compromised endpoint may expose it |
| T-14 | Nullifier replay | Medium | High | On-chain used-nullifier mapping | Different allocations remain valid by design |
| T-15 | Proof replayed for another proposal | Medium | High | Constrain proposal ID and compare signals | Circuit/contract mismatch risk |
| T-16 | Amount exceeds private allocation | Medium | High | Circuit range constraint and negative test | Integer/bit-width mistakes |
| T-17 | Old root invalidates proposal | Medium | Medium | Root snapshot in proposal | Old authorized record remains executable until expiry |
| T-18 | Circuit under-constrained | Medium | Critical | Review, negative tests for every public binding | Prototype not audited |
| T-19 | Toxic-waste/setup compromise | Low | Critical | Multi-party ceremony or documented trusted artifact | Groth16 setup assumption remains |
| T-20 | Verifier/artifact swapped | Medium | Critical | Reproducible build, checksums, deployment verification | Supply-chain compromise |
| T-21 | Dependency compromise | Medium | High | Lockfile, minimal dependencies, audit tooling | Zero-day remains possible |
| T-22 | Fixed approvers lose three keys | Low | Critical | Backups, operational procedure | New deployment/migration required |
| T-23 | Guardian maliciously pauses | Medium | Medium | Guardian cannot transfer; monitored pause events | Temporary denial of service |
| T-24 | Donation accounting differs from token balance | Medium | High | Atomic `donate`, campaign accounting, tests | Direct transfers remain unattributed |
| T-25 | Timestamp manipulation near expiry | Low | Low | Reasonable expiry windows, boundary tests | Small miner/validator variance |
| T-26 | Payout address reveals beneficiary | High | Medium/High | One-time address, avoid address reuse | Transaction graph analysis remains possible |

## 10. ZKP-specific analysis

### Under-constrained circuit

Risk: a proof verifies even though campaign, proposal, payout, amount or nullifier is not truly bound to the witness.

Required controls:

- Every public signal must participate in a constraint.
- Each public signal must have a negative test where only that signal is modified.
- Contract compares signals to immutable proposal fields.
- Circuit source, `.r1cs` hash and verification-key hash are recorded for the demo release.

### Field and encoding mismatch

Risk: frontend, circuit and Solidity interpret addresses, roots or amounts differently.

Required controls:

- Use a shared public-signal order.
- Encode EVM address as its unsigned 160-bit integer.
- Check every Circom input and public signal against BN254 scalar field `r = 21888242871839275222246405745257275088548364400416034343698204186575808495617`. The curve base field `q` is not the signal bound.
- Define endianness and serialization in shared TypeScript utilities.
- Add cross-language test vectors.

### Range-check failure

Risk: field arithmetic allows wraparound, invalidating `amount <= maxAmount` intent.

Required controls:

- Use a reviewed comparator template.
- Bound proposal `amount` and private `maxAmount` to 64 bits; donation totals need no 64-bit cap.
- Test zero, exact maximum, maximum plus one and largest supported value.

### Trusted setup

Risk: retained toxic waste can allow forged proofs.

Required controls:

- Document setup commands and contributors.
- Prefer a multi-party contribution for the final demo.
- Publish hashes of `.r1cs`, final `.zkey` and verification key.
- Treat any circuit change as requiring new circuit artifacts and phase 2 setup.

## 11. Privacy analysis

### Data-minimization rules

- The chain stores only amounts, addresses, timestamps, commitments, roots, nullifiers and approvals.
- Metadata URI must not contain a beneficiary name or private storage path.
- Synthetic test identities are mandatory.
- Private proof inputs should be processed locally or in a trusted environment.

### Correlation risks

Even with a valid ZKP, observers can see:

- Donation and payout amounts.
- Timing.
- Payout address.
- Approver addresses.
- Repeated address use.

Mitigations:

- One-time payout addresses.
- Avoid publishing schedules that directly identify a household.
- Batch or delay metadata publication where appropriate.
- Clearly state that the MVP provides selective disclosure, not full transaction anonymity.

### Receipt risks

- Hashing a predictable identity document without salt does not hide it.
- Uploading unredacted content to IPFS may make deletion practically impossible.
- Encrypt first and hash ciphertext for private mode.
- Redact first and hash the final redacted bytes for public mode.

## 12. Smart-contract invariants

The following properties MUST hold:

1. `approvalCount` equals the number of unique approvers currently marked approved.
2. A proposal's business fields never change after creation.
3. `Executed` and `Cancelled` are terminal states.
4. An executed proposal cannot execute again.
5. A used nullifier cannot be accepted again.
6. `campaign.totalDisbursed <= campaign.totalReceived` for attributed accounting.
7. No role can directly transfer treasury funds outside successful proposal execution.
8. Guardian pause cannot change proposal data or token balances.
9. Root updates cannot mutate existing proposal snapshots.
10. Failed execution leaves proposal, nullifier and accounting unchanged.

These invariants SHOULD be encoded in unit tests and, where practical, property/fuzz tests.

## 13. Operational controls

### Before deployment

- Verify five approver addresses out of band.
- Verify threshold equals three.
- Verify chain ID.
- Reproduce verifier artifacts from circuit source.
- Check deployed bytecode/address output.
- Confirm only test tokens are used.

### Before approving

- Check campaign and proposal ID.
- Check payout address and amount in the wallet.
- Check receipt commitment against the reviewed file.
- Check proposal expiry.
- Confirm the proposal is not a duplicate.

### Incident response

1. Pause if compromise is credible.
2. Record the triggering transaction and affected addresses.
3. Do not request further approvals during investigation.
4. Inspect pending proposals, approvals and nullifiers.
5. Rotate off-chain credentials and encryption keys if affected.
6. For approver-key compromise, deploy a replacement MVP contract because members are fixed.
7. Publish the replacement address and deprecate the old UI configuration.
8. Document outcome and residual exposure.

## 14. Security test plan

### Required adversarial contract tests

- Non-approver attempts approval.
- Approver submits the same approval twice.
- Two approvers attempt execution.
- Reentrant token attempts nested execution.
- Executor modifies each public signal individually.
- Executor reuses a valid proof/nullifier.
- Executor uses a proof for a different proposal.
- Root changes after proposal creation.
- Proposal expires immediately before execution.
- Guardian pauses immediately before execution.
- Direct token transfer creates an unattributed balance.

### Required adversarial circuit tests

- Invalid path with otherwise correct private data.
- Correct path against a different root.
- Amount equal to maximum.
- Amount one unit above maximum.
- Wrong payout address.
- Wrong campaign ID.
- Wrong allocation ID.
- Wrong proposal ID.
- Nullifier not derived from the witness secret.

### Manual demo attacks

- Show that 2/5 approvals fail.
- Show that the third approval enables execution.
- Show that changing receipt file bytes changes the hash.
- Show that public chain data does not reveal synthetic CCCD.
- Show that a replayed nullifier fails.

## 15. Accepted risks and non-claims

The project explicitly accepts and documents:

- Three of five malicious/compromised approvers can satisfy quorum.
- Fixed approver membership requires redeployment for key rotation.
- The operator can lie when constructing the approved private list.
- ZKP proves statements about committed data, not real-world truth.
- Public blockchain analysis can correlate amount, timing and addresses.
- Receipt commitments prove integrity, not authenticity.
- The prototype and circuit are not professionally audited.
- Groth16 relies on correct trusted setup.

The user interface and report MUST NOT describe the prototype as anonymous, trustless, production-ready or safe for real charitable funds.

## 16. Review checkpoints

- [ ] Architecture and contract APIs reviewed before coding.
- [ ] All threat-model-required controls mapped to code/tests.
- [ ] Circuit public inputs and ordering frozen.
- [ ] Negative circuit tests pass.
- [ ] Contract invariants pass unit/fuzz tests.
- [ ] Deployment addresses and verifier artifacts recorded.
- [ ] No secrets or PII found by repository scan.
- [ ] 3-of-5 demo and failure cases recorded.
- [ ] Accepted risks included in final report and UI disclosure.
