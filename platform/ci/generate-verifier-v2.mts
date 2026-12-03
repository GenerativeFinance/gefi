import { writeFileSync } from "node:fs";
import { z } from "../packages/schemas/node_modules/zod/index.js";
import { GenuineVerifyRequestV2, GenuineVerifyResultV2, GenuineVerifierErrorV2 } from "../packages/schemas/src/verifier-contracts-v2.ts";
const request = z.toJSONSchema(GenuineVerifyRequestV2.omit({ statement: true }), { target: "draft-7" });
request.properties!.statement = { $ref: "../v1/service.schema.json#/$defs/PublicStatement" };
request.required!.push("statement");
const schema = { $schema: "http://json-schema.org/draft-07/schema#", $id: "https://gefi.io/contracts/v2/verifier.schema.json",
  $comment: "Additive genuine-verifier boundary; v1 numeric statement/serialization unchanged. Structural validation is not proof execution.",
  $defs: { Request: request, Result: z.toJSONSchema(GenuineVerifyResultV2, { target: "draft-7" }), Error: z.toJSONSchema(GenuineVerifierErrorV2, { target: "draft-7" }) } };
writeFileSync(new URL("../contracts/v2/verifier.schema.json", import.meta.url), JSON.stringify(schema, null, 2) + "\n");
