"use client";

import Link from "next/link";
import { useAuth } from "@/lib/auth";

// The two buttons at the top of the public pages. Signed-in visitors get a way back into the app instead.
export default function HeaderActions({ size = "sm" }: { size?: "sm" | "md" }) {
  const { user } = useAuth();
  const cls = size === "sm" ? "btn btn-sm" : "btn";
  if (user) {
    return (
      <Link href="/app" className={`${cls} btn-primary`}>
        Open the app
      </Link>
    );
  }
  return (
    <>
      <Link href="/signin" className={`${cls} btn-ghost`}>
        Sign in
      </Link>
      <Link href="/signup" className={`${cls} btn-primary`}>
        Sign up
      </Link>
    </>
  );
}
