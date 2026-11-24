"use client";

import { Suspense } from "react";
import StaffCaseList from "@/components/lab/StaffCaseList";

export default function AdminLabCasesPage() {
  return (
    <Suspense>
      <StaffCaseList mode="admin" />
    </Suspense>
  );
}
