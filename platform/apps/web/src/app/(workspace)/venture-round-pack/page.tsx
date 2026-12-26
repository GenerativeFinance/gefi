import { Id } from "@gefi/schemas/domain/common";
import { Shell } from "@/components/m8/shell";
import { PackSetup } from "@/components/m8/venture-round-pack/pack-setup";
import { RoundPackStart } from "@/components/m8/venture-round-pack/round-pack-start";
import { RoundPackView, type PackLink } from "@/components/m8/venture-round-pack/round-pack-view";

export const metadata = { title: "Venture round pack — GeFi" };

type Query = Record<string, string | string[] | undefined>;

export default async function VentureRoundPackPage({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const id = (value: string | string[] | undefined) => (Id.safeParse(value).success ? (value as string) : null);
  const link: PackLink = { project: id(query.project), model: id(query.model), valuation: id(query.valuation), runway: id(query.runway), plan: id(query.plan),
    range: (typeof query.range === "string" ? query.range.split(",") : []).filter((entry) => id(entry)).slice(0, 60) };
  return (
    <Shell active="round-pack" crumbs={["Models", "Venture round pack"]} role="Project member" serviceScope axes={[
      { icon: "db", label: "Data", value: "Entered by you" },
      { icon: "cpu", label: "Compute", value: "Owner API runs" },
      { icon: "shield", label: "Verification", value: "Output digests checked in this browser" },
      { icon: "flag", label: "Environment", value: "Owner API · deployment not asserted" },
    ]}>
      <div className="ph"><div>
        <h1>Venture round pack</h1>
        <p>What pre-money still reaches your target return after later rounds, and does the company have the cash to reach its next one?</p>
      </div></div>
      {/* Only a plain address starts here. A link with a part missing or malformed says so instead. */}
      {Object.values(query).every((value) => value === undefined) ? <RoundPackStart />
        : query.setup === "1" && link.project ? <PackSetup key={link.project} project={link.project} change={id(query.change)} /> : <RoundPackView key={JSON.stringify(link)} link={link} />}
    </Shell>
  );
}
