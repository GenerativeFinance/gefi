# GF-M42 numerical handoff — project-finance-1.0.0

Refs #154. `gefi_quant.project_finance.project_finance` links explicit operating
and construction drivers to the #230 debt kernel, preserving principal, cash,
arrears and reserve states between periods. All policies/fixture fields are
required. Currency, exact int64 minor-unit strings and date validation follow #65.
At most 120 adjacent periods use one explicit fixed `periodDays` (1–366).

CFADS = revenue - cash operating costs - tax paid - working-capital increase -
maintenance capex. Working-capital release is a negative increase. Construction
capex and sponsor equity are separate cash sources/uses, excluded from CFADS.
Debt service for DSCR means **due** interest plus mandatory principal, excluding
fees and optional sweeps; fees still reduce actual cash. Scheduled repayments
are explicit inputs, including sculpted examples, not a silently optimized plan.

Portfolio LLCR discounts remaining operation-phase CFADS through the latest
contract maturity of loans currently drawn, divided by current principal after
start draws. Construction CFADS and cash reserves are excluded from its numerator
in this particular policy. Rates are explicit PPM per fixed period. Incomplete
loan-life cash flows produce unavailable LLCR. It is an explicitly named
portfolio definition, not an assertion about every lender's covenant. The
[World Bank project-finance overview](https://ppp.worldbank.org/financing/issues-in-project-financed-transactions)
describes the general periodic DSCR versus discounted loan-life distinction;
reviewed lender definitions still govern actual use.

Zero service/principal produces undefined ratios, not infinity or a green badge.
Threshold equality passes. Operation-period DSCR/LLCR below their explicit minima
breaches; incomplete LLCR is unavailable. Construction is not covenant-tested.
Breaches, unavailable loan-life coverage, construction and funding shortfalls
trap sponsor distributions. No assumption is revised to restore compliance.

Reserve policy permits total cash (including the designated reserve) to meet
mandatory debt service, then refills the target before permitting a capped
sponsor distribution. Reserve is a designation within cash, not a second asset
added to it. Closing reserve shortfall and debt funding shortfall are returned.
Start draws/equity and aggregate period operating cash fund end-boundary service;
intraperiod liquidity is not established. A missed mandatory payment stops later
periods pending default terms, preserving the partial path and unpaid obligations.

Project cash records CFADS minus construction capex at period end. Sponsor cash
records only explicit equity contributions at period start and permitted
distributions at period end. Opening project cash is an existing balance, not
invented historical sponsor investment; the sponsor path is incremental to these
inputs. No residual project value or reserve liquidation is assumed at horizon
end. Returns reuse the bounded dated-IRR helper and preserve unavailable states.

Four hand fixtures and four collected methods cover linked construction/operation,
ramp-up breach/reserve use, construction delay/default stop, declared sculpted
repayments, zero service and incomplete loan life. Every cash/principal residual
is checked. `project-finance-observed.json` records complete actual outputs,
source and Python environment, with zero money tolerance. The stack collects 58
methods. Partial evidence only: GF-M42 remains `not_run`, complete proof unsupported.

Session 01 API/persistence, Session 02 registry/results and Session 05 UI own
integration. Preserve covenant definitions, trap/default states and separate
sponsor/project views. #81/#73/#67 remain acceptance gates. Live portfolio
monitoring, automatic sculpting and lender certification are outside this slice.
