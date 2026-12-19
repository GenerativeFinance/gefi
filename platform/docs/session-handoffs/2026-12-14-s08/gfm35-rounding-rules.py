"""S08-T14 decision evidence for #1242 (scratch; not committed as engine code).
Common-only stacks: class i holds w_i shares; exact payout = P * w_i / W (exact Fraction).
Compares three whole-unit rules on monotonicity in proceeds, distance from exact and conservation."""
from fractions import Fraction as F
from itertools import product
import math, sys

def hamilton(P, w, ids):  # current rule: floor, then spare units to largest remainder, ties by class id
    W = sum(w); ex = [F(P * x, W) for x in w]; base = [math.floor(e) for e in ex]
    spare = P - sum(base)
    order = sorted(range(len(w)), key=lambda i: (-(ex[i] - base[i]), ids[i]))
    for i in order[:spare]: base[i] += 1
    return base

def webster(P, w, ids):  # Sainte-Lague divisor method, built incrementally: house-monotone by construction
    a = [0] * len(w)
    for _ in range(P):
        i = max(range(len(w)), key=lambda i: (F(w[i], 2 * a[i] + 1), [-ord(c) for c in ids[i]]))
        a[i] += 1
    return a

def quota(P, w, ids):  # Balinski-Young quota method: house-monotone and within quota (floor/ceil of exact)
    a = [0] * len(w); W = sum(w)
    for h in range(1, P + 1):
        elig = [i for i in range(len(w)) if a[i] < F(h * w[i], W)]   # upper quota not yet reached
        i = max(elig, key=lambda i: (F(w[i], a[i] + 1), [-ord(c) for c in ids[i]]))
        a[i] += 1
    return a

def evaluate(rule, stacks, Pmax):
    falls = []; worst = F(0); scen = 0
    for w in stacks:
        ids = [chr(97 + i) for i in range(len(w))]; W = sum(w); prev = None
        for P in range(Pmax + 1):
            a = rule(P, w, ids); scen += 1
            assert sum(a) == P
            worst = max(worst, max(abs(a[i] - F(P * w[i], W)) for i in range(len(w))))
            if prev is not None and any(x < y for x, y in zip(a, prev)): falls.append((tuple(w), P - 1, P))
            prev = a
    return scen, falls, worst

if __name__ == "__main__":
    stacks = [w for n in (2, 3, 4) for w in product(range(1, 8), repeat=n) if sorted(w) == list(w)]  # weights 1..7, 2-4 classes, nondecreasing
    Pmax = int(sys.argv[1]) if len(sys.argv) > 1 else 60
    print(f"{len(stacks)} common-only stacks (2-4 classes, weights 1..7), proceeds 0..{Pmax} minor units")
    for name, rule in (("current largest remainder", hamilton), ("Webster divisor", webster), ("quota method", quota)):
        scen, falls, worst = evaluate(rule, stacks, Pmax)
        print(f"{name:28s} scenarios={scen} falls={len(falls)} stacks_with_fall={len(set(f[0] for f in falls))} max|paid-exact|={worst} ({float(worst):.4f})")
    # The issue's 1:3:3 example at 70,000,003 -> 70,000,004 (only the closed-form current rule is cheap at this scale).
    for P in (70_000_003, 70_000_004): print("1:3:3 current", P, hamilton(P, [1, 3, 3], ["a", "b", "c"]))
    # The same residue at small scale: P = 3 -> 4 (P mod 7 = 3 -> 4).
    for rule in (hamilton, webster, quota): print("1:3:3", rule.__name__, [rule(P, [1, 3, 3], ["a", "b", "c"]) for P in range(0, 15)])
