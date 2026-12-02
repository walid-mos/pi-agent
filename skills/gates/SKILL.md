---
name: gates
description: Our rules for running a project's gates - the lint, format, compile or typecheck, test and build commands that say whether a change may be pushed or opened as a pull request. Use when the development of a change is finished, when running a project's lint, format check, compile or typecheck (`tsc`, `cargo check`), tests or build to check a change, before a push or a pull request, when a gate fails, and when a skill or a plan says "run the gates", even for a one-line change. Which gates a project has is that project's own matter.
---

# Gates: a project's checks, run at the end of a change

A project's gates are the commands that decide whether a change may go on. The usual kinds:

- lint;
- format, in its check mode, which reports and rewrites nothing;
- compile or typecheck (`tsc`, `cargo check`);
- tests;
- build, where building is what reveals the errors (an Astro site, for example).

Which of them a project has, and their commands, come from the project (its `AGENTS.md`, its skill, its scripts): a
kind the project does not have is not added.

- Run the gates once the development of a change is finished, on its final code, before it is pushed. A commit gets
  only the fast checks the global `AGENTS.md` names, so that committing as you go stays quick. The gates validate one part of the code's quality (its form, its types, what the tests cover): green gates do not
  show that the change does what was asked, which is shown by running it, as the `verification` skill says.
- Start a project's gates together, never one after the other: they do not depend on each other, so running them in
  turn only adds their durations.
- They are slow commands: run them as the `herdr` skill says, which also says how much to start at once on this
  machine.
- A failing gate is fixed in the code, never in what judges it: a rule disabled, a suppression comment, a threshold
  lowered, a file excluded, a step removed from the CI, a test changed outside the cases the `tests` skill allows.
  A change that can alter its own check has no check. When the gate itself is wrong, changing it is a commit of its
  own, named in your report.
- After three rounds of fixing with the same gate still failing, stop and tell the user: the gate, its output and
  what each round tried. A fourth round on the same idea rarely differs, and a person is what the failure calls for.
