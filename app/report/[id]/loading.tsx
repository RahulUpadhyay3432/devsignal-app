// Instant skeleton shown the moment the user navigates to a report,
// before the page's async metadata resolves and ReportView mounts.
import { ReportSkeleton } from "@/components/report/ReportSkeleton";

export default function Loading() {
  return <ReportSkeleton />;
}
