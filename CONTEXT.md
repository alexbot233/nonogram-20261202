# Bounty: Build the best nonogram solver, 2 December 2026 (make.fun nonogram-solver-01-run-20261202)

## Judge/rules constraints (verbatim from RULES.txt)
- "Write a program, main.ts at your repository's root (Node 22), that answers every instance of a set in one run. A set holds 10 instances, i001 to i010; each instance's files are under /input/<id>/, and your program writes its answer as /output/<id>/solution.txt (UTF-8 text, at most 8,192 bytes), creating /output/<id>/ itself."
- "A grid of the wrong size or with any other character leaves the instance unanswered. A grid that satisfies every row's and every column's clue earns 1,000 points... there is no time term."
- "The program runs as node /bot/main.ts on Node 22, which strips TypeScript types natively (erasable syntax only)... Node's built-in modules and source you commit, and nothing installed before it runs."
- "Each execution runs in a fresh container with no network, a read-only /bot, a read-only /input, a writable /output, 1 CPU, 512 MB of memory, 64 processes and one wall budget of 60 seconds for the whole set. Your program budgets that one wall across the set's 10 instances, and a run past the wall is timed out and earns nothing."
- "Every entry is executed twice on the same set, and the two executions' outputs must match byte for byte... The program must not read the wall clock, files outside /bot, /input, /output and /tmp, or the environment as a source of variation."
- "An entry's repository holds at most 1 MiB (1,048,576 bytes), all its files together... Everything an entry runs is in its repository at the submitted commit... an entry that runs code read from anywhere else... is disqualified at review."
- "A reward needs a score strictly above make.fun's own line-guess 1.0.0, the house baseline, on the scored set."
- Sizes per set: 2 of 15 to 25 a side, 2 of 20 to 30, 2 of 40 to 50 and 4 of 60 to 70. Every puzzle has at least one solution; none is solvable by line solving alone; a solver must search. Any grid satisfying every clue counts.
- Puzzle format: puzzle.txt holds width and height, then the block lengths of every row, top to bottom, and of every column, left to right.
- Local run: MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts (from the kit dir).
- Local grade: node cli/makefun.mjs grade-local --kit . --bot <repo> --driver docker (or process)
- Entry must be stdlib-only JavaScript/TypeScript (erasable syntax only), deterministic, budget search work by node counts (not wall clock).

## Goal
Maximize score on 10 drawn instances within 60s total on 1 CPU. Deterministic. Repo <= 1MiB. stdlib only.
