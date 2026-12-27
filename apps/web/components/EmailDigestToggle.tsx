"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

export default function EmailDigestToggle({
  userId,
  initial,
}: {
  userId: string;
  initial: boolean;
}) {
  const router = useRouter();
  const [checked, setChecked] = useState(initial);
  const [previousInitial, setPreviousInitial] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (initial !== previousInitial) {
    setPreviousInitial(initial);
    setChecked(initial);
  }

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
