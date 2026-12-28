variable "project_id" {
  description = "Google Cloud project that holds staging and nothing else."
  type        = string
  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{4,28}[a-z0-9]$", var.project_id)) && strcontains(var.project_id, "staging")
    error_message = "project_id must be a project ID that contains \"staging\", so this code cannot be aimed at production by mistake."
  }
}

variable "region" {
  description = "The one region for the API, its workers and the database (#1256, row 1256-5)."
  type        = string
  default     = "europe-west3"
  validation {
    condition     = var.region == "europe-west3"
    error_message = "Staging runs in Frankfurt (europe-west3). Another region needs a decision on #1256."
  }
}

variable "images" {
  description = "Container images by digest, all from this project's own registry. The build record of #1284 supplies them."
  type = object({
    api         = string
    quant       = string
    verifier    = string
    cloudflared = string
  })
  validation {
    condition     = alltrue([for image in values(var.images) : can(regex("^[a-z0-9-]+-docker\\.pkg\\.dev/[a-z0-9./_-]+@sha256:[a-f0-9]{64}$", image))])
    error_message = "Every image must be named by sha256 digest, without a tag, in Artifact Registry."
  }
  validation {
    condition     = alltrue([for image in values(var.images) : startswith(image, "${var.region}-docker.pkg.dev/${var.project_id}/gefi/")])
    error_message = "Every image must come from this project's gefi repository in the staging region."
  }
}

variable "organization_id" {
  description = "The provisioned GeFi organisation this deployment serves (GEFI_ORGANIZATION_ID)."
  type        = string
  validation {
    condition     = can(regex("^[a-f0-9]{8}-([a-f0-9]{4}-){3}[a-f0-9]{12}$", var.organization_id))
    error_message = "organization_id must be a lower-case UUID."
  }
}

variable "auth_host" {
  description = "Host name of the staging gefi-auth verifier, the only address the identity relay may reach. #61 owns its route."
  type        = string
  validation {
    condition     = can(regex("^([a-z0-9]([a-z0-9-]*[a-z0-9])?\\.)+[a-z]{2,}$", var.auth_host))
    error_message = "auth_host must be a host name, without scheme, port or path."
  }
}

variable "identity_audience" {
  description = "GEFI_IDENTITY_AUDIENCE. Equal to AUTH_USER_AUDIENCE of the staging gefi-auth Worker."
  type        = string
  default     = "gefi-api:user:staging"
}

variable "database_availability" {
  description = "ZONAL, or REGIONAL for a standby in a second zone at about twice the database price."
  type        = string
  default     = "ZONAL"
  validation {
    condition     = contains(["ZONAL", "REGIONAL"], var.database_availability)
    error_message = "database_availability must be ZONAL or REGIONAL."
  }
}

variable "operators_group" {
  description = "Google group whose members may ask for temporary access. Membership alone gives none."
  type        = string
  validation {
    condition     = can(regex("^[a-z0-9._-]+@[a-z0-9.-]+\\.[a-z]{2,}$", var.operators_group))
    error_message = "operators_group must be a lower-case group address."
  }
}

variable "access_approvers" {
  description = "Who approves temporary access, as IAM members. Nobody can approve their own request, so this needs a second person."
  type        = list(string)
  validation {
    condition     = length(var.access_approvers) > 0 && alltrue([for member in var.access_approvers : can(regex("^(user|group):[^@ ]+@[^@ ]+$", member))])
    error_message = "access_approvers must name at least one user: or group: member."
  }
}
