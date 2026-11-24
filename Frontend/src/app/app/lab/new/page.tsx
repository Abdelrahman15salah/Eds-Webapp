"use client";

import { Suspense } from "react";
import CaseForm from "@/components/lab/CaseForm";
import { Spinner } from "@/components/ui";

export default function NewCasePage() {
  return (
    <Suspense
      fallback={
        <div className="center">
          <Spinner />
        </div>
      }
    >
      <CaseForm />
    </Suspense>
  );
}
