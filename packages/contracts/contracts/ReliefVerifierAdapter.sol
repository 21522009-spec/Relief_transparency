// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IReliefVerifier} from "./interfaces/IReliefVerifier.sol";
import {Groth16Verifier} from "./GeneratedReliefVerifier.sol";

/// @notice Maps the treasury ABI to the unmodified snarkjs-generated verifier.
/// @dev The treasury Proof.b uses snarkjs proof.json Fq2 order [c0,c1]. The
///      EVM pairing precompile and generated verifier expect [c1,c0].
contract ReliefVerifierAdapter is IReliefVerifier {
    Groth16Verifier public immutable generatedVerifier;

    constructor(address verifierAddress) {
        require(verifierAddress != address(0) && verifierAddress.code.length != 0, "invalid verifier");
        generatedVerifier = Groth16Verifier(verifierAddress);
    }

    function verifyProof(
        Proof calldata proof,
        uint256[7] calldata publicSignals
    ) external view returns (bool) {
        uint256[2][2] memory evmB = [
            [proof.b[0][1], proof.b[0][0]],
            [proof.b[1][1], proof.b[1][0]]
        ];
        return generatedVerifier.verifyProof(proof.a, evmB, proof.c, publicSignals);
    }
}
