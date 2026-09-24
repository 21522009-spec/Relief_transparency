# Architecture — Relief Transparency with Multi-sig and Optional Privacy

## 1. Purpose

This document defines the implementation architecture for a course-project MVP that tracks disaster-relief donations and disbursements on an EVM-compatible blockchain.

The system SHALL provide:

- A transparent treasury and public audit trail.
- A 3-of-5 approval policy for disbursements.
- Immutable proposals and receipt commitments.
- Off-chain handling of personally identifiable information (PII).
- An optional zero-knowledge proof that a payout belongs to an approved private allocation.

This is an educational prototype. It MUST use test assets only and MUST NOT be deployed with real funds.

## 2. Architecture principles

1. **On-chain truth for money and approvals**: balances, proposals, approvals, state transitions, receipt commitments and transaction identifiers are public.
2. **PII stays off-chain**: names, CCCD numbers, phone numbers, addresses and unredacted receipts are never submitted to a public blockchain.
3. **Immutable approval target**: after a proposal is created, its payout address, amount, token, campaign, receipt commitment and beneficiary-root snapshot cannot be edited.
4. **Quorum and eligibility are separate controls**: 3-of-5 approval authorizes a payout; the ZK proof establishes private-list eligibility.
5. **Fail closed**: invalid state, insufficient approvals, reused nullifiers, invalid proofs and expired proposals revert.
6. **No hidden admin transfer path**: privileged roles cannot bypass the proposal and quorum process to move treasury funds.
7. **Events are the dashboard index**: the public UI reconstructs history from contract events and confirms current state through view calls.

## 3. Fixed MVP decisions

To prevent implementation ambiguity, the MVP uses the following decisions:

| Area | Decision |
|---|---|
| Chain | Local Hardhat network for automated tests and demo; optional EVM testnet deployment |
| Asset | ERC-20 `MockVND` test token; no real money |
| Treasury | Custom educational multi-sig treasury contract |
| Quorum | Five unique approver addresses; threshold equals three |
| Approver membership | Fixed after deployment in MVP |
| Proposal approval | On-chain transactions from approver wallets |
| Privacy baseline | Salted Poseidon commitments and Merkle root |
| ZKP | Circom + snarkjs + Groth16 over BN254 |
| PII storage | Encrypted off-chain storage controlled by the project operator |
| Receipt proof | Hash of exact redacted file bytes or exact encrypted ciphertext bytes |
| Frontend | Next.js + TypeScript + viem |
| Contract framework | Hardhat + TypeScript + OpenZeppelin Contracts 5.x |
| Package layout | pnpm workspace monorepo |

Safe Smart Account integration is a documented production migration path, not an MVP dependency.

## 4. System context

```text
Donor ───────────────┐
                     │ deposits MockVND
Approver wallets ────┼──────────────┐
                     ▼              │ approve/revoke
              ReliefTreasury        │
                     │              │
                     ├── emits events and exposes state ──► Public Dashboard
                     │
                     ├── calls ReliefVerifier
                     │
                     └── transfers MockVND ───────────────► Payout wallet

Operator/Auditor ── encrypted PII, receipts, salts, Merkle paths
                     │
                     ├── builds Merkle tree/root
                     └── creates witness and ZK proof
```

## 5. Repository layout

The target repository SHOULD use this structure:

```text
/
├── apps/
│   └── web/                     # Next.js public/admin dashboard
├── packages/
│   ├── contracts/               # Hardhat Solidity project
│   │   ├── contracts/
│   │   ├── scripts/
│   │   └── test/
│   ├── circuits/                # Circom circuits and circuit tests
│   │   ├── circuits/
│   │   ├── scripts/
│   │   ├── test/
│   │   └── artifacts/           # Generated artifacts; large files may be ignored
│   └── shared/                  # ABI, types, validation and shared constants
├── docs/
│   ├── architecture.md
│   ├── requirements.md
│   └── threat-model.md
├── .env.example
├── pnpm-workspace.yaml
└── README.md
```

Generated proving keys MUST NOT be silently committed if they are too large. The README SHALL provide a reproducible command to generate them.

## 6. On-chain component design

### 6.1 `MockVND.sol`

Purpose: deterministic test asset for donations and disbursements.

Required behavior:

- ERC-20 implementation based on OpenZeppelin.
- Token name `Relief Mock VND` and symbol `rVND`.
- Use 0 decimals for a human-readable classroom demo, unless the implementation documents a different choice consistently.
- Mint only for local/test use.
- Emit standard ERC-20 events.

### 6.2 `IReliefVerifier.sol`

Purpose: decouple the treasury from generated verifier implementation details.

The interface SHALL expose a typed proof-verification function. If the generated snarkjs verifier has a different signature, an adapter contract SHOULD translate between the treasury and generated verifier.

Conceptual interface:

```solidity
interface IReliefVerifier {
    function verifyProof(
        Proof calldata proof,
        uint256[] calldata publicSignals
    ) external view returns (bool);
}
```

### 6.3 `ReliefTreasury.sol`

Purpose: custody test tokens and enforce the campaign, proposal, quorum and proof rules.

Recommended OpenZeppelin dependencies:

- `AccessControl`
- `Pausable`
- `ReentrancyGuard`
- `SafeERC20`

#### Roles

```text
DEFAULT_ADMIN_ROLE  Initial deployment/configuration only
PROPOSER_ROLE       Create campaigns and disbursement proposals
GUARDIAN_ROLE       Pause during an incident; cannot transfer funds
APPROVER             Dedicated fixed mapping/set used by quorum logic
```

After initial configuration, the deployer SHOULD renounce unnecessary admin power. The implementation MUST document any retained administrative authority.

#### Campaign model

```solidity
struct Campaign {
    string metadataURI;
    uint256 totalReceived;
    uint256 totalDisbursed;
    uint256 activeBeneficiaryRoot;
    uint64 createdAt;
    bool active;
}
```

Notes:

- `metadataURI` MUST NOT contain PII.
- Each beneficiary-root update creates a new root version or emits an event sufficient to reconstruct history.
- A proposal snapshots the active root at proposal creation.

#### Proposal model

```solidity
enum ProposalStatus {
    Pending,
    Executed,
    Cancelled
}

struct Proposal {
    uint256 campaignId;
    address token;
    address payoutAddress;
    uint256 amount;
    bytes32 receiptCommitment;
    uint256 beneficiaryRoot;
    uint256 allocationId;
    uint64 createdAt;
    uint64 expiresAt;
    uint8 approvalCount;
    ProposalStatus status;
}
```

`allocationId` is a random non-identifying field value created off-chain. It permits separate approved allocations for the same private beneficiary without publishing identity.

Proposal `amount` and private `maxAmount` are positive 64-bit values (`< 2^64`) for the later circuit comparator. Donation totals are not limited to 64 bits.

#### Required storage

```text
campaignId => Campaign
proposalId => Proposal
proposalId => approver => approved
nullifier => used/not used
approver address => true/false
supported token address => true/false
```

#### Required external functions

```text
createCampaign(metadataURI, initialBeneficiaryRoot)
setCampaignStatus(campaignId, active)
updateBeneficiaryRoot(campaignId, newRoot)
recordDonation(campaignId, token, amount) OR donate(campaignId, token, amount)
createProposal(campaignId, token, payoutAddress, amount,
               receiptCommitment, allocationId, expiresAt)
approveProposal(proposalId)
revokeApproval(proposalId)
cancelProposal(proposalId)
executeProposal(proposalId, proof, publicSignals)
pause()
unpause()
```

The preferred deposit API is `donate`, which transfers tokens into the treasury and attributes the amount to a campaign in the same transaction. Unattributed direct ERC-20 transfers may exist at token level but do not count toward campaign accounting.

#### Proposal state transitions

```text
                 expires
Pending ─────────────────────────► non-executable
   │
   ├── cancelProposal ───────────► Cancelled
   │
   └── quorum + valid ZKP
       + unused nullifier
       + adequate balance ───────► Executed
```

Expiration can be computed from `expiresAt`; a separate `Expired` enum value is not required. The dashboard displays `Expired` when a pending proposal has passed its expiry time.

#### Execution order

`executeProposal` SHALL perform checks and effects in this order:

1. Ensure the contract is not paused.
2. Load the proposal and require `Pending`.
3. Require `block.timestamp <= expiresAt`.
4. Require `approvalCount >= 3`.
5. Require public signals match proposal values.
6. Require nullifier has not been used.
7. Verify the ZK proof.
8. Require adequate campaign accounting and token balance.
9. Mark proposal executed.
10. Mark nullifier used.
11. Increment campaign disbursed amount.
12. Transfer token using `SafeERC20`.
13. Emit `ProposalExecuted`.

The function SHALL use `nonReentrant`.

#### Required events

```solidity
event CampaignCreated(uint256 indexed campaignId, string metadataURI, uint256 beneficiaryRoot);
event CampaignStatusChanged(uint256 indexed campaignId, bool active);
event BeneficiaryRootUpdated(uint256 indexed campaignId, uint256 oldRoot, uint256 newRoot);
event DonationReceived(uint256 indexed campaignId, address indexed donor, address indexed token, uint256 amount);
event ProposalCreated(uint256 indexed proposalId, uint256 indexed campaignId, address indexed payoutAddress, address token, uint256 amount, bytes32 receiptCommitment, uint256 beneficiaryRoot, uint256 allocationId, uint64 expiresAt);
event ProposalApproved(uint256 indexed proposalId, address indexed approver, uint8 approvalCount);
event ProposalApprovalRevoked(uint256 indexed proposalId, address indexed approver, uint8 approvalCount);
event ProposalCancelled(uint256 indexed proposalId, address indexed cancelledBy);
event ProposalExecuted(uint256 indexed proposalId, bytes32 indexed nullifier, address indexed payoutAddress, address token, uint256 amount);
```

Event parameter details may be adjusted for Solidity constraints, but the dashboard MUST be able to reconstruct the required audit timeline.

## 7. ZKP and commitment architecture

Circom arithmetic uses the BN254 **scalar field** `r = 21888242871839275222246405745257275088548364400416034343698204186575808495617`. Every field input and every public signal must be `< r`. The curve **base field** `q = 21888242871839275222246405745257275088696311157297823662689037894645226208583` is not used to validate Circom signals. EVM addresses are encoded as unsigned, big-endian 160-bit integers; `amount` and `maxAmount` are each constrained to 64 bits.

### 7.1 Private allocation record

The operator creates one private allocation record:

```text
identitySecret   random field element known to beneficiary/operator
campaignId       public campaign identifier
payoutAddress    one-time or low-linkability EVM address
maxAmount        private approved ceiling
allocationId     random public field element for this allocation
randomSalt       random private field element
```

The Merkle leaf is:

```text
leaf = Poseidon(
  identitySecret,
  campaignId,
  payoutAddressAsField,
  maxAmount,
  allocationId,
  randomSalt
)
```

The nullifier is:

```text
nullifier = Poseidon(identitySecret, campaignId, allocationId)
```

### 7.2 Circuit statement

The circuit proves all of the following:

1. The prover knows the private preimage of a leaf.
2. The leaf is included in the proposal's snapshotted Merkle root.
3. Private `maxAmount` is greater than or equal to public `amount`.
4. Campaign, payout address and allocation ID match the proposal.
5. The public nullifier is correctly derived.

### 7.3 Public signal order

The public signal order is a protocol-level API and MUST be defined once in shared code:

```text
0 beneficiaryRoot
1 campaignId
2 proposalId
3 payoutAddressAsField
4 amount
5 allocationId
6 nullifier
```

The circuit MUST constrain every public value that is semantically meaningful. `proposalId` MUST be constrained, not merely declared, so a proof cannot be replayed against a different proposal.

### 7.4 Private circuit inputs

```text
identitySecret
randomSalt
maxAmount
merklePathElements[]
merklePathIndices[]
```

### 7.5 Root lifecycle

- The current root is stored per campaign.
- Root changes are public events.
- A proposal stores the root active at proposal creation.
- Later root updates do not alter existing proposals.
- Proof verification compares the public root to the proposal snapshot, not merely the latest campaign root.

### 7.6 Development mode

To allow incremental development, the contract MAY support a deployment-time `privacyRequired` configuration:

- `true`: every execution requires a valid ZK proof.
- `false`: intended only for early local testing and visibly marked in the UI.

This flag MUST be immutable. Production-like demos SHOULD deploy with `privacyRequired = true`.

## 8. Off-chain data design

### Never store on-chain

- Full name.
- CCCD/passport number.
- Phone number.
- Home address.
- Unredacted invoice or medical document.
- Salt, identity secret or Merkle path.
- Encryption key.

### Receipt modes

1. **Public redacted mode**
   - Remove PII from the document.
   - Hash the exact final redacted bytes.
   - Store the redacted document on public storage/IPFS.

2. **Private encrypted mode**
   - Encrypt the original document before upload.
   - Hash the exact ciphertext bytes.
   - Store ciphertext off-chain.
   - Share the decryption key with authorized auditors out of band.

The UI SHALL label which mode applies. A hash proves byte integrity, not real-world truth.

## 9. Web application architecture

### Public pages

- Campaign list.
- Campaign details and balance summary.
- Donation history.
- Proposal list with computed status.
- Proposal detail with approvals, receipt commitment and execution transaction.
- Verification explanation indicating what ZKP does and does not prove.

### Authorized actions

- Proposer: create campaign, update root, create/cancel proposal.
- Approver: approve or revoke while proposal remains pending and unexpired.
- Any connected account: execute an eligible proposal after quorum, provided it supplies the proof.
- Guardian: pause.

### Data sources

- Current state: contract view functions through an RPC endpoint.
- Historical timeline: decoded contract events.
- PII/receipt details: never fetched by the public dashboard unless explicitly redacted/public.

The UI MUST verify the connected chain ID and deployed contract addresses before enabling write actions.

## 10. Error handling

Contracts SHOULD use custom errors, for example:

```solidity
error NotApprover();
error AlreadyApproved();
error ApprovalNotFound();
error InvalidProposalState();
error ProposalExpired();
error QuorumNotReached();
error InvalidProof();
error PublicSignalMismatch();
error NullifierAlreadyUsed();
error UnsupportedToken();
error InsufficientCampaignBalance();
```

The frontend SHALL map known errors to human-readable Vietnamese or English messages and retain the original technical error for debugging.

## 11. Deployment and configuration

### Local deployment order

1. Deploy `MockVND`.
2. Compile circuit and generate proving/verifying artifacts.
3. Deploy generated verifier or verifier adapter.
4. Deploy `ReliefTreasury` with five unique approvers, threshold 3 and verifier address.
5. Configure supported test token.
6. Create a campaign and set its initial beneficiary root.
7. Mint/distribute test rVND.
8. Write deployed addresses and chain ID to a generated frontend config file.

### Environment variables

`.env.example` SHALL contain names only, never secrets:

```text
NEXT_PUBLIC_CHAIN_ID=
NEXT_PUBLIC_RPC_URL=
NEXT_PUBLIC_TREASURY_ADDRESS=
NEXT_PUBLIC_TOKEN_ADDRESS=
NEXT_PUBLIC_VERIFIER_ADDRESS=
DEPLOYER_PRIVATE_KEY=
```

Private keys MUST NOT be committed. Local demo accounts SHOULD come from the local node.

## 12. Test architecture

### Contract unit tests

- Role authorization.
- Five unique approvers and threshold validation.
- Donation accounting.
- Proposal immutability.
- Duplicate approvals.
- Approval revocation.
- Quorum boundary at 2 and 3 approvals.
- Expiration and cancellation.
- Double execution.
- Pause behavior.
- Unsupported tokens.
- Insufficient balance.
- Reentrancy attempt.
- Public-signal mismatch.
- Invalid proof and used nullifier.

### Circuit tests

- Valid membership and amount.
- Invalid Merkle path.
- Incorrect root.
- Amount above maximum.
- Wrong campaign, payout address, allocation ID or proposal ID.
- Incorrect nullifier.

### Integration test

One automated test SHALL execute the complete flow:

```text
deploy → create campaign → donate 500,000,000 rVND
→ create 100,000,000 rVND proposal
→ reject at 2 approvals → accept at 3 approvals
→ verify proof → transfer payout → reject nullifier reuse
```

## 13. Known limitations and future migration

- Fixed approver membership means key rotation requires contract migration in the MVP.
- Groth16 requires trusted setup for the circuit.
- Public EVM activity reveals amount, timing and payout address.
- One-time payout addresses reduce linkability but do not guarantee anonymity.
- The project does not validate whether an off-chain invoice is truthful.
- Event indexing directly from RPC is sufficient for a demo, not for large-scale production.
- A future version may replace the custom treasury with Safe Smart Account plus a carefully audited Guard/Module.

## 14. Source-of-truth order

When documents conflict, use this priority:

1. `requirements.md` for required behavior and acceptance criteria.
2. `threat-model.md` for mandatory security controls.
3. `architecture.md` for implementation structure and recommended design.
4. Existing README or source comments.
