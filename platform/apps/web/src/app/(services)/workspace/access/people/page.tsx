import { OrganisationPeople } from "@/components/m8/organisation-people";

export const metadata = { title: "Organisation people — GeFi" };

export default function OrganisationPeoplePage() {
  return <>
    <div className="ph"><div><h1>Organisation people</h1><p>Who belongs to your organisation, what each person&rsquo;s role allows, and who is invited.</p></div></div>
    <OrganisationPeople />
  </>;
}
