// Single source of truth for the MODUS version and the in-app update log.
// The server (/api/system, /api/settings) and the client (sidebar, Settings,
// What's New page) all read the version from here.

export const APP_VERSION = '1.22.1';
export const APP_VERSION_SHORT = APP_VERSION.split('.').slice(0, 2).join('.');
export const APP_RELEASED = '2027-01-01';

export type ChangeKind = 'new' | 'fixed' | 'updated';

export type ChangeItem = { kind: ChangeKind; text: string };

export type Release = {
  version: string;
  date: string;
  title: string;
  summary: string;
  items: ChangeItem[];
};

export const CHANGE_KINDS: ChangeKind[] = ['new', 'fixed', 'updated'];

export const CHANGE_KIND_LABEL: Record<ChangeKind, string> = {
  new: 'New',
  fixed: 'Fixed',
  updated: 'Updated',
};

export const CHANGELOG: Release[] = [
  {
    version: '1.22.1',
    date: '2027-01-01',
    title: 'Version in the title, one-click Windows install and public download links',
    summary:
      'The app window and browser tab title now shows MODUS - v1.22.1. The Windows package includes Install MODUS.cmd, a one-click install helper that copies MODUS to your user folder, adds Desktop and Start Menu shortcuts and opens the app without admin rights. Standalone copies now show direct Windows and Linux download links from the public GitHub Releases page in the Download page, even when that copy has no local packages. New packages use the CVGNetwork/modus-studio repository on GitHub as their public download page and online update feed. Anyone can download MODUS and run it free on their own PC. Local use needs no account, no access key and no server from the publisher; the app opens on 127.0.0.1. Updates are checked online from latest.json and verified with SHA-256. Limits: MODUS.exe is unsigned, so Windows SmartScreen may warn. FFmpeg is not bundled. Updates need internet access to GitHub.',
    items: [
      { kind: 'updated', text: 'App window and browser tab title shows MODUS - v<version> (for example MODUS - v1.22.1) instead of the studio name. The title reads the version from one source, so future releases update it automatically.' },
      { kind: 'new', text: 'Windows one-click install helper: Install MODUS.cmd copies the package to %LOCALAPPDATA%\\Programs\\MODUS, adds Desktop and Start Menu shortcuts and starts the app. No admin rights are needed. MODUS.exe in the extracted folder still works as a portable app. Running Install MODUS.cmd on a new package keeps your data folder and .env.' },
      { kind: 'updated', text: 'Download page in standalone copies: the Windows and Linux cards now show direct download links from the public GitHub Releases page when the packages are not stored in that copy. Installed copies no longer show "not built yet".' },
      { kind: 'new', text: 'Packages for Windows and Linux use the public GitHub repository CVGNetwork/modus-studio as their default release page and online update feed (latest.json). Download → Updates (or tray → Check for updates) checks GitHub for a newer version.' },
      { kind: 'updated', text: 'README has a short Download and install section at the top with direct links, steps for Windows and Linux and update notes.' },
    ],
  },
  {
    version: '1.22.0',
    date: '2027-01-01',
    title: 'A new hub with featured modules and a rating popup',
    summary:
      'The Dashboard hero is rebuilt. The old Creative Core prompt bar and example chips are gone. Four Featured Modules tiles now sit beside the headline: Streaming Studio, Video Studio Pro, Music Studio Pro and Image Studio Pro. Creative Core stays in the page header and in All modules. A Rate MODUS button and a rating popup appear once per version. You can give 1 to 5 stars, pick quick tags and write an optional comment. Send feedback on GitHub opens a prefilled issue in the new public modus-feedback repository. Nothing is posted until you press Submit new issue on GitHub. Copy feedback copies the text for manual sharing. Your rating stays in this browser only. Limits: sending feedback needs a GitHub account, and GitHub issues are public, so do not include private information.',
    items: [
      { kind: 'updated', text: 'Dashboard hero rebuilt: headline, Rate MODUS button and Browse all modules on the left; four Featured Modules tiles (Streaming Studio, Video Studio Pro, Music Studio Pro, Image Studio Pro) on the right. The Plan it prompt bar and example chips are removed from the Dashboard.' },
      { kind: 'new', text: 'Rating popup: 1 to 5 stars with a word label, quick tags (Easy to use, Fast, Great tools, Missing a tool, Found a bug, Hard to learn), an optional comment and a character count. Copy feedback copies the text for manual sharing.' },
      { kind: 'new', text: 'Feedback goes to the public MODUS feedback repository on GitHub (twitchtvchemicalvalleygaming-source/modus-feedback). Send feedback on GitHub opens a prefilled issue draft with your stars, tags, comment, app version and platform. Nothing is posted until you press Submit new issue on GitHub.' },
      { kind: 'updated', text: 'The rating popup opens once per app version on the Dashboard. The Rate MODUS button opens it again at any time. Your last rating is saved in this browser and shown on the button. Close the popup with Not now to wait until the next version.' },
      { kind: 'updated', text: 'Layout & style: the new Dashboard hero and featured tiles use the active color theme. The hero stacks on narrow windows, and the featured tiles stack on phones.' },
    ],
  },
  {
    version: '1.21.1',
    date: '2027-01-01',
    title: 'Cleaner toolbars and a projector with screen choice and a pop-out window',
    summary:
      'This update fixes toolbar overlaps and rebuilds the Streaming Studio projector. Tabs in the top command deck now collapse into More before they reach the project switch and action buttons, so they no longer overlap at medium window widths. The Projector button now opens a dialog where you choose the source (Program, or Preview with Studio Mode) and how to show it: a pop-out window or full screen in this window. The pop-out opens on the screen you pick from the browser screen list, has its own Full screen and Close projector buttons, and mirrors the live canvas. In-window full screen now has a visible Exit projector button, and Esc leaves full screen. Limits: the screen list needs display access permission from the browser; if it is not allowed, use This screen or drag the pop-out window to the monitor you want. Keep Streaming Studio open while a projector is open. The projector does not change what is streamed or recorded.',
    items: [
      { kind: 'fixed', text: 'Top command deck: tabs no longer slide under the project switch, search and action buttons at medium widths. Lower-priority tabs hide earlier, and every tool stays in the More menu.' },
      { kind: 'new', text: 'Projector dialog: choose Projector source (Program · on air, or Preview · Studio Mode) and how to show it (Pop-out window or This window · full screen).' },
      { kind: 'new', text: 'Screen picker for the pop-out: lists connected monitors with a Refresh screens button, remembers the chosen screen while the dialog is open, and falls back to This screen when the browser does not give display access.' },
      { kind: 'new', text: 'Pop-out projector window: separate window with its own toolbar (Full screen / Exit full screen, Close projector), F and double-click full screen toggle, and Esc steps out of full screen then closes the window. The Open the pop-out in full screen toggle fills the chosen screen from the start.' },
      { kind: 'fixed', text: 'Full screen projector in this window can always be exited: a visible Exit projector button sits at the top right, Esc leaves full screen, and the Projector button changes to Exit. The canvas is letterboxed with object-fit: contain.' },
      { kind: 'updated', text: 'Projector buttons in the View menu, OBS bar and Controls dock open the dialog and show Projector on while a pop-out window is open. The Streaming guide tip matches the new dialog.' },
    ],
  },
  {
    version: '1.21.0',
    date: '2027-01-01',
    title: 'Standalone app with built-in updates and a shareable download link',
    summary:
      'MODUS packages are now standalone apps that can update themselves. On Windows, MODUS.exe starts the server hidden, opens MODUS in its own Edge or Chrome app window and adds a tray icon with Open, Check for updates, Open data folder and Quit. A built-in updater checks an update feed (latest.json), compares versions, downloads the package with live progress, verifies size and SHA-256, stages it in data/updates and applies it on restart. With MODUS.exe the app closes, installs the update and opens again; with Start MODUS.cmd or Linux, the pending update is applied on the next start. Updates replace app code and assets only and never overwrite data/, .env, runtime, MODUS.exe or launchers. The Download page has an Updates center and a share-link section with the release files to upload. Limits: hosting is not included. A public link works only after the publisher uploads the release files to an HTTPS static host or GitHub Releases and sets the feed URL. MODUS.exe is unsigned, so Windows SmartScreen may show a warning. FFmpeg is still not bundled.',
    items: [
      { kind: 'new', text: 'Windows standalone launcher MODUS.exe: single instance, hidden MODUS server, own Edge or Chrome app window, tray icon with Open MODUS, Check for updates, Open data folder and Quit MODUS. It reuses an already-running MODUS server on the same port. Start MODUS.cmd stays as a console fallback.' },
      { kind: 'new', text: 'Built-in updater: checks a latest.json feed (MODUS_UPDATE_URL or a feed URL saved in Download → Updates), compares versions, streams the platform package to data/updates with progress, checks size and SHA-256, and keeps the current version intact if verification fails.' },
      { kind: 'new', text: 'Install and restart: with MODUS.exe running, the app closes, applies the verified update, starts again and reopens the app window. With Start MODUS.cmd or on Linux, the pending update is applied before the server starts on the next launch. Updates replace only server, dist, node_modules, seed, plugins, src and docs, and never touch data/, .env, runtime, MODUS.exe or launchers.' },
      { kind: 'new', text: 'Linux start-modus.sh applies a pending update before starting the server and opens the browser when xdg-open is available.' },
      { kind: 'new', text: 'Download page Updates center: shows the current version, feed URL form with Save, Check for updates, available version and release notes, live download progress, verified state, Install and restart or install-on-next-start instructions, and Discard.' },
      { kind: 'new', text: 'Shareable link section: shows the public download and feed links when MODUS_DOWNLOAD_BASE_URL is set, or lists the release files (modus-windows-x64.zip, modus-linux-x64.tar.gz, latest.json) and the two .env values the publisher must set.' },
      { kind: 'updated', text: 'bun run downloads:build now compiles MODUS.exe and its icon, bundles runtime/apply-update.ts, writes downloads/latest.json for the update feed and downloads/RELEASE.txt with upload steps and SHA-256 hashes, and lists the launcher and updater in the manifest.' },
      { kind: 'new', text: 'New settings environment variables: MODUS_UPDATE_URL (HTTPS link to latest.json) and MODUS_DOWNLOAD_BASE_URL (public folder that holds the release files).' },
    ],
  },
  {
    version: '1.20.0',
    date: '2027-01-01',
    title: 'Streaming Studio: OBS-style workspace, real filters, widgets and multistreaming',
    summary:
      'Streaming Studio is rebuilt as an OBS- and Streamlabs-inspired production workspace. It adds a menu bar, Studio Mode preview with take-to-Program, a live Multiview grid of up to 16 scenes, fullscreen projector, scene collection export / import, output profiles, a Filters dock with real Canvas video filters and Web Audio audio filters, Streamlabs-style Alert Box and Goal Bar widgets, a Stats dock, a Color source and a Plugin capabilities panel. Multistreaming sends one H.264/AAC encode to up to six RTMP / RTMPS targets through the FFmpeg tee muxer, with real per-target status: a failed secondary keeps the other targets live and a failed primary stops the session with an error. Honest limits: OBS and Streamlabs binary plugins (DLL / SO / dylib) are scanned read-only and reported, never loaded. Platform chat, donations and real platform alert webhooks are not connected; Alert Box and Goal Bar are local native widgets. This is an original workspace, not a code copy of OBS or Streamlabs.',
    items: [
      { kind: 'new', text: 'OBS-style menu bar and docks: File (export / import MODUS scene collection JSON, save studio), View (Studio Mode, Multiview, safe guides, snap grid, fullscreen projector), Profile (1080p30, 720p30, 1080p60, 480p30), Tools (plugin capabilities, multistream targets, test alert, shortcuts) and Help.' },
      { kind: 'new', text: 'Studio Mode: a real Preview canvas above Program. Scene clicks load Preview, sources can be edited and dragged on the Preview canvas, and Transition → Program (hotkey P) puts it on air with the selected Cut, Fade, Wipe or Slide transition. Hotkeys O (Studio Mode), P (take) and V (Multiview) are added.' },
      { kind: 'new', text: 'Multiview: live 1280×720 grid of Program, Preview and up to 16 scenes, with red Program and amber Preview borders and labels. Fullscreen projector expands the Program canvas and hides editor overlays.' },
      { kind: 'new', text: 'Filters dock with real processing: Chroma Key (key color, similarity, smoothness, spill reduction, per-pixel alpha), Color Correction (brightness, contrast, saturation, hue), Crop / Pad, Sharpen, Scroll; and audio Gain, Noise Gate (sample-level envelope), Compressor, Limiter, High-Pass and Low-Pass on sources, media audio, microphone, desktop audio and master output. Filters can be enabled, disabled, edited live and are saved with the project.' },
      { kind: 'new', text: 'Streamlabs-style widgets: Alert Box with animated test alerts for Follow, Sub, Tip and Raid (5 second overlay, local triggers, event log) and a Goal Bar with editable label, prefix, current value, target and accent. Both are real canvas overlays; no platform webhook is simulated.' },
      { kind: 'updated', text: 'Sources now include Color Source, Alert Box and Goal Bar. Stats dock shows measured render FPS plus encoder FPS, bitrate, speed, dropped frames, sent bytes, destinations and uptime. Output profiles set resolution, frame rate, bitrate, x264 speed and keyframe interval.' },
      { kind: 'new', text: 'Multistreaming: save up to 6 RTMP / RTMPS targets (Twitch, YouTube, Facebook, Kick or Custom), tick the ones to use and go live. The server validates and deduplicates targets and runs one FFmpeg H.264/AAC encode with the tee muxer. The first enabled target is primary with onfail=abort; later targets use onfail=ignore, so one failed secondary shows as failed while the rest stay live. Each target shows connecting, live or failed with a short reason. When FFmpeg reports bitrate=N/A under tee, Stats falls back to a measured rate from the received media bytes.' },
      { kind: 'new', text: 'Plugin capabilities panel (Filters → Capabilities, Tools → Plugin capabilities) backed by GET /api/stream/plugins and POST /api/stream/plugins/scan. It lists native filters, checks FFmpeg tee support, and scans standard OBS Studio and Streamlabs install folders read-only. Detected plugin binaries are reported with path, name, format and size, and are never loaded or executed.' },
      { kind: 'new', text: 'Scene collection export and import in File menu (MODUS JSON format) shares scenes, sources, filters, widgets and transitions without stream keys or destinations. Stream keys stay in browser storage; the server redacts every destination key and URL from errors, status data and logs.' },
    ],
  },
  {
    version: '1.19.0',
    date: '2027-01-01',
    title: 'Music Studio Pro: twelve DAW-style workspaces on one shared Web Audio engine',
    summary:
      'New Produce → Music Studio Pro page (/music-pro) with twelve reference-style workspaces: FL Studio, Ableton Live, Logic Pro, Cubase, Studio One, REAPER, Bitwig Studio, Reason, Pro Tools, Audacity, Adobe Audition and GarageBand. Every layout and module edits one shared project and plays through one Web Audio engine. The suite adds a Piano Roll, 53 instrument presets, 17 native effects and 4 MIDI tools with a Plugin Manager and SDK, a sound library, live mixer, microphone and keyboard-MIDI recording, mastering and WAV/stem export, project snapshots and templates, and an AI Music Studio with server-side provider adapters. Classic Music Studio is unchanged and links to the new studio. Honest limits: binary VST3, VST2, AU, CLAP, LV2, LADSPA and DSSI plugins are scanned and reported only, not hosted. AI generation and stem separation need your own provider key or local ACE-Step / Demucs install, and no provider calls were tested here because none are installed. Suno is not connected and has no public self-serve API. The Remake mode is rejected by the server because no connected provider supports it.',
    items: [
      { kind: 'new', text: 'Music Studio Pro page at /music-pro with twelve reference-style workspaces: FL Studio (channel rack, step sequencer, playlist, mini mixer), Ableton Live (Session and Arrangement views, device chain, macros), Logic Pro (tracks area, Smart Controls, Drummer presets, Live Loops), Cubase (inspector, key editor, chord track, tempo map), Studio One (browser, console, pattern steps, scratchpad), REAPER (compact tracks, folder routing matrix, actions, FX chains), Bitwig Studio (clip launcher, modulators writing real automation, note FX), Reason (virtual rack, devices, cabling view), Pro Tools (Edit and Mix windows, tools, playlists, groups, bus routing), Audacity (waveform editor with time selection, trim, split, silence trim, reverse, normalize, effect render and WAV export), Adobe Audition (waveform and multitrack views, spectrum, loudness diagnostics, repair processes and take switching) and GarageBand (simple tracks, Smart Piano/Bass/Strings writing real MIDI chords, built-in MIDI loop templates and preset browser).' },
      { kind: 'new', text: 'Audio Editor module: select any project audio clip, drag a time selection, preview real offline edits (normalize, gain, reverse, fade in/out, trim to selection, trim silence, and any native effect with editable parameters), then apply the preview as a new WAV take. Preview playback, waveform, loudness/peak readouts and take switching are included.' },
      { kind: 'new', text: 'One shared Web Audio engine for live playback, loop and session scene launching, metronome with count-in, swing, humanize, note preview, offline 44.1 kHz mixdown and per-track stem rendering. Audio clips decode once and are reused.' },
      { kind: 'new', text: 'Piano Roll note editor: draw, move, resize, multi-select, velocity lane, scale highlight, suggested key, quantize, humanize, legato, transpose, duplicate, chord insert, arpeggio, strum, reverse and one-bar randomize, with real keyboard shortcuts.' },
      { kind: 'new', text: 'Instruments: 53 presets across 8 engines (analog, FM, wavetable, additive, physical, granular, sampler, drum), sound editing, audition, assignment to tracks, a playable keyboard and sampler asset picker.' },
      { kind: 'new', text: 'Plugin Manager: 17 native MODUS effects and 4 MIDI tools with real Web Audio DSP, parameter editing, DSP test bench with measured dry versus processed levels, install and export native .modusplugin.json manifests, SDK documentation and template downloads, and a binary plugin folder scan that reports files without hosting them.' },
      { kind: 'new', text: 'AI Music Studio: Simple, Custom, Instrumental, Lyrics to Song, Extend and Remake modes with provider status, server-side key storage, connection test, prompt presets, prompt history and saved generations. Provider adapters cover ElevenLabs Music, Stability AI, Replicate (ACE-Step 1.5, MusicGen), a local ACE-Step 1.5 REST server and local Demucs stem separation. Generated audio and stems can be added to the DAW. Rule-based local lyric helpers (lyrics, rewrites, rhymes, ad-libs, vocal arrangement, section prompts) are labelled as helper tools, not AI models.' },
      { kind: 'new', text: 'Mixer and recording: per-track faders, pan, mute, solo, record arm, reverb and delay sends, inserts, bus routing and master strip. Recording captures microphone audio with MediaRecorder into a new audio track and captures computer-keyboard MIDI into a new MIDI clip.' },
      { kind: 'new', text: 'Sound Library, Mastering & Export and Projects: search and preview real library audio, upload audio, add clips at the playhead; render the mix, measure LUFS, estimated true peak, RMS, crest, stereo image, waveform and spectrum, apply gain and limiter trims, edit the master chain, export WAV, render stems and save masters to the library; snapshots, five playable templates, project import/export, MIDI export, missing-media relink and export history.' },
      { kind: 'new', text: 'New Produce menu, More menu, small-screen drawer and top-bar entry for Music Studio Pro. Classic Music Studio keeps every existing feature and gains an Open Music Studio Pro button.' },
      { kind: 'fixed', text: 'Master chain order: the master fader now feeds the master insert chain so a brickwall limiter really controls the final ceiling. The limiter adds a final clamp stage after its compressor stage to catch short peaks. Verified in a MIDI-only mix: a +9.8 dB trim with the −1 dB limiter rendered at −1.33 dB estimated true peak instead of +7.16 dB.' },
    ],
  },
  {
    version: '1.18.0',
    date: '2027-01-01',
    title: 'Direct navigation back to the MODUS main hub from every studio',
    summary:
      'Every studio now has a clear way back to the MODUS main hub (the Dashboard). Sixteen studio pages show a red MODUS Hub button in the page header: Creative Core, Image Studio, Design Studio, Photo Studio, Video Generation, Video Editor, Music Video Studio, Music Studio, Audio Editor, Caption Studio, Streaming Studio, Auto Clipper, GIF Studio, Media Converter, 3D & Animation and Workflow Builder. The two full-screen studios that cover the top bar now show a red MODUS Hub button in their own header, and their MODUS logo also returns to the hub. The top bar brand link and Dashboard tab still work as before.',
    items: [
      { kind: 'new', text: 'MODUS Hub button in the page header of every studio page. It returns to the main Dashboard and stays visible when the top bar is narrow or hides its tabs.' },
      { kind: 'new', text: 'Image Studio Pro: red MODUS Hub button in the header and a clickable MODUS brand. Both return to the MODUS main hub from the Photoshop and GIMP workspaces.' },
      { kind: 'new', text: 'Video Studio Pro: red MODUS Hub button in the quick toolbar and a clickable MODUS brand. Both return to the MODUS main hub from all seven workspaces. The File menu link now reads Open MODUS main hub.' },
    ],
  },
  {
    version: '1.17.1',
    date: '2027-01-01',
    title: 'Fancy MODUS STUDIO wordmark in the top bar',
    summary:
      'The top bar logo now says MODUS STUDIO in a slanted chrome and red lockup that matches the white and red face mark. MODUS uses the chrome wordmark with a red-hot U, and STUDIO sits below it in red poster type with a glowing red rule. The wordmark stays beside the face on window widths from 980 px and up, in a compact size below 1800 px. Below 980 px only the face mark shows to keep room for the menu button.',
    items: [
      { kind: 'updated', text: 'Top bar brand lockup now reads MODUS STUDIO, with a chrome slanted MODUS, a red U, and STUDIO in red poster type with a rule and dot. The old CVG NETWORK STUDIOS sub-label was removed from the top bar.' },
      { kind: 'updated', text: 'The top bar wordmark is visible next to the face mark from 980 px and up. It switches to a compact size at 1799 px and below, and the large-tab breakpoint moved from 1439 px to 1479 px so the bar never overlaps.' },
    ],
  },
  {
    version: '1.17.0',
    date: '2027-01-01',
    title: 'Pro upgrades across every studio except Photo and Video',
    summary:
      'Twelve MODUS studios outside photo and video received new pro tools: GIF Studio, Caption Studio, Media Converter, Design Studio, Audio Editor, Image Studio, Music Studio, Music Video Studio, Streaming Studio, Auto Clipper, 3D & Animation and Workflow Builder. New tools include real trim timelines, queues, presets, snapshots, batch export, undo/redo, hotkeys, camera presets, waveform zoom, A/B compare, transitions and workflow import/export. All features run in the browser on existing APIs and jobs; photo and video tools were not changed. Honest limits: features that need data from a loaded asset, song, scene or analysis appear only when that data exists; music video scenes still use the renderer-supported transitions and grades; 3D & Animation and Streaming changes are browser-side and were not added to server-side jobs; saved presets and snapshots stay in this browser.',
    items: [
      { kind: 'new', text: 'GIF Studio: visual trim timeline with draggable handles, range loop preview, saved custom presets and a sequential export queue for several GIF variations.' },
      { kind: 'new', text: 'Caption Studio: six style presets plus custom saved styles, shift/scale/split/merge timing tools, find and replace, cue search and jump, reading-speed (CPS) warnings and cue undo/redo.' },
      { kind: 'new', text: 'Media Converter: per-file queue settings, reorder/retry/remove/clear controls, saved custom presets, preflight warnings, supported advanced options and output details with copy-settings-to-all.' },
      { kind: 'new', text: 'Design Studio: Pro Tools panel with format scaling that preserves layers, saved design snapshots, a reusable brand palette that recolors text and shapes, and document details with approximate WCAG contrast checks.' },
      { kind: 'new', text: 'Audio Editor: source versus result A/B player, saved FX Rack chains, non-destructive rack bypass with pass-through export, and waveform zoom, scroll, loop readout and accurate click-to-seek.' },
      { kind: 'new', text: 'Image Studio: queued generation of prompt variations, saved prompt presets, side-by-side variant compare with real images, and saved custom Develop looks.' },
      { kind: 'new', text: 'Music Studio: metronome with count-in and level, mixer snapshots with live A/B compare, arrangement block move/duplicate with transport shortcuts, and saved Composer and Song Maker presets.' },
      { kind: 'new', text: 'Music Video Studio: scene timeline strip with source filters, scene locks, split scene, sort unlocked scenes by score, beat grid offset that drives preview and cuts, and scene keyboard shortcuts with saved lock/offset state.' },
      { kind: 'new', text: 'Streaming Studio: live hotkeys for scenes, transitions, mic and recording; Wipe and Slide transitions with duration; source align, center, fit, fill and grid snap; preview-safe guides and live output/mixer stats.' },
      { kind: 'new', text: 'Auto Clipper: candidate search, minimum-score filter and sorting, bulk approve/reject/reset and template apply, saved export presets, batch export queue and a selected-candidate compare summary with keyboard navigation.' },
      { kind: 'new', text: '3D & Animation: undo/redo history, transform and material clipboard, duplicate shortcut, camera view presets and framing, keyframe copy/paste/clear/jump and transport shortcuts.' },
      { kind: 'new', text: 'Workflow Builder: undo/redo graph history, copy/paste/duplicate steps, snap-to-grid and zoom/fit controls, validated workflow JSON import/export, step search and live graph summary.' },
    ],
  },
  {
    version: '1.16.0',
    date: '2027-01-01',
    title: 'Media tab, project and media trash, export folder, device defaults and a cleaner top bar',
    summary:
      'The Asset Library is now the Media tab at /media with every uploaded file. Project cards and media cards have a trash button. Settings has a new Export & devices tab for the default export folder and the preferred microphone, camera and audio output. The top bar shows common tools as direct tabs and groups the rest in one More menu that lines up with its button. Honest limits: microphone, camera and audio output choices apply only in this browser; audio output switching needs browser support; the export folder receives Video Studio Pro renders only, and other studios keep their own export steps.',
    items: [
      { kind: 'new', text: 'Media tab at /media (also at /assets) lists all uploaded and generated content with the same search, filters, folders, upload, detail and bulk actions as the Asset Library.' },
      { kind: 'new', text: 'Trash button on each Media card and each Projects card. Both ask for confirmation before deleting. Media trash removes the file and versions; project trash removes the project and keeps library files.' },
      { kind: 'new', text: 'Settings → Export & devices: set the default export folder (the server creates and checks it) and choose the preferred microphone, camera and audio output for this browser. Includes Allow device access, Refresh and Test audio output.' },
      { kind: 'new', text: 'Video Studio Pro renders are copied to the saved export folder after encoding when the folder is set. The export queue shows the copied path and the file stays in Media.' },
      { kind: 'new', text: 'Top command deck: common tools are direct tabs across the top (Dashboard, Media, Projects, Image Studio Pro, Video Studio Pro, Video Editor, Music Studio, Audio Editor). Other tools sit in one More menu grouped by section. The panel aligns to the More button and keeps a caret on it, and lower-priority tabs hide first as the window narrows.' },
      { kind: 'updated', text: 'Preferred microphone, camera and audio output are used with a system-default fallback in Audio Editor recording, Audio Suite voiceover, Character Lab camera, Streaming Studio microphone and camera, and Streaming Studio monitor playback where the browser supports output selection.' },
    ],
  },
  {
    version: '1.15.0',
    date: '2026-12-31',
    title: 'Video Studio Pro: seven video workspaces on one shared timeline engine',
    summary:
      'Produce → Video Studio Pro opens a professional video production suite with seven distinct workspaces: Edit Studio, Motion & VFX, Media Encoder, Audio Suite, Character Lab, Vector Animate and Plugin Manager. Every workspace shares one project, timeline, effects and render engine. Real FFmpeg export runs as a background job and saves finished files to the Asset Library. The Plugin Manager supports sandboxed native MODUS plugin manifests and detects OFX, VST3, VST2, LV2, CLAP and LADSPA binaries without loading them; the Plugin SDK documents the manifest format. Honest limits: keyframes animate the preview but export uses each clip midpoint value; anamorphic, true 3D camera and track mattes are not implemented; Character Lab puppets and Vector Animate flipbooks are not mixed into the FFmpeg render; LUT preview is approximate CSS; watch folders and image-sequence export are not implemented; audio effects and chroma key are render-only and are not audible or visible in the browser preview.',
    items: [
      { kind: 'new', text: 'Video Studio Pro page at /video-pro (Produce → Video Studio Pro) with workspace tabs, menus, quick toolbar, undo/redo, history, layouts, autosave, full-screen mode, panel detach/dock/close/reopen from the Window menu, drag and drop, right-click clip menus and keyboard shortcuts.' },
      { kind: 'new', text: 'Edit Studio: Project & Media panel with MODUS Asset Library browser and import, Source and Program monitors, multitrack timeline with video/audio tracks, lock/hide/mute/solo, snap, zoom, split, trim, ripple, slip, slide, roll, duplicate, delete, nesting, grouping, markers, effects, transitions, keyframes, titles and captions, Effect Controls, Color Grading with scopes, Audio Track Mixer, MODUS AI Tools, Metadata and History.' },
      { kind: 'new', text: 'Effects and grading: 75 native effects and 20 transitions with adjustable controls, effect presets, keyframe buttons, color wheels/curves/HSL/temperature controls, LUT import, before/after comparison, waveform, vectorscope, histogram and RGB parade scopes.' },
      { kind: 'new', text: 'Motion & VFX: composition viewer, layer timeline, Graph Editor with bezier keyframes and procedural wiggle, Keyframe Editor, Shape & Text Tools, masks, parenting, motion paths, particles, glow, lighting, distortion, green screen key settings and motion tracking tools.' },
      { kind: 'new', text: 'Media Encoder: export queue with batch rendering, platform and archival presets (YouTube, Shorts, TikTok, Reels, Facebook, Twitch, WebM, ProRes, Archival, GIF, WAV, MP3), resolution, frame rate, codec, bitrate, audio, automatic naming, custom presets, retry and error recovery, and real FFmpeg jobs through the MODUS worker.' },
      { kind: 'new', text: 'Audio Suite: waveform and spectral editors, multitrack audio timeline, loudness measurement and mastering tools, effects rack, mixer, voiceover recorder, AI tools and send-to-Media-Encoder actions.' },
      { kind: 'new', text: 'Character Lab: vector puppet rig with appearance controls, expression chips, keyboard expression triggers 1–8, motion triggers, lip sync from audio amplitude, camera tracking setup, recorded takes and reusable character presets.' },
      { kind: 'new', text: 'Vector Animate: symbol library, vector drawing stage, flipbook with onion skin, frame editing, GIF export, sprite sheet export, tweening and vector timeline export.' },
      { kind: 'new', text: 'Plugin Manager: Installed, MODUS Marketplace (10 native plugins), detected third-party formats, FFmpeg filters, folders and security, logs and SDK tabs; install, uninstall, enable/disable, settings, updates, rescan, local manifest validation and drag-and-drop manifest install. Native plugins use validated declarative FFmpeg chains and sandboxed preview CSS with no arbitrary code execution.' },
      { kind: 'new', text: 'Plugin SDK: plugins/sdk/README.md, plugin.schema.json and plugin.template.json, plus /api/videopro/sdk in the app. Binary formats OFX, VST3, VST2, LV2, CLAP and LADSPA are scanned and reported only; this build does not host them.' },
      { kind: 'fixed', text: 'FFmpeg engine diagnostics now list 503 filters and 214 encoders correctly, including libvpx-vp9 and libaom-av1 hardware/software availability. Workspace layouts adapt to smaller windows without horizontal overflow, and the media library grid keeps full-size thumbnails.' },
    ],
  },
  {
    version: '1.14.0',
    date: '2026-12-31',
    title: 'Image Studio Pro: Photoshop and GIMP workspaces on one shared engine',
    summary:
      'Create → Image Studio Pro opens a professional desktop image editor with two selectable, structurally distinct layouts: a Photoshop-style workspace (top menu bar, contextual options bar, vertical 21-group toolbar, document tabs, right panel docks, status bar) and a GIMP-style workspace (left toolbox grid with sections, Tool Options beneath it, upper and lower right docks, GIMP menus and status bar). Both layouts drive the same shared raster/vector/text/shape/group/mask engine. Honest limits: the engine is RGB 8-bit only, masks can be added, deleted, disabled and replaced from selections but not painted directly, PSD export writes flattened/raster layers without masks, live text or paths, XCF is import-only, and SVG/PDF exports are flattened images.',
    items: [
      { kind: 'new', text: 'Image Studio Pro page at /image-pro (Create → Image Studio Pro) with a workspace switch for Photoshop Workspace and GIMP Workspace. Each workspace keeps its own tool, dock layout, panel tabs, collapsed or detached (floating) panels and persisted workspace settings in this browser.' },
      { kind: 'new', text: 'Photoshop workspace: File/Edit/Image/Layer/Type/Select/Filter/View/Window/Help menus, contextual tool options bar, 21-group left toolbar with flyout menus, document tabs, Color/Adjustments/Properties/Layers/Channels/Paths/History/Navigator/Brushes/Brush Settings/Character/Paragraph/Info/Gradients/Patterns/Swatches panels, foreground/background color chips, Quick Mask, default colors, swap colors and screen mode.' },
      { kind: 'new', text: 'GIMP workspace: File/Edit/Select/View/Image/Layer/Colors/Tools/Filters/Windows/Help menus, left toolbox grid with Selection, Paint, Transform and Other sections, foreground/background controls, dedicated Tool Options section under the toolbox, upper Layers/Channels/Paths dock and lower Brushes/Patterns/Gradients dock with its own bottom controls.' },
      { kind: 'new', text: 'Shared engine and editing: raster, vector, text, shape and group layers; layer masks and clipping masks; RGB/Red/Green/Blue/Alpha channels; 16 blend modes; brush, pencil, airbrush, ink, eraser, clone, healing, blur/sharpen, smudge, dodge/burn and other paint tools; marquee, lasso, polygon, magnetic, magic wand, quick selection and color range selections; pen paths; text editing; move, crop, free transform, flip, rotate, scale, shear and perspective; Brightness/Contrast, Levels, Curves, Exposure, Vibrance, Hue/Saturation, Color Balance, Temperature, Tint, Black and White, Invert, Posterize, Threshold, Shadows/Highlights and other adjustments; Gaussian/Motion/Radial/Box/Lens Blur, Unsharp Mask, Smart Sharpen, High Pass, Ripple, Wave, Twirl, Pinch, Spherize, Noise, Median, Mosaic, Pixelate, Halftone, Emboss, Oil Paint, Drop Shadow, Inner Shadow, Outer Glow, Inner Glow, Stroke, Bevel and Emboss and more, each with adjustable settings and live preview; undo/redo history; guides, grid, snapping, rulers, rotation and zoom from 1% to 3200%.' },
      { kind: 'new', text: 'Files: import PSD (ag-psd), XCF (xcfreader, import only), PNG, JPG/JPEG, WEBP, GIF, TIFF (UTIF), BMP, SVG and PDF (pdf.js, pages rasterized). Export PNG, JPG, WEBP, GIF, TIFF, BMP, SVG, PDF, PSD and native .modus project files (JSON that keeps layers, masks, effects, paths, text, guides, alpha channels, dimensions and settings). Save downloads a .modus file and keeps it in Open Recent in this browser.' },
      { kind: 'new', text: 'MODUS integration: Open from the Asset Library, Save a Copy to the Asset Library or a project through the MODUS API, and Send To transfers the flattened composite to Design Studio, Photo Studio, AI Studio (Image Studio), Video Studio, Video Editor or GIF Studio. Image Studio and Video Studio now load a transferred ?asset= as their reference image.' },
      { kind: 'fixed', text: 'The MODUS static server now sends .mjs files with a JavaScript MIME type, so the pdf.js worker loads and PDF import works. The server static MIME table is the only server change. Version updated to 1.14.0.' },
    ],
  },
  {
    version: '1.13.0',
    date: '2026-12-31',
    title: 'What MODUS means: Modular, Operations, Design, Utility, System',
    summary:
      'MODUS now states its full meaning in the app and docs: M = Modular, O = Operations, D = Design, U = Utility, S = System. The meaning appears in Settings → About, the brand tooltip, the README and on this What\'s New page.',
    items: [
      { kind: 'new', text: 'Settings → About: new "What MODUS means" block shows each letter with its word: M — Modular, O — Operations, D — Design, U — Utility, S — System.' },
      { kind: 'updated', text: 'Brand tooltip: the MODUS brand in the top command deck now shows "MODUS — Modular Operations Design Utility System · Back to Dashboard". The mobile menu brand and pop-out window brand use the same meaning tooltip.' },
      { kind: 'updated', text: "What's New page: new MODUS meaning strip under the current version card. README and the portable package README include the full meaning. Version updated to 1.13.0 and download packages rebuilt." },
    ],
  },
  {
    version: '1.12.0',
    date: '2026-12-31',
    title: 'New MODUS face logo across the app',
    summary:
      'The white and red MODUS face logo now replaces the old vector mask everywhere: top command deck, mobile drawer, pop-out windows, loading splash, remote access login page and browser tab icon. Honest limit: the logo is a resized copy of the supplied image (512 px face mark, 64 px favicon, 180 px touch icon); it does not animate as separate parts.',
    items: [
      { kind: 'new', text: 'MODUS face logo: the supplied white and red face artwork is now the brand mark in the top command deck, mobile navigation drawer, pop-out window bar and loading splash. It sits in a rounded dark tile with red accent glow.' },
      { kind: 'new', text: 'Browser icons and remote login: favicon.png and apple-touch-icon.png are built from the face logo. The remote access login page shows the face logo next to the MODUS wordmark, and the logo files load without an access key so the login page is complete.' },
      { kind: 'updated', text: 'Portable Windows and Linux packages rebuilt with the new logo in the web app, README and download manifest. Version updated to 1.12.0.' },
    ],
  },
  {
    version: '1.11.0',
    date: '2026-12-31',
    title: 'Download page, portable Windows and Linux packages, and network access for other devices',
    summary:
      'MODUS now has a Download page for Windows 10 / 11 and Linux packages, plus dedicated download links and tools to open the studio from other devices. Portable packages include the Bun runtime, server, web app, Sharp and seed media. Network sharing uses MODUS_HOST and an access key gate for non-local requests. Honest limits: modus-studio.localhost works only on the host computer; other devices must use its network address. A public internet address needs your own HTTPS tunnel or router port forwarding and is not created automatically.',
    items: [
      { kind: 'new', text: 'Download page (Studio → Download): lists Windows 10 / 11 x64 ZIP and Linux x86_64 tar.gz packages with file size, SHA-256 hash, included parts and start steps. Shows network addresses for other devices, access-key status and copy buttons for every link.' },
      { kind: 'new', text: 'Dedicated downloads: GET /api/downloads returns the manifest, file sizes, hashes and access info. GET /api/downloads/:filename streams the package as an attachment. Friendly links /get/windows and /get/linux start the matching download directly from any browser that can reach the server.' },
      { kind: 'new', text: 'Portable packages built with bun run downloads:build: modus-windows-x64.zip and modus-linux-x64.tar.gz include the official Bun 1.5.0 runtime, MODUS server, built dist app, Sharp runtime modules for the target OS, demo seed media and start scripts. The real data folder is never packaged.' },
      { kind: 'new', text: 'Network access for other devices: MODUS_HOST sets the bind address (default 127.0.0.1). Setting MODUS_HOST=0.0.0.0 shares the app on the local network and logs the network addresses. MODUS_ACCESS_KEY protects other devices and tunnel requests with a login page and a 30-day HttpOnly cookie; requests on the host computer stay keyless.' },
      { kind: 'updated', text: 'Origin guard allows same-host writes from a LAN address or a tunnel host in addition to loopback. MODUS_PUBLIC_URL hosts are allowed, and remote login uses a constant-time key check. The project .env enables LAN sharing with a generated access key; .env.example documents MODUS_HOST, MODUS_ACCESS_KEY and MODUS_PUBLIC_URL.' },
      { kind: 'updated', text: 'README and in-app Download page explain the real limits: .localhost names resolve only on the device that opens them, FFmpeg and optional AI engines are not bundled, and public internet access needs an HTTPS tunnel or reverse proxy that you set up yourself.' },
    ],
  },
  {
    version: '1.10.0',
    date: '2026-12-31',
    title: 'Photo Studio: Brush, Eyedropper, Crop, Paint layers, Levels, LUTs and plugin packs',
    summary:
      'Photo Studio gains a wider Photoshop-style tool set: a real Brush tool on image and transparent Paint layers, an Eyedropper, a drag Crop tool, Levels, a Sharpen fix, Photoshop-format 3D .cube color lookup tables and MODUS plugin packs (JSON adjustment presets). Honest limit: this is still a browser photo editor, not Adobe Photoshop. Native Adobe .8bf / .8bi plug-ins and UXP extensions, PSD import/export and Photoshop actions or brushes are not supported; plugin support covers .cube LUT files and MODUS JSON preset packs only.',
    items: [
      { kind: 'new', text: 'Brush tool: paint on the selected image layer or on a transparent Paint layer with color, size, opacity and hardness controls. If the selected layer is locked, text, shape or the Background, the first stroke starts a new Paint layer automatically. Strokes stay editable in undo/redo and autosave with the document.' },
      { kind: 'new', text: 'Paint layers: add a transparent Paint layer with the new brush button in the layer actions. Paint layers have their own opacity, blend mode, move, rotate, flip, duplicate, lock and delete behavior and combine with the layers below.' },
      { kind: 'new', text: 'Eyedropper tool: click the canvas to pick the color from the preview. The picked color becomes the Brush color; a color box shows the selected color and Switch to Brush returns to painting.' },
      { kind: 'new', text: 'Crop tool: drag a rectangle on the canvas to set the crop area, see the dimensions, then press Apply crop or Cancel. Crop resizes the document, keeps the background at the new size and shifts every other layer; Undo restores the earlier canvas.' },
      { kind: 'new', text: 'Levels controls in Adjust: Black point, White point and midtone Gamma are processed in the same pixel pipeline as the other adjustments for preview, export and autosave.' },
      { kind: 'new', text: 'Color Lookup (.cube LUT): import Photoshop-format 3D LUT files from 2×2×2 to 64×64×64 on an image layer, adjust LUT strength, replace or remove it. Tri-linear interpolation runs in the local pixel pass and the LUT is saved with the document.' },
      { kind: 'new', text: 'Plugins section: import MODUS plugin packs (.json files with named adjustment presets), apply their presets to the selected image layer, remove them, and download an example plugin file. Installed plugins are saved in this browser only. Native Adobe Photoshop .8bf / .8bi plug-ins and UXP extensions cannot load in a browser app, and PSD import/export is not included.' },
      { kind: 'fixed', text: 'Sharpen no longer removes exposure, levels, tone curve, vibrance and LUT results. The unsharp mask now works on the processed pixels instead of overwriting them with the original values.' },
      { kind: 'updated', text: "Photo Studio header and notes, the Photo Studio guide step and README describe the new tools and the plugin limits. What's New log updated to version 1.10.0. The help library stays at 16 guides and 136 steps." },
    ],
  },
  {
    version: '1.9.0',
    date: '2026-12-31',
    title: 'Layout & style options and pop-out tool windows',
    summary:
      'A new Layout & style panel changes the look and layout of MODUS without touching project files. Pick one of five color styles, switch between the top command deck and a side bar, change density, content width and corners, and open any studio in its own browser window so two tools can sit side by side and keep working at the same time. Choices are saved in this browser only; pop-out windows are normal browser windows and the browser may ask to allow pop-ups.',
    items: [
      { kind: 'new', text: 'Layout & style panel: open it from the palette button in the top command deck or from Settings → Appearance. Changes apply at once and stay saved in this browser (local storage), and Reset look returns to Blackout Red with the default layout.' },
      { kind: 'new', text: 'Five color styles: Blackout Red (default), Ember Orange, Cyber Cyan, Neon Violet and Acid Lime. Each style changes accents, buttons, active tabs, sliders, focus rings and background tones across the application.' },
      { kind: 'new', text: 'Layout options: Navigation switches between the Top bar (default top command deck) and a Side bar on desktop screens wider than 1080 px; Density switches between Comfortable and Compact spacing; Content switches between Full width and Centered (max 1480 px); Corners switches between Rounded and Sharp.' },
      { kind: 'new', text: 'Pop-out windows: the pop-out button in the top command deck, the Layout & style panel and Settings → Appearance open the current studio or the Dashboard in its own browser window. Each pop-out window has a compact bar with the MODUS brand, a tool switcher with every tool, Full app and Close buttons, plus the Now Playing bar; the top command deck and side bar are hidden to save space. A window keeps pop-out mode while you switch tools inside it, and Full app returns it to the complete interface. If the browser blocks the new window, a message explains how to allow pop-ups.' },
      { kind: 'updated', text: "Settings has a new Appearance tab with the same style, layout and pop-out controls. README updated; What's New log updated to version 1.9.0. The help library stays at 16 guides and 136 steps." },
    ],
  },
  {
    version: '1.8.0',
    date: '2026-12-31',
    title: 'Streaming Studio: scenes, capture, mixer, RTMP live and recording',
    summary:
      'A new Streaming Studio under Produce is an OBS and Streamlabs-style live production workspace. Build scenes with screen, webcam, image, video and text sources, arrange them on a 16:9 canvas, mix audio with real level meters, and send the program to Twitch, YouTube, Facebook Live or any RTMP/RTMPS server through local FFmpeg H.264/AAC encoding, or record it to the Asset Library as WebM. Platform chat, alerts, donations and widgets are not included.',
    items: [
      { kind: 'new', text: 'Streaming Studio at /streaming under Produce. Layout: scenes and sources on the left, live 16:9 program preview in the center, source properties, audio mixer and output settings on the right. The studio stays alive when you move to another MODUS tab, so a live stream or recording continues until you press Stop.' },
      { kind: 'new', text: 'Scenes and sources: create, rename, duplicate and delete scenes with Cut or Fade transitions. Add Screen / window capture (with optional system audio from the browser share picker), Webcam, Image or GIF from the Asset Library, Video file from the Asset Library (loop, Fit or Fill, opacity and its own audio strip) and styled Text overlays. Every source can be hidden, locked, reordered, duplicated or deleted.' },
      { kind: 'new', text: 'Program preview editor: click a source on the canvas to drag it and use the four red corner handles to resize it. Precise X, Y, W and H fields, fit modes, opacity, colors, fonts, text weight, size, background, alignment and outline are in Source properties.' },
      { kind: 'new', text: 'Audio mixer: master output, microphone and desktop audio strips plus one strip for each video source, all with live Web Audio level meters. Enable the microphone with one click per session, choose the input device, mute, adjust volume, and monitor in speakers or headphones. Desktop sound comes from the Screen share with Share system audio. Only audio from the active, visible scene is sent to the stream.' },
      { kind: 'new', text: 'Output settings: 1920×1080, 1280×720, 854×480 or 2560×1440, 24/30/48/60 fps, video bitrate, keyframe interval, AAC audio bitrate (96–320 kbps), recording name, software x264 presets or NVIDIA NVENC hardware encoding. The browser sends VP8/Opus WebM to the local server; FFmpeg encodes H.264/AAC and sends RTMP/RTMPS.' },
      { kind: 'new', text: 'Go Live: platform presets for Twitch, YouTube and Facebook Live and a Custom RTMP option. Saved destinations live in this browser only, with Show/Hide and Delete for the stream key. Stream keys are sent only to the local MODUS server and the RTMP destination, and are redacted from errors, status responses and server logs. Record while live saves a WebM copy at the same time.' },
      { kind: 'new', text: 'Local recording: Record saves the program as a WebM (VP8/Opus) video in the Asset Library. The server tees the WebM chunks to disk and remuxes with FFmpeg on stop so the file has a duration and can be seeked; the recording is saved even when a live connection fails after some media arrived.' },
      { kind: 'new', text: 'Local streaming API: GET /api/stream/status (active session, recent sessions from this server run, FFmpeg readiness and encoder support), POST /api/stream/start, POST /api/stream/stop and the authenticated WebSocket ingest at /api/stream/ingest. Live stats show real encoder fps, bitrate, speed, dropped frames and sent bytes.' },
      { kind: 'updated', text: 'Streaming Studio guide added with 10 steps. The help library has 16 guides and 136 steps. README updated for Streaming Studio; What\'s New log updated to version 1.8.0.' },
    ],
  },
  {
    version: '1.7.0',
    date: '2026-12-31',
    title: 'Now Playing detects music from other apps and browsers',
    summary:
      'The Now Playing bar now follows music playing anywhere on this Windows PC, not only inside MODUS. It reads the Windows media controls (SMTC) that Spotify, YouTube and web players in Edge, Chrome, Firefox and other browsers, VLC and other media players publish. MODUS studio playback still comes first. Apps must publish a media session to Windows; an app that plays sound without one cannot be identified.',
    items: [
      { kind: 'new', text: 'Device music detection: the Now Playing bar now shows music playing in other apps on this PC, such as Spotify, YouTube or web players in Microsoft Edge, Google Chrome, Mozilla Firefox, Brave or Vivaldi, VLC, Media Player, Apple Music, TIDAL, Deezer and other apps that use Windows media controls. It shows the track title, the app it comes from, the media kind (Browser media or App media), artist and album when the app provides them, and the playing time. A persistent local PowerShell helper reads Windows System Media Transport Controls and sends updates to the server; nothing is sent to the internet and the state is in memory only.' },
      { kind: 'new', text: 'Local Now Playing API: GET /api/now-playing now returns the studio and device state together. nowPlaying is the MODUS studio track when a studio player is active, otherwise the active device track; studio holds the MODUS state; device holds the active external track (with appId, app, title, source, kind, detail, status, position, duration, startedAt, updatedAt and origin "device") or null; deviceSupported and deviceError report whether device detection works on this system.' },
      { kind: 'updated', text: 'Now Playing bar: music from another app shows a red device chip instead of local api, and the Stop button appears only for MODUS players that the bar can stop. MODUS studio playback keeps priority over device playback; when a MODUS player stops, the bar goes back to the device track that is still playing (next poll, about one second). Idle text now points to studio players and apps like Spotify or YouTube.' },
      { kind: 'updated', text: 'Device detection uses Windows media controls and is available on Windows 10 and Windows 11. On other systems the bar keeps following MODUS players and the API reports deviceSupported false. Apps must publish a media session to Windows; silent apps and apps that do not use Windows media controls cannot be detected.' },
      { kind: 'updated', text: "README and the Music Studio guide now cover device detection. What's New log updated to version 1.7.0." },
    ],
  },
  {
    version: '1.6.0',
    date: '2026-12-31',
    title: 'Blackout Red redesign and top command deck',
    summary:
      'The whole program has a new black-and-red look and a new layout. On desktop a full-width top command deck replaces the left sidebar: each section opens a panel with all of its tools, and content uses the full window width. Every studio, editor and panel now uses black surfaces, red accents and white text.',
    items: [
      { kind: 'new', text: 'New layout: a full-width top command deck replaces the left sidebar on desktop. It holds the MODUS brand, five section menus (Workspace, Create, Produce, Automate, Studio), the active project switch, command search (Ctrl K), the What\'s New button and the engine status pill. Content now uses the full window width. On small screens a menu button opens the studio drawer.' },
      { kind: 'new', text: 'Section menus: hover or click a section in the top deck to open a panel with every tool in that section, its icon and description, the active tool, background-running markers and the connected tool count. Studio also lists What\'s New. The panels close on route change, outside click or Escape.' },
      { kind: 'updated', text: 'Black and red redesign across the whole program: all studios, editors, panels, cards, buttons, tables, dialogs, guides, What\'s New and the Now Playing bar now use black surfaces, red accents and white or gray text. The old green and teal colors are gone from the interface. Dashboard gets a new full-width hero, red-edged metric cards and updated project covers.' },
      { kind: 'updated', text: 'Default accent colors for new projects, the local profile avatar, Design Studio templates, Audio Editor waveform progress, caption highlights, the 3D studio figure, generated waveform previews and the server status page now use red. Amber warning colors stay for clear status signals.' },
      { kind: 'updated', text: 'README and Quick start guide wording now match the top command deck. The Now Playing bar stays directly below the deck on every page.' },
      { kind: 'updated', text: "What's New log updated to version 1.6.0." },
    ],
  },
  {
    version: '1.5.0',
    date: '2026-12-31',
    title: 'Named local address: modus-studio.localhost',
    summary:
      'MODUS now opens at http://modus-studio.localhost:8787, a local address with the studio name in it. Browsers resolve *.localhost names to this computer without a hosts file entry. The old http://127.0.0.1:8787 address keeps working, and write requests and OAuth callbacks now accept *.localhost origins.',
    items: [
      { kind: 'new', text: 'Named local address: open MODUS at http://modus-studio.localhost:8787 (development: http://modus-studio.localhost:5173). Browsers resolve *.localhost names to this computer without a hosts file entry. The old http://127.0.0.1:8787 address keeps working as a loopback alias, and the server start log shows the named address.' },
      { kind: 'updated', text: 'Write requests now accept loopback origins that end in .localhost, such as modus-studio.localhost, so uploads, library edits, renders, settings and the Now Playing API work on the named address. OAuth callbacks also accept *.localhost origins. Other origins stay blocked.' },
      { kind: 'updated', text: 'README and guides (Quick start, Audio Editor microphone step, Platforms, Local security practices, Troubleshooting) now show the named address.' },
      { kind: 'updated', text: "What's New log updated to version 1.5.0." },
    ],
  },
  {
    version: '1.4.0',
    date: '2026-12-31',
    title: 'Now Playing bar and local Now Playing API',
    summary:
      'A slim Now Playing bar under the top bar shows what music is playing, where it plays from and what it is, with playing time and a Stop button. The same state is available to local tools from the local Now Playing API at GET /api/now-playing.',
    items: [
      { kind: 'new', text: 'Now Playing bar at the top of every page: a slim bar under the top bar shows NOW PLAYING — track title — FROM where it plays — WHAT it is, for example "Trap beat — from Music Studio · Beat Factory — Generated beat · 140 BPM". It shows a moving equalizer, playing time, a LOCAL API badge and a Stop button that stops the current player. When nothing plays it reads "Now Playing — Nothing playing".' },
      { kind: 'new', text: 'Local Now Playing API: GET /api/now-playing on the local server returns the current track (title, source, kind, detail, startedAt, updatedAt) or null. The studio reports playback to POST /api/now-playing automatically, and DELETE /api/now-playing clears it. The state is in memory only and is not written to the database or backups.' },
      { kind: 'new', text: 'Now Playing follows real playback in Music Studio (Patterns arrangement, Beat Factory beat loop, Song Maker song, Synth Lab loop and the Rendered music player), Audio Editor (source file and processed result), Asset Library audio previews, Music Video Studio song preview and Caption Studio audio, plus any native audio player. Audio keeps reporting when you move to another studio, and pausing or ending clears the bar.' },
      { kind: 'updated', text: 'Layout: sticky side panels, guide navigation, What\'s New release anchors and the Video Editor mobile popover moved down by the 36 px Now Playing bar so they never hide behind it.' },
      { kind: 'updated', text: 'Music Studio guide gains a Now Playing bar and local API step. The help library has 15 guides and 126 steps.' },
      { kind: 'updated', text: 'README updated for the Now Playing bar and local API.' },
      { kind: 'updated', text: "What's New log updated to version 1.4.0." },
    ],
  },
  {
    version: '1.3.0',
    date: '2026-12-31',
    title: 'Music Studio pro beat factory, Sample Pool and Easy / Advanced / Expert levels',
    summary:
      'Music Studio becomes a full beat and music factory. Beat Factory writes complete beats in 10 styles from rules and chance and loads them into the DAW. A dedicated Sample Pool holds uploaded and library samples that become a per-slot drum kit (Kick, Snare, Clap, Hi-Hat, Open Hat, Chop/Sampler) for live playback and renders. Easy, Advanced and Expert creation levels set how much of the studio you see, and Synth Lab gains expert controls.',
    items: [
      { kind: 'new', text: 'Music Studio: new Beat Factory workspace with 10 styles (Trap, Drill, Boom Bap, House, Techno, Lo-Fi, Drum & Bass, Dubstep, Pop, Cinematic), loop lengths of 1, 2, 4 or 8 bars, Simple / Standard / Busy complexity, key, scale, mood, BPM and seed. Bass line, Chords, Melody and Fills toggles make every beat repeatable: the same seed and settings always write the same beat.' },
      { kind: 'new', text: 'Beat Factory writes real drum patterns (A–D) and an arrangement into the DAW, ready to play, edit, mix and render. Preview the loop with Play loop, jump to the step sequencer with Open in Patterns (Undo brings the previous song back), and save a finished loop with Render loop to library as WAV, MP3, FLAC or OGG.' },
      { kind: 'new', text: 'Music Studio: new dedicated Sample Pool workspace. Upload several audio files at once and they are saved to the library as audio assets tagged sample-pool with a pool category. Add existing library audio with Add from library, search and filter by 13 categories (Kick, Snare, Clap, Hi-Hat, Open Hat, Percussion, 808, Bass, Melody, Vocal, FX, Loop, Other), audition, rename, change category and remove samples from the pool.' },
      { kind: 'new', text: 'Music Studio: Drum kit & sample options in Beat Factory. Each drum slot (Kick, Snare, Clap, Hi-Hat, Open Hat and Chop/Sampler) plays the built-in synth voice or any Sample Pool sample, with Audition, Tune (±12 semitones) and Level (0–150%). At Expert level you can also trim the Start (0–90%) and Length of each sample slice. The kit is saved in this browser and applies to live playback, offline renders and stems. If a chosen sample is missing, the built-in voice plays and a note says so.' },
      { kind: 'new', text: 'Music Studio: creation levels Easy, Advanced and Expert, saved in this browser. Easy keeps only the controls you need for a first song: presets, the step grid, Beat Factory styles and Generate beat, Song Maker prompt and basic synth controls. Advanced shows the full studio: mixer, track FX, master rack, song slots and files, stems, MIDI export, the Beat Factory sample kit and full Sample Pool management. Expert shows everything, including Beat Factory Start/Length trims and the Synth Lab expert parameters. Playback and renders are the same at every level.' },
      { kind: 'new', text: 'Synth Lab follows the creation level: Easy shows presets, the piano, volume, cutoff, resonance and amp ADSR; Advanced shows the full standard synth; Expert adds LFO, drive, unison/spread, glide, polyphony, filter envelope amount and keytrack.' },
      { kind: 'new', text: 'Music Studio: Patterns Sampler now has a From Sample Pool quick list beside the Sample Pool button, so any pool sample loads in one click.' },
      { kind: 'updated', text: 'Music Studio header and badge now read PRO MUSIC FACTORY · SAMPLE POOL, with a Creation level bar above five workspaces: Patterns, Beat Factory, Song Maker, Synth Lab and Sample Pool.' },
      { kind: 'updated', text: 'Music Studio guide updated with Beat Factory, the Sample Pool, the drum kit and creation levels. The help library has 15 guides and 125 steps.' },
      { kind: 'updated', text: 'README updated for the Music Studio beat factory, Sample Pool and creation levels.' },
      { kind: 'updated', text: "What's New log updated to version 1.3.0." },
    ],
  },
  {
    version: '1.2.0',
    date: '2026-12-31',
    title: 'Lightroom-style Develop, Photoshop-style layers, pro video FX and Synth Lab',
    summary:
      'Image Studio gains a Lightroom-style Develop workspace. Photo Studio gains Photoshop-style adjustments, tone curve, layer styles and transforms. Video Editor gains real FFmpeg transitions, color looks, title templates and quick edit commands. Music Studio gains a Suno-style Song Maker and Synth Lab, an advanced Web Audio synthesizer.',
    items: [
      { kind: 'new', text: 'Image Studio: new Develop workspace (Lightroom-style). Pick or upload an image and edit with real pixels: Light (Exposure, Contrast, Highlights, Shadows, Whites, Blacks), Color (Temperature, Tint, Vibrance, Saturation), Effects (Clarity, Sharpen, Vignette, Grain, Fade), an 8-band Color Mix (Hue, Saturation, Luminance) and an editable Tone Curve.' },
      { kind: 'new', text: 'Image Studio Develop workflow: 12 live presets (Original, Auto Tone, Cinematic, Warm Film, Cool Chrome, Golden Hour, Teal & Orange, Faded Matte, Black & White, Noir, Vivid, Vintage), live RGB histogram, After/Before compare and hold-to-compare, Copy/Paste settings, centered crop (1:1, 4:5, 3:2, 16:9), rotate 90° and flip, batch export of ticked filmstrip images, and Save to library as PNG, JPEG or WebP.' },
      { kind: 'new', text: 'Photo Studio: Photoshop-style pro adjustments for image layers: Exposure, Highlights, Shadows, Temperature, Tint, Vibrance, Sharpen, Vignette and Grain, plus 10 preset looks and an editable Tone Curve with Linear, S-Curve, Lift blacks and Punch presets.' },
      { kind: 'new', text: 'Photo Studio: layer styles for text and shape layers: stroke outline, drop shadow, outer glow, gradient fill/overlay and a background bar behind text.' },
      { kind: 'new', text: 'Photo Studio: Transform tools for the selected layer: Flip H, Flip V, Rotate 90° CW/CCW, Reset, Center and Fit to canvas.' },
      { kind: 'new', text: 'Video Editor: 10 real transitions rendered with FFmpeg: Hard cut, Fade, Cross dissolve, Wipe left, Wipe right, Slide left, Slide right, Slide up, Zoom in and Circle open. On V1 they blend between adjacent clips at the cut point; the player shows a close preview.' },
      { kind: 'new', text: 'Video Editor: per-clip color looks rendered in the export: None, Cinematic, Warm, Cool, Noir, Vivid, Teal & Orange, Vintage, VHS and Dream. Existing brightness, contrast and saturation sliders still apply after the look.' },
      { kind: 'new', text: 'Video Editor: title templates (Intro title, Lower third, Caption bar, Quote card, End card, Bold impact) that add or restyle real titles, with per-title styles in the render.' },
      { kind: 'new', text: 'Video Editor: quick edit tools: Duplicate (Ctrl+D), Copy/Paste clip, Ripple delete (Shift+Delete), speed presets (0.25×–4×), volume presets and mute, Duck music to 30% under video with sound, and a shortcuts popover.' },
      { kind: 'new', text: 'Music Studio: new Song Maker workspace (Suno-style local song builder). Describe a song, choose genre, mood, key, scale, tempo and target length (30 s, 1, 2 or 3 min), pick Instrumental or Vocal melody + lyrics, press Write lyrics and Generate song.' },
      { kind: 'new', text: 'Song Maker: builds a full arrangement with named sections (Intro, Verse 1, Pre-Chorus, Chorus, Verse 2, Bridge, Outro), chord progressions, four patterns (A verse, B pre-chorus, C chorus, D bridge/intro/outro), an original lyric sheet, structure timeline, Play, Open in Patterns, and WAV/MP3/FLAC/OGG rendering to the library.' },
      { kind: 'new', text: 'Music Studio: new Synth Lab workspace, an advanced Web Audio synthesizer: 3 oscillators (saw, square, pulse, triangle, sine, noise) with octave, semitone, detune and level, sub oscillator, resonant filter with envelope and keytrack, amp and filter ADSR, LFO (pitch, filter, amp), drive, unison, glide and polyphony.' },
      { kind: 'new', text: 'Synth Lab: arpeggiator (Up, Down, Up/Down, Random with hold), 12 factory presets plus saved patches, a 25-key piano playable with mouse or computer keys, a 16-step loop sequencer, Render loop to library as WAV, Download WAV and Send to sampler.' },
      { kind: 'fixed', text: 'Video Editor titles now render each cue with its own size, color, position and boxed background instead of sharing the first title cue style.' },
      { kind: 'fixed', text: 'Music Studio song files now keep the extra C/D patterns and lyrics; older two-pattern song files still load.' },
      { kind: 'updated', text: 'Studio headers state what each studio is: Image Studio (Develop · Lightroom-style), Photo Studio (LAYERS · PHOTOSHOP-STYLE), Video Editor (PRO TIMELINE · QUICK FX) and Music Studio (SONG MAKER · SYNTH LAB).' },
      { kind: 'updated', text: 'Music Studio: the Patterns workspace now has four pattern sections (A–D) so generated songs load into the normal DAW for editing, mixing and rendering.' },
      { kind: 'updated', text: 'Guides updated: Image Studio, Photo Studio, Video Editor and Music Studio steps now cover Develop, pro layers, transitions and looks, Song Maker and Synth Lab. The help library has 15 guides and 123 steps.' },
      { kind: 'updated', text: "What's New log updated to version 1.2.0." },
    ],
  },
  {
    version: '1.1.0',
    date: '2026-12-31',
    title: 'Music Video Studio clip auto edit, ranking and more',
    summary:
      'Music Video Studio now builds edits from full songs or up to 6 minutes, lets you switch beat sync on or off, and can auto edit AMV or GMV video clips with no source reuse. Auto Clipper ranks highlights and adds an optional vision pass. The asset picker uploads several files at once.',
    items: [
      { kind: 'new', text: 'Music Video Studio: choose Full song (uses the whole track, even above 6 minutes) or Up to 6 min with a 15–360 s target length. The edit and song stop at the target with a fade-out.' },
      { kind: 'new', text: 'Music Video Studio: new Beat sync switch. On, cuts snap to the song beat grid. Off, cuts are spread evenly.' },
      { kind: 'new', text: 'Music Video Studio: AMV and GMV clip auto edit. Upload or pick up to 24 video clips. MODUS scans each clip locally and builds a clip edit that fits the song.' },
      { kind: 'new', text: 'Clip auto edit scans with local FFmpeg signals (loudness, loudness jumps, speech activity, scene cuts). It picks the strongest moments, puts high-action cuts in loud sections such as drops, and never repeats a source range. If the clips hold less footage than the song, the edit covers the footage that exists and the note says so.' },
      { kind: 'new', text: 'Clip scene cards in Music Video Studio: each cut shows its thumbnail, source clip, in/out time, best-moment score and song section. Reorder, trim or delete cuts. Duplicate is off for clip cuts.' },
      { kind: 'new', text: 'Clip edit rendering: FFmpeg trims each source range, crops it to the output frame, hard-cuts in order, then adds the grade, title, lyrics overlay and trimmed song. Clip scenes and still scenes can be mixed.' },
      { kind: 'new', text: 'Auto Clipper: candidate moments are ranked #1, #2 and so on by highlight score across all status tabs.' },
      { kind: 'new', text: 'Auto Clipper: optional vision pass labels kills, deaths, other game events and streamer reactions with a local vision model. Labels are guesses to review.' },
      { kind: 'new', text: 'Auto Clipper: auto-crop stream panels (HUD, health bar, chat, webcam, VTuber) with check boxes. A layout scan or the vision model finds panels; tick to add a crop or untick to remove it.' },
      { kind: 'new', text: 'Asset picker: select or upload several files at once. Uploads run one after another with combined progress.' },
      { kind: 'new', text: "New What's New tab in the top bar with the current version and this full update log." },
      { kind: 'fixed', text: 'Long clip edits no longer hit the Windows command-line limit. Large FFmpeg filter graphs are written to a temporary script file and deleted after the render.' },
      { kind: 'fixed', text: 'Clip cuts never read past the end of a source clip. Durations are clamped to the remaining footage, including when the song length or beat sync setting changes.' },
      { kind: 'fixed', text: 'Asset picker accepted one file per selection. It now uploads every selected file.' },
      { kind: 'updated', text: 'Music Video Studio: project autosave now keeps clip scenes, the chosen clip list, video length mode, target length and the beat sync switch.' },
      { kind: 'updated', text: 'Music Video Studio: beat markers, scene durations, lyric spans and the assemble summary now follow the chosen length mode.' },
      { kind: 'updated', text: 'Music Video Studio: still-only edits keep the old camera motion, crossfade and grade path.' },
      { kind: 'updated', text: 'Music Video Studio guide now has 8 steps; the built-in help library has 15 guides and 122 steps.' },
      { kind: 'updated', text: 'README describes the new Music Video Studio controls and clip auto edit.' },
    ],
  },
  {
    version: '1.0.0',
    date: '2026-12-30',
    title: 'First local release',
    summary:
      'MODUS opens as one local studio for image, design, photo, video, music videos, music, audio, captions, clipping, GIFs, conversion, 3D, animation, workflows and publishing.',
    items: [
      { kind: 'new', text: 'Local studio core: one local profile with no sign-in, local-first storage, project and asset version history, workspace backups and restores, and an activity log.' },
      { kind: 'new', text: 'Multitasking tabs: every studio stays mounted when you switch tabs. Selected media, analysis, uploads, canvas edits and playback stay in place, and a dot marks tabs kept running in the background.' },
      { kind: 'new', text: 'Large uploads: resumable 32 MB chunks with retry and live progress. File size is capped by free disk space and MODUS_MAX_UPLOAD_GB (default 25 GB), not by duration.' },
      { kind: 'new', text: 'Creative Core: natural-language production planner with a built-in rules engine, project creation, local procedural art stills and studio hand-off. An optional local LLM can improve plan wording.' },
      { kind: 'new', text: 'Image Studio: text-to-image and image-to-image with the local procedural engine, seeds, batch count and formats, plus upscale, restore, grade, crop, background color removal, fit and convert.' },
      { kind: 'new', text: 'Design Studio and Photo Studio: layered canvas editors with templates, text layers, shapes, images, masks, blend modes, color adjustments, brush and clone tools, autosave, versions and PNG/JPEG/WebP export.' },
      { kind: 'new', text: 'Video Generation: local Motion Engine text-to-video and image-to-video scenes with style, aspect, motion, duration, seed and title.' },
      { kind: 'new', text: 'Video Editor: multitrack timeline with V1 video, V2 overlay (scale, position, opacity, chroma key), audio tracks, split/trim/move, speed, reverse, fades, color, titles, undo/redo, autosave and MP4/WebM/MOV export.' },
      { kind: 'new', text: 'AI Edit in Video Editor: local FFmpeg analysis of any source video up to multi-hour recordings (speech pauses, scene cuts, loudness, beat grid), quick actions, plain-language plans and optional local LLM parameters. Signal-based, not a semantic vision model.' },
      { kind: 'new', text: 'Music Video Studio: local song analysis (BPM, beats, energy, sections), storyboards for cinematic, AMV, GMV, horror, lyric, visualizer and story modes with project scenes or generated stills, lyric overlay, FFmpeg assembler and project autosave.' },
      { kind: 'new', text: 'Music Studio: browser DAW with step patterns, sampler, two patterns, arrangement blocks, swing and humanize, pan, sends and filters, master rack, undo/redo, algorithmic composer, song slots, WAV, mastered MP3/FLAC/OGG export, stems and MIDI export.' },
      { kind: 'new', text: 'Audio Editor: waveform editing with trim, fades, speed, reverse, stereo widening, normalize, denoise, voice focus, tone, compressor, pitch shift, reverb, SFX synthesis, microphone recording, region loop, format export and a multi-step FX Rack.' },
      { kind: 'new', text: 'Caption Studio: SRT/VTT import and export, cue editor with speakers, styled live preview, font and layout controls, FFmpeg burn-in and library saves.' },
      { kind: 'new', text: 'Auto Clipper: local signal scan for long recordings, game profiles, up to 20 candidates of 3–180 s, review and approval, preview ranges and export in 9:16, 1:1 and 16:9 with frame sections and edit templates.' },
      { kind: 'new', text: 'GIF Studio, 3D & Animation, Workflow Builder, Media Converter and Render Center: GIF creation, 3D scene building with keyframes and GLB export, node pipelines, batch conversion and a job queue with retry, cancel and history.' },
      { kind: 'new', text: 'Social Publisher: real OAuth connections for YouTube, TikTok, Instagram Reels and Facebook Reels, Twitch clip import, post composer, scheduling, drafts, per-platform results, retry, connection tests and export kits.' },
      { kind: 'new', text: 'Stream recording imports: list YouTube uploads and Twitch past broadcasts, import a recording with one click or paste a link, with a one-at-a-time queue and progress.' },
      { kind: 'new', text: 'How-to Guides: searchable in-app guides covering every studio, long recordings, AI Edit, local AI setup, publishing and troubleshooting.' },
      { kind: 'new', text: 'Settings: studio preferences, connector URLs with live status checks, credential presence list, backups and system information.' },
    ],
  },
];

export function releaseChangeCount(release: Release, kind?: ChangeKind): number {
  return kind ? release.items.filter((i) => i.kind === kind).length : release.items.length;
}
