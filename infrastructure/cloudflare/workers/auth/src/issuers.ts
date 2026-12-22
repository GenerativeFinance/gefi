import config from "./issuers.json";

/** A required assurance claim. `amr` must contain one of `anyOf`; `acr` must equal one of them. */
export type MfaRequirement = { claim: "amr" | "acr"; anyOf: string[] } | null;
export type OidcIssuer = {
  kind: "oidc"; issuer: string; issuerValues: string[]; jwksUrl: string; audienceBinding: string;
  subjectPrefix: string; subjectPattern: string; requireEmailVerified: boolean; mfa: MfaRequirement;
};
export type GithubOAuthIssuer = {
  kind: "github-oauth"; issuer: string; apiOrigin: string; clientIdBinding: string; clientSecretBinding: string;
  subjectPrefix: string; subjectPattern: string; mfa: MfaRequirement;
};
export type IssuerEntry = OidcIssuer | GithubOAuthIssuer;
export type IssuerConfig = { environments: Record<string, { issuers: IssuerEntry[] }> };

export const bundledIssuers = config as unknown as IssuerConfig;

/** The issuers of one environment, or undefined when the environment is not configured (fail closed). */
export function issuersFor(source: IssuerConfig, environment: string | undefined): IssuerEntry[] | undefined {
  if (!environment || !Object.hasOwn(source.environments, environment)) return;
  return source.environments[environment]?.issuers;
}

/** Whether verified claims meet the entry's assurance requirement. */
export function meetsMfa(requirement: MfaRequirement, claims: Record<string, unknown>): boolean {
  if (!requirement) return true;
  const value = claims[requirement.claim];
  if (requirement.claim === "amr") return Array.isArray(value) && value.some(item => typeof item === "string" && requirement.anyOf.includes(item));
  return typeof value === "string" && requirement.anyOf.includes(value);
}
