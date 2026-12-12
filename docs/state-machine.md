# Player state machine

Source: `src/core/machine.ts` (pure reducer). This diagram is generated from the
transition table in that file — keep them in sync (Step 4).

```mermaid
stateDiagram-v2
    [*] --> boot
    boot --> intro: START
    intro --> requestingCamera: START
    requestingCamera --> loadingModel: CAMERA_OK
    requestingCamera --> errCameraDenied: CAMERA_DENIED
    requestingCamera --> errCameraMissing: CAMERA_MISSING
    requestingCamera --> errPack: PACK_FAIL
    loadingModel --> ready: MODEL_OK
    loadingModel --> errModel: MODEL_FAIL
    loadingModel --> errPack: PACK_FAIL
    ready --> holding: FRAME(vector)
    ready --> attract: IDLE_TIMEOUT [kiosk]
    holding --> ready: FRAME(null)
    holding --> revealing: MATCHED(meme)
    revealing --> cooldown: AUDIO_ENDED
    cooldown --> ready: COOLDOWN_DONE
    cooldown --> holding: FRAME(vector)
    attract --> ready: FRAME(vector) / START
    errCameraDenied --> requestingCamera: RETRY
    errCameraMissing --> requestingCamera: RETRY
    errModel --> loadingModel: RETRY
    errPack --> loadingModel: RETRY
    errUnsupported --> intro: RETRY
    errOffline --> loadingModel: RETRY
```

Notes:

- Inapplicable events are ignored (no transition, no throw) so stray timers
  or late frames can never crash the player.
- Timers and side effects live in the controller hook (Step 8), which
  dispatches `FRAME` / `HOLD_DONE` / `MATCHED` / `AUDIO_ENDED` /
  `COOLDOWN_DONE` / `IDLE_TIMEOUT` and executes the reducer's actions.
- In kiosk mode (`?kiosk=1`) `ready` starts an idle timer; `IDLE_TIMEOUT`
  moves to `attract`, and any face (`FRAME(vector)`) wakes it.
- `HOLD_DONE` alone does not transition: the controller runs `pickMeme`
  and immediately dispatches `MATCHED` (or drops back via a null frame).
