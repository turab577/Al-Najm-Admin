// Reset a staff member's password from your own terminal.
// Usage: node --env-file=.env.local scripts/set-password.mjs you@example.com
import { createClient } from "@supabase/supabase-js";
import readline from "node:readline";

const email = (process.argv[2] || "").trim().toLowerCase();
if (!email) { console.error("Usage: node --env-file=.env.local scripts/set-password.mjs <email>"); process.exit(1); }

function ask(q) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.includes(q)) rl.output.write(s); };
    rl.question(q, (a) => { rl.close(); process.stdout.write("\n"); resolve(a); });
  });
}

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data: prof, error } = await sb.from("profiles").select("id").eq("email", email).maybeSingle();
if (error || !prof) { console.error("No staff account with that email."); process.exit(1); }

const pw = await ask("New password (10-72 characters, hidden): ");
if (pw.length < 10 || pw.length > 72) { console.error("Password must be 10-72 characters."); process.exit(1); }
if ((await ask("Repeat it: ")) !== pw) { console.error("Passwords did not match."); process.exit(1); }

const { error: e2 } = await sb.auth.admin.updateUserById(prof.id, { password: pw });
if (e2) { console.error("Failed:", e2.message); process.exit(1); }
console.log("Password updated for", email);
