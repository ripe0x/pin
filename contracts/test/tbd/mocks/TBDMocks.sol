// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {TBD} from "../../../src/tbd/TBD.sol";

/// @dev Reverts on any plain ETH transfer.
contract RejectingReceiver {
    function refundBatch(TBD token, uint256[] calldata tokenIds) external {
        token.refundBatch(tokenIds);
    }

    receive() external payable {
        revert("no eth");
    }
}

/// @dev Holds tokens and, the first time it receives ETH, calls back into
///      the target with a prepared payload. Records what happened.
contract Reenterer {
    address public target;
    bytes public payload;
    uint256 public payloadValue;
    bool public tried;
    bool public innerOk;
    bytes4 public innerError;

    constructor(address target_) {
        target = target_;
    }

    /// @dev For a reenterer that must exist before the contract it attacks.
    function retarget(address target_) external {
        target = target_;
    }

    function arm(bytes calldata payload_, uint256 value_) external {
        payload = payload_;
        payloadValue = value_;
        tried = false;
        innerOk = false;
        innerError = bytes4(0);
    }

    /// @dev Make an outer call as this contract.
    function run(bytes calldata data) external payable returns (bytes memory ret) {
        bool ok;
        (ok, ret) = target.call{value: msg.value}(data);
        if (!ok) {
            assembly {
                revert(add(ret, 0x20), mload(ret))
            }
        }
    }

    receive() external payable {
        if (payload.length == 0 || tried) return;
        (bool ok, bytes memory ret) = target.call{value: payloadValue}(payload);
        bytes4 err;
        if (!ok && ret.length >= 4) {
            assembly {
                err := mload(add(ret, 0x20))
            }
        }
        tried = true;
        innerOk = ok;
        innerError = err;
    }
}
