# The API, its workers and the tunnel share one instance and talk over its loopback address. A worker pool has no URL and
# accepts no connection; the only way in is the tunnel that cloudflared opens from the inside.
resource "google_cloud_run_v2_worker_pool" "api" {
  name                = "${local.prefix}-api"
  location            = var.region
  deletion_protection = true
  labels              = local.labels

  scaling {
    scaling_mode          = "MANUAL"
    manual_instance_count = 1
  }

  template {
    service_account = google_service_account.staging["runtime"].email

    vpc_access {
      egress = "ALL_TRAFFIC"
      network_interfaces {
        network    = google_compute_network.staging.id
        subnetwork = google_compute_subnetwork.runtime.id
      }
    }

    containers {
      name    = "api"
      image   = var.images.api
      command = ["node"]
      args    = ["--input-type=module", "--eval", file("${path.module}/start-api.mjs")]
      resources { limits = { cpu = "1", memory = "2Gi" } }
      # The last two name what the image holds for models (Dockerfile.api). Without them every model run is refused.
      dynamic "env" {
        for_each = {
          NODE_ENV                   = "production"
          GEFI_MODE                  = "staging"
          GEFI_BIND_HOST             = "127.0.0.1"
          GEFI_ORGANIZATION_ID       = var.organization_id
          GEFI_IDENTITY_ENVIRONMENT  = "staging"
          GEFI_IDENTITY_AUDIENCE     = var.identity_audience
          GEFI_IDENTITY_SOCKET       = "/tmp/gefi-identity/relay.sock"
          GEFI_IDENTITY_RELAY_SOCKET = "/tmp/gefi-identity/relay.sock"
          GEFI_AUTH_ORIGIN           = "https://${var.auth_host}"
          QUANT_ENGINE_URL           = "http://127.0.0.1:8090"
          ZK_VERIFIER_URL            = "http://127.0.0.1:8092"
          GEFI_VALUATION_PYTHON      = "/usr/local/bin/python3.12"
          GEFI_SOURCE_ROOT           = "/app"
        }
        content {
          name  = env.key
          value = env.value
        }
      }
      env {
        name = "DATABASE_URL"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.staging["DATABASE_URL"].secret_id
            version = "latest"
          }
        }
      }
    }

    # Both workers are demonstrations today and start only in demo mode (#1258 row 6, #75). They hold no secret.
    containers {
      name    = "quant"
      image   = var.images.quant
      command = ["uvicorn"]
      args    = ["main:app", "--host", "127.0.0.1", "--port", "8090"]
      resources { limits = { cpu = "500m", memory = "1Gi" } }
      env {
        name  = "GEFI_MODE"
        value = "demo"
      }
    }

    containers {
      name  = "verifier"
      image = var.images.verifier
      resources { limits = { cpu = "250m", memory = "512Mi" } }
      env {
        name  = "GEFI_MODE"
        value = "demo"
      }
      env {
        name  = "ZK_VERIFIER_BIND"
        value = "127.0.0.1:8092"
      }
    }

    containers {
      name  = "tunnel"
      image = var.images.cloudflared
      args  = ["tunnel", "--no-autoupdate", "--protocol", "http2", "run"]
      resources { limits = { cpu = "250m", memory = "512Mi" } }
      env {
        name = "TUNNEL_TOKEN"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.staging["TUNNEL_TOKEN"].secret_id
            version = "latest"
          }
        }
      }
    }
  }

  depends_on = [
    google_secret_manager_secret_iam_member.reader,
    google_compute_router_nat.egress,
    google_compute_network_firewall_policy_association.staging,
    google_compute_network_firewall_policy_rule.egress_allowed,
    google_compute_network_firewall_policy_rule.egress_denied,
    google_compute_network_firewall_policy_rule.ingress_denied,
  ]
}

locals {
  database_jobs = {
    migrate = { account = "migrator", secret = "DATABASE_URL_MIGRATOR", env = {} }
    setup   = { account = "setup", secret = "DATABASE_URL_ADMIN", env = { GEFI_OPERATOR_MEMBER = var.operators_group, GEFI_ENABLE_PGAUDIT = "1" } }
  }
}

# Creating a job runs nothing. An operator with an approved grant starts it.
resource "google_cloud_run_v2_job" "database" {
  for_each            = local.database_jobs
  name                = "${local.prefix}-db-${each.key}"
  location            = var.region
  deletion_protection = true
  labels              = local.labels

  template {
    template {
      service_account = google_service_account.staging[each.value.account].email
      max_retries     = 0
      timeout         = "900s"

      vpc_access {
        egress = "ALL_TRAFFIC"
        network_interfaces {
          network    = google_compute_network.staging.id
          subnetwork = google_compute_subnetwork.runtime.id
        }
      }

      containers {
        image       = var.images.api
        working_dir = "/app/apps/api"
        command     = ["node"]
        args        = ["node_modules/tsx/dist/cli.mjs", "../../packages/db/scripts/deploy-database.ts", each.key]
        resources { limits = { cpu = "1", memory = "1Gi" } }
        dynamic "env" {
          for_each = each.value.env
          content {
            name  = env.key
            value = env.value
          }
        }
        env {
          name = "DATABASE_URL"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.staging[each.value.secret].secret_id
              version = "latest"
            }
          }
        }
      }
    }
  }

  depends_on = [
    google_secret_manager_secret_iam_member.reader,
    google_compute_network_firewall_policy_association.staging,
    google_compute_network_firewall_policy_rule.egress_allowed,
    google_compute_network_firewall_policy_rule.egress_denied,
  ]
}
