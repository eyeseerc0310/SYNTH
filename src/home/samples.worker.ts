// samples.worker.ts (HOMEBASE) — records the sampled sounds' notes (samples.ts) off the page's own thread,
// so the desk never stutters while a sound is got ready. One note per message.

import { render, type Inst } from './samples';

const me = self as unknown as { onmessage: ((e: MessageEvent<{ inst: Inst; root: number; sr: number }>) => void) | null; postMessage(m: unknown, t: Transferable[]): void };
me.onmessage = e => {
  const { inst, root, sr } = e.data;
  const t = render(inst, root, sr);
  me.postMessage({ inst, root, take: t }, [t.data.buffer]);
};
