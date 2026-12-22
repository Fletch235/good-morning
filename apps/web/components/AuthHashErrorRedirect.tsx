"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// Supabase sometimes reports auth errors in the URL *fragment*
// (e.g. /#error=access_denied&error_code=otp_expired&error_description=...).
// The fragment is never sent to the server, so a client component has to
// notice it and forward the user to the readable error page.
export default function AuthHashErrorRedirect() {
  const router = useRouter();

  useEffect(() => {
    const hash = window.location.hash.replace(/^#/, "");
    if (!hash) return;

    const params = new URLSearchParams(hash);
    if (!params.has("error") && !params.has("error_code")) return;

    const query = new URLSearchParams();
    for (const key of ["error", "error_code", "error_description"]) {
      const value = params.get(key);
      if (value) query.set(key, value);
    }
    router.replace(`/auth/error?${query.toString()}`);
  }, [router]);

  return null;
}
