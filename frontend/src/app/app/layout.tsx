import { DoctorShell } from "@/components/doctor-shell";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <DoctorShell>{children}</DoctorShell>;
}
