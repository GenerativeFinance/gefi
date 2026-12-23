import { notFound } from "next/navigation";

// G01-S11: an address under /evidence that matches no evidence page gets the workspace not-found inside the shell,
// with status 404. It sits in its own route group so that evidence/loading.tsx does not wrap it (a loading boundary
// would stream the not-found with status 200).
export default function MissingEvidencePage() {
  notFound();
}
