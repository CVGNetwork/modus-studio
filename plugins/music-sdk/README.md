# MODUS Music Studio Pro — Plugin SDK 1.0

MODUS native music plugins are small JSON manifests. They declare parameters, presets and an allowlisted DSP engine. The MODUS audio engine builds the real Web Audio graph from those declarations. Manifests never run scripts, load DLLs or touch the file system, so a bad manifest cannot crash or corrupt a project.

## What is hosted now

- **Native MODUS plugins** (this SDK): effects and MIDI tools that use the allowlisted Web Audio engines below. They run live in Music Studio Pro and in offline WAV renders.
- **Detected binary formats**: VST3, VST2, AU, CLAP, LV2, LADSPA and DSSI. The Plugin Manager scans standard folders and reports what is installed. This browser build does **not** host binary plugins.

## Install

1. Copy `template.modusplugin.json` and edit it.
2. Open **Music Studio Pro → Plugins → Install manifest…** and pick the JSON file (or drop it on the Plugin Manager).
3. Add the installed plugin to a track insert chain or MIDI chain.

The Plugin Manager validates a manifest before install and shows exact errors. `GET /api/music/plugins/sdk` returns this documentation, the template, the example manifest and the allowlisted engine list for tools that build manifests.

## Manifest fields

| Field | Required | Notes |
| --- | --- | --- |
| `manifestVersion` | yes | Must be `1`. |
| `id` | yes | 3–81 characters, letters, numbers, dots, dashes, underscores. Use a reverse-domain id, for example `com.example.my-eq`. |
| `name` | yes | Shown in the plugin browser and insert menus. |
| `version` | yes | For example `1.0.0`. |
| `developer` | yes | Your name or studio. |
| `description` | yes | One or two short sentences. |
| `kind` | yes | `effect`, `midi` or `utility`. Instruments are created in the Instrument Lab. |
| `category` | no | `eq`, `dynamics`, `reverb`, `delay`, `modulation`, `distortion`, `filter`, `stereo`, `mastering`, `utility` or `midi`. |
| `engine` | yes | One of the allowlisted engines below. |
| `params` | yes | Up to 64 parameter definitions. Each needs `key`, `label` and `default`. Optional: `min`, `max`, `step`, `unit`, `kind` (`range`, `select`, `toggle`, `text`) and `options` for selects. |
| `presets` | no | Up to 32 entries: `{ "name": "Preset name", "params": { ... } }`. |
| `permissions` | no | Short labels such as `audio.process` or `midi.process`. |
| `license`, `homepage` | no | Short text and an http(s) link. |

## Allowlisted engines

**Audio effects (`kind: "effect"`)**

`gain`, `eq3`, `compressor`, `limiter`, `delay`, `reverb`, `chorus`, `flanger`, `phaser`, `distortion`, `bitcrusher`, `filter`, `stereo`, `tremolo`, `multiband`, `exciter`, `deesser`

**MIDI tools (`kind: "midi"`)**

`arp`, `chord`, `scale`, `velocity`, `humanize`, `echo`

A manifest can rename and recombine these engines with its own parameters, parameter ranges and presets. It cannot add a new DSP algorithm. This limit keeps processing predictable and sandboxed.

### Engine parameter keys

- `gain`: `gainDb`, `phase` (`normal` | `invert`)
- `eq3`: `lowDb`, `midDb`, `midHz`, `midQ`, `highDb`
- `compressor`: `thresholdDb`, `ratio`, `attackMs`, `releaseMs`, `kneeDb`, `makeupDb`, `mix`
- `limiter`: `thresholdDb`, `releaseMs`, `makeupDb`
- `reverb`: `sizeSec`, `damping`, `preDelayMs`, `mix`
- `delay`: `timeMs`, `feedback`, `toneHz`, `mix`
- `distortion`: `drive`, `toneHz`, `outputDb`, `mix`
- `bitcrusher`: `bits`, `toneHz`, `outputDb`, `mix`
- `filter`: `mode`, `cutoffHz`, `q`, `lfoHz`, `lfoDepth`, `mix`
- `chorus`: `rateHz`, `depthMs`, `delayMs`, `mix`
- `flanger`: `rateHz`, `depth`, `feedback`, `mix`
- `phaser`: `rateHz`, `depth`, `feedback`, `mix`
- `stereo`: `width`, `bassMonoHz`
- `tremolo`: `rateHz`, `depth`, `shape`, `mix`
- `multiband`: `lowThreshDb`, `midThreshDb`, `highThreshDb`, `ratio`, `attackMs`, `releaseMs`, `makeupDb`
- `exciter`: `cutoffHz`, `amount`, `mix`
- `deesser`: `freqHz`, `thresholdDb`, `ratio`, `mix`
- `arp` (MIDI): `rateBeats`, `octaves`, `mode`, `gate`, `mix`
- `chord` (MIDI): `type`, `spread`, `mix`
- `velocity` (MIDI): `gain`, `curve`, `floor`, `mix`
- `echo` (MIDI): `timeBeats`, `repeats`, `feedback`, `pitchShift`, `mix`
- `humanize` (MIDI): `amount`
- `scale` (MIDI): `root`, `scale`

## Preset management

Track inserts store the plugin id, name, enabled state and parameter values in the Music Studio Pro project file. Named presets from the manifest appear in the plugin's parameter panel. The Plugin Manager also stores your installed manifests, enabled state and custom settings in this browser. Export a project and share the manifest JSON to share the plugin with another MODUS user.

## Versioning

Increase `version` when you change defaults or presets. Keep `id` stable so projects find the plugin after an update. A project that references an uninstalled plugin keeps the stored parameter values and shows the insert as missing until the manifest is installed again.

## Debugging and testing

- The Plugin Manager validates fields, duplicate parameter keys, ranges and the engine allowlist before install and shows exact errors.
- Test a plugin live on a short clip, then render a mixdown and compare. Offline renders use the same DSP builders as live playback.
- MIDI tools run before notes reach the instrument, so their effect is visible in the piano roll preview and in exports.

## Security limits

- No JavaScript, WebAssembly, native libraries or network calls are allowed in a manifest.
- Parameter values are clamped to their declared min/max before they reach the audio graph.
- Binary plugin scanning only reads folder and file names. The server never loads detected VST3, VST2, AU, CLAP, LV2, LADSPA or DSSI binaries.
- Third-party plugin compatibility is not claimed. Only the engines listed above run inside MODUS.
