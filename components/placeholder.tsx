export function Placeholder({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mx-auto w-full max-w-5xl px-4 py-8">
      <h1 className="text-[32px] font-bold tracking-[-0.02em]">{title}</h1>
      <p className="mt-2 text-[15px] text-muted">{children}</p>
    </section>
  );
}
