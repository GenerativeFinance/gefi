export const jobHistoryExamples = {
  "retry-running": "Running after recovery",
  "cancel-requested": "Cancellation requested",
  "cancel-acknowledged": "Cancellation acknowledged",
  "cancel-recovered": "Stop confirmed by recovery",
  "canceled-before-start": "Canceled before any attempt",
  "completed-before-cancel": "Completed (a later stop changes nothing)",
  redriven: "Sent again after a missed dispatch",
  "resource-limit": "Resource limit exceeded",
} as const;
