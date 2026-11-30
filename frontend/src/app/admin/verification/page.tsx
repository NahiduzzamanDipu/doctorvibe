import { AdminDoctorList } from "@/components/admin-doctor-list";
import { PageHeader } from "@/components/ui";

export default function VerificationQueue() {
  return (
    <div>
      <PageHeader title="Verification queue" sub="Oldest submissions first. Check each BMDC number on verify.bmdc.org.bd before approving." />
      <AdminDoctorList queue />
    </div>
  );
}
