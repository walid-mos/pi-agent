---
name: bend
description: Our rules for Bend 2 - what a law must guarantee and how its proof stays tied to the code the application runs. Use when writing, changing, or reviewing Bend code, laws, specifications, or proofs, when integrating generated Bend code, or when choosing a feature invariant to prove with Bend, even for a one-line change.
---

# Bend: laws and proofs for production code

Use the project's Bend version and read `bend guide` for syntax and proof techniques. If the compiler is unavailable, use the [official guide](https://github.com/bendlang/bend/blob/main/guide/GUIDE.md) to draft the laws and report the proof check as pending.

## State the contract

- Start with the behavior the user relies on. Name a concrete bad implementation or past regression that each law must reject, and a valid case that must still succeed. For a decision, cover acceptance as well as rejection so an implementation that refuses everything cannot satisfy the contract.
- State the law over the function the application runs. Put any helper that defines what counts as correct in the specification, where a change to the implementation cannot silently weaken the contract. Keep accepted laws and specification helpers intact when fixing a failed proof. A change in intended behavior calls for an explicit contract change.

## Check what ships

- Run the project's proof gate. For Bend's separate kernel check, run `bend <proof-file> --verdict` and confirm `ALL PROOFS CHECK`. If you can reconstruct a known regression, put it back in a scratch copy and confirm the corresponding law fails for the expected reason.
- When the application imports generated code, regenerate it from the proven source and check that the shipped artifact matches. Exercise the application's normal entry point to check how it supplies inputs and uses the result. Report the laws checked, the counterexample rejected, and the integration behavior exercised.

For a worked example, read `proofs/checkpoint/laws.bend` in the Pi agent configuration repository. Its background checkpoint decision covers both a valid candidate below the threshold and an oversized candidate that must be rejected. From that repository root, run `sh proofs/checkpoint/check-policy.sh` to check the laws and compare the JavaScript Pi imports with Bend's output.
