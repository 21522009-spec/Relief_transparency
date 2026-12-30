// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title ReliefAnchor
/// @notice Append-only timestamps for the website's records. The website groups new records
/// (confirmed donations, owner decisions) into numbered batches and writes one Merkle root per
/// batch. Only the hash goes on chain; the records themselves stay off chain.
/// @dev Batches must be contiguous: each one starts right after the last anchored sequence number,
/// so a record cannot be skipped, anchored twice or replaced by a later batch.
contract ReliefAnchor {
    /// @notice The only account allowed to anchor (the website server's key).
    address public immutable writer;
    /// @notice Highest record sequence number anchored so far (0 = none).
    uint64 public lastSeq;
    /// @notice Number of batches anchored so far.
    uint64 public batchCount;

    /// @param root Merkle root of the records fromSeq..toSeq.
    /// @param head Hash chain value after record toSeq (covers every record since the first).
    event Anchored(uint64 indexed batch, uint64 indexed fromSeq, uint64 toSeq, bytes32 root, bytes32 head);

    error NotWriter();
    error NotContiguous(uint64 expectedFrom);
    error EmptyBatch();
    error ZeroHash();

    constructor(address writer_) {
        writer = writer_ == address(0) ? msg.sender : writer_;
    }

    function anchor(uint64 fromSeq, uint64 toSeq, bytes32 root, bytes32 head) external {
        if (msg.sender != writer) revert NotWriter();
        if (fromSeq != lastSeq + 1) revert NotContiguous(lastSeq + 1);
        if (toSeq < fromSeq) revert EmptyBatch();
        if (root == bytes32(0) || head == bytes32(0)) revert ZeroHash();
        lastSeq = toSeq;
        batchCount += 1;
        emit Anchored(batchCount, fromSeq, toSeq, root, head);
    }
}
