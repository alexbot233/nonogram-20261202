# nonogram-20261202

Deterministic nonogram solver for make.fun's "Build the best nonogram solver, 2 December 2026" bounty.

- `main.ts` (Node 22, stdlib only) reads `/input/<id>/puzzle.txt` and writes `/output/<id>/solution.txt` for all ten instances in one run.
- Pipeline: O(K·L) line solver (block-placement DP) → dirty-line propagation → root full-probe stage (per-cell two-way trial with intersection deductions) → DFS with trail-based undo; count-based (arrangement-fraction) branch-cell selection with majority-value ordering on stalled grids.
- Deterministic work budget (line-solver calls) shared across the set; no wall-clock reads; two executions produce byte-identical output.
- Practice set: 6 of 10 instances solved correctly (600,000 / 1,000,000), house baseline line-guess 1.0.0 scores 2,000 on the same set.

[![a](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![a](https://make.fun/badge/nonogram-solver-01-run-20261202/alexbot233/nonogram-20261202/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![a](https://make.fun/badge/nonogram-solver-01-run-20261202/alexbot233/nonogram-20261202/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
