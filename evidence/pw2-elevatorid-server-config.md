# ElevatorID passive SERVER configuration

This is an opt-in exact PW2 9.3.0 / Forge 47.4.20 config receipt, not a
PLAY-channel implementation. The native SERVER registration in
`ElevatorMod.<init>` uses `ModConfig.SPEC`, constructed by
`ModConfig$CommonGeneral`. The exact JAR is
`elevatorid-1.20.1-1.9.2-forge.jar`, SHA-256
`d523913b83a3a40f8708fca6c556de033a9027b0adfc0569659c6ade6dd99020`.

One `[General]` table contains six booleans (`sameColor`,
`precisionTarget`, `mobSpawn`, `resetPitchNormal`,
`resetPitchDirectional`, `useXP`), `range` (integer 3–4064 inclusive),
and `XPPointsAmount` (integer 1–2147483647 inclusive). The original
config loading/reloading callbacks only log. These settings configure
gameplay code; parsing the complete file does not teleport anyone,
consume XP, allow mob spawns, install an ElevatorID PLAY channel, or
enable the elevator block action.

The handler accepts only its complete typed canonical shape at the
version-pinned config stage, retains no raw document, and discards the
projection on disconnect. See the bounded
[original queue cross-read](../tools/pw2-small-server-config-crossread.js)
for comparisons against the stock library and changed boundary values.
