import { redirect } from "next/navigation";
import { getSessionUser, homePathFor } from "@/app/lib/auth";
import LoginForm from "./LoginForm";
import FirstLoginPasswordDialog from "./FirstLoginPasswordDialog";

export const metadata = { title: "Sign in | ClaimGuard" };

export default async function LoginPage() {
  const user = await getSessionUser();
  if (user && !user.mustChangePassword) redirect(homePathFor(user.role));

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f4f6fa] px-4">
      {user?.mustChangePassword && (
        <FirstLoginPasswordDialog fullName={user.fullName} email={user.email} />
      )}
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#315ee7] text-xl font-bold text-white">
            C
          </span>
          <div>
            <p className="text-lg font-bold tracking-tight text-[#172b4d]">ClaimGuard</p>
            <p className="text-xs text-slate-500">Claims intelligence</p>
          </div>
        </div>
        <div className="panel p-6">
          <h1 className="text-lg font-bold text-[#172b4d]">Sign in</h1>
          <p className="mt-1 mb-5 text-sm text-slate-500">
            Policyholders, claims adjusters and administrators sign in here.
          </p>
          <LoginForm />
          <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4 text-xs text-slate-500">
            <a href="/register" className="font-semibold text-[#315ee7] hover:underline">
              Create account
            </a>
            <a href="/verify-email" className="hover:text-slate-800 hover:underline">
              Verify email
            </a>
          </div>
        </div>
      </div>
    </main>
  );
}
