import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// POST only (the header's sign-out button is a form). signOut() revokes the
// session and clears the sb-* auth cookies via the server client's setAll.
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  await supabase.auth.signOut();

  revalidatePath("/", "layout");
  // 303 tells the browser to follow the redirect with a GET.
  return NextResponse.redirect(new URL("/", request.url), { status: 303 });
}
