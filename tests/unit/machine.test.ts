import { describe, expect, it } from "vitest";
import {
  ERROR_STATES,
  RETRY_TARGET,
  initialMachineState,
  isErrorState,
  reduce,
  type MachineState,
  type PlayerEvent,
} from "@/core/machine";

const vec = [0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

function drive(events: PlayerEvent[], start: MachineState = initialMachineState()): MachineState {
  return events.reduce((m, e) => reduce(m, e), start);
}

function toReady(kiosk = false): MachineState {
  return drive(
    [
      { type: "START" }, // boot -> requestingCamera (single dispatch)
      { type: "CAMERA_OK" }, // -> loadingModel
      { type: "MODEL_OK" }, // -> ready
    ],
    initialMachineState({ kiosk }),
  );
}

describe("machine: happy path (PROJECT §5)", () => {
  it("boot -> requestingCamera -> loadingModel -> ready (one START)", () => {
    let m = initialMachineState();
    expect(m.state).toBe("boot");
    m = reduce(m, { type: "START" });
    expect(m.state).toBe("requestingCamera");
    expect(m.actions.map((a) => a.type)).toContain("requestCamera");
    expect(m.actions.map((a) => a.type)).toContain("loadPack");
    m = reduce(m, { type: "CAMERA_OK" });
    expect(m.state).toBe("loadingModel");
    m = reduce(m, { type: "MODEL_OK" });
    expect(m.state).toBe("ready");
    expect(m.actions.map((a) => a.type)).toContain("startFrames");
  });

  it("CANCEL from the loading screens returns to intro", () => {
    const requesting = drive([{ type: "START" }]);
    expect(reduce(requesting, { type: "CANCEL" }).state).toBe("intro");
    const loading = toReady();
    const loadingModel: MachineState = { ...loading, state: "loadingModel", actions: [] };
    expect(reduce(loadingModel, { type: "CANCEL" }).state).toBe("intro");
  });

  it("PACK_FAIL in ready/holding surfaces errPack instead of being swallowed", () => {
    expect(reduce(toReady(), { type: "PACK_FAIL" }).state).toBe("errPack");
    const holding = reduce(toReady(), { type: "FRAME", vector: vec });
    expect(holding.state).toBe("holding");
    expect(reduce(holding, { type: "PACK_FAIL" }).state).toBe("errPack");
  });

  it("ready -> holding -> revealing -> cooldown -> ready", () => {
    let m = toReady();
    m = reduce(m, { type: "FRAME", vector: vec });
    expect(m.state).toBe("holding");
    m = reduce(m, { type: "HOLD_DONE" });
    expect(m.state).toBe("holding"); // waits for MATCHED
    m = reduce(m, { type: "MATCHED", meme: { id: "shocked-1" } });
    expect(m.state).toBe("revealing");
    expect(m.ctx.currentMemeId).toBe("shocked-1");
    // Lock-in: detection stops and audio starts in the same transition.
    expect(m.actions).toEqual([
      { type: "stopFrames" },
      { type: "playMemeAudio", memeId: "shocked-1" },
    ]);
    m = reduce(m, { type: "AUDIO_ENDED" });
    expect(m.state).toBe("cooldown");
    m = reduce(m, { type: "COOLDOWN_DONE" });
    expect(m.state).toBe("ready");
    expect(m.ctx.currentMemeId).toBeNull();
  });

  it("neutral frame during holding drops back to ready", () => {
    let m = toReady();
    m = reduce(m, { type: "FRAME", vector: vec });
    expect(m.state).toBe("holding");
    m = reduce(m, { type: "FRAME", vector: null });
    expect(m.state).toBe("ready");
    expect(m.ctx.lastVector).toBeNull();
  });

  it("frames during revealing and cooldown are ignored — the reveal locks until it has played", () => {
    let m = toReady();
    m = reduce(m, { type: "FRAME", vector: vec });
    m = reduce(m, { type: "MATCHED", meme: { id: "x" } });
    expect(m.state).toBe("revealing");
    // Face still pulled during the reveal: must NOT advance or re-match.
    m = reduce(m, { type: "FRAME", vector: vec });
    expect(m.state).toBe("revealing");
    expect(m.ctx.currentMemeId).toBe("x");
    m = reduce(m, { type: "AUDIO_ENDED" });
    expect(m.state).toBe("cooldown");
    // Regression (the strobe loop): an expressive frame during cooldown
    // used to skip straight back to holding, so one pulled face flashed
    // match after match without ever playing a clip through.
    m = reduce(m, { type: "FRAME", vector: vec });
    expect(m.state).toBe("cooldown");
    expect(m.ctx.currentMemeId).toBe("x");
    // Only COOLDOWN_DONE releases the lock — then a fresh hold is needed.
    m = reduce(m, { type: "COOLDOWN_DONE" });
    expect(m.state).toBe("ready");
    expect(m.ctx.currentMemeId).toBeNull();
    m = reduce(m, { type: "FRAME", vector: vec });
    expect(m.state).toBe("holding");
  });
});

describe("machine: errors + RETRY", () => {
  it("camera denied / missing from requestingCamera", () => {
    const requesting = drive([{ type: "START" }]);
    expect(reduce(requesting, { type: "CAMERA_DENIED" }).state).toBe("errCameraDenied");
    expect(reduce(requesting, { type: "CAMERA_MISSING" }).state).toBe("errCameraMissing");
  });

  it("model / pack failures from loadingModel", () => {
    const loading: MachineState = { ...toReady(), state: "loadingModel", actions: [] };
    expect(reduce(loading, { type: "MODEL_FAIL" }).state).toBe("errModel");
    expect(reduce(loading, { type: "PACK_FAIL" }).state).toBe("errPack");
  });

  it("every error state retries to its documented target", () => {
    for (const err of ERROR_STATES) {
      const m: MachineState = { state: err, ctx: initialMachineState().ctx, actions: [] };
      const next = reduce(m, { type: "RETRY" });
      expect(next.state).toBe(RETRY_TARGET[err]);
      expect(isErrorState(next.state)).toBe(false);
    }
  });

  it("RETRY from a non-error state is a no-op", () => {
    const ready = toReady();
    expect(reduce(ready, { type: "RETRY" }).state).toBe("ready");
  });
});

describe("machine: kiosk idle", () => {
  it("IDLE_TIMEOUT in ready goes to attract only in kiosk mode", () => {
    const kioskReady = toReady(true);
    expect(reduce(kioskReady, { type: "IDLE_TIMEOUT" }).state).toBe("attract");

    const normalReady = toReady(false);
    expect(reduce(normalReady, { type: "IDLE_TIMEOUT" }).state).toBe("ready");
  });

  it("any face in attract wakes to ready", () => {
    let m = toReady(true);
    m = reduce(m, { type: "IDLE_TIMEOUT" });
    expect(m.state).toBe("attract");
    m = reduce(m, { type: "FRAME", vector: vec });
    expect(m.state).toBe("ready");
    // No face: stays in attract.
    let a = reduce(toReady(true), { type: "IDLE_TIMEOUT" });
    a = reduce(a, { type: "FRAME", vector: null });
    expect(a.state).toBe("attract");
  });
});

describe("machine: inapplicable events are ignored, never throw", () => {
  const states: MachineState[] = [
    initialMachineState(),
    { ...toReady(), state: "intro", actions: [] },
    { ...toReady(), state: "revealing", actions: [] },
    { ...toReady(), state: "errModel", actions: [] },
  ];
  const weird: PlayerEvent[] = [
    { type: "CAMERA_OK" },
    { type: "MODEL_OK" },
    { type: "HOLD_DONE" },
    { type: "AUDIO_ENDED" },
    { type: "COOLDOWN_DONE" },
    { type: "MATCHED", meme: { id: "nope" } },
    { type: "FRAME", vector: vec },
  ];

  it("does not throw and does not leave a known state", () => {
    for (const s of states) {
      for (const e of weird) {
        const next = reduce(s, e);
        expect(typeof next.state).toBe("string");
        expect(next.state.length).toBeGreaterThan(0);
      }
    }
  });

  it("FRAME in boot is ignored", () => {
    const m = reduce(initialMachineState(), { type: "FRAME", vector: vec });
    expect(m.state).toBe("boot");
  });
});
