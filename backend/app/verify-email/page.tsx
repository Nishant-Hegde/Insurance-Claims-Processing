import VerifyEmailClient from "./VerifyEmailClient";

export const metadata = { title: "Verify email | ClaimGuard" };

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const sp = await searchParams;
  const raw = Array.isArray(sp.token) ? sp.token[0] : sp.token;
  const token = raw?.trim() || null;

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f4f6fa] px-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#315ee7] text-xl font-bold text-white">
            C
          </span>
          <div>
            <p className="text-lg font-bold tracking-tight text-[#172b4d]">ClaimGuard</p>
            <p className="text-xs text-slate-500">Email verification</p>
          </div>
        </div>
        <div className="panel p-6">
          <h1 className="mb-4 text-lg font-bold text-[#172b4d]">Account verification</h1>
          <VerifyEmailClient token={token} />
        </div>
      </div>
    </main>
  );
}
