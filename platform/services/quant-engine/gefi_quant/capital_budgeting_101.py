"""GF-M41 allocation result integrity, using the pinned 1.0.0 allocator."""

from .capital_budgeting import capital_budget as allocate


def _capital_residual(config: dict, result: dict) -> int:
    """Reconcile selected source commitments and the reported unused capital."""
    selected = set(result["selectedProjectIds"])
    selected_commitment = sum(
        int(project["capitalCommitmentMinor"])
        for project in config["projects"]
        if project["id"] in selected
    )
    reported_commitment = int(result["committedCapitalMinor"])
    if reported_commitment != selected_commitment:
        return reported_commitment - selected_commitment
    return selected_commitment + int(result["unusedCapitalMinor"]) - int(config["capitalBudgetMinor"])


def capital_budget(config: dict) -> dict:
    result = allocate(config)
    for project in result["projects"]:
        project["requires"] = project["requires"].copy()
    result["capitalResidualMinor"] = str(_capital_residual(config, result))
    result["modelVersion"] = "capital-budgeting-1.0.1"
    return result
