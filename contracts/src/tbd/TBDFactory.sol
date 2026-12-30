// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {Ownable, Ownable2Step} from "openzeppelin-contracts/contracts/access/Ownable2Step.sol";
import {Clones} from "openzeppelin-contracts/contracts/proxy/Clones.sol";

import {TBD} from "./TBD.sol";
import {TBDRenderer} from "./TBDRenderer.sol";
import {ITBD} from "./interfaces/ITBD.sol";

/// @title TBDFactory
/// @notice Creates TBD projects and is the one place that says which
///         projects are PND's. One call clones the token and its stock
///         renderer, sets every term, wires the two together and announces
///         the project. Nothing can be minted until the named artist
///         activates it. Creation starts paused until the owner calls
///         setPaused(false).
///
///         The owner chooses four things for projects created from now on:
///         the implementation they are cloned from, the fee, how long
///         exits stay open after the artist calls `complete`, and whether
///         creation is paused. None of the four reaches a project that
///         already exists. Each project is a minimal proxy whose code names
///         its implementation as a constant, so this factory has no way to
///         change one, and holds no role in any of them.
///
/// @dev    Trust: the owner picks the code that future projects run. A
///         collector can check any project with `implementationOf`, which is
///         recorded at creation and never changes.
contract TBDFactory is Ownable2Step {
    /// @notice Mirrors the cap the token enforces, so a fee the token would
    ///         refuse can never be set here.
    uint16 public constant MAX_FEE_BPS = 1_000;
    /// @notice Mirrors the cap the token enforces on `exitGrace`.
    uint64 public constant MAX_EXIT_GRACE = 30 days;

    /// @notice The token implementation new projects are cloned from.
    address public implementation;
    /// @notice The stock renderer implementation new projects are cloned from.
    address public rendererImplementation;
    /// @notice The fee every new project carries. Zero rate means no fee.
    address public feeRecipient;
    uint16 public feeBps;
    /// @notice Seconds exits stay open after `complete`, for every new
    ///         project. A project keeps the value it was created with.
    uint64 public exitGrace;
    /// @notice True while no new project can be created.
    bool public paused;

    /// @notice The implementation a project was cloned from. Zero for any
    ///         address this factory did not create.
    mapping(address => address) public implementationOf;
    /// @notice Number of projects each caller has created here.
    mapping(address => uint256) public createNonce;
    uint256 public projectCount;

    event ProjectCreated(
        address indexed project,
        address indexed artist,
        address indexed creator,
        address renderer,
        address implementation
    );
    event ImplementationSet(address indexed previous, address indexed implementation);
    event RendererImplementationSet(address indexed previous, address indexed implementation);
    event FeeSet(address indexed feeRecipient, uint16 feeBps);
    event ExitGraceSet(uint64 exitGrace);
    event PausedSet(bool paused);

    error NotAContract(address account);
    error InvalidFee();
    error FactoryPaused();
    /// @dev The terms name a different fee than the factory's current one.
    error FeeMismatch(address feeRecipient, uint16 feeBps);
    error InvalidExitGrace();
    /// @dev The terms name a different exit grace than the factory's current one.
    error ExitGraceMismatch(uint64 exitGrace);

    constructor(
        address owner_,
        address implementation_,
        address rendererImplementation_,
        address feeRecipient_,
        uint16 feeBps_,
        uint64 exitGrace_
    ) Ownable(owner_) {
        _setImplementation(implementation_);
        _setRendererImplementation(rendererImplementation_);
        _setFee(feeRecipient_, feeBps_);
        _setExitGrace(exitGrace_);
        paused = true;
        emit PausedSet(true);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Create
    // ─────────────────────────────────────────────────────────────────────────

    /// @notice Create a project. Anyone can call this for any artist. The
    ///         caller gets no role in the project.
    ///
    ///         `t.feeRecipient`, `t.feeBps` and `t.exitGrace` must equal
    ///         this factory's current settings. Passing them is the
    ///         caller's acknowledgement, and means a change that lands
    ///         first makes this call revert, not go through on settings
    ///         the caller never saw.
    function create(ITBD.Terms calldata t) external returns (address project, address renderer) {
        if (paused) revert FactoryPaused();
        if (t.feeRecipient != feeRecipient || t.feeBps != feeBps) revert FeeMismatch(feeRecipient, feeBps);
        if (t.exitGrace != exitGrace) revert ExitGraceMismatch(exitGrace);

        address implementation_ = implementation;
        // Namespaced by the caller, so nobody can take the address another
        // caller's next project will get.
        bytes32 salt = keccak256(abi.encode(msg.sender, createNonce[msg.sender]++));
        project = Clones.cloneDeterministic(implementation_, salt);
        renderer = Clones.cloneDeterministic(rendererImplementation, salt);

        implementationOf[project] = implementation_;
        projectCount += 1;
        emit ProjectCreated(project, t.artist, msg.sender, renderer, implementation_);

        // Both calls are to clones made above. Each either initializes fully
        // or reverts, which undoes everything here.
        TBDRenderer(renderer).initialize(project);
        TBD(project).initialize(t, renderer);
    }

    /// @notice True for a project this factory created.
    function isProject(address project) external view returns (bool) {
        return implementationOf[project] != address(0);
    }

    /// @notice The address `creator`'s next project will get, with the
    ///         current implementation.
    function predict(address creator) external view returns (address project) {
        bytes32 salt = keccak256(abi.encode(creator, createNonce[creator]));
        return Clones.predictDeterministicAddress(implementation, salt);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Owner. Every setting here applies to later projects only.
    // ─────────────────────────────────────────────────────────────────────────

    /// @notice Point new projects at a new token implementation. It must
    ///         take the same `initialize` call. Existing projects keep the
    ///         code they were created with.
    function setImplementation(address implementation_) external onlyOwner {
        _setImplementation(implementation_);
    }

    /// @notice Point new projects at a new stock renderer implementation.
    function setRendererImplementation(address rendererImplementation_) external onlyOwner {
        _setRendererImplementation(rendererImplementation_);
    }

    /// @notice Set the fee for new projects. A project's own fee is fixed
    ///         when it is created.
    function setFee(address feeRecipient_, uint16 feeBps_) external onlyOwner {
        _setFee(feeRecipient_, feeBps_);
    }

    /// @notice Set how long exits stay open after `complete`, for new
    ///         projects. A project's own grace is fixed when it is created.
    function setExitGrace(uint64 exitGrace_) external onlyOwner {
        _setExitGrace(exitGrace_);
    }

    /// @notice Stop or resume creating projects. Existing ones are untouched.
    function setPaused(bool paused_) external onlyOwner {
        paused = paused_;
        emit PausedSet(paused_);
    }

    function _setImplementation(address implementation_) internal {
        if (implementation_.code.length == 0) revert NotAContract(implementation_);
        emit ImplementationSet(implementation, implementation_);
        implementation = implementation_;
    }

    function _setRendererImplementation(address rendererImplementation_) internal {
        if (rendererImplementation_.code.length == 0) revert NotAContract(rendererImplementation_);
        emit RendererImplementationSet(rendererImplementation, rendererImplementation_);
        rendererImplementation = rendererImplementation_;
    }

    function _setFee(address feeRecipient_, uint16 feeBps_) internal {
        if (feeBps_ > MAX_FEE_BPS) revert InvalidFee();
        if (feeBps_ != 0 && feeRecipient_ == address(0)) revert InvalidFee();
        feeRecipient = feeRecipient_;
        feeBps = feeBps_;
        emit FeeSet(feeRecipient_, feeBps_);
    }

    function _setExitGrace(uint64 exitGrace_) internal {
        if (exitGrace_ > MAX_EXIT_GRACE) revert InvalidExitGrace();
        exitGrace = exitGrace_;
        emit ExitGraceSet(exitGrace_);
    }
}
