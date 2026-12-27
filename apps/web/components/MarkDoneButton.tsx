"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

export default function MarkDoneButton({
  userId,
  leetcodeSlug,
}: {
  userId: string;
  leetcodeSlug: string;
}) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleClick() {
    setSaving(true);
    setError(null);

    const supabase = createClient();
    const { error: insertError } = await supabase
      .from("neetcode_progress")
      .upsert(
        { user_id: userId, leetcode_slug: leetcodeSlug },
        { onConflict: "user_id,leetcode_slug", ignoreDuplicates: true },
      );

    if (insertError) {
      console.error("Could not mark problem done:", insertError.message);
      setSaving(false);
      setError("Couldn't save. Try again.");
      return;
    }
    router.refresh();
  }

  return (
    <>
      <button type="button" className="button" disabled={saving} onClick={() => void handleClick()}>
        Mark done
      </button>
      {error ? <p className="error small">{error}</p> : null}
    </>
  );
}
