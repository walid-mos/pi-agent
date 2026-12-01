---
name: verification
description: Our rules for showing that a change works - running the changed thing the way its user reaches it, what counts as evidence in a report, and the `verify` skill each project keeps to say how it is started and driven. Use when a change to what a program does is finished, before saying that it works, is done or is fixed, before committing or handing over such a change, when a project gives an agent no way to run it end to end, and when creating or changing a project's `verify` skill, even for a one-line change. Lint, typecheck, tests and build stay with `gates`; driving a browser stays with `web`; a refused or failing test stays with `tests`.
---

# Verification: a change is shown working by running it

Green gates say the code is well formed and that the existing tests pass, never that the change does what was
asked: a feature can be broken with every test green. And new code gets no test (global `AGENTS.md`), so running the
change is the only proof it has.

## Run the change

- Run the changed thing the way its user reaches it: a page in a browser (the `web` skill), an endpoint with a real
  request to the service started locally, a command with real arguments, a library through the program that
  consumes it. Reading the diff again, or importing the module without calling it, shows nothing.
- Exercise the behaviour that changed, then one input it must refuse. "It starts" is not the change.
- A change meant to keep behaviour identical (a refactor, a migration, an upgrade) is shown by comparing: the same
  inputs through the code before and after, and outputs that are equal or differ only where intended.
- When what you see is wrong, fix and run again. After three rounds with the same failure, stop and tell the user
  what you ran, what you saw and what each round tried: a fourth round on the same idea rarely differs.

## Evidence

The report gives what was run and what was seen: the command and the lines of its output that show the behaviour,
the request and its response, a screenshot or a recording of the screen. A person who was not watching must be able
to check the claim from it. When the change could not be run (no access, no device, a paid service), the report says
"not run" and why, in place of "works".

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
