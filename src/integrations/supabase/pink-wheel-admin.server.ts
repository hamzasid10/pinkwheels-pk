import { createClient } from "@supabase/supabase-js";
import type { Database } from "./types";
import { SUPABASE_URL as target } from "./pink-wheel";

function adminForBuild() {
  const key = process.env["PW_SUPABASE_SECRET_KEY"]?.trim();
  if (!key?.startsWith("sb_secret_")) {
    throw new Error("Invalid Pink Wheel server configuration");
  }
  return createClient<Database>(target, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch(input, init) {
        const request = new Request(input, init);
        if (new URL(request.url).origin !== target) {
          throw new Error("Unexpected Supabase host");
        }
        if (request.headers.get("Authorization") === `Bearer ${key}`) {
          request.headers.delete("Authorization");
        }
        request.headers.set("apikey", key);
        return fetch(request, { redirect: "error" });
      },
    },
  });
}

export const supabaseAdmin = adminForBuild();
