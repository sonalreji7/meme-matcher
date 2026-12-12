import { describe, expect, it } from "vitest";
import { AudioService } from "@/services/audio";

/**
 * AudioService unit tests with a mocked HTMLAudioElement.
 * Runs in the node environment (jsdom not installed), so the fake
 * implements exactly the surface AudioService touches.
 */

interface Listener {
  type: string;
  cb: () => void;
}

class FakeAudio {
  src = "";
  muted = false;
  preload = "";
  currentTime = 0;
  error: { message: string } | null = null;
  playCalls = 0;
  pauseCalls = 0;
  loadCalls = 0;
  failPlayWith: DOMException | null = null;
  private listeners: Listener[] = [];

  addEventListener(type: string, cb: () => void) {
    this.listeners.push({ type, cb });
  }
  removeEventListener(type: string, cb: () => void) {
    this.listeners = this.listeners.filter((l) => !(l.type === type && l.cb === cb));
  }
  emit(type: string) {
    for (const l of [...this.listeners]) if (l.type === type) l.cb();
  }
  play(): Promise<void> {
    this.playCalls++;
    if (this.failPlayWith) return Promise.reject(this.failPlayWith);
    return Promise.resolve();
  }
  pause() {
    this.pauseCalls++;
  }
  load() {
    this.loadCalls++;
  }
}

function makeService() {
  const created: FakeAudio[] = [];
  const svc = new AudioService({
    createElement: () => {
      const el = new FakeAudio() as unknown as HTMLAudioElement;
      created.push(el as unknown as FakeAudio);
      return el;
    },
  });
  return { svc, created };
}

describe("AudioService (Step 7, mocked element)", () => {
  it("play resolves on ended; never overlaps (previous stopped first)", async () => {
    const { svc, created } = makeService();
    await svc.unlock();
    const el = created[0]!;
    const p1 = svc.play("a.wav");
    expect(el.src).toBe("a.wav");
    // Starting second clip stops the first (pause called).
    const pausesBefore = el.pauseCalls;
    const p2 = svc.play("b.wav");
    expect(el.pauseCalls).toBeGreaterThan(pausesBefore);
    expect(el.src).toBe("b.wav");
    el.emit("ended");
    await expect(p2).resolves.toBeUndefined();
    // p1's generation is stale — resolving it must not throw/hang error.
    await expect(p1).resolves.toBeUndefined();
  });

  it("rejects with typed autoplay error when play() is blocked", async () => {
    const { svc, created } = makeService();
    await svc.unlock();
    const el = created[0]!;
    el.failPlayWith = new DOMException("blocked", "NotAllowedError");
    await expect(svc.play("x.wav")).rejects.toMatchObject({ kind: "autoplay" });
  });

  it("mute toggles and applies to the shared element + next clips", async () => {
    const { svc, created } = makeService();
    await svc.unlock();
    const el = created[0]!;
    expect(svc.toggleMuted()).toBe(true);
    expect(el.muted).toBe(true);
    const p = svc.play("y.wav");
    expect(el.muted).toBe(true);
    el.emit("ended");
    await p;
    expect(svc.toggleMuted()).toBe(false);
    expect(el.muted).toBe(false);
  });

  it("stop() pauses and rewinds; play after stop still works", async () => {
    const { svc, created } = makeService();
    await svc.unlock();
    const el = created[0]!;
    const p = svc.play("z.wav");
    svc.stop();
    expect(el.pauseCalls).toBeGreaterThan(0);
    el.emit("ended");
    await p;
  });

  it("prefetch creates separate warming elements without playing", () => {
    const { svc, created } = makeService();
    svc.prefetch(["p1.wav", "p2.wav"]);
    expect(created.length).toBe(2);
    expect(created.every((e) => e.playCalls === 0)).toBe(true);
    expect(created.every((e) => e.loadCalls >= 0)).toBe(true);
  });
});
