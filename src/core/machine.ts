/**
 * Player state machine (PROJECT.md §5). Pure reducer: no timers, no side
 * effects, no DOM. A controller hook (Step 8) owns timers and services and
 * dispatches events; this file only decides "given this state + event,
 * what is the next state?".
 *
 * Flow: intro → requestingCamera → loadingModel (pack loads in parallel)
 *       → ready → holding → revealing → cooldown → ready.
 * Kiosk: ready → attract after idle timeout.
 * Every error state has a Retry that returns to the right earlier state.
 */

export const PLAYER_STATES = [
  "boot",
  "intro",
  "requestingCamera",
  "loadingModel",
  "ready",
  "holding",
  "revealing",
  "cooldown",
  "attract",
  "errCameraDenied",
  "errCameraMissing",
  "errModel",
  "errPack",
  "errUnsupported",
  "errOffline",
] as const;

export type PlayerState = (typeof PLAYER_STATES)[number];

export const ERROR_STATES: readonly PlayerState[] = [
  "errCameraDenied",
  "errCameraMissing",
  "errModel",
  "errPack",
  "errUnsupported",
  "errOffline",
];

export function isErrorState(state: PlayerState): boolean {
  return ERROR_STATES.includes(state);
}

/** Minimal meme shape needed for a MATCHED event. */
export interface MatchedMemeRef {
  id: string;
}

/**
 * Events (PROJECT.md §5). FRAME vectors and MATCHED memes are carried as
 * opaque values; the controller attaches real data when dispatching.
 */
export type PlayerEvent =
  | { type: "START" }
  | { type: "CAMERA_OK" }
  | { type: "CAMERA_DENIED" }
  | { type: "CAMERA_MISSING" }
  | { type: "MODEL_OK" }
  | { type: "MODEL_FAIL" }
  | { type: "PACK_OK" }
  | { type: "PACK_FAIL" }
  | { type: "FRAME"; vector: readonly number[] | null }
  | { type: "HOLD_DONE" }
  | { type: "MATCHED"; meme: MatchedMemeRef }
  | { type: "AUDIO_ENDED" }
  | { type: "COOLDOWN_DONE" }
  | { type: "IDLE_TIMEOUT" }
  | { type: "RETRY" }
  /** User backs out of the loading screens (timeout escape hatch). */
  | { type: "CANCEL" };

export type PlayerAction =
  | { type: "requestCamera" }
  | { type: "loadModel" }
  | { type: "loadPack" }
  | { type: "startFrames" }
  | { type: "stopFrames" }
  | { type: "resetHold" }
  | { type: "playMemeAudio"; memeId: string }
  | { type: "stopAudio" }
  | { type: "startCooldown" }
  | { type: "startIdleTimer" }
  | { type: "cancelIdleTimer" };

export interface MachineContext {
  /** Kiosk mode (`?kiosk=1`): enables the ready → attract idle timeout. */
  kiosk: boolean;
  /** Current matched meme (set on MATCHED, cleared on returning to ready/intro). */
  currentMemeId: string | null;
  /** Last expressive frame vector seen while holding (for the debug overlay). */
  lastVector: readonly number[] | null;
}

export interface MachineState {
  state: PlayerState;
  ctx: MachineContext;
  /** Side-effect intents for the controller to execute after this transition. */
  actions: PlayerAction[];
}

export const INITIAL_CONTEXT: MachineContext = {
  kiosk: false,
  currentMemeId: null,
  lastVector: null,
};

export function initialMachineState(ctx: Partial<MachineContext> = {}): MachineState {
  return {
    state: "boot",
    ctx: { ...INITIAL_CONTEXT, ...ctx },
    actions: [],
  };
}

/**
 * Where RETRY goes from each error state. Exported so tests + docs can
 * assert the full table.
 */
export const RETRY_TARGET: Readonly<Record<string, PlayerState>> = {
  errCameraDenied: "requestingCamera",
  errCameraMissing: "requestingCamera",
  errModel: "loadingModel",
  errPack: "loadingModel",
  errUnsupported: "intro",
  errOffline: "loadingModel",
};

/**
 * Pure reducer. Unknown / inapplicable events are ignored (state unchanged,
 * no actions) rather than throwing — the player must never crash on a stray
 * timer or a late frame.
 */
export function reduce(
  machine: MachineState,
  event: PlayerEvent,
  settings?: { kiosk?: boolean },
): MachineState {
  const { state, ctx } = machine;
  const kiosk = settings?.kiosk ?? ctx.kiosk;
  const nextCtx: MachineContext = { ...ctx, kiosk };
  const go = (next: PlayerState, actions: PlayerAction[] = []): MachineState => ({
    state: next,
    ctx: nextCtx,
    actions,
  });
  const stay = (patch: Partial<MachineContext> = {}): MachineState => ({
    state,
    ctx: { ...nextCtx, ...patch },
    actions: [],
  });

  switch (state) {
    case "boot": {
      // One START goes straight to the camera request. (Older builds
      // needed two STARTs — boot→intro→requestingCamera — because the
      // intro screen rendered over 'boot'; page.tsx now renders intro
      // for boot, so a single dispatch suffices and can't be lost.)
      if (event.type === "START") {
        return go("requestingCamera", [{ type: "requestCamera" }, { type: "loadPack" }]);
      }
      return stay();
    }

    case "intro": {
      if (event.type === "START") {
        return go("requestingCamera", [{ type: "requestCamera" }, { type: "loadPack" }]);
      }
      return stay();
    }

    case "requestingCamera": {
      if (event.type === "CAMERA_OK") return go("loadingModel", [{ type: "loadModel" }]);
      if (event.type === "CAMERA_DENIED") return go("errCameraDenied");
      if (event.type === "CAMERA_MISSING") return go("errCameraMissing");
      if (event.type === "PACK_FAIL") return go("errPack");
      if (event.type === "CANCEL") return go("intro", [{ type: "stopFrames" }]);
      return stay();
    }

    case "loadingModel": {
      if (event.type === "MODEL_OK") {
        return go("ready", [
          { type: "startFrames" },
          ...(kiosk ? [{ type: "startIdleTimer" } as PlayerAction] : []),
        ]);
      }
      if (event.type === "MODEL_FAIL") return go("errModel");
      if (event.type === "PACK_FAIL") return go("errPack");
      if (event.type === "CANCEL") return go("intro", [{ type: "stopFrames" }]);
      return stay();
    }

    case "ready": {
      if (event.type === "IDLE_TIMEOUT" && kiosk) {
        return go("attract", [{ type: "stopFrames" }]);
      }
      if (event.type === "FRAME") {
        if (event.vector) {
          // Expressive frame: begin holding. The controller owns the
          // anchor + timer; the reducer just records the vector.
          return {
            state: "holding",
            ctx: { ...nextCtx, lastVector: event.vector },
            actions: kiosk ? [{ type: "cancelIdleTimer" }] : [],
          };
        }
        return stay({ lastVector: null });
      }
      // A late pack failure must not leave a settings-less game running
      // (handleFrame would never match). Surface the pack error instead.
      if (event.type === "PACK_FAIL") return go("errPack");
      return stay();
    }

    case "holding": {
      if (event.type === "FRAME") {
        // Null (neutral / no face) breaks the hold.
        if (!event.vector) {
          return {
            state: "ready",
            ctx: { ...nextCtx, lastVector: null },
            actions: [
              { type: "resetHold" },
              ...(kiosk ? [{ type: "startIdleTimer" } as PlayerAction] : []),
            ],
          };
        }
        return stay({ lastVector: event.vector });
      }
      if (event.type === "HOLD_DONE") {
        // Controller calls pickMeme and dispatches MATCHED with the result.
        // Stay in holding until MATCHED arrives (same tick in practice).
        return stay();
      }
      if (event.type === "MATCHED") {
        // Lock-in: stop frame detection NOW. The reveal (image + audio)
        // owns the screen until the clip has played out and the floor
        // elapsed (controller dispatches AUDIO_ENDED). Running face
        // detection through a reveal made matches flash and loop.
        return {
          state: "revealing",
          ctx: { ...nextCtx, currentMemeId: event.meme.id },
          actions: [{ type: "stopFrames" }, { type: "playMemeAudio", memeId: event.meme.id }],
        };
      }
      if (event.type === "PACK_FAIL") return go("errPack");
      return stay();
    }

    case "revealing": {
      // Locked: frames are dropped (detection is stopped anyway), and
      // only AUDIO_ENDED — dispatched by the controller after the clip
      // finished/failed AND the min-reveal floor elapsed — advances.
      if (event.type === "AUDIO_ENDED") {
        return go("cooldown", [{ type: "startCooldown" }]);
      }
      return stay();
    }

    case "cooldown": {
      if (event.type === "COOLDOWN_DONE") {
        return {
          state: "ready",
          ctx: { ...nextCtx, currentMemeId: null, lastVector: null },
          actions: [
            { type: "startFrames" },
            ...(kiosk ? [{ type: "startIdleTimer" } as PlayerAction] : []),
          ],
        };
      }
      // Frames during cooldown are IGNORED — this used to skip straight
      // back to holding, so the visitor's still-pulled face instantly
      // re-matched and reveals strobed forever. The next match can only
      // start after COOLDOWN_DONE returns us to ready (and a fresh hold).
      return stay();
    }

    case "attract": {
      if (event.type === "FRAME" && event.vector) {
        return {
          state: "ready",
          ctx: { ...nextCtx, lastVector: event.vector },
          actions: [{ type: "startFrames" }],
        };
      }
      if (event.type === "START") {
        return go("ready", [{ type: "startFrames" }]);
      }
      return stay();
    }

    default: {
      // Error states (and any future state):
      if (isErrorState(state) && event.type === "RETRY") {
        const target = RETRY_TARGET[state] ?? "intro";
        const actions: PlayerAction[] = [];
        if (target === "requestingCamera") actions.push({ type: "requestCamera" });
        if (target === "loadingModel") actions.push({ type: "loadModel" }, { type: "loadPack" });
        return go(target, actions);
      }
      return stay();
    }
  }
}
