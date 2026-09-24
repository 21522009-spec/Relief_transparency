// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice The Phase 5 verifier adapter will implement this interface.
/// @dev Public signal order: root, campaign ID, proposal ID, payout address,
///      amount, allocation ID, nullifier. Keep in sync with packages/shared.
interface IReliefVerifier {
    struct Proof {
        uint256[2] a;
        uint256[2][2] b;
        uint256[2] c;
    }

    function verifyProof(
        Proof calldata proof,
        uint256[7] calldata publicSignals
    ) external view returns (bool);
}
