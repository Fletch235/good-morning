import { createClient } from "@/lib/supabase/server";

// Public home page: same content signed in or out. Per-user features will
// hang off the signed-in user's id later.
export default async function HomePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return (
    <>
      <h1>Good Morning</h1>
      <p>Your daily dose of practice for becoming a better software engineer.</p>
      {user?.email ? <p className="muted">Signed in as {user.email}</p> : null}
    </>
  );
}
