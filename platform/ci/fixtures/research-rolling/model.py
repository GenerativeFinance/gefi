"""Synthetic last-value-plus-drift forecaster for the research admission example."""


def forecast(history):
    if len(history) < 2:
        return history[-1]
    return history[-1] + (history[-1] - history[0]) / (len(history) - 1)
