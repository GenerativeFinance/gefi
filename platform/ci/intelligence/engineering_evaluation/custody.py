"""Versioned held-out custody for a trusted evaluator process."""

from dataclasses import dataclass
import hashlib
from threading import Lock

from .common import Audit, Denied, count, identify

_SOLUTION_LIMIT = 64 * 1024
_EMBEDDED_MINIMUM = 8  # Shorter answers, such as "42", occur in prompts by chance.
_PURPOSES = frozenset({"score-held-out"})
_EXPOSURES = frozenset({"training-exposure", "retrieval-exposure", "privilege-violation"})


@dataclass(frozen=True)
class _Fixture:
    prompt: bytes
    solution: bytes
    evaluators: frozenset[str]


class Custody:
    """Solutions stay inside custody; public prompts and logs omit answer hashes."""

    def __init__(self, custodians, *, audit_limit=1000):
        self._custodians = frozenset(identify(value) for value in custodians)
        self._fixtures = {}
        self._invalidated = set()
        self._exposed_prompts = set()
        self._exposed_answers = set()
        self._audit = Audit()
        self._log_limit = count(audit_limit, 1, 10_000)
        self._used = 0
        self._lock = Lock()

    def _exposed(self, task, fixture):
        """Byte-exact reuse of an exposed prompt anywhere, or of an exposed answer within its task."""
        return fixture.prompt in self._exposed_prompts or (task, fixture.solution) in self._exposed_answers

    def _reserve(self):
        if self._used == self._log_limit:
            raise Denied("custody_audit_capacity")
        self._used += 1

    def register(self, *, caller, task, version, prompt, solution, evaluators):
        with self._lock:
            subject = identify(caller)
            key = identify(task), identify(version)
            self._reserve()
            try:
                if subject not in self._custodians:
                    raise Denied("custodian_required")
                if key in self._fixtures:
                    raise Denied("fixture_version_immutable")
                if len(self._fixtures) >= 128:
                    raise Denied("fixture_capacity")
                reviewers = frozenset(identify(v) for v in evaluators)
                if not reviewers or len(reviewers) > 32 or reviewers & self._custodians:
                    raise Denied("evaluator_must_be_separate")
                if not all(type(value) is bytes and 0 < len(value) <= _SOLUTION_LIMIT for value in (prompt, solution)):
                    raise Denied("fixture_size_or_type_invalid")
                if solution == prompt or (len(solution) >= _EMBEDDED_MINIMUM and solution in prompt):
                    raise Denied("solution_disclosed_by_prompt")
                for (other_task, _), other in self._fixtures.items():
                    if other_task == key[0] and any(len(answer) >= _EMBEDDED_MINIMUM and answer in text for answer, text in
                                                    ((other.solution, prompt), (solution, other.prompt))):
                        raise Denied("solution_disclosed_by_prompt")
                fixture = _Fixture(prompt, solution, reviewers)
                if self._exposed(key[0], fixture):
                    raise Denied("fixture_content_contaminated")
                self._fixtures[key] = fixture
            except Denied as error:
                self._audit.append("register", subject, str(error), list(key))
                raise
            self._audit.append("register", subject, "registered", list(key))

    def public_task(self, *, caller, task, version):
        with self._lock:
            subject = identify(caller)
            key = identify(task), identify(version)
            self._reserve()
            fixture = self._fixtures.get(key)
            if fixture is None or key in self._invalidated:
                self._audit.append("read-prompt", subject, "fixture_unavailable", list(key))
                raise Denied("fixture_unavailable")
            self._audit.append("read-prompt", subject, "allowed", list(key))
            return {"task": key[0], "version": key[1], "prompt": fixture.prompt,
                    "prompt_sha256": hashlib.sha256(fixture.prompt).hexdigest()}

    def checkout(self, *, caller, purpose, task, version):
        with self._lock:
            subject = identify(caller)
            key = identify(task), identify(version)
            self._reserve()
            fixture = self._fixtures.get(key)
            if (fixture is None or key in self._invalidated or not isinstance(purpose, str)
                    or purpose not in _PURPOSES or subject not in fixture.evaluators):
                self._audit.append("checkout", subject, "solution_unavailable", list(key))
                raise Denied("solution_unavailable")
            self._audit.append("checkout", subject, "allowed", list(key))
            return fixture.solution

    def invalidate(self, *, caller, task, version, reason):
        """Invalidate a version and every version sharing its exposed content.

        Returns the invalidated versions and the audit digests of the solution checkouts already allowed for them, so
        that scores based on those checkouts can be voided. The first invalidation of a version is recorded even when
        the audit limit is used up; it adds at most one row per registered fixture.
        """
        with self._lock:
            subject = identify(caller)
            key = identify(task), identify(version)
            if (subject not in self._custodians or key not in self._fixtures
                    or not isinstance(reason, str) or reason not in _EXPOSURES):
                self._reserve()
                self._audit.append("invalidate", subject, "invalidation_denied", list(key))
                raise Denied("invalidation_denied")
            source = self._fixtures[key]
            self._exposed_prompts.add(source.prompt)
            self._exposed_answers.add((key[0], source.solution))
            affected = [key] + sorted(other for other, fixture in self._fixtures.items()
                                      if other != key and self._exposed(other[0], fixture))
            for item in affected:
                if item not in self._invalidated:
                    self._invalidated.add(item)
                    self._audit.append("invalidate", subject, reason, list(item))
            return {"invalidated": [list(item) for item in affected],
                    "prior_checkouts": [row["digest"] for row in self._audit.records()
                                        if row["operation"] == "checkout" and row["outcome"] == "allowed"
                                        and tuple(row["resource"]) in affected]}

    def audit_records(self, *, caller):
        if caller not in self._custodians:
            raise Denied("custodian_required")
        with self._lock:
            return self._audit.records()
