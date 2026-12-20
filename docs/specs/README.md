# Specs

Each feature has `docs/specs/<slug>.md` (Status, Tracker, change brief, problem/outcome, tasks, ACCEPT), optional `<slug>.plan.md` design sketch, and `<slug>.log.md` build state.

- Tracker local: `Tracker: none`; the file is authoritative.
- `Status: ready` gates planned work; `Status: done` requires the `ACCEPT:` command exit 0 and `verify`.
- Log every task with cost/panel/tokens/wall, `decision | evidence | reversible?` rows, exemplar and a refreshed `## Resume` block.
- Current feature: `hackathon-findr`.
