# #1290 negative checks (scratch edits, reverted)

Each edit was applied to the working tree, the lint was run, and the file was restored. Base: branch work/gefi-2026-12-14/s11-1290-claims-lint before its first #1290 commit (parent 0d9ee6ed).

```text
## 1. served page: 99.9% uptime on /privacy
UNREGISTERED src/app/(public)/privacy/page.tsx:132 [sla-uptime] "tus</h2><p>GeFi runs at 99.9% uptime.</p>"
UNREGISTERED src/app/(public)/privacy/page.tsx:132 [percentage] "on status</h2><p>GeFi runs at 99.9% uptime.</p>"
235 current rows; 2 unregistered; 0 stale
exit=1
## 2. design fixture with the PDF badge row
docs/design/g01-g10/negative-fixture.md:1: [cert-soc] 'SOC 2'
docs/design/g01-g10/negative-fixture.md:1: [cert-iso] 'ISO 27001'
docs/design/g01-g10/negative-fixture.md:1: [cert-ssl-secured] 'SSL Secured'
docs/design/g01-g10/negative-fixture.md:1: [cert-gdpr-ready] 'GDPR Ready'
docs/design/g01-g10/negative-fixture.md:1: [cert-compliant] 'SOC 2 Compliant'
docs/design/g01-g10/negative-fixture.md:1: [sla-uptime] 'SLA'
docs/design/g01-g10/negative-fixture.md:1: [percentage-design] '99.9%'
7 new claim phrase(s); 0 stale exception(s)
exit=1
## 3. ε = 1.2 in a secondary panel of g02-results.md
docs/design/g01-g10/g02-results.md:1065: [dp-epsilon] 'ε = 1'
1 new claim phrase(s); 0 stale exception(s)
exit=1
```
