#!/usr/bin/env python3
"""Formal invariant verification for omarchy-folder using Z3."""
import sys
from z3 import Bool, Int, Real, RealVal, Solver, And, Or, Not, If, sat, unsat


def main():
    # Inv-1: tuckPlacement (same-section) exact post-condition & bounds for ALL N, folderIndex, fromIndex
    # Model: folder at f in [0, N), memberRange = [start, end), widget at src in [0, N).
    # Invariant: after removing src and inserting at idx:
    #   (a) 0 <= idx <= N - 1
    #   (b) new folder index f' = f - 1 if src < f else f
    #   (c) inserted widget at idx lies strictly inside the new member range of f'
    for is_right in (False, True):
        s = Solver()
        N, f, start, end, src = Int("N"), Int("f"), Int("start"), Int("end"), Int("src")
        s.add(N >= 2, f >= 0, f < N, src >= 0, src < N, src != f)
        if not is_right:
            # after: range = [f+1, end), f+1 <= end <= N
            s.add(start == f + 1, end >= f + 1, end <= N)
            s.add(Not(And(src >= start, src < end)))
            idx = If(src < f, end - 1, end)
            f_new = If(src < f, f - 1, f)
            # New member range after removing src (which was outside [f+1, end)):
            # all existing members shift left by 1 if src < f, else stay; new member is placed at far end!
            old_count = end - start
            new_start = f_new + 1
            new_end = new_start + old_count + 1
            post = And(idx >= 0, idx <= N - 1, idx == new_end - 1, idx >= new_start, idx < new_end)
        else:
            # before: range = [start, f), 0 <= start <= f
            s.add(start >= 0, start <= f, end == f)
            s.add(Not(And(src >= start, src < end)))
            idx = If(src < start, start - 1, start)
            f_new = If(src < f, f - 1, f)
            old_count = end - start
            # Existing members shift left by 1 if src < start, then inserting at idx shifts them right by 1 -> f_new shifts right by 1!
            f_after_insert = If(idx <= f_new, f_new + 1, f_new)
            new_start = idx
            new_end = f_after_insert
            post = And(idx >= 0, idx <= N - 1, new_end - new_start == old_count + 1, idx >= new_start, idx < new_end)
        s.add(Not(post))
        assert s.check() == unsat, f"Counterexample in tuckPlacement (right={is_right}): {s.model()}"
    print("[PROVED UNSAT] Inv-1: tuckPlacement() preserves bounds and lands at the far end of the folder's member range in both directions")

    # Inv-2: untuckPlacement exact post-condition: widget lands immediately on the outer side of folder
    for is_right in (False, True):
        s = Solver()
        N, f, start, end, src = Int("N"), Int("f"), Int("start"), Int("end"), Int("src")
        s.add(N >= 2, f >= 0, f < N, src >= start, src < end)
        if not is_right:
            s.add(start == f + 1, end > start, end <= N)
        else:
            s.add(start >= 0, start < f, end == f)
        idx = f
        f_after_rm = If(src < f, f - 1, f)
        f_after_ins = If(idx <= f_after_rm, f_after_rm + 1, f_after_rm)
        # Outer side: left/center -> idx == f_after_ins - 1; right -> idx == f_after_ins + 1
        expected_outer = (idx == f_after_ins - 1) if not is_right else (idx == f_after_ins + 1)
        s.add(Not(And(idx >= 0, idx <= N - 1, expected_outer)))
        assert s.check() == unsat, f"Counterexample in untuckPlacement (right={is_right}): {s.model()}"
    print("[PROVED UNSAT] Inv-2: untuckPlacement() always places the widget immediately outside the folder on its outer side")

    # Inv-3: revealOpacity bounds [0, 1], endpoints (0->0, 1->1), monotonicity in reveal, and wave ordering (o1 <= o2 => op1 >= op2)
    s = Solver()
    r1, r2, o1, o2, cnt = Real("r1"), Real("r2"), Real("o1"), Real("o2"), Real("cnt")
    spread = RealVal("0.35")
    clamp01 = lambda x: If(x <= 0, RealVal(0), If(x >= 1, RealVal(1), x))
    def op(r, o):
        rc = clamp01(r)
        st = (o / (cnt - 1)) * spread
        return clamp01((rc - st) / (1 - spread))
    s.add(cnt >= 2, o1 >= 0, o1 <= cnt - 1, o2 >= 0, o2 <= cnt - 1, r1 <= r2, o1 <= o2)
    v1 = op(r1, o1)
    v2 = op(r2, o1)
    w1 = op(r1, o1)
    w2 = op(r1, o2)
    inv = And(
        v1 >= 0, v1 <= 1,
        op(RealVal(0), o1) == 0,
        op(RealVal(1), o1) == 1,
        v1 <= v2,      # monotone in reveal
        w1 >= w2,      # inner widget fades in >= outer widget
    )
    s.add(Not(inv))
    assert s.check() == unsat, f"Counterexample in revealOpacity: {s.model()}"
    print("[PROVED UNSAT] Inv-3: revealOpacity() is bounded in [0,1], exact at 0/1, monotone in reveal, and inner-first in order")

    # Inv-4: closeChoice() always picks the nearest choice in {0, 4, 8, 20} for all clamped seconds in [0, 600]
    s = Solver()
    sec = Int("sec")
    s.add(sec >= 0, sec <= 600)
    abs_ = lambda x: If(x >= 0, x, -x)
    d0, d4, d8, d20 = abs_(sec - 0), abs_(sec - 4), abs_(sec - 8), abs_(sec - 20)
    # Match sequential strict `<` tie-breaker in closeChoice()
    best_d = d0
    best_v = Int("c0")
    # Express picked distance directly
    pick = If(d20 < If(d8 < If(d4 < d0, d4, d0), d8, If(d4 < d0, d4, d0)),
              d20,
              If(d8 < If(d4 < d0, d4, d0), d8, If(d4 < d0, d4, d0)))
    s.add(Or(pick > d0, pick > d4, pick > d8, pick > d20))
    assert s.check() == unsat
    print("[PROVED UNSAT] Inv-4: closeChoice() always minimizes |choice - autoCloseSeconds(v)| over {0, 4, 8, 20}")

    return 0


if __name__ == "__main__":
    sys.exit(main())
