"""Read-only candidate evidence assessment; never configures GitHub protections."""
import re


def assess_candidate(candidate_sha, required_contexts, check_runs, reviews, *, required_approvals=1):
    if not re.fullmatch(r"[a-f0-9]{40}", candidate_sha) or not required_contexts or len(set(required_contexts)) != len(required_contexts):
        raise ValueError("invalid candidate/required contexts")
    if required_approvals < 1:
        raise ValueError("review policy must be explicit")
    failures = []
    for context in required_contexts:
        matching = [c for c in check_runs if c.get("name") == context and c.get("head_sha") == candidate_sha and c.get("app_slug") == "github-actions"]
        # Conflicting/duplicate check runs need disambiguation by authenticated
        # run/app identity; never select an arbitrary nearby green result.
        if len(matching) != 1 or matching[0].get("status") != "completed" or matching[0].get("conclusion") != "success":
            failures.append({"context": context, "reason": "missing_stale_failed_canceled_skipped_or_ambiguous_check"})
    latest = {}
    for review in reviews:
        reviewer = review.get("reviewer")
        if not reviewer or not review.get("submitted_at"):
            raise ValueError("review identity/time missing")
        if reviewer not in latest or latest[reviewer]["submitted_at"] < review["submitted_at"]:
            latest[reviewer] = review
    approvals = {r["reviewer"] for r in latest.values() if r.get("commit_id") == candidate_sha and r.get("state") == "APPROVED" and r.get("independent") is True}
    if len(approvals) < required_approvals or any(r.get("state") == "CHANGES_REQUESTED" for r in latest.values()):
        failures.append({"context": "review", "reason": "current_independent_review_conditions_not_met"})
    return {"candidate_sha": candidate_sha, "status": "blocked" if failures else "eligible_under_fixture_policy", "failures": failures,
            "limitation": "Read-only evidence assessment, not GitHub merge permission or proof that repository protections are configured."}
