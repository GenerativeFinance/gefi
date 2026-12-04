import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Render from the Next server on Pages. No cache storage or revalidation
// service is required for this app's fixture and request-time routes.
export default defineCloudflareConfig();
