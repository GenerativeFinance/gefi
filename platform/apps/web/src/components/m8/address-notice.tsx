import { addressProblems, type AddressValue } from "@/lib/m8/address-values";

/** Says which value of the address this page does not have, and what it shows in its place. Nothing when all are known. */
export function AddressNotice({ values }: { values: readonly AddressValue[] }) {
  const problems = addressProblems(values);
  return problems.length ? (
    <div className="call wa col" role="note" aria-label="About this address" style={{ overflowWrap: "anywhere" }}>
      {problems.map((problem) => <p key={problem} className="sm">{problem}</p>)}
    </div>
  ) : null;
}
