terraform {
  required_version = "~> 1.17.3"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "8.12.0"
    }
  }

  # The bucket is given at init (README). CI uses -backend=false and has no credentials.
  backend "gcs" {}
}

provider "google" {
  project = var.project_id
  region  = var.region
}
