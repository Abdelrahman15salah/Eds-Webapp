"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Alert, Spinner } from "@/components/ui";
import Link from "next/link";

// PayPal sends the buyer back here after they approve the payment. We then ask the server to take the money.
function Return() {
  const router = useRouter();
  const params = useSearchParams();
  const paymentId = params.get("paymentId");
  const cancelled = params.get("cancelled") === "1";
  const { user, loading } = useAuth();
  const [error, setError] = useState("");
  const ran = useRef(false);

  useEffect(() => {
    if (loading || ran.current) return;
    if (!user) return router.replace(`/signin?next=${encodeURIComponent("/app/lab/cases")}`);
    if (!paymentId || cancelled) return;
    ran.current = true;
    (async () => {
      try {
        const p = await api.get<{ payment: { labCaseId: string | null; orderId: string | null } }>(`/payments/${paymentId}`);
        await api.post(`/payments/${paymentId}/capture`);
        router.replace(p.payment.labCaseId ? `/app/lab/cases/${p.payment.labCaseId}` : p.payment.orderId ? `/app/academy/orders/${p.payment.orderId}` : "/app/academy/orders");
      } catch (e) {
        setError(e instanceof ApiError ? e.message : "We could not confirm your payment.");
      }
    })();
  }, [loading, user, paymentId, cancelled, router]);

  return (
    <div className="fullscreen">
      <div className="card" style={{ width: "min(460px, 92%)", textAlign: "center" }}>
        {cancelled || !paymentId ? (
          <>
            <h3>Payment not completed</h3>
            <p className="muted" style={{ margin: "0.8rem 0 1.4rem" }}>You left the payment page, so nothing was charged.</p>
            <Link href="/app/lab/cases" className="btn btn-primary">Back to my cases</Link>
          </>
        ) : error ? (
          <>
            <Alert>{error}</Alert>
            <Link href="/app/lab/cases" className="btn">Back to my cases</Link>
          </>
        ) : (
          <>
            <Spinner />
            <p className="muted" style={{ marginTop: "1rem" }}>Confirming your payment…</p>
          </>
        )}
      </div>
    </div>
  );
}

export default function PaymentReturnPage() {
  return (
    <Suspense>
      <Return />
    </Suspense>
  );
}
