/**
 * Live API client — calls `api.gefi.io` (or VITE_API_BASE_URL override).
 *
 * Authentication: sends the Auth0 access token as `Authorization: Bearer <token>`.
 * All errors from the API surface as thrown `ApiError` instances.
 */
import type {
  ApiClient,
  AuditEntry,
  ContributionScore,
  Dataset,
  FederationRound,
  ModelDraft,
  ModelPosition,
  PlatformMetrics,
  PortfolioSummary,
  ComplianceEvent,
  TickerQuote,
} from "./client.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function createLiveClient(
  getToken: () => string | null,
  baseUrl = import.meta.env["VITE_API_BASE_URL"] ?? "https://api.gefi.io",
): ApiClient {
  async function req<T>(
    path: string,
    init?: RequestInit,
  ): Promise<T> {
    const token = getToken();
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
    const res = await fetch(`${baseUrl}${path}`, { ...init, headers });
    if (!res.ok) {
      const body = await res.json().catch(() => ({})) as Record<string, unknown>;
      throw new ApiError(
        res.status,
        typeof body["code"] === "string" ? body["code"] : typeof body["error"] === "string" ? body["error"] : "unknown",
        typeof body["message"] === "string" ? body["message"] : res.statusText,
      );
    }
    return res.json() as Promise<T>;
  }

  return {
    getPortfolioSummary: () => req<PortfolioSummary>("/v1/investor/portfolio"),
    getModelPositions: () => req<ModelPosition[]>("/v1/investor/positions"),
    getComplianceEvents: (limit = 20) =>
      req<ComplianceEvent[]>(`/v1/compliance/events?limit=${limit}`),
    getAuditLog: (tenantId, limit = 20) =>
      req<AuditEntry[]>(
        `/v1/compliance/audit?limit=${limit}${tenantId ? `&tenant_id=${tenantId}` : ""}`,
      ),
    getAuditEntry: (id) => req<AuditEntry>(`/v1/compliance/audit/${id}`),
    getFederationRounds: (limit = 10) =>
      req<FederationRound[]>(`/v1/federation/rounds?limit=${limit}`),
    async getTenantContributions(tenantId) {
      const payload = await req<unknown>(`/v1/federation/contributions/${encodeURIComponent(tenantId)}`);
      if (!isRecord(payload) || payload["ok"] !== true || payload["tenant_id"] !== tenantId ||
          !Array.isArray(payload["contributions"]) ||
          !payload["contributions"].every((row): row is ContributionScore => isRecord(row) &&
            row["tenantId"] === tenantId && typeof row["roundId"] === "string" && row["roundId"].length > 0 &&
            typeof row["score"] === "number" && Number.isFinite(row["score"]))) {
        throw new ApiError(502, "invalid_contributions_response", "Invalid tenant contribution response");
      }
      return payload["contributions"];
    },
    getDatasets: () => req<Dataset[]>("/v1/datasets"),
    getPlatformMetrics: () => req<PlatformMetrics>("/v1/admin/metrics"),
    createModelDraft: (draft: ModelDraft) =>
      req<{ id: string }>("/v1/models", { method: "POST", body: JSON.stringify(draft) }),
    getTicker: () => req<TickerQuote[]>("/v1/market/ticker"),
  };
}
