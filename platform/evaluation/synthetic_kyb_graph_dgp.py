"""Synthetic KYB ownership population for the GF-M15 experiment (#128).

Each case is one subject organisation with a declared ownership graph and the records and
ownership reports that several sources would hold about it. Every number comes from the seeded
Python generator; there is no other source of randomness.

What a case contains (shares and probabilities are in PARAMS):
* a true ownership tree of depth 1-3 with 1-3 owners per organisation, persons and organisations;
  some organisations have no declared owners, some owner sets sum to less than 100%, and a person
  can own through several paths;
* occasional cycles: an organisation is partly owned by an organisation it already owns into;
* each entity appears as 1-3 records from a registry, a filing and an onboarding document, with
  name variants (dropped generic word, typo, transliteration, word order, case, legal-form spelling)
  and, for organisations, registry identifiers in varying formats;
* decoys that are not in the graph: the same name in another jurisdiction, the same name with a
  different identifier in the same registry, a similar name, and a person with an identical name;
* reporting artefacts: a second report of an edge with a different share (conflict), a stale
  report of a former holder that over-allocates an organisation, and control edges;
* late items: records and reports observed after the information cutoff.

`truth` holds the entity of every record, the true shareholding edges in basis points, which
reports are artefacts, and the case-level flags the experiment scores against.
"""
from __future__ import annotations

import random
from datetime import date, timedelta

VERSION = "synthetic-kyb-graph-dgp-1.0.0"

PARAMS = {
    "jurisdictions": {
        "GB": [["Ltd", "Limited", "Ltd."], ["PLC", "plc"]],
        "DE": [["GmbH"], ["AG"]],
        "FR": [["SA", "S.A."], ["SAS"]],
        "US": [["Inc", "Inc.", "Incorporated"], ["LLC"]],
    },
    "legalFormTokens": ["ag", "gmbh", "inc", "incorporated", "limited", "llc", "ltd", "plc", "sa", "sas"],
    "syllables": ["al", "bren", "cor", "dun", "el", "fair", "gal", "hart", "ion", "kel", "lum", "mar", "nor",
                  "ost", "pel", "quin", "ros", "sel", "tam", "ver", "wyn"],
    "generic": ["Holdings", "Capital", "Partners", "Group", "Trading", "Investments", "Ventures", "Industries",
                "International", "Logistics", "Properties", "Finance"],
    "given": ["Anna", "Björn", "Chloé", "David", "Elena", "François", "Greta", "Hugo", "Inès", "Jonas", "Karin",
              "Lars", "Maria", "Noah", "Olga", "Pierre", "Rosa", "Sven", "Tomás", "Ute", "Victor", "Zoë"],
    "family": ["Müller", "García", "Okafor", "Lindqvist", "Dubois", "Schäfer", "Novak", "Jørgensen", "Rossi",
               "Kowalski", "Brennan", "Haddad", "Fischer", "Moreau", "Øster", "Tanaka", "Weiß", "Petrov",
               "Nakamura", "Söderberg", "Costa", "Byrne"],
    "popularPersons": [["Maria", "García"], ["David", "Müller"], ["Anna", "Novak"], ["Lars", "Fischer"]],
    "popularPersonShare": 0.12,
    "maxDepth": [1, 3],
    "ownersPerOrganisation": [1, 3],
    "personOwnerShare": 0.5,
    "missingOwnersShare": 0.12,
    "partialOwnersShare": 0.15,
    "partialRange": [0.6, 0.95],
    "cycleOwnerShare": 0.04,
    "reusePersonShare": 0.1,
    "recordsPerEntity": [1, 3],
    "filingCarriesIdShare": 0.5,
    "registryReportShare": 0.85,
    "filingReportShare": 0.5,
    "variants": {"dropGeneric": 0.2, "typo": 0.08, "upper": 0.2, "transliterate": 0.15, "familyFirst": 0.3,
                 "middleInitial": 0.1},
    "decoysPerCase": [1, 4],
    "decoyKinds": ["same_name_other_jurisdiction", "same_name_same_registry_other_id", "similar_name",
                   "same_name_person"],
    "conflictCaseShare": 0.1,
    "staleCaseShare": 0.06,
    "controlCaseShare": 0.15,
    "lateShare": 0.04,
    "observationWindowDays": 365,
    "lateWindowDays": 90,
}

TRANSLIT = {"ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss", "ø": "oe", "å": "aa", "é": "e", "è": "e", "ç": "c",
            "ñ": "n", "á": "a", "í": "i", "ó": "o", "ú": "u", "ë": "e"}


def _word(rng):
    s = PARAMS["syllables"]
    return "".join(rng.choice(s) for _ in range(rng.randint(2, 3))).capitalize()


def _typo(word, rng):
    if len(word) < 4:
        return word
    i = rng.randrange(1, len(word) - 1)
    letters = "aeiourstnl"
    repl = rng.choice([c for c in letters if c != word[i].lower()])
    return word[:i] + repl + word[i + 1:]


def _translit(text):
    out = []
    for ch in text:
        low = ch.lower()
        if low in TRANSLIT:
            t = TRANSLIT[low]
            out.append(t.capitalize() if ch.isupper() else t)
        else:
            out.append(ch)
    return "".join(out)


def _render(entity, rng):
    v = PARAMS["variants"]
    if entity["type"] == "organisation":
        words = list(entity["distinct"])
        if entity["generic"] and not rng.random() < v["dropGeneric"]:
            words.append(entity["generic"])
        if rng.random() < v["typo"]:
            k = rng.randrange(len(entity["distinct"]))
            words[k] = _typo(words[k], rng)
        name = " ".join(words + [rng.choice(PARAMS["jurisdictions"][entity["jurisdiction"]][entity["form"]])])
    else:
        given, family = entity["given"], entity["family"]
        if rng.random() < v["typo"]:
            family = _typo(family, rng)
        parts = [given] + ([rng.choice("ABCDEFGHJKLMNPRSTW") + "."] if rng.random() < v["middleInitial"] else [])
        name = f"{family}, {' '.join(parts)}" if rng.random() < v["familyFirst"] else f"{' '.join(parts)} {family}"
        if rng.random() < v["transliterate"]:
            name = _translit(name)
    return name.upper() if rng.random() < v["upper"] else name


def _format_id(raw, rng):
    style = rng.randrange(4)
    if style == 0:
        return raw
    if style == 1:
        return f"{raw[:2]}-{raw[2:]}"
    if style == 2:
        return f"{raw[:2].lower()} {raw[2:6]} {raw[6:]}"
    return f"{raw[:2]}/{raw[2:]}"


def _shares(rng, k):
    if k == 1:
        parts = [10000]
    else:
        cuts = sorted(rng.sample(range(1, 10000), k - 1))
        parts = [b - a for a, b in zip([0] + cuts, cuts + [10000])]
    if rng.random() < PARAMS["partialOwnersShare"]:
        f = rng.uniform(*PARAMS["partialRange"])
        parts = [max(1, int(p * f)) for p in parts]
    return parts


def _bp(bp):
    return "1" if bp == 10000 else f"0.{bp:04d}"


def _case(cid, rng, cutoff, ids):
    p = PARAMS
    jur = rng.choice(sorted(p["jurisdictions"]))
    entities = {}

    def new_org(j=None):
        eid = f"{cid}-E{len(entities):03d}"
        jj = j or (jur if rng.random() < 0.8 else rng.choice(sorted(p["jurisdictions"])))
        entities[eid] = {"type": "organisation", "jurisdiction": jj,
                         "distinct": [_word(rng) for _ in range(rng.randint(1, 2))],
                         "generic": rng.choice(p["generic"]) if rng.random() < 0.7 else None,
                         "form": rng.randrange(len(p["jurisdictions"][jj])), "registryId": ids.org(jj)}
        return eid

    def new_person():
        eid = f"{cid}-E{len(entities):03d}"
        if rng.random() < p["popularPersonShare"]:
            given, family = rng.choice(p["popularPersons"])
        else:
            given, family = rng.choice(p["given"]), rng.choice(p["family"])
        entities[eid] = {"type": "person", "jurisdiction": jur, "given": given, "family": family}
        return eid

    subject = new_org(jur)
    max_depth = rng.randint(*p["maxDepth"])
    edges = []  # true shareholding edges: owner, owned, bp
    persons = []
    queue = [(subject, 0, [subject])]  # node, depth, chain from node down to the subject
    while queue:
        node, depth, chain = queue.pop(0)
        if node != subject and rng.random() < p["missingOwnersShare"]:
            continue
        k = rng.randint(*p["ownersPerOrganisation"])
        for bp in _shares(rng, k):
            down = [x for x in chain[1:]]  # organisations this node already owns into
            if node != subject and down and rng.random() < p["cycleOwnerShare"]:
                owner = rng.choice(down)
            elif persons and rng.random() < p["reusePersonShare"]:
                owner = rng.choice(persons)
            elif depth + 1 >= max_depth or rng.random() < p["personOwnerShare"]:
                owner = new_person()
                persons.append(owner)
            else:
                owner = new_org()
                queue.append((owner, depth + 1, [owner] + chain))
            if any(e[0] == owner and e[1] == node for e in edges):
                continue  # a reused owner already holds this node: keep one true edge
            edges.append((owner, node, bp))
    in_graph = set(entities)

    decoys = []
    real_orgs = [e for e in sorted(entities) if entities[e]["type"] == "organisation"]
    real_persons = [e for e in sorted(entities) if entities[e]["type"] == "person"]
    for _ in range(rng.randint(*p["decoysPerCase"])):
        kind = rng.choice(p["decoyKinds"])
        if kind == "same_name_person":
            if not real_persons:
                continue
            src = entities[rng.choice(real_persons)]
            eid = f"{cid}-E{len(entities):03d}"
            entities[eid] = {**src}
        else:
            src = entities[rng.choice(real_orgs)]
            eid = f"{cid}-E{len(entities):03d}"
            if kind == "same_name_other_jurisdiction":
                other = rng.choice([j for j in sorted(p["jurisdictions"]) if j != src["jurisdiction"]])
                entities[eid] = {**src, "jurisdiction": other, "form": rng.randrange(len(p["jurisdictions"][other])),
                                 "registryId": ids.org(other)}
            elif kind == "same_name_same_registry_other_id":
                entities[eid] = {**src, "registryId": ids.org(src["jurisdiction"])}
            else:
                entities[eid] = {**src, "distinct": [src["distinct"][0], _word(rng)],
                                 "generic": rng.choice(p["generic"]), "registryId": ids.org(src["jurisdiction"])}
        decoys.append({"entity": eid, "kind": kind})

    def observed(late):
        if late:
            return (cutoff + timedelta(days=rng.randint(1, p["lateWindowDays"]))).isoformat()
        return (cutoff - timedelta(days=rng.randint(1, p["observationWindowDays"]))).isoformat()

    records, of_entity, by_source = [], {}, {}
    for eid in sorted(entities):
        e = entities[eid]
        sources = ["registry", "filing", "onboarding"] if e["type"] == "organisation" else ["filing", "onboarding"]
        n = min(len(sources), rng.randint(*p["recordsPerEntity"]))
        for src in sorted(rng.sample(sources, n)):
            rid = f"{cid}-R{len(records):03d}"
            reg = None
            if e["type"] == "organisation" and (src == "registry" or (src == "filing" and rng.random() < p["filingCarriesIdShare"])):
                reg = (f"REG-{e['jurisdiction']}", _format_id(e["registryId"], rng))
            records.append({"id": rid, "type": e["type"], "name": _render(e, rng), "jurisdiction": e["jurisdiction"],
                            "registry": reg[0] if reg else None, "registryId": reg[1] if reg else None,
                            "sourceId": f"{cid}-{src}",
                            "observedDate": observed(eid != subject and rng.random() < p["lateShare"])})
            of_entity[rid] = eid
            by_source.setdefault((eid, src), []).append(rid)

    def record_of(eid, src):
        own = by_source.get((eid, src))
        if own:
            return own[0]
        return rng.choice(sorted(r for r, x in of_entity.items() if x == eid))

    reports, artefacts = [], {}

    def report(owner, owned, kind, share, src):
        rid = f"{cid}-X{len(reports):03d}"
        reports.append({"id": rid, "owner": record_of(owner, src), "owned": record_of(owned, src), "kind": kind,
                        "share": share, "sourceId": f"{cid}-{src}", "observedDate": observed(rng.random() < p["lateShare"])})
        return rid

    true_reports = {}
    for owner, owned, bp in edges:
        srcs = [s for s, q in (("registry", p["registryReportShare"]), ("filing", p["filingReportShare"]))
                if rng.random() < q] or ["registry"]
        true_reports[(owner, owned)] = [report(owner, owned, "shareholding", _bp(bp), s) for s in srcs]
    if edges and rng.random() < p["conflictCaseShare"]:
        owner, owned, bp = rng.choice(edges)
        delta = rng.randint(500, 2000) * rng.choice([-1, 1])
        alt = min(10000, max(1, bp + delta))
        if alt != bp:
            artefacts[report(owner, owned, "shareholding", _bp(alt), "filing")] = "conflicting_share"
    full = sorted({o for _, o, _ in edges if sum(b for _, x, b in edges if x == o) == 10000})
    if full and rng.random() < p["staleCaseShare"]:
        owned = rng.choice(full)
        former = new_person()
        for src in ["filing"]:
            rid = f"{cid}-R{len(records):03d}"
            records.append({"id": rid, "type": "person", "name": _render(entities[former], rng),
                            "jurisdiction": jur, "registry": None, "registryId": None, "sourceId": f"{cid}-{src}",
                            "observedDate": observed(False)})
            of_entity[rid] = former
            by_source.setdefault((former, src), []).append(rid)
        artefacts[report(former, owned, "shareholding", _bp(rng.randint(1000, 3000)), "registry")] = "stale_former_holder"
    if real_persons and rng.random() < p["controlCaseShare"]:
        ctrl, target = rng.choice(real_persons), rng.choice(real_orgs)
        artefacts[report(ctrl, target, "control", None, "filing")] = "control_indicator"

    case = {"id": cid, "subject": record_of(subject, "registry"), "records": records, "ownershipEdges": reports,
            "labels": [{"recordId": r["id"], "entityLabel": of_entity[r["id"]],
                        "labelledDate": (cutoff - timedelta(days=1)).isoformat()} for r in records]}
    truth = {"subjectEntity": subject, "entityOf": of_entity, "edges": [list(e) for e in edges],
             "edgeReports": {f"{o}>{d}": v for (o, d), v in sorted(true_reports.items())},
             "artefacts": artefacts, "decoys": decoys, "inGraph": sorted(in_graph),
             "types": {e: entities[e]["type"] for e in sorted(entities)}}
    return case, truth


class _Ids:
    def __init__(self, rng, prefix):
        self.rng, self.prefix, self.seen = rng, prefix, set()

    def org(self, jur):
        while True:
            raw = f"{jur}{self.prefix}{self.rng.randrange(10 ** 7):07d}"
            if raw not in self.seen:
                self.seen.add(raw)
                return raw


def population(prefix, seed, n_cases, cutoff):
    """Cases `{prefix}-C000..` and their truth; `prefix` (two uppercase letters) keeps ids disjoint."""
    rng = random.Random(f"{VERSION}/{prefix}/{seed}")
    ids = _Ids(rng, prefix)
    cut = date.fromisoformat(cutoff)
    cases, truth = [], {}
    for i in range(n_cases):
        case, t = _case(f"{prefix}-C{i:03d}", rng, cut, ids)
        cases.append(case)
        truth[case["id"]] = t
    return {"cases": cases, "truth": truth, "cutoff": cutoff}
