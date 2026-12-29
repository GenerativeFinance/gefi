output "database_private_address" {
  description = "Host for the three DATABASE_URL values."
  value       = google_sql_database_instance.gefi.private_ip_address
}

output "egress_address" {
  description = "The one address staging connects from."
  value       = google_compute_address.egress.address
}
