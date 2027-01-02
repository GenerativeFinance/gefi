# Plans staging against a mocked Google provider: no credentials, no network, nothing created.
mock_provider "google" {}

variables {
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
}

run "database" {
  command = plan

  assert {
    condition     = one(google_sql_database_instance.gefi.settings[0].ip_configuration).ipv4_enabled == false && length(one(google_sql_database_instance.gefi.settings[0].ip_configuration).authorized_networks) == 0
    error_message = "The database must have no public address."
  }
  assert {
    condition     = one(google_sql_database_instance.gefi.settings[0].ip_configuration).ssl_mode == "ENCRYPTED_ONLY"
    error_message = "The database must refuse unencrypted connections."
  }
  assert {
    condition = alltrue([
      one(google_sql_database_instance.gefi.settings[0].backup_configuration).enabled,
      one(google_sql_database_instance.gefi.settings[0].backup_configuration).point_in_time_recovery_enabled,
      one(google_sql_database_instance.gefi.settings[0].backup_configuration).transaction_log_retention_days == 7,
      one(google_sql_database_instance.gefi.settings[0].backup_configuration).location == "europe-west3",
    ])
    error_message = "Backups and seven days of point-in-time recovery must be on, in the staging region."
  }
  assert {
    condition     = google_sql_database_instance.gefi.deletion_protection && google_sql_database_instance.gefi.settings[0].deletion_protection_enabled
    error_message = "The database must be protected from deletion."
  }
  assert {
    condition     = google_sql_user.operators.type == "CLOUD_IAM_GROUP"
    error_message = "People must sign in with their own identity, not a database password."
  }
}

run "network" {
  command = plan

  assert {
    condition     = toset(keys(google_compute_network_firewall_policy_rule.egress_allowed)) == toset(["database", "verifier", "tunnel"])
    error_message = "Only the database, the identity verifier and the tunnel may be reached."
  }
  assert {
    condition = alltrue([for rule in values(google_compute_network_firewall_policy_rule.egress_allowed) :
      !contains(coalesce(rule.match[0].dest_ip_ranges, []), "0.0.0.0/0") && length(rule.match[0].layer4_configs) == 1 && length(rule.match[0].layer4_configs[0].ports) == 1
    ])
    error_message = "Every allowed destination must be narrow and name one port."
  }
  assert {
    condition     = google_compute_network_firewall_policy_rule.egress_allowed["verifier"].match[0].dest_fqdns == toset(["auth.staging.example.test"]) || tolist(google_compute_network_firewall_policy_rule.egress_allowed["verifier"].match[0].dest_fqdns) == tolist(["auth.staging.example.test"])
    error_message = "HTTPS may go to the gefi-auth host only."
  }
  assert {
    condition = (google_compute_network_firewall_policy_rule.egress_denied.action == "deny" && contains(google_compute_network_firewall_policy_rule.egress_denied.match[0].dest_ip_ranges, "0.0.0.0/0")
    && google_compute_network_firewall_policy_rule.ingress_denied.action == "deny" && contains(google_compute_network_firewall_policy_rule.ingress_denied.match[0].src_ip_ranges, "0.0.0.0/0"))
    error_message = "Everything else must be denied, in both directions."
  }
  assert {
    condition     = alltrue([for rule in values(google_compute_network_firewall_policy_rule.egress_allowed) : rule.priority < google_compute_network_firewall_policy_rule.egress_denied.priority])
    error_message = "The deny rule must come after the allowed destinations."
  }
  assert {
    condition     = google_cloud_run_v2_worker_pool.api.template[0].vpc_access[0].egress == "ALL_TRAFFIC" && alltrue([for job in values(google_cloud_run_v2_job.database) : job.template[0].template[0].vpc_access[0].egress == "ALL_TRAFFIC"])
    error_message = "All outgoing traffic must pass the network's rules."
  }
}

run "runtime" {
  command = plan

  assert {
    condition = alltrue([for container in google_cloud_run_v2_worker_pool.api.template[0].containers :
    can(regex("@sha256:[a-f0-9]{64}$", container.image))])
    error_message = "Every container must run an image named by digest."
  }
  assert {
    condition = { for item in google_cloud_run_v2_worker_pool.api.template[0].containers[0].env : item.name => item.value if item.name != "DATABASE_URL" } == {
      NODE_ENV                   = "production"
      GEFI_MODE                  = "staging"
      GEFI_BIND_HOST             = "127.0.0.1"
      GEFI_ORGANIZATION_ID       = "12830000-0000-4000-8000-000000000001"
      GEFI_IDENTITY_ENVIRONMENT  = "staging"
      GEFI_IDENTITY_AUDIENCE     = "gefi-api:user:staging"
      GEFI_IDENTITY_SOCKET       = "/tmp/gefi-identity/relay.sock"
      GEFI_IDENTITY_RELAY_SOCKET = "/tmp/gefi-identity/relay.sock"
      GEFI_AUTH_ORIGIN           = "https://auth.staging.example.test"
      QUANT_ENGINE_URL           = "http://127.0.0.1:8090"
      ZK_VERIFIER_URL            = "http://127.0.0.1:8092"
      GEFI_VALUATION_PYTHON      = "/usr/local/bin/python3.12"
      GEFI_SOURCE_ROOT           = "/app"
    }
    error_message = "The API must start in staging mode with every setting that mode requires."
  }
  assert {
    condition     = google_cloud_run_v2_worker_pool.api.scaling[0].manual_instance_count == 1
    error_message = "Staging runs one instance."
  }
}

run "secrets_and_access" {
  command = plan

  assert {
    condition     = { for name, member in google_secret_manager_secret_iam_member.reader : name => member.role } == { for name in ["DATABASE_URL", "TUNNEL_TOKEN", "DATABASE_URL_MIGRATOR", "DATABASE_URL_ADMIN"] : name => "roles/secretmanager.secretAccessor" }
    error_message = "Each secret must have exactly one reader."
  }
  assert {
    condition     = local.secrets == { DATABASE_URL = "runtime", TUNNEL_TOKEN = "runtime", DATABASE_URL_MIGRATOR = "migrator", DATABASE_URL_ADMIN = "setup" }
    error_message = "The API must not be able to read the migration or administrator credential."
  }
  assert {
    condition = alltrue([for grant in values(google_privileged_access_manager_entitlement.temporary) :
      tonumber(trimsuffix(grant.max_request_duration, "s")) <= 3600
      && grant.approval_workflow[0].manual_approvals[0].steps[0].approvals_needed >= 1
      && length(grant.requester_justification_config[0].unstructured) == 1
    ])
    error_message = "Temporary access must end within an hour and need another person's approval and a reason."
  }
  assert {
    condition     = !contains(google_project_iam_custom_role.job_runner.permissions, "run.jobs.runWithOverrides") && !contains(google_project_iam_custom_role.job_runner.permissions, "run.jobs.update")
    error_message = "A database job must run as reviewed, without changes."
  }
}

run "refuses_a_tag" {
  command = plan
  variables {
    images = {
      api         = "europe-west3-docker.pkg.dev/gefi-staging-example/gefi/api:latest"
      quant       = "europe-west3-docker.pkg.dev/gefi-staging-example/gefi/quant@sha256:2222222222222222222222222222222222222222222222222222222222222222"
      verifier    = "europe-west3-docker.pkg.dev/gefi-staging-example/gefi/verifier@sha256:3333333333333333333333333333333333333333333333333333333333333333"
      cloudflared = "europe-west3-docker.pkg.dev/gefi-staging-example/gefi/cloudflared@sha256:4444444444444444444444444444444444444444444444444444444444444444"
    }
  }
  expect_failures = [var.images]
}

run "refuses_another_registry" {
  command = plan
  variables {
    images = {
      api         = "europe-west3-docker.pkg.dev/someone-else/gefi/api@sha256:1111111111111111111111111111111111111111111111111111111111111111"
      quant       = "europe-west3-docker.pkg.dev/gefi-staging-example/gefi/quant@sha256:2222222222222222222222222222222222222222222222222222222222222222"
      verifier    = "europe-west3-docker.pkg.dev/gefi-staging-example/gefi/verifier@sha256:3333333333333333333333333333333333333333333333333333333333333333"
      cloudflared = "europe-west3-docker.pkg.dev/gefi-staging-example/gefi/cloudflared@sha256:4444444444444444444444444444444444444444444444444444444444444444"
    }
  }
  expect_failures = [var.images]
}

run "refuses_a_production_project" {
  command = plan
  variables { project_id = "gefi-production" }
  expect_failures = [var.project_id]
}

run "refuses_another_region" {
  command = plan
  variables { region = "us-central1" }
  expect_failures = [var.region]
}

run "refuses_access_without_an_approver" {
  command = plan
  variables { access_approvers = [] }
  expect_failures = [var.access_approvers]
}
