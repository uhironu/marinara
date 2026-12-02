# Working rules

## Delegation
- Hand broad repo searches to `Explore` (structure) or `grep` (call sites), and test/build/lint runs to `test-runner`. These run on Haiku to keep the main context small.
- Do quick, targeted lookups (one known file, one obvious symbol) yourself — don't delegate those.
- Code edits, reviewing the diff, and judgment calls stay in the main session.

## Advisor
- Consult the advisor before locking in a plan, when the same error shows up twice, and before declaring a task done.
