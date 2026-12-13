"""Project one permitted development payment into a display-only fixture.

This reads the registered protocol and existing producers. It neither runs a
registered attempt nor writes its results. Run with PYTHONPATH=evaluation:services/quant-engine.
"""
import json

import gfm14_payment_routing_experiment as study
from gefi_quant import payment_router


def build_fixture():
    protocol = json.loads(study.PROTOCOL.read_text())
    seed = protocol["dgp"]["seeds"]["development"]
    world = study.dgp.World(seed, protocol["dgp"]["days"])
    # Fixed two-fee-currency teaching case. The final population is never read.
    payment = next(
        case for case in world.payments("TR", 0, 1, protocol["dgp"]["paymentsPerDay"])
        if case["id"] == "TR-D000-P03"
    )
    result = payment_router.recommend_route(study.router_input(protocol, payment, max_hops=3))
    route = result["recommendedRoute"]
    assert route is not None
    arrival = world.execute(payment, [leg["hopId"] for leg in route["hops"]])
    digits = payment["router"]["currencies"]
    return {
        "paymentId": result["paymentId"],
        "sourceCurrency": result["sourceCurrency"],
        "destinationCurrency": result["destinationCurrency"],
        "requestedAt": result["requestTime"],
        "source": {
            "revision": "6625746095e8f4ce96f0085d9c2d002ed41f4d4f",
            "protocol": f"{protocol['id']}-{protocol['version']}",
            "router": payment_router.VERSION,
            "generator": study.dgp.VERSION,
            "developmentSeed": seed,
        },
        "quote": {
            "fees": [
                {"currency": currency, "minor": amount, "minorDigits": digits[currency]}
                for currency, amount in route["feesByCurrency"].items()
            ],
            "expiresAt": route["earliestQuoteExpiry"],
            "estimatedArrival": route["arrivalTime"],
            "quotedLandedMinor": route["landedAmountMinor"],
            "destinationMinorDigits": digits[result["destinationCurrency"]],
        },
        "settlement": {
            "arrivedAt": arrival["arrivedAt"],
            "landedMinor": str(arrival["landedMinor"]),
            "hiddenDeductions": arrival["events"]["hiddenDeductions"],
        },
    }


if __name__ == "__main__":
    print(json.dumps(build_fixture(), indent=2))
