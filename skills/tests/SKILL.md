---
name: tests
description: Our rules for automated tests - how the test of a known bug is written and shown able to fail, what a failing test means (the code moved, the behaviour changed on purpose, it failed before, a regression) and what to do in each case, what replaces a mock, and what to do with a flaky test. Use when writing, changing, deleting or reviewing a test, a snapshot or a fixture, when a test fails or passes only some of the time, before changing an expected value, before adding a mock, a retry, a sleep, a longer timeout or a `skip` to a test, and when asked for tests, coverage or TDD, even for a one-line change. Running the suite as a gate stays with `gates`; showing that a change works stays with `verification`.
---

# Tests: written for a known bug, and able to fail

The global `AGENTS.md` (Harmful events) says when a test may be written: only to keep a known bug from coming back.
New code gets none, and is shown working by running it, as the `verification` skill says. Asked for tests of new
code, for coverage or for TDD, say so before writing anything.

## The test of a known bug

1. Reproduce the bug through the public interface, with the input a caller or a user gives. Write one test, named
   after the behaviour that was broken (`refuses an expired claim`).
2. Run it and read the failure: it fails on its assertion, for the bug's reason. A failure of the runner, an import
   or the environment has not reproduced the bug.
3. Fix the code, and run the test again.

- The expected value comes from outside the code: a literal worked out by hand, from the bug report or the
  specification. Never computed with the code's own logic, never copied from what the code printed, never a
  snapshot: all three agree with the bug.
- A test first run after the fix has never been seen failing. Undo the fix (`git stash`), see the test fail, put the
  fix back.
- An isolated unit test may control a clock, randomness or a dependency across its own boundary when that
  dependency's behaviour is outside the assertion. Assert the unit's own behaviour. Use the `verification` skill
  for integration and end-to-end checks, where the dependencies on the exercised path matter.
- When the bug is one case of a rule that must hold for every input (decoding what was encoded gives it back, a
  balance never goes negative), the test may generate its inputs against that rule.

## A failing test

Read the failing assertion and the diff of your change, then act on the first row that holds:

| The failure | Action |
|---|---|
| follows a moved or renamed import, a renamed symbol, or a call signature whose meaning stays | Update the test to follow the code. |
| checks a behaviour your task changed on purpose | Rewrite the expected value from the new requirement, never from what the code returns, and name the test and the behaviour in your report. |
| happens the same way on the base commit | It was failing before: report it, and fix it only when it is in your task. |
| anything else | A regression: fix the code and keep the expectation. |

Never make it pass by another way: an expected value replaced with the current output, a snapshot updated without
reading its diff, a looser assertion, a `skip`.

## A flaky test

A test that passes and fails on the same code is broken, and running it again until it passes teaches everyone that
a red test means "run again". Never retry it, add a sleep, lengthen a timeout, widen a tolerance or skip it. Find
what differs between two runs (time, order of tests, state shared between them, an operation not awaited) and fix
that; the test waits on the event the code exposes, never on a delay. When the cause cannot be found, tell the user
what you tried: an existing test is deleted only with their agreement, with the reason in the commit message.
