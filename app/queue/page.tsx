import { ComingSoon } from "@/components/ComingSoon";

// Public: no login. Never show names, phones, area or money here.
export default function QueuePage() {
  return (
    <main className="mx-auto max-w-3xl p-4">
      <ComingSoon title="menu.board" builder="Ansh" />
    </main>
  );
}
