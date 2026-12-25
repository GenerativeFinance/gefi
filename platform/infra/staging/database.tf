resource "google_sql_database_instance" "gefi" {
  name                = local.prefix
  region              = var.region
  database_version    = "POSTGRES_17"
  deletion_protection = true

  settings {
    edition                     = "ENTERPRISE"
    tier                        = "db-custom-2-8192"
    availability_type           = var.database_availability
    disk_type                   = "PD_SSD"
    disk_size                   = 100
    disk_autoresize             = false # Growth costs money, so a person decides it.
    deletion_protection_enabled = true
    user_labels                 = local.labels

    ip_configuration {
      ipv4_enabled    = false
      private_network = google_compute_network.staging.id
      ssl_mode        = "ENCRYPTED_ONLY"
    }

    backup_configuration {
      enabled                        = true
      location                       = var.region
      start_time                     = "02:00"
      point_in_time_recovery_enabled = true
      transaction_log_retention_days = 7
      backup_retention_settings {
        retained_backups = 14
        retention_unit   = "COUNT"
      }
    }

    maintenance_window {
      day          = 7
      hour         = 3
      update_track = "stable"
    }

    # People sign in with their Google identity, never with a database password.
    database_flags {
      name  = "cloudsql.iam_authentication"
      value = "on"
    }
    database_flags {
      name  = "cloudsql.enable_pgaudit"
      value = "on"
    }
    # Statement text without parameter values.
    database_flags {
      name  = "pgaudit.log"
      value = "write,ddl,role"
    }
    database_flags {
      name  = "log_connections"
      value = "on"
    }
  }

  depends_on = [google_service_networking_connection.database]
}

resource "google_sql_database" "gefi" {
  name     = "gefi"
  instance = google_sql_database_instance.gefi.name
}

# The group exists as a database role, but signing in also needs an IAM permission that only an approved, temporary
# grant gives (access.tf).
resource "google_sql_user" "operators" {
  name     = var.operators_group
  instance = google_sql_database_instance.gefi.name
  type     = "CLOUD_IAM_GROUP"
}
