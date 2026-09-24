// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IReliefVerifier} from "../interfaces/IReliefVerifier.sol";

/// @notice Test double only. This does not verify a ZK proof.
contract MockVerifier is IReliefVerifier {
    bool public valid = true;

    function setValid(bool value) external {
        valid = value;
    }

    function verifyProof(
        Proof calldata,
        uint256[7] calldata
    ) external view returns (bool) {
        return valid;
    }
}
