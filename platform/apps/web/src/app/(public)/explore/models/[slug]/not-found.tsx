import Link from "next/link";
import { FocusHeading } from "@/components/m8/focus-heading";
import { INVENTORY } from "@/lib/site/inventory";

/** G02-S02.notfound: an unknown model address. No near match is opened in its place. */
export default function ModelNotFound() {
  return (
    <section className="sec" role="alert" aria-labelledby="model-not-found" style={{ paddingTop: 48 }}>
      <div className="wrap">
        <FocusHeading id="model-not-found" level={1} className="h2">Model not found</FocusHeading>
        <p className="lead" style={{ marginTop: 10, maxWidth: 760 }}>
          The address does not match any of the {INVENTORY.length} records. No near match is opened in its place.
        </p>
        <div className="row" style={{ marginTop: 20 }}>
          <Link className="btn p" href="/explore/models">Back to all models</Link>
        </div>
      </div>
    </section>
  );
}
