locals {
  prefix = "gefi-staging"
  labels = { environment = "staging", application = "gefi", managed-by = "terraform" }

  services = toset([
    "artifactregistry.googleapis.com",
    "compute.googleapis.com",
    "iam.googleapis.com",
    "privilegedaccessmanager.googleapis.com",
    "run.googleapis.com",
    "secretmanager.googleapis.com",
    "servicenetworking.googleapis.com",
    "sqladmin.googleapis.com",
  ])
}

resource "google_project_service" "required" {
  for_each           = local.services
  service            = each.value
  disable_on_destroy = false
}

resource "google_artifact_registry_repository" "gefi" {
  repository_id = "gefi"
  location      = var.region
  format        = "DOCKER"
  description   = "Staging images, deployed by digest."
  labels        = local.labels
  docker_config {
    immutable_tags = true
  }
  depends_on = [google_project_service.required]
}

# Who read a secret, connected to the database or changed it. Admin changes are always logged by Google.
resource "google_project_iam_audit_config" "data_access" {
  for_each = toset(["cloudsql.googleapis.com", "secretmanager.googleapis.com", "run.googleapis.com"])
  project  = var.project_id
  service  = each.value
  audit_log_config { log_type = "ADMIN_READ" }
  audit_log_config { log_type = "DATA_READ" }
  audit_log_config { log_type = "DATA_WRITE" }
}
