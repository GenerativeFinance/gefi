# Corporate-finance methods and curriculum (#1651)

`corporate.py` adds `capital-cost`, `enterprise-value` and `cash-conversion`. The contract is the function signature
`(arguments, evidence) -> result`, with `Refusal.reason` as the failure code. Conventions are in the module docstring.

`fixtures/corporate-curriculum-v1.json` lists the topics in teaching order. Each names its method, the #1640 oracle that
checks it and its tasks in `fixtures/corporate-tasks-v1.json`, where the expected values are worked by hand. `route`
abstains on any topic that is not listed and names the corporate model owner. Two topics, period-zero present value and
the working-capital bridge, are answered by the dispatcher in #1783; only their expected values are checked here.

Limits: synthetic inputs, up to 60 periods, one currency, no mid-period discounting. The method does not judge whether a
rate, growth or tax assumption is reasonable. A curriculum here is a scope list, not training data; nothing is trained.

The specialist dispatcher registers these methods in policy version 2 (`specialists/dispatch.py`). Rollback: make version 1 the
current policy again; both versions stay in the file.
