import Link from "next/link";
import { Logo } from "@/components/Logo";
import { Suspense } from "react";
import { signOutAction } from "@/app/actions";
import { DemoToggle } from "@/components/DemoToggle";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="flex items-center justify-between border-b border-border px-6 py-3">
        <Link href="/">
          <Logo />
        </Link>
        <nav className="flex items-center gap-4 text-sm">
          <Link href="/" className="text-muted hover:text-foreground">Clients</Link>
          <Link href="/launches" className="text-muted hover:text-foreground">Launches</Link>
          <Link href="/clients/import" className="text-muted hover:text-foreground">Connect Meta</Link>
          <Link href="/clients/new" className="text-muted hover:text-foreground">New client</Link>
          <Link href="/settings/api-keys" className="text-muted hover:text-foreground">API</Link>
          <Suspense fallback={<span className="text-muted">Demo mode</span>}>
            <DemoToggle />
          </Suspense>
          <form action={signOutAction}>
            <button className="text-muted hover:text-foreground">Sign out</button>
          </form>
        </nav>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 p-6">{children}</main>
    </div>
  );
}
