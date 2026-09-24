// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IReliefVerifier} from "./interfaces/IReliefVerifier.sol";

/// @notice Educational treasury for one supported test token. Never use real funds.
contract ReliefTreasury is AccessControl, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    bytes32 public constant PROPOSER_ROLE = keccak256("PROPOSER_ROLE");
    bytes32 public constant GUARDIAN_ROLE = keccak256("GUARDIAN_ROLE");
    uint8 public constant APPROVER_COUNT = 5;
    uint8 public constant APPROVAL_THRESHOLD = 3;
    uint64 public constant MAX_PROPOSAL_DURATION = 30 days;
    uint256 public constant MAX_PROPOSAL_AMOUNT = type(uint64).max;
    uint256 public constant SNARK_SCALAR_FIELD =
        21888242871839275222246405745257275088548364400416034343698204186575808495617;

    enum ProposalStatus {
        Pending,
        Executed,
        Cancelled
    }

    struct Campaign {
        string metadataURI;
        uint256 totalReceived;
        uint256 totalDisbursed;
        uint256 activeBeneficiaryRoot;
        uint64 createdAt;
        bool active;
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

    error ZeroAddress();
    error InvalidApprover();
    error DuplicateApprover();
    error InvalidThreshold();
    error InvalidVerifier();
    error InvalidMetadataURI();
    error InvalidRoot();
    error InvalidAllocationId();
    error InvalidReceiptCommitment();
    error InvalidAmount();
    error InvalidExpiry();
    error UnknownCampaign();
    error InactiveCampaign();
    error UnknownProposal();
    error InvalidProposalState();
    error ProposalExpired();
    error NotApprover();
    error AlreadyApproved();
    error ApprovalNotFound();
    error QuorumNotReached();
    error PublicSignalMismatch(uint8 index);
    error PublicSignalOutOfField(uint8 index);
    error InvalidNullifier();
    error NullifierAlreadyUsed();
    error InvalidProof();
    error UnsupportedToken();
    error UnsupportedTransferAmount();
    error InsufficientCampaignBalance();
    error InsufficientTokenBalance();

    event CampaignCreated(
        uint256 indexed campaignId,
        string metadataURI,
        uint256 beneficiaryRoot,
        uint64 createdAt
    );
    event CampaignStatusChanged(uint256 indexed campaignId, bool active);
    event BeneficiaryRootUpdated(uint256 indexed campaignId, uint256 oldRoot, uint256 newRoot);
    event DonationReceived(
        uint256 indexed campaignId,
        address indexed donor,
        address indexed token,
        uint256 amount
    );
    event ProposalCreated(
        uint256 indexed proposalId,
        uint256 indexed campaignId,
        address indexed payoutAddress,
        address token,
        uint256 amount,
        bytes32 receiptCommitment,
        uint256 beneficiaryRoot,
        uint256 allocationId,
        uint64 createdAt,
        uint64 expiresAt
    );
    event ProposalApproved(uint256 indexed proposalId, address indexed approver, uint8 approvalCount);
    event ProposalApprovalRevoked(uint256 indexed proposalId, address indexed approver, uint8 approvalCount);
    event ProposalCancelled(uint256 indexed proposalId, address indexed cancelledBy);
    event ProposalExecuted(
        uint256 indexed proposalId,
        bytes32 indexed nullifier,
        address indexed payoutAddress,
        address token,
        uint256 amount
    );

    address public immutable supportedToken;
    IReliefVerifier public immutable verifier;
    bool public immutable privacyRequired;
    uint256 public nextCampaignId = 1;
    uint256 public nextProposalId = 1;

    address[5] private _approvers;
    mapping(address => bool) public isApprover;
    mapping(uint256 => Campaign) public campaigns;
    mapping(uint256 => Proposal) public proposals;
    mapping(uint256 => mapping(address => bool)) public hasApproved;
    mapping(uint256 => bool) public usedNullifiers;

    constructor(
        address admin,
        address proposer,
        address guardian,
        address[5] memory approvers,
        uint8 threshold,
        address token,
        address verifierAddress,
        bool requirePrivacy
    ) {
        if (admin == address(0) || proposer == address(0) || guardian == address(0)) {
            revert ZeroAddress();
        }
        if (threshold != APPROVAL_THRESHOLD) revert InvalidThreshold();
        if (token == address(0) || token.code.length == 0) revert UnsupportedToken();
        if (requirePrivacy && (verifierAddress == address(0) || verifierAddress.code.length == 0)) {
            revert InvalidVerifier();
        }

        for (uint256 i = 0; i < APPROVER_COUNT; ++i) {
            address approver = approvers[i];
            if (approver == address(0)) revert InvalidApprover();
            if (isApprover[approver]) revert DuplicateApprover();
            isApprover[approver] = true;
            _approvers[i] = approver;
        }

        supportedToken = token;
        verifier = IReliefVerifier(verifierAddress);
        privacyRequired = requirePrivacy;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(PROPOSER_ROLE, proposer);
        _grantRole(GUARDIAN_ROLE, guardian);
    }

    function getApprovers() external view returns (address[5] memory) {
        return _approvers;
    }

    function createCampaign(
        string calldata metadataURI,
        uint256 initialBeneficiaryRoot
    ) external onlyRole(PROPOSER_ROLE) returns (uint256 campaignId) {
        if (bytes(metadataURI).length == 0) revert InvalidMetadataURI();
        _requireValidRoot(initialBeneficiaryRoot);
        campaignId = nextCampaignId++;
        uint64 createdAt = uint64(block.timestamp);
        campaigns[campaignId] = Campaign({
            metadataURI: metadataURI,
            totalReceived: 0,
            totalDisbursed: 0,
            activeBeneficiaryRoot: initialBeneficiaryRoot,
            createdAt: createdAt,
            active: true
        });
        emit CampaignCreated(campaignId, metadataURI, initialBeneficiaryRoot, createdAt);
    }

    function setCampaignStatus(uint256 campaignId, bool active) external onlyRole(PROPOSER_ROLE) {
        Campaign storage campaign = _campaign(campaignId);
        campaign.active = active;
        emit CampaignStatusChanged(campaignId, active);
    }

    function updateBeneficiaryRoot(uint256 campaignId, uint256 newRoot) external onlyRole(PROPOSER_ROLE) {
        Campaign storage campaign = _campaign(campaignId);
        _requireValidRoot(newRoot);
        uint256 oldRoot = campaign.activeBeneficiaryRoot;
        campaign.activeBeneficiaryRoot = newRoot;
        emit BeneficiaryRootUpdated(campaignId, oldRoot, newRoot);
    }

    function remainingCampaignBalance(uint256 campaignId) external view returns (uint256) {
        Campaign storage campaign = _campaign(campaignId);
        return campaign.totalReceived - campaign.totalDisbursed;
    }

    function donate(uint256 campaignId, address token, uint256 amount) external whenNotPaused nonReentrant {
        Campaign storage campaign = _activeCampaign(campaignId);
        _requireSupportedToken(token);
        if (amount == 0) revert InvalidAmount();

        IERC20 asset = IERC20(token);
        uint256 balanceBefore = asset.balanceOf(address(this));
        asset.safeTransferFrom(msg.sender, address(this), amount);
        if (asset.balanceOf(address(this)) - balanceBefore != amount) revert UnsupportedTransferAmount();
        campaign.totalReceived += amount;
        emit DonationReceived(campaignId, msg.sender, token, amount);
    }

    function createProposal(
        uint256 campaignId,
        address token,
        address payoutAddress,
        uint256 amount,
        bytes32 receiptCommitment,
        uint256 allocationId,
        uint64 expiresAt
    ) external onlyRole(PROPOSER_ROLE) returns (uint256 proposalId) {
        Campaign storage campaign = _activeCampaign(campaignId);
        _requireSupportedToken(token);
        if (payoutAddress == address(0)) revert ZeroAddress();
        if (amount == 0 || amount > MAX_PROPOSAL_AMOUNT) revert InvalidAmount();
        if (receiptCommitment == bytes32(0)) revert InvalidReceiptCommitment();
        if (allocationId == 0 || allocationId >= SNARK_SCALAR_FIELD) revert InvalidAllocationId();
        if (expiresAt <= block.timestamp || expiresAt > block.timestamp + MAX_PROPOSAL_DURATION) {
            revert InvalidExpiry();
        }

        proposalId = nextProposalId++;
        uint64 createdAt = uint64(block.timestamp);
        proposals[proposalId] = Proposal({
            campaignId: campaignId,
            token: token,
            payoutAddress: payoutAddress,
            amount: amount,
            receiptCommitment: receiptCommitment,
            beneficiaryRoot: campaign.activeBeneficiaryRoot,
            allocationId: allocationId,
            createdAt: createdAt,
            expiresAt: expiresAt,
            approvalCount: 0,
            status: ProposalStatus.Pending
        });
        emit ProposalCreated(
            proposalId, campaignId, payoutAddress, token, amount, receiptCommitment,
            campaign.activeBeneficiaryRoot, allocationId, createdAt, expiresAt
        );
    }

    function approveProposal(uint256 proposalId) external {
        if (!isApprover[msg.sender]) revert NotApprover();
        Proposal storage proposal = _pendingUnexpiredProposal(proposalId);
        if (hasApproved[proposalId][msg.sender]) revert AlreadyApproved();
        hasApproved[proposalId][msg.sender] = true;
        ++proposal.approvalCount;
        emit ProposalApproved(proposalId, msg.sender, proposal.approvalCount);
    }

    function revokeApproval(uint256 proposalId) external {
        if (!isApprover[msg.sender]) revert NotApprover();
        Proposal storage proposal = _pendingUnexpiredProposal(proposalId);
        if (!hasApproved[proposalId][msg.sender]) revert ApprovalNotFound();
        hasApproved[proposalId][msg.sender] = false;
        --proposal.approvalCount;
        emit ProposalApprovalRevoked(proposalId, msg.sender, proposal.approvalCount);
    }

    function cancelProposal(uint256 proposalId) external onlyRole(PROPOSER_ROLE) {
        Proposal storage proposal = _proposal(proposalId);
        if (proposal.status != ProposalStatus.Pending) revert InvalidProposalState();
        proposal.status = ProposalStatus.Cancelled;
        emit ProposalCancelled(proposalId, msg.sender);
    }

    function executeProposal(
        uint256 proposalId,
        IReliefVerifier.Proof calldata proof,
        uint256[7] calldata publicSignals
    ) external whenNotPaused nonReentrant {
        Proposal storage proposal = _pendingUnexpiredProposal(proposalId);
        if (proposal.approvalCount < APPROVAL_THRESHOLD) revert QuorumNotReached();

        for (uint8 i = 0; i < publicSignals.length; ++i) {
            if (publicSignals[i] >= SNARK_SCALAR_FIELD) revert PublicSignalOutOfField(i);
        }
        _requireMatchingSignals(proposalId, proposal, publicSignals);
        uint256 nullifier = publicSignals[6];
        if (nullifier == 0 || nullifier >= SNARK_SCALAR_FIELD) revert InvalidNullifier();
        if (usedNullifiers[nullifier]) revert NullifierAlreadyUsed();
        if (privacyRequired && !verifier.verifyProof(proof, publicSignals)) revert InvalidProof();

        Campaign storage campaign = _campaign(proposal.campaignId);
        if (campaign.totalReceived - campaign.totalDisbursed < proposal.amount) {
            revert InsufficientCampaignBalance();
        }
        if (IERC20(proposal.token).balanceOf(address(this)) < proposal.amount) {
            revert InsufficientTokenBalance();
        }

        proposal.status = ProposalStatus.Executed;
        usedNullifiers[nullifier] = true;
        campaign.totalDisbursed += proposal.amount;
        IERC20(proposal.token).safeTransfer(proposal.payoutAddress, proposal.amount);
        emit ProposalExecuted(
            proposalId, bytes32(nullifier), proposal.payoutAddress, proposal.token, proposal.amount
        );
    }

    function pause() external onlyRole(GUARDIAN_ROLE) {
        _pause();
    }

    /// @notice Admin-only incident recovery; does not grant transfer authority.
    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    function _campaign(uint256 campaignId) internal view returns (Campaign storage campaign) {
        if (campaignId == 0 || campaignId >= nextCampaignId) revert UnknownCampaign();
        return campaigns[campaignId];
    }

    function _activeCampaign(uint256 campaignId) internal view returns (Campaign storage campaign) {
        campaign = _campaign(campaignId);
        if (!campaign.active) revert InactiveCampaign();
    }

    function _proposal(uint256 proposalId) internal view returns (Proposal storage proposal) {
        if (proposalId == 0 || proposalId >= nextProposalId) revert UnknownProposal();
        return proposals[proposalId];
    }

    function _pendingUnexpiredProposal(uint256 proposalId) internal view returns (Proposal storage proposal) {
        proposal = _proposal(proposalId);
        if (proposal.status != ProposalStatus.Pending) revert InvalidProposalState();
        if (block.timestamp > proposal.expiresAt) revert ProposalExpired();
    }

    function _requireSupportedToken(address token) internal view {
        if (token == address(0) || token != supportedToken) revert UnsupportedToken();
    }

    function _requireValidRoot(uint256 root) internal view {
        if (root >= SNARK_SCALAR_FIELD || (privacyRequired && root == 0)) revert InvalidRoot();
    }

    function _requireMatchingSignals(
        uint256 proposalId,
        Proposal storage proposal,
        uint256[7] calldata signals
    ) internal view {
        if (signals[0] != proposal.beneficiaryRoot) revert PublicSignalMismatch(0);
        if (signals[1] != proposal.campaignId) revert PublicSignalMismatch(1);
        if (signals[2] != proposalId) revert PublicSignalMismatch(2);
        if (signals[3] != uint256(uint160(proposal.payoutAddress))) revert PublicSignalMismatch(3);
        if (signals[4] != proposal.amount) revert PublicSignalMismatch(4);
        if (signals[5] != proposal.allocationId) revert PublicSignalMismatch(5);
    }
}
