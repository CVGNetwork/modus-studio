// Honest feature-completeness reports for every MODUS Music Studio Pro environment.
// These reports separate real, working features from partial implementations and gaps.

export type FeatureStatus = 'implemented' | 'partial' | 'unavailable';

export type FeatureItem = { name: string; note: string };

export type StudioReport = {
  id: string;
  name: string;
  kind: 'daw' | 'studio' | 'system';
  summary: string;
  implemented: FeatureItem[];
  partial: FeatureItem[];
  unavailable: FeatureItem[];
};

const I = (name: string, note: string): FeatureItem => ({ name, note });
const COMMON_NATIVE_ENGINE_GAP = 'Uses the shared browser Web Audio engine. Native ASIO / WASAPI / Core Audio / JACK / PipeWire drivers are not implemented.';

export const STUDIO_REPORTS: StudioReport[] = [
  {
    id: 'fl', name: 'FL Studio-style Workspace', kind: 'daw',
    summary: 'Pattern-based workspace on the shared engine and project.',
    implemented: [
      I('Channel Rack and step grid', 'Instrument/sample channels, mute, solo and step toggles write MIDI notes into the shared project.'),
      I('Pattern clips and Playlist', 'Pattern clips are real project clips that can be arranged on the timeline, duplicated and opened in the shared Piano Roll.'),
      I('Piano Roll', 'Shared editor for note drawing, moving, resizing, velocity, snap, quantize, humanize, scale snap and chord tools.'),
      I('Mixer and effects', 'Track volume, pan, sends, inserts and shared native MODUS effects.'),
    ],
    partial: [
      I('Audio slicing and pitch tools', 'Real sample slicing, pitch shifting and restoration live in dedicated workspaces and Audio Editor, not inside an Edison-style FL panel.'),
      I('Pattern workflow', 'Patterns are arrangement clips with pattern metadata; a separate pattern picker and per-channel step sequencer are simplified.'),
      I('Modular routing', 'No Patcher canvas; inserts, buses and sends use the shared mixer chain.'),
    ],
    unavailable: [
      I('Proprietary FL instruments and effects', 'Sytrus, Harmor, Fruity plugins and other proprietary content are not included.'),
      I('Edison, Performance Mode and .flp interchange', 'No .flp import/export or full Performance Mode.'),
    ],
  },
  {
    id: 'ableton', name: 'Ableton Live-style Workspace', kind: 'daw',
    summary: 'Session and arrangement workflow with clip launching and device chains.',
    implemented: [
      I('Session View and scene launch', 'Launch clips and scenes from session slots; session playback runs on the shared scheduler.'),
      I('Arrangement View', 'Linear timeline editing on the shared project alongside Session clips.'),
      I('Device chains and macros', 'Track inserts, parameter controls and macro-style assignments drive real native MODUS effect and MIDI plugins.'),
      I('Drum and instrument racks', 'Shared drum kits, sampler and synth presets are playable and recordable as MIDI.'),
    ],
    partial: [
      I('Warping and stretching', 'Clip warp/loop flags are supported by the engine, but full transient warp markers and warp modes are not implemented.'),
      I('Follow actions and Groove Pool', 'Not implemented as Ableton-style clip follow actions or groove templates; project swing/humanize exist.'),
      I('Rack routing', 'Instrument/effect rack chains are shareable track chains, not full nested Ableton racks.'),
    ],
    unavailable: [
      I('Max for Live and third-party devices', 'No Max/M4L runtime and no binary VST/AU hosting.'),
      I('Ableton ecosystem', '.als import/export, Ableton Link, Push controller integration and external hardware integration are not implemented.'),
    ],
  },
  {
    id: 'logic', name: 'Logic Pro-style Workspace', kind: 'daw',
    summary: 'Tracks area, Smart Controls, Drummer-style help, Live Loops and channel strips.',
    implemented: [
      I('Tracks area and channel strips', 'Track list, mixer strip controls and shared instrument/effect chain.'),
      I('Smart Controls-style panel', 'Real controls for the selected track instrument and inserts.'),
      I('Drummer-style pattern help', 'Style/pattern buttons write real MIDI drum notes into the project.'),
      I('Live Loops-style session grid', 'Session clip slots can launch independently through the shared engine.'),
    ],
    partial: [
      I('Sampler and Alchemy-style synthesis', 'Provided by the shared 8-engine instrument collection, not separate Logic Quick Sampler/Advanced Sampler/Alchemy interfaces.'),
      I('Flex Time / Flex Pitch', 'Audio edits and the Vocal & Pitch Studio perform real timing/pitch changes, but they are not inline Flex markers in this layout.'),
      I('Comping and take folders', 'Takes are stored per clip and selectable; full swipe comping across multiple tracks is not implemented.'),
    ],
    unavailable: [
      I('Score and notation editor', 'No notation view or MIDI score printing.'),
      I('Surround and spatial mixing', 'The engine is stereo.'),
      I('Apple ecosystem', 'AU hosting, Logic project import/export, Apple Loops library and iCloud integration are not implemented.'),
    ],
  },
  {
    id: 'cubase', name: 'Cubase-style Workspace', kind: 'daw',
    summary: 'Project window, inspectors, key/drum editing, Chord Track, tempo lane and Console.',
    implemented: [
      I('Project window and inspector', 'Track inspector, shared transport and editing on the MPProject model.'),
      I('Key Editor and Drum Editor', 'MIDI note editing grids that edit project clips and preview the selected instrument.'),
      I('Chord Track and Tempo Track', 'Chord events write/edit real chord data and MIDI; tempo changes update the project tempo map.'),
      I('MixConsole-style chain and effects', 'Track strips, inserts and native MODUS FX parameters.'),
    ],
    partial: [
      I('VariAudio-style pitch editing', 'Available through the dedicated Vocal & Pitch Studio with real offline pitch/timing DSP, not inline inside this Cubase layout.'),
      I('AudioWarp, Audio Alignment and comping', 'Basic clip edits and takes exist; automatic alignment and swipe comping are not implemented.'),
      I('Orchestral workflow', 'Expression Maps, articulation lanes and advanced orchestration helpers are not implemented.'),
    ],
    unavailable: [
      I('Score editor', 'No notation editor.'),
      I('Video track and advanced post tools', 'No video playback or video track.'),
      I('MIDI Remote, Logical Editor, PLE and VST hosting', 'No hardware remote editor, full logical preset system, ARA or binary VST host; .cpr interchange is not available.'),
    ],
  },
  {
    id: 'protools', name: 'Pro Tools-style Workspace', kind: 'daw',
    summary: 'Edit and Mix windows for recording, clip editing and bus routing.',
    implemented: [
      I('Edit and Mix windows', 'Track/clip editing and mixer controls on the shared project.'),
      I('Clip groups, buses and routing', 'Track routing fields, groups and bus tracks route through the real shared engine.'),
      I('Multitrack recording and playlists', 'Microphone recording creates tracked audio clips with takes; takes act as selectable playlists.'),
      I('Clip gain and basic fades', 'Clip gain, fade in/out fields and offline audio editing tools are real.'),
    ],
    partial: [
      I('Comping and take management', 'Take selection and new WAV takes work; full playlist comping with swipe tools is not implemented.'),
      I('Elastic Audio and Beat Detective-style timing', 'Tempo/warp flags and pitch/time nudge tools exist, but no dedicated transient analysis, beat slicing engine or groove conform workflow.'),
      I('Fades and strip silence', 'Basic clip fades exist; advanced fade curve editing and strip-silence workflows are not implemented.'),
    ],
    unavailable: [
      I('AAX hosting and Avid hardware', 'No AAX plugin host, Avid hardware integration or HDX/DSP acceleration.'),
      I('Surround, immersive and video post', 'No surround/immersive mixing, video track, ADR or dialogue post workflow.'),
      I('Session interchange', 'No .ptx import/export.'),
    ],
  },
  {
    id: 'studioone', name: 'Studio One-style Workspace', kind: 'daw',
    summary: 'Song arrangement, browser, Pattern editor, Scratchpad and Console linked to Mastering.',
    implemented: [
      I('Arrangement and Browser', 'Track/clip arrangement with asset/sound browser and drag-style insertion controls.'),
      I('Pattern editor and Scratchpad', 'Pattern grid writes MIDI; Scratchpad holds a separate scratch project area on the shared model.'),
      I('Console and routing', 'Track strips, buses, sends and insert chains.'),
      I('Song-to-mastering path', 'The shared project feeds the Mastering tab for real offline rendering, loudness measurement and export.'),
    ],
    partial: [
      I('Impact / Sample One / Presence-style devices', 'Covered by shared drum, sampler and synth presets rather than separate Studio One device UIs.'),
      I('Melodyne-style tuning', 'Real note-based tuning lives in the dedicated Vocal & Pitch Studio, not inline in the Song page.'),
      I('Harmonic chord editing', 'Chord helpers are shared with the Chord Track workspace; full harmonic editing across audio is not implemented.'),
    ],
    unavailable: [
      I('Third-party plugin hosting and publishing', 'No VST/AU/ARA hosting, Studio One cloud/Sphere publishing or .song/.project interchange.'),
    ],
  },
  {
    id: 'reaper', name: 'REAPER-style Workspace', kind: 'daw',
    summary: 'Compact tracks, routing matrix, actions/macros and regions.',
    implemented: [
      I('Track and item editing', 'Take-based clip edits, track folders/parent routing and compact layouts on the shared project.'),
      I('Routing matrix', 'Track output routing to master or bus tracks is editable and real.'),
      I('Actions and macros', 'Built-in action buttons and macro command chains edit project state and execute real commands.'),
      I('Regions, FX chains and templates', 'Region markers, effect chains and project templates are available.'),
    ],
    partial: [
      I('Custom actions and themes', 'Actions are built-in command sequences; arbitrary user-authored scripts and full WALTER theme customization are not implemented.'),
      I('Batch rendering and render matrix', 'Mixdown and stems export are real; a matrix of region/source render presets is not implemented.'),
      I('Routing flexibility', 'Stereo Web Audio routing; no multichannel (>2 channel) track routing.'),
    ],
    unavailable: [
      I('ReaScript / extension API', 'No ReaScript engine, native VST host or extension SDK.'),
      I('Interchange and hardware', 'No .RPP import/export, multichannel audio hardware I/O or external sync.'),
    ],
  },
  {
    id: 'reason', name: 'Reason-style Workspace', kind: 'daw',
    summary: 'Virtual rack with devices, effects and cable-style routing controls.',
    implemented: [
      I('Virtual rack and devices', 'Rack of shared native synths, samplers, drum kits and effects with real parameter control.'),
      I('Cable-style routing view', 'Front/rear rack controls and routing updates edit real mixer/bus connections.'),
      I('Combinators and instrument/FX chains', 'Device chains and combined instrument/effect presets play and process audio.'),
    ],
    partial: [
      I('CV-style modulation', 'Rack controls act on shared instrument/effect parameters; there is no arbitrary audio-rate CV patch cable graph.'),
      I('Device authenticity', 'Devices are original shared-engine instruments, not reproductions of Reason devices or sound banks.'),
    ],
    unavailable: [
      I('True modular patch bay', 'No unrestricted visual cable graph with per-port audio/CV routing.'),
      I('Rack Extensions and interchange', 'No Rack Extension SDK, ReWire, .reason import/export or hardware CV I/O.'),
    ],
  },
  {
    id: 'bitwig', name: 'Bitwig-style Workspace', kind: 'daw',
    summary: 'Clip launcher, arranger, device chains and modulation-style controls.',
    implemented: [
      I('Clip launcher and arranger', 'Session slots and linear arrangement on the shared project.'),
      I('Device chains and MIDI effects', 'Native MODUS audio effects and MIDI plugins (arpeggiator, chord, velocity, echo) process real events.'),
      I('Modulator-style parameter controls', 'Workspace modulation controls change effect/instrument parameters with real audio or MIDI results.'),
    ],
    partial: [
      I('Modulation system', 'Controls are curated per-device macros, not a general per-parameter modulation matrix with audio-rate modulators and note expressions.'),
      I('Nested containers', 'Signal flow uses shared track/bus chains, not arbitrary nested device containers.'),
    ],
    unavailable: [
      I('Grid systems', 'Poly Grid, Audio Grid and Note Grid modular environments are not implemented.'),
      I('MPE, CV and hardware integration', 'No MPE note expressions, CV hardware I/O or native .dawproject interchange.'),
    ],
  },
  {
    id: 'audacity', name: 'Audacity-style Workspace', kind: 'daw',
    summary: 'Direct waveform editing with real offline sample processing.',
    implemented: [
      I('Waveform lanes and selection', 'Waveform display, time selection and destructive edit previews.'),
      I('Audio edits', 'Real gain, fade, reverse, trim, slice/splice, pitch/time and effect rendering on sample data.'),
      I('WAV takes and export', 'Processed audio is saved as WAV assets and added as takes; export through Mastering.'),
    ],
    partial: [
      I('Noise cleanup', 'Spectral tools are in the dedicated Restoration Studio rather than an inline Nyquist/Track Noise Removal panel.'),
      I('Macros and batch chains', 'Batch restoration exists in Restoration Studio; arbitrary Audacity macros are not implemented.'),
    ],
    unavailable: [
      I('VST/LV2 hosting, native drivers and .aup3 interchange', 'Only native MODUS plugins run; no native audio driver engine or .aup3 import/export.'),
    ],
  },
  {
    id: 'audition', name: 'Adobe Audition-style Workspace', kind: 'daw',
    summary: 'Waveform and multitrack views with spectrum, diagnostics and repair processing.',
    implemented: [
      I('Waveform and multitrack views', 'Waveform view, multitrack lanes, selection and real repair processing.'),
      I('Diagnostics and spectrum display', 'Signal analysis, spectrum plots and processing previews use real computed data.'),
      I('Take history', 'Edits commit as new WAV takes and assets, keeping earlier takes selectable.'),
    ],
    partial: [
      I('Advanced spectral repair', 'Manual spectral repair, denoise and declick are in the Restoration Studio; this workspace keeps shared diagnostics/repair controls.'),
      I('AI-assisted tools', 'No ML speech enhancement or generative fill; only deterministic DSP exists.'),
    ],
    unavailable: [
      I('Adobe ecosystem', 'No .sesx interchange, Essential Sound AI panel, third-party VST/AU hosting or native engine.'),
    ],
  },
  {
    id: 'garageband', name: 'GarageBand-style Workspace', kind: 'daw',
    summary: 'Fast song sketching with Smart Instruments, loop templates and mini mixer.',
    implemented: [
      I('Simple tracks and mini mixer', 'Track list, mute/solo, volume and instrument selection.'),
      I('Smart Instruments', 'Smart instrument controls write real MIDI bass, chord and drum patterns into the project.'),
      I('Loop templates and software instrument browser', 'Built-in MIDI loop templates and instrument presets are real and auditionable.'),
    ],
    partial: [
      I('Drummer and session players', 'Drummer-style help is limited to loop templates and pattern helpers, not a full Logic/GarageBand Drummer player.'),
      I('Smart Controls', 'Simplified to selected instrument/effect controls.'),
    ],
    unavailable: [
      I('GarageBand ecosystem', 'No AU hosting, Apple Loops library, iCloud sharing or .band project import/export.'),
    ],
  },
  {
    id: 'pads', name: 'Maschine / MPC Pad Studio', kind: 'studio',
    summary: 'Dedicated 16-pad performance and pattern studio.',
    implemented: [
      I('16 velocity pads and kit banks', 'Four real drum-kit presets (MODUS Drum, 808 Electro, Studio Acoustic, Lo-fi Dust) auditioned on the shared synth engine.'),
      I('Step sequencer and patterns', '16-step x 16-pad grid writes MIDI notes into pattern clips; duplicate and swing-safe variation creation.'),
      I('Scenes', 'Patterns on the selected track launch and stop as scenes from their arrangement positions.'),
      I('Note repeat, keyboard and chord modes', 'Hold-to-repeat at 1/4-1/32, chromatic 16-pad keyboard layout and diatonic chord pads from the project key/scale.'),
      I('Sample slicer and pad mutes', 'Energy-onset slicing of a real audio clip into up to 16 pad buffers; right-click pad mute; computer-keyboard pad triggers.'),
    ],
    partial: [
      I('Pad effects and resampling', 'No per-pad effect sends or offline pad resampling; pad previews play raw slices or kit voices.'),
      I('Slice sequencing', 'Sliced buffers play from pads only; the step grid sequences drum-kit MIDI notes, not slice audio.'),
      I('Sampling input', 'Samples come from project audio clips; there is no direct hardware/line sampling recorder in this workspace.'),
      I('Controller integration', 'Computer keyboard and mouse only; no Maschine/MPC MIDI controller mapping or MIDI hardware input.'),
    ],
    unavailable: [
      I('Hardware and proprietary libraries', 'No Maschine/MPC hardware integration, Native Instruments/Akai libraries, tags or proprietary project import.'),
    ],
  },
  {
    id: 'pitch', name: 'Vocal & Pitch Studio (Melodyne-style)', kind: 'studio',
    summary: 'Dedicated note-based pitch and timing editor with offline WAV rendering.',
    implemented: [
      I('Pitch detection and note timeline', 'Autocorrelation note segmentation on a selected audio clip; clickable MIDI/time note blobs.'),
      I('Per-note pitch editing', 'Semitone and cent offsets rendered with a phase vocoder and exact-ratio resampling.'),
      I('Vibrato, formant colour, gain and time nudge', 'Real sinusoidal vibrato, three-band peaking-EQ formant colouring, note gain and edge-faded timing moves.'),
      I('Scale tools', 'Project key/scale selection, weighted key/scale detection from detected notes, snap selected/all notes to scale, tune all to nearest semitone.'),
      I('Preview and commit', 'Play original, audition a note, render and preview the result, and commit as a new WAV take.'),
    ],
    partial: [
      I('Formant adjustment', 'Spectral peaking-EQ colouring, not full vocal-tract resynthesis or independent vowel morphing.'),
      I('Timing correction and note transitions', 'Manual per-note nudge only; no automatic vocal alignment, transient shaping, note splitting/merging or sibilance workflow.'),
      I('Note separation', 'Detection joins stable-pitch regions; manual note split, glue and transition editing are not implemented.'),
    ],
    unavailable: [
      I('Polyphonic pitch editing', 'Monophonic dominant-pitch analysis only; chords are not split into editable polyphonic notes.'),
      I('Chord-aware audio correction and Melodyne DNA', 'Scale-aware snap is available, but no chord-track-conditioned audio correction or proprietary DNA technology.'),
    ],
  },
  {
    id: 'restoration', name: 'Restoration Studio (RX-style)', kind: 'studio',
    summary: 'Dedicated spectral repair and cleanup studio with batch processing.',
    implemented: [
      I('Spectrogram and selection', '1024-point STFT spectrogram canvas with drag time x frequency rectangular selection and select-all.'),
      I('Spectral repair', 'Feathered-mask STFT attenuation of the selected time/frequency region with adjustable dB depth.'),
      I('Cleanup tools', 'Spectral denoise with measured noise profile, 50/60 Hz de-hum with harmonics, de-click/de-crackle, de-reverb, dialogue isolation and wind/rumble reduction.'),
      I('Preset chains and batch restore', 'Six real cleanup chains; process whole clip or selection; batch-restore every audio clip with samples into new takes.'),
      I('Preview and commit', 'Play original, selection or working audio; commit working audio as a new WAV take; reset to source.'),
    ],
    partial: [
      I('Mouth-click and crackle removal', 'Handled by the generic de-click interpolator; no dedicated mouth-click or vinyl crackle model.'),
      I('Repair algorithms', 'Uses spectral masking and interpolation; no pattern-based spectral fill or trained source-separation models.'),
    ],
    unavailable: [
      I('AI-assisted restoration', 'No ML denoise, dialogue de-reverb model, music rebalance/stem separation model or cloud AI repair.'),
      I('iZotope RX ecosystem', 'No RX modules, presets, .rxdoc interchange or proprietary code/assets.'),
    ],
  },
  {
    id: 'instruments', name: 'Instrument Collection', kind: 'studio',
    summary: 'Shared eight-engine original instrument and sampler collection.',
    implemented: [
      I('Synth and sampler ensemble', '53 presets across analog/subtractive, FM, wavetable, additive, physical modeling, granular, sampler and drum engines.'),
      I('Real playable instruments', 'Oscillators, filters, envelopes, LFOs/modulation, effects, arpeggiator-style MIDI plugins and per-track performance.'),
      I('Sampler and drum racks', 'Sampler presets use uploaded/library audio assets; drum kits play 16 mapped drum voices.'),
      I('Instrument browser and editor', 'Preset categories, search, tags, favorites-style organization and parameter editing with audition.'),
    ],
    partial: [
      I('Dedicated brand-style synth UIs', 'Serum/Vital/Massive/Sylenth/Diva/Pigments/Phase Plant/Omnisphere/Nexus/FM8/Absynth/Zebra-style instruments are represented by the shared engine presets and controls, not 14 separate full instrument applications.'),
      I('Sample instruments', 'Basic sampler engine only; no Kontakt-style deep multi-sample scripting, round robins or disk-streaming engine.'),
      I('Acoustic drums', 'Studio Acoustic Kit is synthesized, not a multisampled acoustic drum library like Superior Drummer.'),
      I('Modular and spectral synthesis', 'No dedicated modular Grid or spectral resynthesis engine; wavetable, additive and granular engines cover related sounds.'),
    ],
    unavailable: [
      I('Proprietary instruments and commercial libraries', 'No third-party synth binaries, brand presets, sample libraries or trademarked assets are bundled.'),
    ],
  },
  {
    id: 'mixer', name: 'Professional Mixing Console', kind: 'system',
    summary: 'Shared mixer for tracks, buses, sends, inserts and master processing.',
    implemented: [
      I('Channel strips and routing', 'Audio, MIDI, instrument, drum and bus tracks with volume, pan, mute, solo, arm, monitor and master/bus output routing.'),
      I('Inserts, sends and native processing', 'Per-track insert chains, reverb/delay sends, master chain, 3-band EQ, compressor, limiter, gate-style dynamics, saturation/distortion, modulation, filter, bitcrusher, multiband compressor, de-esser and exciter.'),
      I('Mastering analysis', 'Offline render with loudness (LUFS), true-peak-style measurement, waveform/spectrum display and export.'),
      I('Bus and parallel-style chains', 'Group/bus tracks sum signals through the real engine; parallel processing can be built with bus/output routing and sends.'),
    ],
    partial: [
      I('Metering and analysis', 'Level meters, loudness and spectrum analysis are real but not calibrated studio-grade metering; no dedicated phase/correlation scope or reference-track comparison panel.'),
      I('Sidechain and delay compensation', 'No dedicated sidechain compressor routing; no automatic plugin delay compensation graph.'),
      I('VCA groups', 'No VCA fader groups.'),
    ],
    unavailable: [
      I('Surround and immersive mixing', 'Stereo bus architecture only.'),
    ],
  },
  {
    id: 'plugins', name: 'Plugin Ecosystem', kind: 'system',
    summary: 'Native MODUS plugin host with honest limits for binary plugin formats.',
    implemented: [
      I('Native MODUS plugins', '21 built-in plugins with real processing: 17 audio effects and 4 MIDI plugins, with real parameters, presets and insertion in track chains.'),
      I('Manifest import and validation', 'User plugin manifests are validated and installed; supported engines are restricted to the built-in DSP engines.'),
      I('Binary scan and compatibility report', 'Plugin Manager scans binary plugin files and reports formats/names/compatibility.'),
      I('Preset and chain handling', 'Native plugin presets, parameter changes and effect chains are saved in the project.'),
    ],
    partial: [
      I('Custom plugin DSP', 'Imported manifests can describe presets and metadata but cannot add new DSP code or load binary Windows/macOS/Linux plugin modules.'),
      I('Compatibility workflow', 'Missing-plugin reporting exists for native projects, but plugin replacement, preset migration and version tracking are limited.'),
    ],
    unavailable: [
      I('VST2, VST3, AU, CLAP, LV2, LADSPA and DSSI loading', 'Not implemented. The scanner reports these files only; it does not host, process, automate or sandbox them. Crash isolation, plugin windows/resizing and third-party plugin redistribution are not available.'),
    ],
  },
  {
    id: 'ai', name: 'AI Music Production Studio', kind: 'system',
    summary: 'Provider-backed generation and stem separation through real server adapters.',
    implemented: [
      I('Provider-backed generation', 'Configured external providers or local servers run real generation jobs through server API adapters; results are saved as library assets.'),
      I('Stem separation', 'Stem jobs return real stem audio assets when the configured provider supports stems.'),
      I('DAW import', 'Generated audio and stems import directly as editable audio tracks/clips on the shared project.'),
      I('History and status', 'Generation history, provider readiness and job status reflect actual server responses.'),
    ],
    partial: [
      I('Task coverage', 'Available tasks depend on the provider API (text-to-music, instrumental, lyrics/style prompts, stems); there is no built-in universal task set across all providers.'),
      I('Lyrics-to-song and song continuation/variation', 'Only available when the selected external provider offers those modes; not implemented locally.'),
    ],
    unavailable: [
      I('Built-in model and offline generation', 'No bundled Suno-style full-song model, no local model weights, no AI mixing/mastering, audio-to-MIDI, melody/chord/drum generation without a provider, or reference audio analysis engine in this build. Provider keys and network access are required.'),
    ],
  },
  {
    id: 'projects', name: 'Shared MODUS Project System', kind: 'system',
    summary: 'One shared project format across every workspace and panel.',
    implemented: [
      I('Universal project model', 'All 15 workspaces and panels read/write the same MPProject: tempo, time signature, key/scale, tracks, clips, notes, takes, patterns, automation, scenes, inserts, sends and routing.'),
      I('Studio switching without losing work', 'The Studio Launcher switches environments and modules while the shared project and engine stay loaded.'),
      I('Export/import, snapshots and templates', '.mpjson project export/import, localStorage autosave, manual snapshots, starter templates, backup restore, missing-media and export history panels.'),
      I('MIDI and audio interchange', 'Standard MIDI file export of arrangement clips; real audio assets are uploaded/decoded and processed takes are saved as WAV assets.'),
    ],
    partial: [
      I('Backup bundling', 'Project export stores the project JSON and library asset references; audio assets stay in the library. Missing-media checks exist, but there is no single-file archive bundling all audio.'),
      I('Version history and crash recovery', 'Snapshots and browser autosave provide recovery points; there is no automatic crash journal or full version-control history.'),
    ],
    unavailable: [
      I('DAW format and MIDI file import', 'No FLP/ALS/PTX/CPR/RPP/Song/Reason interchange, no Standard MIDI file import, and no AAF/OMF support.'),
      I('Third-party preset/effect-chain transfer', 'Native chains transfer with the project; foreign plugin chains and third-party presets cannot be loaded.'),
    ],
  },
  {
    id: 'engine', name: 'Audio Engine', kind: 'system',
    summary: 'Shared real-time Web Audio engine with offline rendering. It is not a native driver engine.',
    implemented: [
      I('Real-time playback and synthesis', 'Web Audio graph plays arrangement and session clips, native instruments, audio buffers, effects, sends and automation.'),
      I('Offline rendering and WAV I/O', 'Deterministic offline mixdown, stems rendering, WAV encoding/upload and decoding of uploaded audio.'),
      I('Recording and monitoring', 'Microphone capture through browser MediaRecorder; MIDI keyboard recording; input monitoring via Web Audio.'),
      I('DSP processing', 'Real sample-level pitch shifting, vibrato, spectral denoise, declick, dehum, dereverb, spectral repair, EQ, dynamics, multiband, modulation and MIDI effects.'),
    ],
    partial: [
      I('Latency and buffer control', 'Latency and sample rate follow the browser/OS audio device; no app-controlled ASIO/WASAPI buffer sizes or exclusive device modes.'),
      I('Automation accuracy', 'Beat-timer scheduling and parameter updates are not sample-accurate automation and do not compensate plugin latency.'),
      I('Multichannel processing', 'Internal processing is stereo; no surround or multichannel I/O.'),
    ],
    unavailable: [
      I('Native professional audio engine', 'ASIO, WASAPI exclusive, Core Audio, JACK, PipeWire, multiple I/O devices, external MIDI hardware sync, multicore audio graph control, plugin delay compensation and true native crash recovery are not implemented. Browser Web Audio is the only audio backend.'),
    ],
  },
];

export function reportCounts(report: StudioReport): { implemented: number; partial: number; unavailable: number } {
  return { implemented: report.implemented.length, partial: report.partial.length, unavailable: report.unavailable.length };
}

export function reportToMarkdown(report: StudioReport): string {
  const lines: string[] = [`## ${report.name}`, '', report.summary, ''];
  lines.push(`**Status counts:** ${report.implemented.length} implemented · ${report.partial.length} partial · ${report.unavailable.length} unavailable`, '');
  const section = (title: string, items: FeatureItem[]) => {
    lines.push(`### ${title}`, '');
    if (!items.length) lines.push('- None listed.');
    for (const it of items) lines.push(`- **${it.name}** — ${it.note}`);
    lines.push('');
  };
  section('Implemented', report.implemented);
  section('Partially implemented', report.partial);
  section('Unavailable', report.unavailable);
  return lines.join('\n');
}

export function allReportsMarkdown(): string {
  const header = [
    '# MODUS Music Studio Pro — Feature Completeness Reports',
    '',
    'Generated in the app. Every environment runs on the shared browser Web Audio engine and shared MPProject format.',
    'A native ASIO/WASAPI/Core Audio/JACK/PipeWire engine and binary VST2/VST3/AU/CLAP/LV2 plugin hosting are not implemented.',
    'All reports distinguish implemented, partially implemented and unavailable features.',
    '',
  ];
  return header.join('\n') + STUDIO_REPORTS.map(reportToMarkdown).join('\n---\n\n');
}

export const REPORT_COMMON_GAPS = [COMMON_NATIVE_ENGINE_GAP];
