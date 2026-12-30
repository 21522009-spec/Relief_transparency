pragma circom 2.2.3;

include "circomlib/circuits/poseidon.circom";
include "circomlib/circuits/bitify.circom";
include "circomlib/circuits/comparators.circom";

template ReliefAllocation() {
    // Declaration order is the protocol's public signal order. No outputs are declared.
    signal input beneficiaryRoot;
    signal input campaignId;
    signal input proposalId;
    signal input payoutAddressAsField;
    signal input amount;
    signal input allocationId;
    signal input nullifier;

    signal input identitySecret;
    signal input randomSalt;
    signal input maxAmount;
    signal input pathElements[8];
    signal input pathIndices[8];

    component leaf = Poseidon(6);
    leaf.inputs[0] <== identitySecret;
    leaf.inputs[1] <== campaignId;
    leaf.inputs[2] <== payoutAddressAsField;
    leaf.inputs[3] <== maxAmount;
    leaf.inputs[4] <== allocationId;
    leaf.inputs[5] <== randomSalt;

    component pathHash[8];
    signal nodes[9];
    nodes[0] <== leaf.out;
    for (var i = 0; i < 8; i++) {
        pathIndices[i] * (pathIndices[i] - 1) === 0;
        pathHash[i] = Poseidon(2);
        pathHash[i].inputs[0] <== nodes[i] + pathIndices[i] * (pathElements[i] - nodes[i]);
        pathHash[i].inputs[1] <== pathElements[i] + pathIndices[i] * (nodes[i] - pathElements[i]);
        nodes[i + 1] <== pathHash[i].out;
    }
    nodes[8] === beneficiaryRoot;

    component amountBits = Num2Bits(64);
    amountBits.in <== amount;
    component maxBits = Num2Bits(64);
    maxBits.in <== maxAmount;
    component addressBits = Num2Bits(160);
    addressBits.in <== payoutAddressAsField;
    component withinMax = LessEqThan(64);
    withinMax.in[0] <== amount;
    withinMax.in[1] <== maxAmount;
    withinMax.out === 1;

    component amountZero = IsZero();
    amountZero.in <== amount;
    amountZero.out === 0;
    component secretZero = IsZero();
    secretZero.in <== identitySecret;
    secretZero.out === 0;
    component saltZero = IsZero();
    saltZero.in <== randomSalt;
    saltZero.out === 0;
    component allocationZero = IsZero();
    allocationZero.in <== allocationId;
    allocationZero.out === 0;

    component derivedNullifier = Poseidon(3);
    derivedNullifier.inputs[0] <== identitySecret;
    derivedNullifier.inputs[1] <== campaignId;
    derivedNullifier.inputs[2] <== allocationId;
    derivedNullifier.out === nullifier;

    // The proposal ID is bound to the witness in a real Poseidon constraint.
    // Rejecting the zero context avoids an unconstrained/dangling hash. The
    // verifier binds this public input to the specific proof and the treasury
    // separately compares it to its immutable proposal ID.
    component proposalContext = Poseidon(3);
    proposalContext.inputs[0] <== proposalId;
    proposalContext.inputs[1] <== identitySecret;
    proposalContext.inputs[2] <== randomSalt;
    component contextZero = IsZero();
    contextZero.in <== proposalContext.out;
    contextZero.out === 0;
    component proposalZero = IsZero();
    proposalZero.in <== proposalId;
    proposalZero.out === 0;
}

component main {public [beneficiaryRoot, campaignId, proposalId, payoutAddressAsField, amount, allocationId, nullifier]} = ReliefAllocation();
