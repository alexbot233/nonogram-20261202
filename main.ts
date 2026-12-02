/**
 * Nonogram solver for make.fun nonogram-solver-01.
 * Deterministic DFS with O(K*L) line solving and trail-based undo.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

type Grid = Int8Array;
type Clue = number[];
type Puzzle = { w: number; h: number; rows: Clue[]; cols: Clue[] };

function parsePuzzle(text: string): Puzzle {
  const lines = text.replace(/\r\n/g, '\n').trimEnd().split('\n');
  const [w, h] = lines[0]!.trim().split(/\s+/).map(Number);
  const parseClue = (l: string): Clue => {
    const t = (l ?? '').trim();
    if (t === '' || t === '0') return [];
    return t.split(/\s+/).map(Number);
  };
  const rows: Clue[] = new Array(h);
  for (let i = 0; i < h; i++) rows[i] = parseClue(lines[1 + i] ?? '0');
  const cols: Clue[] = new Array(w);
  for (let i = 0; i < w; i++) cols[i] = parseClue(lines[1 + h + i] ?? '0');
  return { w, h, rows, cols };
}

function sameClue(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function lineClueFromGrid(g: Grid, off: number, stride: number, len: number): number[] {
  const out: number[] = [];
  let run = 0;
  for (let i = 0; i < len; i++) {
    const c = g[off + i * stride]!;
    if (c === FILLED) run++;
    else if (run > 0) { out.push(run); run = 0; }
  }
  if (run > 0) out.push(run);
  return out;
}

function verify(p: Puzzle, g: Grid): boolean {
  for (let y = 0; y < p.h; y++) {
    if (!sameClue(lineClueFromGrid(g, y * p.w, 1, p.w), p.rows[y]!)) return false;
  }
  for (let x = 0; x < p.w; x++) {
    if (!sameClue(lineClueFromGrid(g, x, p.w, p.h), p.cols[x]!)) return false;
  }
  return true;
}

type Status = 'solved' | 'stuck' | 'contradiction';

class LineBuf {
  emptyBefore: Int32Array;
  filledBefore: Int32Array;
  fwd: Uint8Array;
  bwd: Uint8Array;
  canEmpty: Uint8Array;
  fillMark: Int32Array;
  constructor(maxL: number) {
    const maxK = maxL;
    this.emptyBefore = new Int32Array(maxL + 1);
    this.filledBefore = new Int32Array(maxL + 1);
    this.fwd = new Uint8Array((maxK + 1) * (maxL + 1));
    this.bwd = new Uint8Array((maxK + 1) * (maxL + 2));
    this.canEmpty = new Uint8Array(maxL);
    this.fillMark = new Int32Array(maxL + 1);
  }
}

const COUNT_CAP = 1e15;

class CountBuf {
  emptyBefore: Int32Array;
  filledBefore: Int32Array;
  fwd: Float64Array;
  bwd: Float64Array;
  constructor(maxL: number) {
    const maxK = maxL;
    const sz = (maxK + 1) * (maxL + 2);
    this.emptyBefore = new Int32Array(maxL + 1);
    this.filledBefore = new Int32Array(maxL + 1);
    this.fwd = new Float64Array(sz);
    this.bwd = new Float64Array(sz);
  }
}

// O(K*L) line solver: forward/backward reachability DP.
// Returns false on contradiction. Writes deduced line into outLine (UNKNOWN/FILLED/EMPTY).
function solveLine(line: Int8Array, L: number, clue: number[], outLine: Int8Array, lb: LineBuf): boolean {
  const k = clue.length;
  const { emptyBefore, filledBefore, fwd, bwd, canEmpty, fillMark } = lb;

  emptyBefore[0] = 0;
  filledBefore[0] = 0;
  for (let i = 0; i < L; i++) {
    const v = line[i]!;
    emptyBefore[i + 1] = emptyBefore[i]! + (v === EMPTY ? 1 : 0);
    filledBefore[i + 1] = filledBefore[i]! + (v === FILLED ? 1 : 0);
  }
  const noEmpty = (a: number, b: number): boolean => emptyBefore[b]! - emptyBefore[a]! === 0;
  const noFilled = (a: number, b: number): boolean => filledBefore[b]! - filledBefore[a]! === 0;

  // Forward DP
  const W1 = L + 1;
  const fwdSize = (k + 1) * W1;
  fwd.fill(0, 0, fwdSize);
  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1]!;
    const base = j * W1;
    const prev = (j - 1) * W1;
    for (let i = 1; i <= L; i++) {
      let ok = fwd[base + i - 1] === 1 && line[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && noEmpty(s, i)) {
        if (j === 1) {
          ok = fwd[s] === 1;
        } else {
          ok = s >= 1 && line[s - 1] !== FILLED && fwd[prev + s - 1] === 1;
        }
      }
      fwd[base + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;

  // Backward DP
  const W2 = L + 2;
  const bwdSize = (k + 1) * W2;
  bwd.fill(0, 0, bwdSize);
  const bwdK = k * W2;
  for (let i = 0; i <= L; i++) bwd[bwdK + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j]!;
    const base = j * W2;
    const next = (j + 1) * W2;
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[base + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && noEmpty(i, e)) {
        if (j === k - 1) {
          ok = bwd[bwdK + e] === 1;
        } else {
          ok = e < L && line[e] !== FILLED && bwd[next + e + 1] === 1;
        }
      }
      bwd[base + i] = ok ? 1 : 0;
    }
  }

  // Deductions
  canEmpty.fill(0, 0, L);
  fillMark.fill(0, 0, L + 1);

  for (let c = 0; c < L; c++) {
    if (line[c] === FILLED) continue;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) {
        canEmpty[c] = 1;
        break;
      }
    }
  }

  for (let j = 0; j < k; j++) {
    const len = clue[j]!;
    const fBase = j * W1;
    const bNext = (j + 1) * W2;
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const leftOk = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[fBase + s - 1] === 1;
      if (!leftOk) continue;
      const e = s + len;
      const rightOk = j === k - 1 ? bwd[bwdK + e] === 1 : e < L && line[e] !== FILLED && bwd[bNext + e + 1] === 1;
      if (!rightOk) continue;
      fillMark[s]!++;
      fillMark[e]!--;
    }
  }

  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c]!;
    const canFill = run > 0;
    const canEmp = canEmpty[c] === 1;
    if (!canFill && !canEmp) return false;
    const nv = canFill && canEmp ? UNKNOWN : canFill ? FILLED : EMPTY;
    const old = line[c]!;
    if (old !== UNKNOWN && old !== nv) return false;
    outLine[c] = nv;
  }
  return true;
}

// Count-based line solver: computes arrangement counts.
// Returns total arrangement count (0 = contradiction). Writes per-cell filled-arrangement
// count into filledCounts[0..L-1] (clamped to COUNT_CAP). Used for branching heuristics.
function countLine(line: Int8Array, L: number, clue: number[], cb: CountBuf, filledCounts: Float64Array): number {
  const k = clue.length;
  const { emptyBefore, filledBefore, fwd, bwd } = cb;

  emptyBefore[0] = 0;
  filledBefore[0] = 0;
  for (let i = 0; i < L; i++) {
    const v = line[i]!;
    emptyBefore[i + 1] = emptyBefore[i]! + (v === EMPTY ? 1 : 0);
    filledBefore[i + 1] = filledBefore[i]! + (v === FILLED ? 1 : 0);
  }
  const noEmpty = (a: number, b: number): boolean => emptyBefore[b]! - emptyBefore[a]! === 0;
  const noFilled = (a: number, b: number): boolean => filledBefore[b]! - filledBefore[a]! === 0;

  const W = L + 2;
  const size = (k + 1) * W;
  fwd.fill(0, 0, size);
  bwd.fill(0, 0, size);

  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1]!;
    const base = j * W;
    const prev = (j - 1) * W;
    for (let i = 1; i <= L; i++) {
      let cnt = 0;
      if (line[i - 1] !== FILLED) {
        const v = fwd[base + i - 1]!;
        if (v > 0) cnt += v;
      }
      const s = i - len;
      if (s >= 0 && noEmpty(s, i)) {
        if (j === 1) {
          const v = fwd[s]!;
          if (v > 0) cnt += v;
        } else if (s >= 1 && line[s - 1] !== FILLED) {
          const v = fwd[prev + s - 1]!;
          if (v > 0) cnt += v;
        }
      }
      fwd[base + i] = cnt > COUNT_CAP ? COUNT_CAP : cnt;
    }
  }

  const total = fwd[k * W + L]!;
  if (total === 0) {
    filledCounts.fill(0, 0, L);
    return 0;
  }

  const bwdK = k * W;
  for (let i = 0; i <= L; i++) bwd[bwdK + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j]!;
    const base = j * W;
    const next = (j + 1) * W;
    for (let i = L - 1; i >= 0; i--) {
      let cnt = 0;
      if (line[i] !== FILLED) {
        const v = bwd[base + i + 1]!;
        if (v > 0) cnt += v;
      }
      const e = i + len;
      if (e <= L && noEmpty(i, e)) {
        if (j === k - 1) {
          const v = bwd[bwdK + e]!;
          if (v > 0) cnt += v;
        } else if (e < L && line[e] !== FILLED) {
          const v = bwd[next + e + 1]!;
          if (v > 0) cnt += v;
        }
      }
      bwd[base + i] = cnt > COUNT_CAP ? COUNT_CAP : cnt;
    }
  }

  // Filled counts per cell via difference array over block placements.
  filledCounts.fill(0, 0, L + 1);
  for (let j = 0; j < k; j++) {
    const len = clue[j]!;
    const fBase = j * W;
    const bNext = (j + 1) * W;
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const leftOk = j === 0 ? fwd[s]! > 0 : s >= 1 && line[s - 1] !== FILLED && fwd[fBase + s - 1]! > 0;
      if (!leftOk) continue;
      const e = s + len;
      const rightOk = j === k - 1 ? bwd[bwdK + e]! > 0 : e < L && line[e] !== FILLED && bwd[bNext + e + 1]! > 0;
      if (!rightOk) continue;
      const leftCount = j === 0 ? fwd[s]! : fwd[fBase + s - 1]!;
      const rightCount = j === k - 1 ? bwd[bwdK + e]! : bwd[bNext + e + 1]!;
      let pc = leftCount * rightCount;
      if (pc > COUNT_CAP) pc = COUNT_CAP;
      filledCounts[s] = filledCounts[s]! + pc;
      filledCounts[e] = filledCounts[e]! - pc;
    }
  }

  let run = 0;
  for (let c = 0; c < L; c++) {
    run += filledCounts[c]!;
    if (run < 0) run = 0;
    if (run > COUNT_CAP) run = COUNT_CAP;
    filledCounts[c] = run;
  }
  return total;
}

class Ctx {
  w: number; h: number;
  rowBuf: Int8Array; rowOut: Int8Array;
  colBuf: Int8Array; colOut: Int8Array;
  rowDirty: Uint8Array; colDirty: Uint8Array;
  lbRow: LineBuf; lbCol: LineBuf;
  cbRow: CountBuf; cbCol: CountBuf;
  rowCounts: Float64Array[]; colCounts: Float64Array[];
  rowTot: Float64Array; colTot: Float64Array;
  rowCountDirty: Uint8Array; colCountDirty: Uint8Array;
  filledCountTmp: Float64Array;
  trail: Int32Array;
  trailTop: number;
  constructor(w: number, h: number) {
    this.w = w; this.h = h;
    this.rowBuf = new Int8Array(w); this.rowOut = new Int8Array(w);
    this.colBuf = new Int8Array(h); this.colOut = new Int8Array(h);
    this.rowDirty = new Uint8Array(h); this.colDirty = new Uint8Array(w);
    this.lbRow = new LineBuf(w); this.lbCol = new LineBuf(h);
    this.cbRow = new CountBuf(w); this.cbCol = new CountBuf(h);
    this.rowCounts = new Array(h);
    for (let i = 0; i < h; i++) this.rowCounts[i] = new Float64Array(w);
    this.colCounts = new Array(w);
    for (let i = 0; i < w; i++) this.colCounts[i] = new Float64Array(h);
    this.rowTot = new Float64Array(h);
    this.colTot = new Float64Array(w);
    this.rowCountDirty = new Uint8Array(h);
    this.colCountDirty = new Uint8Array(w);
    this.filledCountTmp = new Float64Array(Math.max(w, h) + 1);
    this.trail = new Int32Array(w * h);
    this.trailTop = 0;
  }
}

function trailSet(g: Grid, ctx: Ctx, idx: number, val: number): void {
  g[idx] = val;
  ctx.trail[ctx.trailTop++] = idx;
  ctx.rowCountDirty[Math.floor(idx / ctx.w)] = 1;
  ctx.colCountDirty[idx % ctx.w] = 1;
}

function markCountDirty(ctx: Ctx, cell: number): void {
  ctx.rowCountDirty[Math.floor(cell / ctx.w)] = 1;
  ctx.colCountDirty[cell % ctx.w] = 1;
}

function markAllCountDirty(ctx: Ctx): void {
  ctx.rowCountDirty.fill(1);
  ctx.colCountDirty.fill(1);
}

function trailRestore(g: Grid, ctx: Ctx, mark: number): void {
  while (ctx.trailTop > mark) {
    const idx = ctx.trail[--ctx.trailTop]!;
    g[idx] = UNKNOWN;
    ctx.rowCountDirty[Math.floor(idx / ctx.w)] = 1;
    ctx.colCountDirty[idx % ctx.w] = 1;
  }
}

function propagate(p: Puzzle, g: Grid, budget: { rem: number }, ctx: Ctx): Status {
  const { w, h, rows, cols } = p;
  const { rowDirty, colDirty, rowBuf, rowOut, colBuf, colOut, lbRow, lbCol } = ctx;
  let more = true;
  while (more) {
    if (budget.rem <= 0) return 'stuck';
    more = false;
    for (let y = 0; y < h; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      const off = y * w;
      let unknown = 0;
      for (let x = 0; x < w; x++) { const v = g[off + x]!; rowBuf[x] = v; if (v === UNKNOWN) unknown++; }
      if (unknown === 0) continue;
      if (budget.rem <= 0) return 'stuck';
      budget.rem--;
      if (!solveLine(rowBuf, w, rows[y]!, rowOut, lbRow)) return 'contradiction';
      for (let x = 0; x < w; x++) {
        const nv = rowOut[x]!;
        if (nv !== rowBuf[x]) {
          if (rowBuf[x] !== UNKNOWN) return 'contradiction';
          trailSet(g, ctx, off + x, nv);
          colDirty[x] = 1;
          ctx.colCountDirty[x] = 1;
          more = true;
        }
      }
      ctx.rowCountDirty[y] = 1;
    }
    for (let x = 0; x < w; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unknown = 0;
      for (let y = 0; y < h; y++) { const v = g[y * w + x]!; colBuf[y] = v; if (v === UNKNOWN) unknown++; }
      if (unknown === 0) continue;
      if (budget.rem <= 0) return 'stuck';
      budget.rem--;
      if (!solveLine(colBuf, h, cols[x]!, colOut, lbCol)) return 'contradiction';
      for (let y = 0; y < h; y++) {
        const nv = colOut[y]!;
        if (nv !== colBuf[y]) {
          if (colBuf[y] !== UNKNOWN) return 'contradiction';
          trailSet(g, ctx, y * w + x, nv);
          rowDirty[y] = 1;
          ctx.rowCountDirty[y] = 1;
          more = true;
        }
      }
      ctx.colCountDirty[x] = 1;
    }
  }
  return statusFromGrid(p, g);
}

function statusFromGrid(p: Puzzle, g: Grid): Status {
  for (let i = 0; i < g.length; i++) if (g[i] === UNKNOWN) return 'stuck';
  return verify(p, g) ? 'solved' : 'contradiction';
}

function markAllDirty(ctx: Ctx): void {
  ctx.rowDirty.fill(1);
  ctx.colDirty.fill(1);
  ctx.rowCountDirty.fill(1);
  ctx.colCountDirty.fill(1);
}

function lineSolveAll(p: Puzzle, g: Grid, budget: { rem: number }, ctx: Ctx): Status {
  markAllDirty(ctx);
  return propagate(p, g, budget, ctx);
}

function lineSolveFromCell(p: Puzzle, g: Grid, budget: { rem: number }, ctx: Ctx, cell: number): Status {
  ctx.rowDirty.fill(0);
  ctx.colDirty.fill(0);
  ctx.rowDirty[Math.floor(cell / p.w)] = 1;
  ctx.colDirty[cell % p.w] = 1;
  return propagate(p, g, budget, ctx);
}

function ensureRowCount(p: Puzzle, g: Grid, ctx: Ctx, y: number): boolean {
  if (!ctx.rowCountDirty[y]) return ctx.rowTot[y]! > 0;
  ctx.rowCountDirty[y] = 0;
  const { w } = p;
  const off = y * w;
  const line = ctx.rowBuf;
  for (let x = 0; x < w; x++) line[x] = g[off + x]!;
  const fc = ctx.rowCounts[y]!;
  const total = countLine(line, w, p.rows[y]!, ctx.cbRow, fc);
  ctx.rowTot[y] = total;
  return total > 0;
}

function ensureColCount(p: Puzzle, g: Grid, ctx: Ctx, x: number): boolean {
  if (!ctx.colCountDirty[x]) return ctx.colTot[x]! > 0;
  ctx.colCountDirty[x] = 0;
  const { w, h } = p;
  const line = ctx.colBuf;
  for (let y = 0; y < h; y++) line[y] = g[y * w + x]!;
  const fc = ctx.colCounts[x]!;
  const total = countLine(line, h, p.cols[x]!, ctx.cbCol, fc);
  ctx.colTot[x] = total;
  return total > 0;
}

function applyCountDeductions(p: Puzzle, g: Grid, ctx: Ctx): boolean {
  // Apply certain deductions from cached counts. Returns false on contradiction.
  // Only apply when counts are clean; caller should ensure counts.
  const { w, h } = p;
  let any = false;
  for (let y = 0; y < h; y++) {
    const total = ctx.rowTot[y]!;
    if (total <= 0) return false;
    const fc = ctx.rowCounts[y]!;
    const off = y * w;
    for (let x = 0; x < w; x++) {
      if (g[off + x] !== UNKNOWN) continue;
      const f = fc[x]!;
      if (f === total) {
        trailSet(g, ctx, off + x, FILLED);
        ctx.colDirty[x] = 1; ctx.colCountDirty[x] = 1; ctx.rowDirty[y] = 1; ctx.rowCountDirty[y] = 1;
        any = true;
      } else if (f === 0) {
        trailSet(g, ctx, off + x, EMPTY);
        ctx.colDirty[x] = 1; ctx.colCountDirty[x] = 1; ctx.rowDirty[y] = 1; ctx.rowCountDirty[y] = 1;
        any = true;
      }
    }
  }
  return true;
}

function branchCell(p: Puzzle, g: Grid, ctx: Ctx, budget: { rem: number }): { cell: number; prefer: number } {
  const { w, h } = p;
  // Recompute dirty counts within a small budget. If budget tight, fall back.
  let countBudget = Math.min(budget.rem, 2000);
  for (let y = 0; y < h; y++) {
    if (!ctx.rowCountDirty[y]) continue;
    if (countBudget <= 0) break;
    countBudget--; budget.rem--;
    if (!ensureRowCount(p, g, ctx, y)) {
      // contradiction - return sentinel handled by caller? just pick any
    }
  }
  for (let x = 0; x < w; x++) {
    if (!ctx.colCountDirty[x]) continue;
    if (countBudget <= 0) break;
    countBudget--; budget.rem--;
    ensureColCount(p, g, ctx, x);
  }

  let best = -1;
  let bestScore = -1;
  let bestPrefer = FILLED;
  let bestTie = 1_000_000_000;

  for (let y = 0; y < h; y++) {
    const total = ctx.rowTot[y]!;
    if (total <= 0) continue;
    const fc = ctx.rowCounts[y]!;
    const off = y * w;
    for (let x = 0; x < w; x++) {
      const idx = off + x;
      if (g[idx] !== UNKNOWN) continue;
      const f = fc[x]!;
      const pFilled = f / total;
      const bias = Math.abs(pFilled - 0.5);
      const prefer = pFilled >= 0.5 ? FILLED : EMPTY;
      // tie-break: higher bias, then lower index
      if (bias > bestScore || (bias === bestScore && idx < bestTie)) {
        bestScore = bias;
        best = idx;
        bestPrefer = prefer;
        bestTie = idx;
      }
    }
  }

  if (best >= 0) return { cell: best, prefer: bestPrefer };

  // Fallback: first unknown with MRV-like scan
  let fb = -1;
  let fbCount = 1_000_000;
  for (let y = 0; y < h; y++) {
    let n = 0, first = -1;
    const off = y * w;
    for (let x = 0; x < w; x++) { if (g[off + x] === UNKNOWN) { n++; if (first < 0) first = off + x; } }
    if (n > 0 && n < fbCount) { fbCount = n; fb = first; if (n === 1) return { cell: fb, prefer: FILLED }; }
  }
  for (let x = 0; x < w; x++) {
    let n = 0, first = -1;
    for (let y = 0; y < h; y++) { const idx = y * w + x; if (g[idx] === UNKNOWN) { n++; if (first < 0) first = idx; } }
    if (n > 0 && n < fbCount) { fbCount = n; fb = first; if (n === 1) return { cell: fb, prefer: FILLED }; }
  }
  return { cell: fb, prefer: FILLED };
}

function applyGuess(p: Puzzle, g: Grid, budget: { rem: number }, ctx: Ctx, cell: number, value: number): Status {
  trailSet(g, ctx, cell, value);
  return lineSolveFromCell(p, g, budget, ctx, cell);
}

function search(p: Puzzle, g: Grid, budget: { rem: number }, ctx: Ctx): Status {
  if (budget.rem <= 0) return 'stuck';
  const st = statusFromGrid(p, g);
  if (st !== 'stuck') return st;

  const pick = branchCell(p, g, ctx, budget);
  const cell = pick.cell;
  if (cell < 0) return verify(p, g) ? 'solved' : 'contradiction';

  const v1 = pick.prefer;
  const v2 = v1 === FILLED ? EMPTY : FILLED;
  for (let vi = 0; vi < 2; vi++) {
    const v = vi === 0 ? v1 : v2;
    if (budget.rem <= 0) return 'stuck';
    const mark = ctx.trailTop;
    const r = applyGuess(p, g, budget, ctx, cell, v);
    if (r === 'solved') return 'solved';
    if (r === 'contradiction') {
      trailRestore(g, ctx, mark);
      continue;
    }
    const sr = search(p, g, budget, ctx);
    if (sr === 'solved') return 'solved';
    trailRestore(g, ctx, mark);
    if (sr === 'stuck' && budget.rem <= 0) return 'stuck';
  }
  return budget.rem <= 0 ? 'stuck' : 'contradiction';
}

function rootProbe(p: Puzzle, g: Grid, budget: { rem: number }, ctx: Ctx, cap: number): Status {
  const n = p.w * p.h;
  const snapA = new Int8Array(n);
  const snapB = new Int8Array(n);
  const startUsed = budget.rem;
  const limit = Math.max(0, startUsed - cap);

  while (budget.rem > limit) {
    let progress = false;
    for (let cell = 0; cell < n; cell++) {
      if (g[cell] !== UNKNOWN) continue;
      if (budget.rem <= limit) break;

      // Try FILLED
      const mark0 = ctx.trailTop;
      const rFilled = applyGuess(p, g, budget, ctx, cell, FILLED);
      if (rFilled === 'solved') return 'solved';
      if (rFilled === 'contradiction') {
        trailRestore(g, ctx, mark0);
        trailSet(g, ctx, cell, EMPTY);
        ctx.rowDirty[Math.floor(cell / p.w)] = 1;
        ctx.colDirty[cell % p.w] = 1;
        progress = true;
        continue;
      }
      snapA.set(g);
      trailRestore(g, ctx, mark0);

      if (budget.rem <= limit) break;

      // Try EMPTY
      const mark1 = ctx.trailTop;
      const rEmpty = applyGuess(p, g, budget, ctx, cell, EMPTY);
      if (rEmpty === 'solved') return 'solved';
      if (rEmpty === 'contradiction') {
        trailRestore(g, ctx, mark1);
        trailSet(g, ctx, cell, FILLED);
        ctx.rowDirty[Math.floor(cell / p.w)] = 1;
        ctx.colDirty[cell % p.w] = 1;
        progress = true;
        continue;
      }
      snapB.set(g);
      trailRestore(g, ctx, mark1);

      // Intersection: cells deduced same in both branches
      let any = false;
      for (let i = 0; i < n; i++) {
        if (g[i] !== UNKNOWN) continue;
        const a = snapA[i]!;
        const b = snapB[i]!;
        if (a !== UNKNOWN && a === b) {
          trailSet(g, ctx, i, a);
          ctx.rowDirty[Math.floor(i / p.w)] = 1;
          ctx.colDirty[i % p.w] = 1;
          any = true;
        }
      }
      if (any) progress = true;
    }

    if (!progress) break;
    markAllDirty(ctx);
    const ps = propagate(p, g, budget, ctx);
    if (ps !== 'stuck') return ps;
  }

  // Final propagate to fixpoint after probe loop
  markAllDirty(ctx);
  return propagate(p, g, budget, ctx);
}

function solvePuzzle(p: Puzzle, budget: { rem: number }): { grid: Grid; verified: boolean } {
  const g = new Int8Array(p.w * p.h);
  const ctx = new Ctx(p.w, p.h);

  // 1. PROPAGATE to fixpoint
  let st = lineSolveAll(p, g, budget, ctx);

  // 2. ROOT PROBE LOOP (only at root)
  if (st === 'stuck' && budget.rem > 0) {
    st = rootProbe(p, g, budget, ctx, 200_000);
  }

  // 3. Plain DFS if still stuck
  if (st === 'stuck' && budget.rem > 0) {
    st = search(p, g, budget, ctx);
  }

  if (st === 'solved' && verify(p, g)) return { grid: g, verified: true };
  const final = g.slice();
  for (let i = 0; i < final.length; i++) if (final[i] === UNKNOWN) final[i] = EMPTY;
  return { grid: final, verified: verify(p, final) };
}

function gridToText(p: Puzzle, g: Grid): string {
  let s = '';
  for (let y = 0; y < p.h; y++) {
    const off = y * p.w;
    for (let x = 0; x < p.w; x++) s += g[off + x] === FILLED ? '#' : '.';
    s += '\n';
  }
  return s;
}

function main(): void {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const debug = process.env.NONO_DEBUG === '1';
  const ids = readdirSync(I).filter((n) => !n.startsWith('.')).sort();

  let totalBudget = Number(process.env.NONO_BUDGET ?? '1200000');
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i]!;
    let text: string;
    try { text = readFileSync(join(I, id, 'puzzle.txt'), 'utf8'); } catch { continue; }
    const p = parsePuzzle(text);

    const remaining = ids.length - i;
    const share = Math.max(10_000, Math.floor(totalBudget / remaining));
    const puzzleBudget = { rem: share };

    const t0 = debug ? process.hrtime.bigint() : 0n;
    const res = solvePuzzle(p, puzzleBudget);
    const t1 = debug ? process.hrtime.bigint() : 0n;

    const used = Math.max(0, Math.min(share, share - puzzleBudget.rem));
    totalBudget -= used;
    if (totalBudget < 0) totalBudget = 0;

    if (debug) {
      const ms = Number(t1 - t0) / 1e6;
      const ok = res.verified ? 'OK' : 'BAD';
      console.error(`${id} ${ok} ${p.w}x${p.h} budget=${share} used=${used} rem=${totalBudget} ms=${ms.toFixed(1)}`);
    }

    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), gridToText(p, res.grid));
  }
}

main();
