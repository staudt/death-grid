# Sound effect overrides

The game synthesizes placeholder sounds for every effect at startup. To replace any of
them with real audio, drop files in this folder and list the effect names in `index.json`.

1. Put files in this folder named `<SfxName>.ogg` (or `.mp3` as a fallback), for example
   `zombie_groan.ogg` or `shotgun_fire.mp3`.
2. For random variants, add `<SfxName>_1.ogg`, `<SfxName>_2.ogg`, ... The base file is
   optional; numbering should run without gaps from 1 (or from the base name).
3. Add the base name to `index.json`, for example `["shotgun_fire", "zombie_groan"]`.
   Names not listed here are ignored, so a file on its own does nothing.

Files are fetched and decoded when the audio is unlocked. Any file that is missing or
fails to decode falls back to the synthesized sound. Only the names in `SfxName`
(see `src/game/types.ts`) are used.
