# Names only. A person adds each value outside this code (README), so none is in the code, the plan or the state.
locals {
  secrets = {
    DATABASE_URL          = "runtime"
    TUNNEL_TOKEN          = "runtime"
    DATABASE_URL_MIGRATOR = "migrator"
    DATABASE_URL_ADMIN    = "setup"
  }
  service_accounts = {
    runtime  = "Runs the API, its workers and the tunnel"
    migrator = "Runs database migrations"
    setup    = "Sets up a new database once"
  }
}

resource "google_service_account" "staging" {
  for_each     = local.service_accounts
  account_id   = "${local.prefix}-${each.key}"
  display_name = each.value
  depends_on   = [google_project_service.required]
}

resource "google_secret_manager_secret" "staging" {
  for_each  = local.secrets
  secret_id = each.key
  labels    = local.labels
  replication {
    user_managed {
      replicas { location = var.region }
    }
  }
  depends_on = [google_project_service.required]
}

# Each account reads its own secrets and no other.
resource "google_secret_manager_secret_iam_member" "reader" {
  for_each  = local.secrets
  secret_id = google_secret_manager_secret.staging[each.key].id
  role      = "roles/secretmanager.secretAccessor"
  member    = google_service_account.staging[each.value].member
}
