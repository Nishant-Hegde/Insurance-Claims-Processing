import { redirect } from "next/navigation";
import { getSessionUser, homePathFor } from "@/app/lib/auth";
import RegisterForm from "./RegisterForm";

export const metadata = { title: "Create account | ClaimGuard" };

export default async function RegisterPage() {
  const user = await getSessionUser();
  if (user && !user.mustChangePassword) redirect(homePathFor(user.role));
  if (user?.mustChangePassword) redirect("/login");

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f4f6fa] px-4 py-8">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#315ee7] text-xl font-bold text-white">
            C
          </span>
          <div>
            <p className="text-lg font-bold tracking-tight text-[#172b4d]">ClaimGuard</p>
            <p className="text-xs text-slate-500">Policyholder registration</p>
          </div>
        </div>
        <div className="panel p-6">
          <h1 className="text-lg font-bold text-[#172b4d]">Create account</h1>
          <p className="mt-1 mb-5 text-sm text-slate-500">
            Register as a policyholder to submit and track insurance claims.
          </p>
          <RegisterForm />
          <p className="mt-5 border-t border-slate-100 pt-4 text-center text-xs text-slate-500">
            Already have an account?{" "}
            <a href="/login" className="font-semibold text-[#315ee7] hover:underline">
              Sign in
            </a>
          </p>
        </div>
      </div>
    </main>
  );
}
