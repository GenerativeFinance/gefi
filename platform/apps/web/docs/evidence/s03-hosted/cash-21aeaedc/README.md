# Exact-head #444 hosted check

Cloudflare connector verified deployment `721dd3ae-ac54-4216-b61f-089517e5f6e7` succeeded for **`21aeaedcba4f59c9b5dd8ccbea3f8b0bc72a9316`**, the unchanged #444 head at test time. CUA opened its actual HTTPS preview, then used **Demo workspace** to reach `/home`. The public landing and Home rendered normally.

At `/reviews/cash`, the page correctly used the service-page scope labels and returned **Service unavailable — runtime_not_configured**. No owner credential or fixture bearer was sent to this hosted preview; no private result or approval/export success is claimed. This is a deployment/runtime integration gate for S02/S01, distinct from the already-recorded actual Hono/PostgreSQL local cash workflow.

1440/1024/390 at height900 all had document width equal to viewport width. Screenshots/readbacks and connected-provider metadata are adjacent. This evidence is kept on a separate evidence branch so recording a hosted test does not change its implementation PR's tested head. No issue is closed and no runtime configuration, secret, API grant, workflow or deployment was changed by this check.
