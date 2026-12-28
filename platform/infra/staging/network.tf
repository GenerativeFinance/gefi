# One private network for staging only. Nothing in it has a public address, and nothing outside may open a connection to it.
resource "google_compute_network" "staging" {
  name                                      = local.prefix
  auto_create_subnetworks                   = false
  routing_mode                              = "REGIONAL"
  network_firewall_policy_enforcement_order = "BEFORE_CLASSIC_FIREWALL"
  depends_on                                = [google_project_service.required]
}

resource "google_compute_subnetwork" "runtime" {
  name                     = "${local.prefix}-runtime"
  network                  = google_compute_network.staging.id
  region                   = var.region
  ip_cidr_range            = "10.60.0.0/26"
  private_ip_google_access = true
}

# Cloud SQL's private address comes from this range.
resource "google_compute_global_address" "database" {
  name          = "${local.prefix}-database"
  network       = google_compute_network.staging.id
  purpose       = "VPC_PEERING"
  address_type  = "INTERNAL"
  address       = "10.60.16.0"
  prefix_length = 20
}

resource "google_service_networking_connection" "database" {
  network                 = google_compute_network.staging.id
  service                 = "servicenetworking.googleapis.com"
  reserved_peering_ranges = [google_compute_global_address.database.name]
}

# Outgoing connections leave from one fixed address, so gefi-auth can also check it.
resource "google_compute_address" "egress" {
  name       = "${local.prefix}-egress"
  region     = var.region
  depends_on = [google_project_service.required]
}

resource "google_compute_router" "egress" {
  name    = local.prefix
  network = google_compute_network.staging.id
  region  = var.region
}

resource "google_compute_router_nat" "egress" {
  name                               = local.prefix
  router                             = google_compute_router.egress.name
  region                             = var.region
  nat_ip_allocate_option             = "MANUAL_ONLY"
  nat_ips                            = [google_compute_address.egress.self_link]
  source_subnetwork_ip_ranges_to_nat = "LIST_OF_SUBNETWORKS"
  subnetwork {
    name                    = google_compute_subnetwork.runtime.id
    source_ip_ranges_to_nat = ["ALL_IP_RANGES"]
  }
}

resource "google_compute_network_firewall_policy" "staging" {
  name        = local.prefix
  description = "Deny everything except the database, the tunnel and the identity verifier."
  depends_on  = [google_project_service.required]
}

resource "google_compute_network_firewall_policy_association" "staging" {
  name              = local.prefix
  firewall_policy   = google_compute_network_firewall_policy.staging.name
  attachment_target = google_compute_network.staging.id
}

locals {
  egress_allowed = {
    database = { priority = 1000, protocol = "tcp", port = "5432", ranges = ["${google_compute_global_address.database.address}/${google_compute_global_address.database.prefix_length}"], hosts = null }
    verifier = { priority = 1010, protocol = "tcp", port = "443", ranges = null, hosts = [var.auth_host] }
    # Cloudflare's documented tunnel endpoints. TCP only: cloudflared runs with the http2 protocol.
    tunnel = { priority = 1020, protocol = "tcp", port = "7844", ranges = null, hosts = ["region1.v2.argotunnel.com", "region2.v2.argotunnel.com"] }
  }
}

resource "google_compute_network_firewall_policy_rule" "egress_allowed" {
  for_each        = local.egress_allowed
  firewall_policy = google_compute_network_firewall_policy.staging.name
  priority        = each.value.priority
  direction       = "EGRESS"
  action          = "allow"
  rule_name       = "allow-${each.key}"
  match {
    dest_ip_ranges = each.value.ranges
    dest_fqdns     = each.value.hosts
    layer4_configs {
      ip_protocol = each.value.protocol
      ports       = [each.value.port]
    }
  }
}

resource "google_compute_network_firewall_policy_rule" "egress_denied" {
  firewall_policy = google_compute_network_firewall_policy.staging.name
  priority        = 65000
  direction       = "EGRESS"
  action          = "deny"
  rule_name       = "deny-other-egress"
  match {
    dest_ip_ranges = ["0.0.0.0/0"]
    layer4_configs { ip_protocol = "all" }
  }
}

resource "google_compute_network_firewall_policy_rule" "ingress_denied" {
  firewall_policy = google_compute_network_firewall_policy.staging.name
  priority        = 65001
  direction       = "INGRESS"
  action          = "deny"
  rule_name       = "deny-all-ingress"
  match {
    src_ip_ranges = ["0.0.0.0/0"]
    layer4_configs { ip_protocol = "all" }
  }
}
