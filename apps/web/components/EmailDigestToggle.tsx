"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

// "Email me each morning" checkbox in the header's user menu. Saves straight to
// profiles.email_digest; the RLS update policy only lets this succeed for the
// user's own row. The daily workflow emails everyone who has it on.
export default function EmailDigestToggle({
  userId,
  initial,
}: {
  userId: string;
  initial: boolean;
}) {
  const router = useRouter();
  const [checked, setChecked] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleChange(next: boolean) {
    setChecked(next);
    setSaving(true);
    setError(null);

    const supabase = createClient();
    const { error: updateError } = await supabase
      .from("profiles")
      .update({ email_digest: next })
      .eq("id", userId);

    setSaving(false);
    if (updateError) {
      console.error("Could not save email preference:", updateError.message);
      setChecked(!next);
      setError("Couldn't save. Try again.");
      return;
    }
    router.refresh();
  }

  return (
    <div>
      <label className="user-menu-toggle">
        <input
          type="checkbox"
          checked={checked}
          disabled={saving}
          onChange={(event) => void handleChange(event.target.checked)}
        />
        Email me each morning
      </label>
      {error ? <p className="error small">{error}</p> : null}
    </div>
  );
}
