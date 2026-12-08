import { Suspense } from "react";
import { SignInForm } from "./sign-in-form";

export default function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-12">
      <section className="w-full max-w-sm rounded-2xl border border-line bg-surface p-6">
        <h1 className="text-[28px] font-bold tracking-[-0.02em]">Sign in</h1>
        <p className="mt-1 mb-5 text-[15px] text-muted">We&apos;ll email you a link. No password needed.</p>
        <Suspense fallback={<SignInForm linkError={false} />}>
          <SignInFormWithParams searchParams={searchParams} />
        </Suspense>
      </section>
    </main>
  );
}

async function SignInFormWithParams({ searchParams }: Pick<PageProps<"/sign-in">, "searchParams">) {
  const { error } = await searchParams;
  return <SignInForm linkError={error === "link"} />;
}
