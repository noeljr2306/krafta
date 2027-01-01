import { redirect } from "next/navigation";

export default async function CustomerTechnicianRedirect({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/technicians/${id}`);
}
