// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice Synthetic test token for balance and reentrancy scenarios.
contract AdversarialTestToken is ERC20 {
    address public attackTarget;
    bytes public attackCalldata;
    bool public attempted;
    bool public reentrySucceeded;
    bool public rejectOutgoing;
    bool public shortCredit;

    constructor() ERC20("Adversarial Test Token", "aTEST") {}

    function mint(address recipient, uint256 amount) external {
        _mint(recipient, amount);
    }

    function forceBurn(address account, uint256 amount) external {
        _burn(account, amount);
    }

    function configureReentry(address target_, bytes calldata payload) external {
        attackTarget = target_;
        attackCalldata = payload;
        attempted = false;
        reentrySucceeded = false;
    }

    function setRejectOutgoing(bool value) external {
        rejectOutgoing = value;
    }

    function setShortCredit(bool value) external {
        shortCredit = value;
    }

    function transferFrom(address from, address to, uint256 amount) public override returns (bool) {
        if (shortCredit && amount > 0) {
            _spendAllowance(from, msg.sender, amount);
            _transfer(from, to, amount - 1);
            _burn(from, 1);
            return true;
        }
        return super.transferFrom(from, to, amount);
    }

    function transfer(address recipient, uint256 amount) public override returns (bool) {
        if (msg.sender == attackTarget && rejectOutgoing) revert("SyntheticTransferFailure");
        if (msg.sender == attackTarget && !attempted) {
            attempted = true;
            (reentrySucceeded, ) = attackTarget.call(attackCalldata);
        }
        return super.transfer(recipient, amount);
    }
}
