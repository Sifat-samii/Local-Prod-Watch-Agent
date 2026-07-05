import { realtimeBus } from "@/lib/realtime";
import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSession();
  if (!session) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  let cleanup: (() => void) | undefined;

  const stream = new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder();
      let closed = false;

      cleanup = () => {
        if (closed) return;
        closed = true;
        unsub();
        clearInterval(interval);
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };

      const send = (data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
        } catch {
          cleanup?.();
        }
      };

      send({ type: "connected", at: new Date().toISOString() });
      const unsub = realtimeBus.subscribe(send);
      const interval = setInterval(() => {
        send({ type: "heartbeat", at: new Date().toISOString() });
      }, 60000);
    },
    cancel() {
      cleanup?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
