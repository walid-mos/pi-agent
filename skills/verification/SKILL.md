---
name: verification
description: Our rules for showing that a change works - running the changed thing the way its user reaches it, what counts as evidence in a report, and the `verify` skill each project keeps to say how it is started and driven. Use when a change to what a program does is finished, before saying that it works, is done or is fixed, before committing or handing over such a change, when a project gives an agent no way to run it end to end, and when creating or changing a project's `verify` skill, even for a one-line change. Lint, typecheck, tests and build stay with `gates`; driving a browser stays with `web`; a refused or failing test stays with `tests`.
---

# Verification: a change is shown working by running it

Green gates say the code is well formed and that the existing tests pass, never that the change does what was
asked: a feature can be broken with every test green. And new code gets no test during implementation (global
`AGENTS.md`), so running the change is the only proof it has before validation.

## Run the change

- Run the changed thing the way its user reaches it: a page in a browser (the `web` skill), an endpoint with a real
  request to the service started locally, a command with real arguments, a library through the program that
  consumes it. Reading the diff again, or importing the module without calling it, shows nothing.
- Exercise the behaviour that changed, then one input it must refuse. "It starts" is not the change.
- A change meant to keep behaviour identical (a refactor, a migration, an upgrade) is shown by comparing: the same
  inputs through the code before and after, and outputs that are equal or differ only where intended.
- When what you see is wrong, fix and run again. After three rounds with the same failure, stop and tell the user
  what you ran, what you saw and what each round tried: a fourth round on the same idea rarely differs.

## Runtime and data

- Use real dependencies on the exercised path. Start with the project's local stack, then use its designated
  dev or test services or the provider's sandbox. Keep verification out of production. If a required dependency
  is unavailable, report the failed step and what will unblock it. Continue independent checks.
- Use authorised data from the actual source for claims about that source or its integration. For a state the
  scenario needs, create the smallest fixture in an owned test resource through the existing application or seed
  path. Verify the setup by reading it back. Scope writes to the run and clean up its resources. Seed inputs before
  the behaviour under test so the app still has to produce the result.
- Use a substitute only as a last resort when the scenario cannot be exercised safely with real dependencies. Tell
  the user why the real scenario is unavailable, what you would replace, and what the check could prove. Wait for
  their explicit approval before using the substitute. Record the exception and the unverified behaviour in the evidence.

## Evidence

Record the exercised revision, environment, dependencies and data setup, the replay steps and the observed result.
Attach the assertion output, response or capture that shows the result. Report each missing check as "not run"
with its reason.

## The project's `verify` skill

How a project is started and driven is knowledge of that project: it lives in a skill named `verify`, in the
project's own skills directory, written as the `harness` skill says.

- It holds exact commands: what starts the program and what it depends on (a database, the secrets, as the
  `infisical` skill says), the line of output or the address that shows it is ready, how each main flow is reached
  (the address, the account, the command), and what stops it.
- Read it before running a project's change. Where a command of it fails, fix the skill in the same change.
- A project without one, where you had to work out how to run it: write the skill from the commands that worked in
  this session, and name it in your report. In a repository we did not start (a client's, a fork), propose it to
  the user first.
