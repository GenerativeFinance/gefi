# No person has standing access to the database or its jobs. A member of the operators group asks for one of these grants,
# another person approves it, and it ends by itself. Google logs the request, the approval and the use.
locals {
  grants = {
    db-break-glass = {
      seconds = 3600
      roles   = ["roles/cloudsql.client", "roles/cloudsql.instanceUser", "roles/cloudsql.studioUser"]
    }
    db-deploy = {
      seconds = 3600
      roles   = [google_project_iam_custom_role.job_runner.id]
    }
  }
}

resource "google_project_iam_custom_role" "job_runner" {
  role_id     = "gefiStagingJobRunner"
  title       = "GeFi staging job runner"
  description = "Start the staging database jobs as they are, and read the result."
  permissions = ["run.jobs.run", "run.jobs.get", "run.executions.get", "run.executions.list"]
}

resource "google_privileged_access_manager_entitlement" "temporary" {
  for_each             = local.grants
  entitlement_id       = "${local.prefix}-${each.key}"
  location             = "global"
  parent               = "projects/${var.project_id}"
  max_request_duration = "${each.value.seconds}s"

  eligible_users {
    principals = ["group:${var.operators_group}"]
  }
  requester_justification_config {
    unstructured {}
  }
  approval_workflow {
    manual_approvals {
      require_approver_justification = true
      steps {
        approvals_needed = 1
        approvers { principals = var.access_approvers }
      }
    }
  }
  privileged_access {
    gcp_iam_access {
      resource      = "//cloudresourcemanager.googleapis.com/projects/${var.project_id}"
      resource_type = "cloudresourcemanager.googleapis.com/Project"
      dynamic "role_bindings" {
        for_each = each.value.roles
        content { role = role_bindings.value }
      }
    }
  }
  depends_on = [google_project_service.required]
}
