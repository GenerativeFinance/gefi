import { notFound } from "next/navigation";

// #2152: an address under a model that no page serves gets the workspace not-found, which names the model and links back to it.
export default function ViewNotOffered() {
  notFound();
}
