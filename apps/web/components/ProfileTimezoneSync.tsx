"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

// The database trigger that creates a profile can't see the browser, so the
// browser fills in its own IANA time zone the first time the user is signed in.
// Rendered by Header only while profiles.timezone is still null.
export default function ProfileTimezoneSync({ userId }: { userId: string }) {
  const router = useRouter();

  useEffect(() => {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!timezone) return;

    const supabase = createClient();
    // The RLS update policy only lets this succeed for the user's own row.
    void supabase
      .from("profiles")
      .update({ timezone })
      .eq("id", userId)
      .then(({ error }) => {
        if (error) {
          console.error("Could not save time zone to profile:", error.message);
          return;
        }
        router.refresh();
      });
  }, [userId, router]);

  return null;
}
