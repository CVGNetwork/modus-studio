# MODUS Video Studio Pro — Plugin SDK (v1)

Native MODUS plugins are **declarative manifests** (`plugin.json`). They do not run code in
MODUS. A manifest declares parameters, permissions, an optional preview CSS template and
optional FFmpeg filter/audio chains. The server validates every manifest and clamps every
parameter before a chain is compiled.

## Manifest fields

| Field | Type | Required | Notes |
|---|---|---|---|
| `manifestVersion` | `1` | yes | Must be `1`. |
| `id` | string | yes | Reverse-DNS, e.g. `com.studio.fx.myglow`. Lowercase letters, digits, dots, dashes. |
| `name` | string | yes | Display name (max 60 characters). |
| `version` | semver | yes | e.g. `1.0.0`. |
| `developer` | string | yes | Publisher name. |
| `description` | string | yes | Short text shown in Plugin Manager and Effects. |
| `category` | enum | yes | `video-effects`, `audio-effects`, `transitions`, `color-grading`, `motion-graphics`, `visual-effects`, `animation`, `generators`, `video-codecs`, `audio-codecs`, `export-tools`, `utility`, `workflow`. |
| `kind` | enum | yes | `video-effect`, `audio-effect`, `transition`, `generator`, `utility`. |
| `runtime` | enum | yes | `modus-native` (preview CSS + optional FFmpeg chain) or `ffmpeg-chain`. |
| `permissions` | string[] | yes | Allowed: `render:video`, `render:audio`, `preview:css`, `presets:read`. |
| `compatibility` | object | no | `{ minAppVersion, platforms }`. |
| `params` | Param[] | yes | 1–12 parameters. |
| `preview` | object | no | `{ css?: string, blend?: string, note?: string }`. |
| `videoChain` | string | no | FFmpeg video filter chain (allowlisted filters only). |
| `audioChain` | string | no | FFmpeg audio filter chain (allowlisted filters only). |
| `transition` | string | no | FFmpeg xfade transition name (for `kind: "transition"`). |
| `presets` | Preset[] | no | Built-in presets `{ name, params }`. |

### Parameters

```json
{ "key": "intensity", "label": "Intensity", "min": 0, "max": 100, "step": 1, "default": 40, "unit": "%", "kind": "range" }
```

`kind` is `range`, `color`, `check` or `select`. For `select`, add `options`.

### Templates

Chains and preview CSS use `{{key}}` placeholders. The value is clamped to the parameter
range. Derived placeholders are also available:

- `{{keyDec}}` value / 100 (3 decimals)
- `{{keySmall}}` value / 100
- `{{keyHalf}}` value / 2
- `{{keyMs}}` value × 500 milliseconds
- `{{keyNeg}}` −value / 100
- `{{keyBright}}` 100 + value / 2 (brightness percent)
- `{{key100}}` rounded value

### Video chain example

```json
{
  "videoChain": "eq=brightness={{brightnessDec}}:contrast={{contrast100}}:eval=frame,gblur=sigma={{softness}}",
  "params": [
    { "key": "brightness", "label": "Brightness", "min": -40, "max": 40, "step": 1, "default": 8, "unit": "%", "kind": "range" },
    { "key": "contrast", "label": "Contrast", "min": 50, "max": 160, "step": 1, "default": 112, "unit": "%", "kind": "range" },
    { "key": "softness", "label": "Softness", "min": 0, "max": 8, "step": 0.1, "default": 0, "unit": "", "kind": "range" }
  ]
}
```

### Video filters that the MODUS renderer accepts

`eq`, `colorbalance`, `colorlevels`, `curves`, `hue`, `vibrance`, `noise`, `unsharp`, `gblur`,
`boxblur`, `avgblur`, `rgbashift`, `chromashift`, `colorchannelmixer`, `vignette`,
`lenscorrection`, `tmix`, `chromakey`, `colorkey`, `lut3d`, `haldclut`, `selectivecolor`,
`deshake`, `vidstabtransform`, `minterpolate`, `rotate`, `crop`, `scale`, `pad`, `fps`,
`format`, `fade`, `reverse`, `setpts`, `dimensions`, `bilateral`, `hqdn3d`, `atadenoise`,
`grain`, `elbg`, `palettegen`, `cas`, `convolution`, `edge`, `emboss`, `negate`,
`pseudocolor`, `colortemperature`, `exposure`, `sharpen`, `v360`, `scroll`, `erosion`,
`dilation`.

### Audio filters accepted

`highpass`, `lowpass`, `afftdn`, `anlmdn`, `acompressor`, `alimiter`, `equalizer`, `aecho`,
`chorus`, `flanger`, `aphaser`, `adelay`, `volume`, `atempo`, `loudnorm`, `dynaudnorm`,
`compand`, `firequalizer`, `rubberband`, `asetrate`, `aresample`, `tremolo`, `vibrato`,
`acrusher`, `agate`, `apad`, `atrim`, `asetpts`, `afade`, `areverse`, `aformat`, `pan`,
`stereotools`, `extrastereo`, `acrossfade`.

## Install and test

1. Open **Plugin Manager → SDK & Developer**. The template manifest is pre-filled.
2. Edit the manifest, press **Validate manifest**, then **Install manifest**.
3. Or install a `plugin.json` from file, folder, repository folder, or drag-and-drop it onto
   Plugin Manager.
4. Enabled plugins appear in the Effects, Transitions and Presets panels, in color grading
   categories, and in the character/animation tool lists where their category applies.
5. Parameters are editable in Effect Controls. Range parameters support keyframes.
6. Presets can be saved per effect and exported/imported as JSON.

## Security and limits

- Manifests never execute JavaScript, native libraries or shell commands.
- FFmpeg chains are parsed server-side: only allowlisted filters with allowlisted options
  and numeric/colour/clamped placeholders pass validation.
- Installed manifests are stored under `data/plugins/` and validated again on every load.
- A broken manifest is rejected with a validation error; it cannot corrupt a project.
- Third-party binary formats (OpenFX, VST3, VST2, LV2, CLAP, LADSPA) are detected and
  reported by the scanner. This build does not host binary plugins.
- The FFmpeg build has no `ladspa`, `lv2` or `frei0r` bridges. FFmpeg filters listed in the
  Plugin Manager's FFmpeg filters tab can be used only when allowlisted by the renderer.

## Debugging

- Plugin Manager → Logs & Errors shows install/validation events.
- Plugin Manager → Installed shows compatibility, permissions, directories and dependencies.
- Every render job runs in the MODUS job worker; check Render Center for job history.
