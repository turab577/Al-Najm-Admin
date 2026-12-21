import { login } from "../actions";
import { Flash } from "../ui";

export const metadata = { title: "Sign in" };

export default function Login({ searchParams }) {
  return (
    <div className="login">
      <form action={login} className="card">
        <div className="brand" style={{ color: "var(--navy)" }}><img src="/logo.png" alt="" /><div><b>Al-Najm Academy</b><small>Staff sign in</small></div></div>
        <Flash searchParams={searchParams} />
        <label>Email<input name="email" type="email" required autoComplete="email" /></label>
        <label>Password<input name="password" type="password" required autoComplete="current-password" /></label>
        <button className="btn gold">Sign in</button>
        <p className="muted" style={{ fontSize: ".8rem" }}>Accounts are created by an admin.</p>
      </form>
    </div>
  );
}
