import { AdminDoctorList } from "@/components/admin-doctor-list";
import { PageHeader } from "@/components/ui";

export default function AdminDoctors() {
  return (
    <div>
      <PageHeader title="Doctors" sub="Admins see account and verification data only — never patient records." />
      <AdminDoctorList />
    </div>
  );
}
