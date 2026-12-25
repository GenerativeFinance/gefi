# Copy to staging.tfvars (not tracked) and fill in. None of these values is secret.
project_id       = "gefi-staging-example"
organization_id  = "12830000-0000-4000-8000-000000000001"
auth_host        = "auth.staging.example.test"
operators_group  = "operators@example.test"
access_approvers = ["user:second.person@example.test"]
images = {
  api         = "europe-west3-docker.pkg.dev/gefi-staging-example/gefi/api@sha256:1111111111111111111111111111111111111111111111111111111111111111"
  quant       = "europe-west3-docker.pkg.dev/gefi-staging-example/gefi/quant@sha256:2222222222222222222222222222222222222222222222222222222222222222"
  verifier    = "europe-west3-docker.pkg.dev/gefi-staging-example/gefi/verifier@sha256:3333333333333333333333333333333333333333333333333333333333333333"
  cloudflared = "europe-west3-docker.pkg.dev/gefi-staging-example/gefi/cloudflared@sha256:4444444444444444444444444444444444444444444444444444444444444444"
}
