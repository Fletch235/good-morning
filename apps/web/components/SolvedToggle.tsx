"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

export default function SolvedToggle({
  userId,
  itemId,
  initialSolved,
}: {
  userId: string;
  itemId: number;
  initialSolved: boolean;
}) {
  const router = useRouter();
  const [solved, setSolved] = useState(initialSolved);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleClick() {
    const next = !solved;
    setSolved(next);
    setSaving(true);
    setError(null);

    const progress = createClient().from("content_progress");
    const { error: saveError } = next
      ? await progress.upsert(
          { user_id: userId, content_item_id: itemId },
          { onConflict: "user_id,content_item_id", ignoreDuplicates: true },
        )
      : await progress.delete().eq("user_id", userId).eq("content_item_id", itemId);

    setSaving(false);
    if (saveError) {
      console.error("Could not save solved state:", saveError.message);
      setSolved(!next);
      setError("Couldn't save. Try again.");
      return;
    }
    router.refresh();
  }

  return (
    <>
      {solved ? <span className="muted small">Solved.</span> : null}{" "}
      <button type="button" className="button" disabled={saving} onClick={() => void handleClick()}>
        {solved ? "Undo" : "Mark solved"}
      </button>
      {error ? <p className="error small">{error}</p> : null}
    </>
  );
}
