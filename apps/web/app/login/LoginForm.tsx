"use client";

import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";

type Status =
  | { kind: "idle" }
  | { kind: "pending" }
  | { kind: "sent"; email: string }
  | { kind: "error"; message: string };

export default function LoginForm() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const pending = status.kind === "pending";

  // Both sign-in methods come back to the same route handler, which swaps the
  // one-time code in the URL for a session cookie and then goes to "/".
  const callbackUrl = () => `${window.location.origin}/auth/callback`;

  async function sendMagicLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus({ kind: "pending" });
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: callbackUrl() },
    });
    setStatus(error ? { kind: "error", message: error.message } : { kind: "sent", email });
  }

  async function continueWithGoogle() {
    setStatus({ kind: "pending" });
    const supabase = createClient();
    // On success the browser is sent to Google, so nothing after this runs.
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: callbackUrl() },
    });
    if (error) setStatus({ kind: "error", message: error.message });
  }

  if (status.kind === "sent") {
    return (
      <p>
        Check your email for a sign-in link. We sent it to <strong>{status.email}</strong>.
      </p>
    );
  }

  return (
    <div className="stack">
      <form className="stack" onSubmit={sendMagicLink}>
        <label htmlFor="email">Email</label>
        <input
          id="email"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <button type="submit" className="button button-primary" disabled={pending}>
          Email me a link
        </button>
      </form>
      <p className="divider">or</p>
      <button type="button" className="button" disabled={pending} onClick={continueWithGoogle}>
        Continue with Google
      </button>
      {status.kind === "error" ? (
        <p className="error" role="alert">
          {status.message}
        </p>
      ) : null}
    </div>
  );
}
