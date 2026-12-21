import Link from "next/link";

export default function CustomerPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-semibold">Customer portal</h1>
      <p className="text-muted-foreground">This portal is coming soon.</p>
      <Link href="/" className="text-primary underline">
        Back to home
      </Link>
    </main>
  );
}
