import { Nav } from "@/components/nav";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col md:flex-row">
      <Nav />
      <main className="flex min-w-0 flex-1 flex-col">{children}</main>
    </div>
  );
}
