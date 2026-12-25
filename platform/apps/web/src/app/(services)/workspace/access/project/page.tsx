import { Id } from "@gefi/schemas/domain/common";
import { ProjectPeople } from "@/components/m8/project-people";

export const metadata = { title: "Project access — GeFi" };

export default async function ProjectAccessPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const project = Id.safeParse((await searchParams).project);
  return <>
    <div className="ph"><div><h1>Project access</h1><p>Who in your organisation can open this project, and what each person can do in it.</p></div></div>
    <ProjectPeople key={project.data} project={project.data ?? null} />
  </>;
}
