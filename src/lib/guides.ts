// MODUS in-app how-to guides.
// Plain structured content rendered by src/pages/Guides.tsx. Anchors use the guide id.

export type GuideStep = {
  title: string;
  body: string;
  tip?: string;
  code?: string[];
};

export type Guide = {
  id: string;
  title: string;
  category: string;
  summary: string;
  readMinutes: number;
  steps: GuideStep[];
  related?: string[];
};

export const GUIDES: Guide[] = [
  // ------------------------------------------------------------------ GET STARTED
  {
    id: 'standalone-updates',
    title: 'Install the standalone app and receive updates',
    category: 'Get started',
    summary: 'How to install MODUS from GitHub Releases with the one-file Windows installer, receive automatic updates from GitHub, and publish new releases on push.',
    readMinutes: 3,
    steps: [
      {
        title: 'Install on Windows from GitHub',
        body: 'Open Studio → Download & Updates and press Download & install for Windows. GitHub sends one file: MODUS-Setup.exe. Open it once. It installs automatically to %LOCALAPPDATA%\\Programs\\MODUS, adds Desktop and Start Menu shortcuts, keeps an existing data folder and .env, and opens MODUS. No ZIP, no unzip step, no admin rights, no account and no access key are needed. The app listens only on this computer by default.',
        tip: 'MODUS-Setup.exe and MODUS.exe are unsigned, so Windows SmartScreen may show a warning. Choose More info → Run anyway if you trust the source. A browser cannot run a download by itself: open MODUS-Setup.exe yourself once.',
      },
      {
        title: 'No feed setup is needed',
        body: 'All updates come from GitHub Releases. Every package carries the GitHub update feed (https://github.com/CVGNetwork/modus-studio/releases/latest/download/latest.json) as its default, so new users do not paste a feed link, do not enter a key and do not host files. Studio → Download & Updates shows the GitHub release link and the update status.',
        tip: 'MODUS checks GitHub only. The old local download panels, LAN addresses and feed URL form are removed.',
      },
      {
        title: 'Check, download and install',
        body: 'With automatic updates on (the default), MODUS checks when it starts and every 10 minutes. When a newer version exists, an Update available pop-up shows on every page with the version, release notes, progress and steps to install. Press Download and install: MODUS downloads the package, checks its SHA-256 and installs it with no second press. With MODUS.exe as the launcher, the app closes and opens again by itself. With Start MODUS.cmd or Linux, press Install on next start, then close MODUS fully and open it again; the update installs before the server starts. Press Later to hide the pop-up for that version until the next release. You can also open Download & Updates and press Check for updates, then Download & install update at any time. Updates never overwrite data/, .env, runtime, MODUS.exe or start scripts. The Download & Updates link also shows an Update label when a newer release is on GitHub.',
      },
      {
        title: 'Publish updates on GitHub (publisher)',
        body: 'Push the change to main. The included GitHub Actions workflow (.github/workflows/release.yml) runs on every push: it typechecks, builds the app, builds MODUS-Setup.exe, the ZIP, the Linux package and latest.json, and publishes them in the GitHub Release for the version in package.json (marked latest). No extra secret is needed; it uses the built-in GITHUB_TOKEN with contents write. Installed copies read the GitHub latest.json feed, show the pop-up and install the new version automatically. Bump the version in package.json and src/lib/changelog.ts for each update; pushing without a version bump rebuilds the same release files but does not update installed apps. Hosting, a domain and code signing are not included. The workflow runs on GitHub after the push; it was not run from this computer.',
      },
    ],
  },
  {
    id: 'quick-start',
    title: 'Quick start: install and run MODUS',
    category: 'Get started',
    summary: 'What you need, how to start the app on this computer, where each studio lives and how background tabs keep running.',
    readMinutes: 4,
    steps: [
      {
        title: 'Check the requirements',
        body: 'MODUS runs on Bun 1.1 or newer, FFmpeg with FFprobe, and a modern browser (Chrome, Edge or Firefox). Node.js is not needed. Optional extras unlock more engines: ComfyUI for diffusion images, an OpenAI-compatible local LLM server, a Whisper-compatible server for transcription, and Blender for path detection. Nothing is required beyond Bun and FFmpeg for the built-in studios.',
        tip: 'If FFmpeg is not on your PATH, set FFMPEG_PATH in your .env file (copy .env.example) or in Settings → General.',
      },
      {
        title: 'Install and start in development mode',
        body: 'Open a terminal in the MODUS project folder and run the install, then the dev script. The dev script starts two processes: the MODUS API server on http://127.0.0.1:8787 and the Vite front end on http://127.0.0.1:5173. The front end forwards /api requests to port 8787.',
        code: ['bun install', 'bun run dev'],
      },
      {
        title: 'Open the app',
        body: 'Open the production website at http://modus-studio.localhost:8787 (http://127.0.0.1:8787 also works, and http://127.0.0.1:5173 while developing). Browsers resolve the *.localhost name to this computer without a hosts file entry. MODUS runs as a local studio with no sign-in and no account screen: it opens straight to the Dashboard and loads the demo workspace on a new data folder.',
        tip: 'Keep the MODUS server running while you work. To start it again, run bun run start in the project folder.',
      },
      {
        title: 'Run the production build instead (optional)',
        body: 'For a single address, build the front end and start the server. The server then serves both the API and the built app on http://modus-studio.localhost:8787 (or http://127.0.0.1:8787). Use this mode when you want one port, or when you put MODUS behind a local reverse proxy.',
        code: ['bun run build', 'bun run start'],
      },
      {
        title: 'Take the tour',
        body: 'The Dashboard shows storage, projects, active jobs and shortcuts. Creative Core turns a written request into a production plan you can run with one click. Projects and the Asset Library keep all files, versions and links between studios. Studios live under Create and Produce in the top command deck. Render Center lists every queued and finished job. Social Publisher prepares posts, platform exports and direct uploads. Settings handles engines, credentials, backups and studio preferences.',
      },
      {
        title: 'Work across tabs without losing work',
        body: 'Use the top command deck to move between studios. Open a section (Workspace, Create, Produce, Automate or Studio) to see its tools in a panel. Every studio you open stays alive in the background: its selected file, analysis run, uploads, export progress, frame layout, playback and scroll position keep going when you open another tab. A small red dot marks tabs that are open in the background. Audio or video that is playing keeps playing when you switch tabs, so pause it or lower the volume before you leave. A link with new options (for example a project or asset link) opens a fresh view for that item; a full page reload starts with only the page you open.',
        tip: 'You can start a long analysis or export, switch to another studio to keep working, and come back later to see the result. Background tabs still show their toasts when a job finishes.',
      },
      {
        title: 'Create your first project',
        body: 'Open Creative Core, write a request such as “Create a cinematic wasteland music video” and attach any reference files. Read the plan, then press Run plan now. MODUS creates a private project, generates base art with the local engine and opens the right studio. You can also create an empty project in Projects, or pick any studio and upload media directly.',
      },
      {
        title: 'Connect optional engines only when you need them',
        body: 'Open Settings → General for studio preferences, and Settings → Connectors for ComfyUI, local LLM, Whisper and Blender. Press Test connections to see live status. The built-in tools work without any of these endpoints. MODUS never uploads assets silently: a file leaves this computer only when you choose a remote endpoint or publish to a platform you connected.',
      },
      {
        title: 'Protect your work',
        body: 'All data lives in the data folder inside the project: modus.db (SQLite database), uploads, thumbs, outputs, temp files and backups. Use Settings → Backups & recovery to make a workspace backup before big changes. To reset to an empty studio, stop the server, delete the data folder and start again; this cannot be undone without a backup.',
      },
    ],
    related: ['ai-models-setup', 'team-backups-security', 'troubleshooting'],
  },

  // ------------------------------------------------------------------ VIDEO & AI EDITING
  {
    id: 'auto-clipper',
    title: 'Auto Clipper: find and export highlight clips from long footage',
    category: 'Video & AI editing',
    summary: 'How MODUS finds highlights with local signals, optional Whisper speech analysis, optional LLM transcript/vision scoring and imported chat logs; score 15 factors, search your library in plain words, learn from feedback and export captioned clips.',
    readMinutes: 8,
    steps: [
      {
        title: 'Choose the source video',
        body: 'Open Auto Clipper and press Choose video. Pick any video asset from the library or upload a recording (MP4, WebM, MOV or MKV). Long recordings of many hours work: the header shows a Long recording badge for videos of 25 minutes or more. Clips belong to the active project.',
      },
      {
        title: 'Understand how moments are scored and ranked',
        body: 'MODUS combines several real evidence sources: FFmpeg loudness, silence/speech activity, scene cuts and reaction peaks; an optional Whisper transcript for quotes, word timings, spoken keywords and LLM transcript-window selection; an optional local vision model that labels events, reactions, humor and a likely game from 3 frames per candidate; imported chat logs for spikes, repeated terms and viewer evidence; and game profile keyword rules. Candidates found by several systems at the same moment merge into one clip. Each clip gets 15 factor scores (entertainment, surprise, emotional intensity, skill, rarity, humor, audience reaction, audio, visual, story, context, replay, standalone quality, hook and payoff), a classification, reasons, evidence and post suggestions. Scores use only real evidence: a zero means no evidence for that factor, not proof. Chat spikes never prove a clip is good. Vision and LLM labels are guesses; always review them.',
      },
      {
        title: 'Set the scan options',
        body: 'Pick a Content model (Universal, Gaming, Funny, Podcasts, Reactions, Interviews, Tutorials, Commentary, Storytelling, Livestreams or Music) to weight the 15 factors, and a Game / recognition profile for event rules, margins and default length. Built-in game profiles include Universal, FPS, Battle Royale, MOBA, Horror, Racing, Sports, RPG/Boss, Sandbox, Party, Platformer, Fighting, Survival and Strategy; custom profiles are managed in the Setup tab. Choose a target clip count (1–20), a target-length preset (15, 30, 60, 90 or 180 seconds) or custom min/max sliders (up to 300 s). Speech analysis uses Whisper when configured; LLM transcript scan needs Whisper plus a local LLM; Vision labels frames through the local LLM. Open the advanced controls to set lead-in/tail margins, exclude categories or time ranges, and load or paste a chat log with a start offset. Without Whisper or LLM the scan uses signals, chat and rules only, and the ENGINE note plus warnings say what was skipped.',
      },
      {
        title: 'Analyze footage',
        body: 'Press Analyze footage. A live timer shows elapsed seconds; multi-hour recordings run in sampled passes and can take a minute or more, so keep the tab open. When finished, MODUS replaces the auto-generated pending candidates for this video and project with ranked moments (manual markers stay), shows detected speech, silence, scene cuts and peak energy, and draws the activity strip across the timeline. The same run scans the video for stream elements (HUD bars, health bars, chat columns, webcam or VTuber boxes and other fixed panels) and lists them under Stream elements in the Frame sections panel. The ENGINE note states what ran: signal analysis, vision pass or layout scan.',
        tip: 'If no strong moment is found, try another profile, a higher clip count, or a lower minimum length. Quiet or visually flat gameplay scores low on this detector.',
      },
      {
        title: 'Review candidates',
        body: 'Candidate cards appear under Pending, Approved, Rejected and All tabs, ranked with a #1, #2 … badge and score on each card and in the score row; rank 1 has the highest highlight score. Press Preview on a card to watch the range in the player; playback stops at the clip end. Edit the title, start and end times, then press Save to store the change. Approve or Reject moves a candidate; Delete removes it from the list. Vision tags such as kill, death, objective, streamer laugh or streamer shout are model guesses; change the title if they are wrong.',
      },
      {
        title: 'Make a manual cut from the playhead',
        body: 'Scrub the preview to the exact moment. In Manual cut from playhead choose LENGTH (1–600 seconds), ASPECT (9:16 vertical 1080×1920, 4:5 portrait 1080×1350, 1:1 square 1080×1080 or 16:9 wide 1920×1080) and an optional TITLE. Press Export cut. The end is clamped to the real video length, so you cannot export past the file.',
      },
      {
        title: 'Auto-crop stream elements and arrange frame sections',
        body: 'Use Stream elements (auto crop) at the top of the Frame sections panel. Each detected panel has a check box: tick it to add that crop to the output, untick it to remove it. Detected boxes show as dashed outlines on the preview until you tick them, so you can check where they sit first. With a vision model, labels come from the model (for example Webcam, Chat or HUD / health bar). Without one, the layout scan finds fixed edge panels and names them by shape and position (Corner panel, Chat / side, HUD / bar, HUD panel), so treat those names as guesses. Press Scan video or Rescan video to run the element scan again. You can also start from a layout preset: Full frame, Webcam corner, Webcam top, Webcam bottom or Webcam + chat. Each section crops an area from the source video and puts it in its own box in the output. Tick or untick the box at the start of any section to add or remove it from the export (at least one section must stay ticked). Drag a coloured box label on the video preview to move that source area; drag the corner dot to resize it. Use the X/Y/W/H boxes for exact percentages. In the Output frame map, drag boxes to place them in the final clip and resize them there. Press Add section to add another area (up to 6 including auto crops). Fit keeps the whole area visible inside its box; Fill crops it to fill the box. Turn on borders to draw thin lines between sections. Layouts and element candidates are saved in this browser for each video.',
        tip: 'The default webcam and chat boxes are only starting positions. Always drag them to match your recording before you export. Unchecked sections stay in the list but are left out of the export.',
      },
      {
        title: 'Add manual markers and exclusions',
        body: 'Use Mark moment under the preview to add the playhead as a clip candidate (score 85, Manual marker) with your lead-in and tail (default 4 s before and 8 s after). Choose a MARK AS category first. Manual markers stay in the list when you run a new analysis. Open Show context, exclusions, chat log & timing to set lead-in/tail, exclude categories or time ranges (m:ss-m:ss, separated by commas) and import a chat log (JSON, JSONL, CSV or timed text; lines without timestamps are ignored). Excluded or overlapping candidates are skipped and the pipeline count reports how many.',
      },
      {
        title: 'Export with captions, audio leveling and custom sizes',
        body: 'In EXPORT ENHANCEMENTS choose Burn captions (needs a Whisper endpoint in Settings → Connectors), a style (Clean, Bold, Karaoke word highlight, Gaming pop or Boxed) and profanity handling (keep, mask or remove). Captions use Whisper word timings with segment timing as fallback. Level audio applies loudness normalization; Denoise applies light FFmpeg noise reduction. Custom W × H overrides the aspect size (even numbers, 240–3840). These settings apply to single clip exports, the batch queue and manual cuts. Top candidates can also export as 4:5 portrait (1080 × 1350). Clip rows show an exported badge and a Download export link after a successful render.',
      },
      {
        title: 'Find clips with plain words (Find tab)',
        body: 'Open the Find tab and ask for what you want, for example “Find the five funniest moments” or “Find moments where chat exploded”. MODUS searches the titles, categories, 15-factor scores, reasons, evidence, transcript quotes and chat events saved with your clips. If a local LLM is configured it only parses your request into filters; matching still runs on real saved clips and every result explains why it matched. It never creates clips that are not in your library. Searches for speech or game events need Whisper transcripts, vision labels, rule matches or chat data from analysis first.',
      },
      {
        title: 'Review, learn and publish (Library tab)',
        body: 'The Library tab lists saved clips with search, review-status, category and favorite filters. Open Why this clip to see the summary, quote, reasons, evidence and all 15 factor bars, or apply the suggested title and format. Star favorites, download the exported video, or open a clip back in Studio. Enter real platform numbers (views, likes, comments, shares, average watch %, followers gained) in Performance stats; MODUS stores them for learning and never fetches platform analytics. Create post prepares a draft or schedules a post from an exported clip for the supported Social Publisher platforms (YouTube, TikTok, Instagram, Facebook, Twitch); publishing needs connected accounts and approval there. X/Twitter is not supported.',
      },
      {
        title: 'Tune profiles, thresholds and learning (Setup tab)',
        body: 'Setup lists built-in and custom game profiles with their event rules. Copy a built-in profile or create your own with labels, keywords, categories, weights, margins, lengths and a suggested format; rules trigger only from transcript, chat or vision evidence. Export custom profiles or a starter pack with all profiles as JSON and import packs from others; duplicate names are skipped. Set classification thresholds (Legendary, Exceptional, High-value, Interesting; lower scores are Low priority) and turn preference learning on or off. The preference profile shows Good/Bad ratings by category, entered performance rows and active adjustments; adjustments need at least 2 ratings or 2 stat rows in a category and are capped at ±6 points. Reset profile deletes all learning data. Optional AI Engines shows whether Whisper and the local LLM are configured and reachable.',
      },
      {
        title: 'Choose an edit template',
        body: 'Each candidate and the manual cut has an edit template list. Clean cut applies no effects. Hype zoom adds smooth zoom pulses. Flash edit adds white flashes and stronger colour. Montage punch makes hard zoom-in cuts every 1.2 seconds with a flash. Shake cam adds handheld movement. Cinematic adds a slow push-in, letterbox bars, vignette and muted colour. Templates run in FFmpeg during export; the preview player shows the source video, not the final effects.',
      },
      {
        title: 'Export approved candidates',
        body: 'For any candidate, choose the edit template and aspect, then press Export. MODUS renders the range with FFmpeg: it builds the frame from your ticked sections, applies the template and saves the result to the library. Finished clips appear in Exported clips with a preview, Download button and Library link. Export can run in the background while you review other clips.',
      },
      {
        title: 'Send clips forward',
        body: 'Open Social Publisher to attach a title, description, hashtags and a connected platform to an exported clip. Open Video Studio Pro to combine clips, add music, overlays or titles. Keep the original recording in the library; every export is a new versioned asset.',
      },
    ],
    related: ['platforms', 'captions', 'music-video'],
  },

  // ------------------------------------------------------------------ MUSIC & AUDIO
  {
    id: 'audio-editor',
    title: 'Audio Editor: cleanup, single effects, FX Rack chains, SFX and recording',
    category: 'Music & audio',
    summary: 'Edit audio with real FFmpeg filters: waveform tools, an ordered multi-effect rack, synthesized sound effects and microphone recording.',
    readMinutes: 7,
    steps: [
      {
        title: 'Load a source',
        body: 'Open Audio Editor. Pick an audio asset from the left library list, choose one from your library or press Upload audio. You can also record from the microphone in the Record tab or generate a sound effect. The waveform appears in the preview with the source length and format. Results never overwrite the source; each effect creates a new asset.',
      },
      {
        title: 'Use the quick effect tabs',
        body: 'Edit: Trim (set start and end, or use the buttons to set start or end to the playhead), Fade (in and out), Speed (0.5× to 2×), Reverse and Stereo widen. Clean: Normalize (−16 LUFS), Denoise (FFT noise reduction for steady hiss) and Voice focus (filter, denoise, compression and loudness for speech). Shape: Tone / EQ (bass and treble), Compressor, Pitch shift (±12 semitones) and Reverb. Choose Output format (WAV, MP3, FLAC or OGG) and press the Run button (for example Run Trim) to render the tool.',
        tip: 'Set start to playhead and Set end to playhead make sample-accurate trims easy. Full length resets the range.',
      },
      {
        title: 'Listen to a region on loop',
        body: 'Press Loop region to repeat the trim range (or the area around the playhead) while you listen. Press Loop on to switch it off. This is a listening tool only; it does not change the source.',
      },
      {
        title: 'Build a chain in FX Rack',
        body: 'Open the FX Rack tab. Add effects from the palette in the order you want them applied: 3-band EQ (low 110 Hz, mid 1 kHz, high 3.5 kHz), Low/high-pass filter (20–16000 Hz), Compressor, Limiter, Gain, Delay/echo, Chorus, Flanger, Phaser, Reverb, Vocal remove (karaoke), Mono, Insert silence (start or end), Master loudness, Voice focus, Denoise and Normalize. Edit each effect’s parameters, reorder with the arrow controls and remove what you do not need.',
        tip: 'Order matters. A typical master chain is EQ → compressor → limiter → master loudness. For voice, try the Voice polish preset first.',
      },
      {
        title: 'Apply a preset chain or your own',
        body: 'Five ready chains are available: Voice polish, Music master, Karaoke quick, Clean-up, and Space + width. Press a preset to load it into the rack, adjust as needed, then press Apply chain (the button shows how many effects will run). The whole chain runs in one FFmpeg pass on this computer and creates one new asset, so the order is preserved and the audio is encoded only once.',
      },
      {
        title: 'Generate sound effects',
        body: 'Open SFX generator and choose a preset: Whoosh, Riser, Impact, Drone, Glitch or Sparkle. Set the duration and generate. MODUS synthesizes the sound with FFmpeg, saves an MP3 to the library and adds it to the editor list for further shaping.',
      },
      {
        title: 'Record with your microphone',
        body: 'Open Record. The browser asks for microphone permission the first time. Press Start recording, speak or perform, then press Stop recording. MODUS saves the take to the library and adds it to the editor list. Select it to trim, denoise or master it. Microphone access needs a secure context (http://127.0.0.1 and http://modus-studio.localhost count as secure in modern browsers).',
      },
      {
        title: 'Export and understand the limits',
        body: 'Every result appears in the result card with a preview, download link and details, and joins the library list. WAV, MP3, FLAC and OGG are supported at 44.1 kHz. Vocal remove (karaoke) cancels center-panned vocals with a channel trick; it is not stem separation and works best on stereo studio mixes. Demucs and other separation models are not bundled. Long files take longer to process; watch the job progress.',
      },
    ],
    related: ['captions', 'music-video', 'troubleshooting'],
  },
  {
    id: 'captions',
    title: 'Caption Studio: edit, style, transcribe, translate and burn captions',
    category: 'Music & audio',
    summary: 'Create SRT/VTT subtitles, style and preview them, use an optional Whisper server and burn captions into MP4.',
    readMinutes: 6,
    steps: [
      {
        title: 'Choose media',
        body: 'Open Caption Studio and press Choose media to pick a video or audio asset. Captions can also be written without media and exported as files. Media is used for the live preview, transcription and burn-in. You can replace or close the media at any time.',
      },
      {
        title: 'Add, import and edit cues',
        body: 'Use Add cue at playhead to create a cue at the preview time, or Import to load an .srt or .vtt file from this computer. Saved subtitle assets in your library can be loaded with Load. In the Cue editor change start, end, text and speaker for each cue, delete cues, and press Sort by start to fix order. Bad timings are flagged so you can fix them before export.',
        tip: 'Loading a subtitle asset replaces the current cue list. Save or export first if you want to keep the old cues.',
      },
      {
        title: 'Style the captions',
        body: 'In Caption style choose the font, text color, highlight color (karaoke and speaker), font size (24–110 px), outline, shadow and position (top, center, bottom). Toggle Bold, UPPERCASE, Background box and Karaoke highlight (words fill with the highlight color as the cue plays). The live preview matches the burn-in layout; burn-in scales the font relative to the real video height.',
        tip: 'Burn-in uses the font installed on this computer. If the chosen font is missing, FFmpeg substitutes a default. Reset restores the default style.',
      },
      {
        title: 'Auto transcribe with Whisper (optional)',
        body: 'Press Auto transcribe (Whisper) in Caption tools. MODUS sends the audio only to the Whisper-compatible endpoint you set in Settings → Connectors (for example faster-whisper-server, whisper.cpp server or Speaches) and fills the cue list with timed text. Without a configured server you get a clear error with a link to Settings; no endpoint is called until you press the button.',
      },
      {
        title: 'Translate with a local LLM (optional)',
        body: 'Enter a target language such as Spanish or Japanese and press Translate. The local OpenAI-compatible LLM from Settings rewrites each cue text and keeps the timing. Without an LLM the button reports that translation needs one. Review translated lines for length before burning them in.',
      },
      {
        title: 'Export subtitle files',
        body: 'Export SRT and Export VTT download subtitle files to your computer. Save SRT and Save VTT store them as subtitle assets in the library. You can reopen saved files in Caption Studio, hand them to a platform, or use them later with the same video.',
      },
      {
        title: 'Burn captions into a video',
        body: 'Select a video asset, choose your style and press Burn captions into MP4. MODUS renders a new MP4 (H.264 + AAC) with FFmpeg libass, shows cue count and output size, and saves the captioned video to the library with a Download button, an Open Video Studio Pro shortcut and a Render Center link. Audio assets cannot show burned-in text; export SRT/VTT for those instead.',
      },
    ],
    related: ['music-video', 'audio-editor', 'ai-models-setup'],
  },
  {
    id: 'music-video',
    title: 'Music Video Studio: beat analysis, storyboard, AMV/GMV clip edits and full render',
    category: 'Music & audio',
    summary: 'Analyze a song, build a beat-synced storyboard for cinematic, AMV, GMV, horror, lyric or visualizer videos, auto edit uploaded AMV/GMV clips to fit the song, then render the assembled cut up to 6 minutes or the full song length.',
    readMinutes: 7,
    steps: [
      {
        title: 'Link or create a project',
        body: 'Open Music Video Studio from the navigation, or open a project with a music video type and press its studio link. When a project is linked, MODUS autosaves the storyboard, beat grid and setup into that project. Without a project, a new one is created on the first storyboard or render action.',
      },
      {
        title: 'Pick the song and analyze it',
        body: 'In the Song + beat analysis panel press Choose or upload song (or Change song) and pick an audio asset. Use Analyze again to refresh the scan: MODUS reads the file locally, detects BPM (between 40 and 220), beat markers and energy sections, and saves them with the project. If the detection misses an unusual rhythm, type the correct BPM under BPM (AUTO / MANUAL) and press Apply BPM to rebuild the beat grid and re-sync scenes.',
        tip: 'The analysis works on MP3, WAV, M4A and similar formats. Unsupported codecs return a clear error.',
      },
      {
        title: 'Set up the production',
        body: 'Enter the video title, choose a music video format (Cinematic, AMV, GMV, Horror, Lyric Video or Visualizer), an art style, aspect ratio (16:9, 9:16 or 1:1), the number of scenes and optional creative direction. Choose VIDEO LENGTH: Full song uses the whole track, even above 6 minutes; Up to 6 min shows a TARGET LENGTH slider (15–360 seconds) and the edit stops there while the song fades out. Beat sync is on by default so cuts land on the song beats; turn it off for even cut lengths. Add optional reference images or an avatar to guide the look. Reference files seed the style and characters; nothing is copied from unlicensed footage.',
      },
      {
        title: 'Generate the storyboard',
        body: 'Press Generate storyboard. MODUS builds scene cards fitted to the video length and beat grid (or spread evenly when beat sync is off): each has a title, description, image prompt, style, seed, motion and duration, plus mood and reference image where relevant. Regenerate storyboard rebuilds it, and Add scene lets you add your own scene (up to 14). Edit any scene’s text, prompt, duration or motion before rendering.',
      },
      {
        title: 'Auto edit AMV or GMV video clips (optional)',
        body: 'Switch the format to AMV or GMV. In the left panel under AMV VIDEO CLIPS or GMV VIDEO CLIPS, press Add video clips to pick clips from the library or upload several files at once (up to 24 clips). Video clips are optional: skip this step for still-based videos. Press Auto edit from clips. MODUS scans each clip locally with FFmpeg signals (loudness, loudness jumps, speech activity and scene cuts), picks the strongest moments, rearranges them to match the song energy sections, cuts them on the beat grid (or evenly when beat sync is off) and never uses the same source range twice. Every cut appears as a scene card with its source clip, in and out time and best-moment score. Reorder cuts with the arrows, delete weak ones or change DUR, then render. If the clips hold less distinct footage than the target length, the edit covers the footage that exists and the note says so. The clip scan uses signals, not AI vision, so check the cuts by ear and eye.',
        tip: 'Each source segment is used once. When a clip is already used, the planner first picks unused moments from other clips before it returns to that clip at a different time range.',
      },
      {
        title: 'Render scene stills or supply your own',
        body: 'Each scene can use an image asset from your project or library, or MODUS can render an original still with the local procedural art engine. Press the scene’s generate control to render a still and attach it. For a fully custom look, assign your own images to scenes. The procedural engine creates original graphic art, not diffusion frames; connect ComfyUI in Image Studio when you want diffusion images.',
      },
      {
        title: 'Render the music video',
        body: 'Set CROSSFADE LENGTH (0.2–0.8 seconds, used for still scenes) and press Assemble music video (it becomes Render again after a render). For still scenes MODUS renders any missing images, applies camera motion, adds transitions and grades the picture. For clip scenes it trims each source range, scales and crops it to the output frame, hard-cuts on the beat slots and joins all cuts in order. It overlays the title and optional lyrics and muxes your song with FFmpeg, trimmed and faded at the target time when VIDEO LENGTH is Up to 6 min. Progress is visible in the panel and in Render Center; the finished MP4 is saved to the library.',
        tip: 'Full-song edits of 3–6+ minutes with many clip cuts take longer to render. Keep the tab open, or watch the job in Render Center.',
      },
      {
        title: 'Finish and publish',
        body: 'Open the finished file from the result card or library, or send it onward: open Social Publisher to prepare a post for connected platforms, use Caption Studio to add subtitles, or put the video on the Video Studio Pro timeline for extra overlays, titles and trims.',
      },
    ],
    related: ['captions', 'platforms', 'audio-editor'],
  },

  // ------------------------------------------------------------------ IMAGES & DESIGN
  {
    id: 'image-design-photo',
    title: 'Image Studio, Design Studio and Photo Studio',
    category: 'Images & design',
    summary: 'Generate original images locally or with ComfyUI, develop photos in a Lightroom-style workspace, edit images with real tools, and build layered graphics and photo edits in Photoshop-style editors.',
    readMinutes: 7,
    steps: [
      {
        title: 'Choose the right engine',
        body: 'Image Studio offers two engines. The Local Procedural Engine works offline with no downloads and renders original graphic art from your prompt, style, seed and format; results are labeled as procedural, not diffusion. ComfyUI is optional: when a ComfyUI server is reachable and a checkpoint is chosen in Settings, you can pick ComfyUI for diffusion models such as SDXL or FLUX that you installed yourself.',
        tip: 'With ComfyUI selected, prompts and any reference image go to the server URL you configured. Nothing leaves this computer unless that URL is remote.',
      },
      {
        title: 'Generate in Image Studio',
        body: 'Write a prompt and optional negative prompt, choose a style, size, format (PNG, JPEG or WebP), batch count and seed. Press Generate. For image-to-image, attach a reference asset and set the strength (how far the result may move from the reference). Results are saved to the library and can be attached to the active project.',
      },
      {
        title: 'Use the image tools',
        body: 'Open the image tools in Image Studio to run real operations on an image: Upscale (Lanczos with detail sharpening, up to 4×), Restore detail, Grade (brightness, saturation and contrast), Crop, Remove background (color key), Fit/resize and Convert. Each tool saves its output as a new library asset and leaves the original untouched. For photo editing, switch to the Develop workspace: pick or upload an image and adjust Light (Exposure, Contrast, Highlights, Shadows, Whites, Blacks), Color (Temperature, Tint, Vibrance, Saturation), Effects (Clarity, Sharpen, Vignette, Grain, Fade), the 8-band Color Mix (Hue, Saturation, Luminance) and the editable Tone Curve. Apply one of 12 live presets, check the RGB histogram, compare After/Before with the toggle or Hold to compare, crop to 1:1, 4:5, 3:2 or 16:9, rotate or flip, then press Save to library (PNG, JPEG or WebP) or export several ticked filmstrip images in a batch. Develop edits are non-destructive: the original stays intact and your settings for each image are kept in this browser.',
      },
      {
        title: 'Find your way around Design Studio and Photo Studio',
        body: 'Both studios use a layered canvas. Design Studio starts from templates for YouTube thumbnails, Twitch panels, album covers, posters, banners and social graphics. Photo Studio is a Photoshop-style layered photo editor: image layers get pro adjustments (Exposure, Contrast, Highlights, Shadows, Levels with black point, white point and gamma, Temperature, Tint, Vibrance, Saturation, Sharpen, Vignette, Grain), 10 preset looks, an editable Tone Curve with Linear, S-Curve, Lift blacks and Punch presets, and Color Lookup from Photoshop-format 3D .cube LUT files with adjustable strength. Layers can be text, shapes, images, Paint layers and masks; you can reorder, hide, lock, duplicate or delete them and use blend modes.',
      },
      {
        title: 'Build your graphic layer by layer',
        body: 'Add text layers with font, size, color, outline and shadow controls. Add shapes (rectangles, ellipses, lines) with fills and radius. Add image layers from the library or upload a logo; transparent PNGs stay transparent on their own layers. In Photo Studio, select a text or shape layer and open Layer Styles to add a stroke outline, drop shadow, outer glow, gradient fill/overlay or a background bar. The Transform section flips H/V, rotates 90°, resets, centers or fits the selected layer. In Photo Studio, the Brush tool paints with a chosen color, size, opacity and hardness on the selected image or Paint layer; if the selected layer cannot hold paint, the first stroke starts a new transparent Paint layer. Use the Eyedropper to pick a color from the canvas, the Crop tool to drag a rectangle and press Apply crop, and the Mask brush for erasing. Open Plugins (bottom of the Inspector) to install a MODUS .json plugin pack of adjustment presets or download an example file. The canvas updates live as you work.',
      },
      {
        title: 'Save, version and export',
        body: 'Edits autosave to the project document. Save a version snapshot when you reach a milestone, and restore earlier versions from the project if needed. Export as PNG, JPEG or WebP; exports are added to the library and can be attached to projects. Keep editable projects in Projects for later changes.',
        tip: 'PNG preserves transparency for logos and overlays. Use WebP or JPEG for smaller finished images.',
      },
      {
        title: 'Limits to know',
        body: 'Remove background uses color keying, not an ML segmentation model. The procedural engine does not create photorealistic diffusion images. Design and Photo Studio are pointer-driven browser editors: use a mouse or trackpad. Fonts come from your operating system. Develop and Photo Studio export runs in the browser, so very large images can pause the tab for a few seconds; cropping in Develop uses centered aspect ratios (no free-drag crop box), while Photo Studio has a free-drag Crop tool. Photo Studio is not a full Photoshop replacement: native Adobe .8bf / .8bi plug-ins, UXP extensions, Photoshop actions and brushes, PSD files, clone stamp, healing, lasso selection and adjustment layers are not included. Plugin support is limited to Photoshop-format 3D .cube LUTs and MODUS JSON preset packs saved in this browser. For 3D logos or animations, use 3D & Animation.',
      },
    ],
    related: ['ai-models-setup', 'workflows-renders-3d', 'quick-start'],
  },

  // ------------------------------------------------------------------ AUTOMATION & AI
  {
    id: 'workflows-renders-3d',
    title: 'Workflow Builder, Render Center, 3D & Animation, GIF and Converter',
    category: 'Automation & AI',
    summary: 'Automate steps with node workflows, monitor jobs, build simple 3D scenes, make GIFs and convert media between formats.',
    readMinutes: 7,
    steps: [
      {
        title: 'Start a workflow from a template',
        body: 'Open Workflow Builder. The left list shows studio templates and your private workflows. Select a template and press the copy action to save a private copy you can edit, or press New workflow for a blank canvas. Templates cover common chains such as prompt to motion scene to GIF.',
      },
      {
        title: 'Build the chain',
        body: 'Add nodes from the add menu. Real node types include asset input, generate image, motion scene, upscale, convert, GIF, audio effect, generate SFX, condition and export. Drag nodes on the canvas, configure each node in the properties panel, then connect outputs to inputs. Incompatible connections are rejected, so a still image cannot become a video without the Motion scene node.',
      },
      {
        title: 'Run and inspect a workflow',
        body: 'Press Save, then Run workflow. MODUS executes nodes in order on the local job queue and records a log entry for each step with status, message and output asset. If a node fails, the run stops and shows the error and the failing node. Outputs are saved to the library. Use Render Center for the queue view.',
      },
      {
        title: 'Watch jobs in Render Center',
        body: 'Render Center lists every job with status (queued, running, done, failed, cancelled), progress, elapsed time and error text. You can cancel queued jobs, delete finished records and retry failed jobs, and open the output asset. Jobs are stored in the database. If the server restarts, jobs that were running are re-queued on the next start.',
        tip: 'One worker runs jobs in order. A long export delays the next job, so check the queue before starting a big batch.',
      },
      {
        title: 'Build a scene in 3D & Animation',
        body: 'Open 3D & Animation. A preset such as Blockout Studio, Box-Bot walk or Neon Turntable gets you started. Add objects from primitives, set materials, lights, camera, background, fog and grid in the panels, then use the keyframe timeline to set position, rotation and scale keys at chosen times. Press play to preview the motion.',
      },
      {
        title: 'Export 3D work',
        body: 'The PNG render button saves a still of the current view to the library. The GLB model button saves the meshes, materials and base transforms as a GLB model in the library. Lights and keyframed motion stay in the browser scene and are not baked into the GLB. Export JSON saves the full editable scene as an asset. The scene autosaves in this browser.',
        tip: 'Blender is detected when BLENDER_PATH is set, but MODUS is not a Blender replacement: it offers no rigging, physics, motion capture or external 3D conversion.',
      },
      {
        title: 'Make GIFs and convert media',
        body: 'GIF Studio turns a video range into a palette-optimized GIF with controls for fps, width, start, duration, speed, loop count, reverse and boomerang. Converter handles batch conversion between video (MP4, WebM, MOV, GIF), audio (MP3, WAV, FLAC, OGG, M4A, AAC, OPUS), image (PNG, JPG, WebP, AVIF), subtitles (SRT, VTT) and video-to-audio extraction, with compression settings and presets. Both save results to the library.',
      },
    ],
    related: ['ai-models-setup', 'image-design-photo', 'quick-start'],
  },
  {
    id: 'streaming-studio',
    title: 'MODUS Broadcast Studio: OBS Studio Mode, Streamlabs Mode, scenes, filters, widgets, multistream and recording',
    category: 'Video & AI editing',
    summary: 'Switch between two full-window interface modes: OBS Studio Mode (menu bar, preview, left/right side docks and a bottom toolbar dock, status bar) and Streamlabs Mode (icon sidebar, top toolbar, mini feed, creator sidebar and the same dock system). Both modes run as a fixed application frame with no page scroll, let you pick and rearrange panels in the Panel Layout editor, and go full screen with the browser full-screen API. Both modes use the same scenes, sources, mixer, destinations and stream keys. Build scenes from templates, import OBS scene collections, add real video and audio filters, use Studio Mode and Multiview, trigger local Alert, Goal, Countdown and Chat Box widgets, and go live to up to six RTMP targets or record to the Asset Library.',
    readMinutes: 12,
    steps: [
      {
        title: 'Open MODUS Broadcast Studio',
        body: 'Open the top command deck, choose Produce and then MODUS Broadcast Studio (or go to /broadcast; /streaming opens the same studio). The studio opens in your last interface mode. OBS Studio Mode has a top menu bar (File, Edit, View, Docks, Profile, Scene Collection, Tools, Help), the preview in the center, a Left side dock (Scenes, Sources, Filters by default), a Right side dock (Controls, Source Properties, Output Settings, Recent sessions by default), an always-visible Bottom toolbar dock with tabs (Audio Mixer, Widgets & Alerts, Stats, Multistream by default) and a status bar with CPU load, FPS, dropped frames, bitrate, duration and connection. Streamlabs Mode has a left icon rail, a top toolbar with account, notifications, mode selector and stream controls, a central preview, a Mini Feed, compact Scenes / Sources / Mixer docks, a Source Properties side dock and a Creator Dashboard sidebar with Dashboard, Activity, Alerts, Chat and Health tabs. In both modes the studio fills the window, the page does not scroll, and each panel scrolls inside its own frame. Only one stream or recording runs at a time. The studio stays alive when you switch to another MODUS tab, so a live stream or recording keeps going until you press End stream / Stop, but closing or reloading the browser tab ends the session.',
        tip: 'This is an original MODUS studio with OBS- and Streamlabs-style layouts, not a copy of their code, logos or binary plugins. Stream keys stay in this browser. Platform accounts, platform chat and real platform alert webhooks are not connected.',
      },
      {
        title: 'Switch interface modes and arrange the workspace',
        body: 'Use the OBS Studio Mode / Streamlabs Mode selector in the studio toolbar (View menu in OBS mode, top toolbar and icon rail in Streamlabs mode), or open Settings → Interface. The default shortcut is Shift + I; change it in Settings by pressing Ctrl, Alt, Shift or Meta with a key, or a function key F1–F12. Switching saves the current workspace layout, loads the other mode layout, keeps the same scenes, sources, filters, mixer channels, transitions, destinations, recording settings, profiles and hotkeys, and does not stop a live or recording session. Studio Mode (Preview / Program side by side in OBS Studio Mode) turns off in Streamlabs Mode and comes back when you return to OBS Studio Mode in the same session. Open the Panel Layout editor with the Layout button in the OBS toolbar or Streamlabs toolbar, the Layout button at the bottom dock, the icon-rail Layout button, hotkey L, View → Panel layout editor in OBS, or Settings → Workspace & docks → Open Panel Layout. The editor shows three drop zones: Left side, Right side and Bottom toolbar. Pick panels, drag a panel between zones or onto another panel to reorder it, use the Left / Right / Bottom selector, use the up and down arrows to change order, the eye button to show or hide a panel, and the box button to float it as a movable window or dock it back. Show all restores hidden panels; Reset layout restores the defaults for the current mode. The bottom dock shows one tabbed panel at a time; click a tab to switch and drag the splitter on its top edge to change dock height. Floating panels have a draggable title bar and a Dock button; resize them from their bottom-right corner. The Panel Layout editor also saves named layouts for the current mode, applies or deletes them, and exports or imports all layouts as a MODUS workspace JSON file. Settings → Workspace & docks keeps preview size, dock height, sidebar visibility and a per-zone summary. Workspace files never include scenes, stream keys or mixer data, and importing does not change them.',
        tip: 'Press F or use the Full screen button to request full screen for the whole studio frame (toolbars and docks stay visible). Native full screen needs browser permission and Esc exits it; if the browser blocks it, press F11 or allow full screen for the page. The fixed app frame already fills the window without page scroll. Layouts for OBS Studio Mode and Streamlabs Mode are stored separately in this browser, and saved layouts have no fixed count limit (browser local storage quota still applies). Wide Streamlabs windows show the Creator sidebar; under 1320 px wide the studio hides it automatically to keep the preview and docks usable.',
      },
      {
        title: 'Create and switch scenes',
        body: 'A new setup starts with two scenes, Main (with an Alert Box and a title) and Starting Soon. Press the + button in Scenes to create another, edit the scene name under the list, or use Duplicate and Delete. Every scene has its own sources. Normally a scene click switches the Program with the selected transition (Cut, Fade, Wipe or Slide; duration from 0.1 to 2 seconds). With Studio Mode on, a scene click loads Preview instead: edit it, check the Preview canvas, then press Transition → Program (hotkey P). Red PROGRAM and amber PREVIEW badges show the role of each scene.',
      },
      {
        title: 'Use a scene template or import OBS',
        body: 'Open File → New from template to load one of 14 ready layouts: Gaming, Just Chatting, Starting Soon, Be Right Back, Intermission, Ending, Podcast, Interviews, Tutorials, Screen Recording, Music Production, VTubing, Presentations or Custom Productions. Templates replace the current scenes and keep your destinations, mixer and output settings. Open File → Import OBS / MODUS scene collection to load an OBS Studio or Streamlabs Desktop scene collection JSON. MODUS shows a review first: scenes and sources found, imported filters, unsupported plugin sources (such as browser, NDI or network video) and setup warnings. Apply import replaces the scenes only. The original OBS or Streamlabs files are never changed. Capture slots must be started again and OBS image or video file paths must be relinked from the Asset Library.',
        tip: 'OBS scene collections and profile files are different. MODUS imports scene collections with sources, transforms, text, colors, capture slots and supported audio / chroma filters. It does not copy OBS browser sources, third-party plugin sources or Streamlabs cloud widgets.',
      },
      {
        title: 'Add sources',
        body: 'Select a scene and press Add source. Screen / window opens the browser share picker: tick Share system audio to capture desktop sound too, and use a full screen or a single window. Webcam asks for camera permission. Image picks an image or animated GIF from the Asset Library. Video file picks a library video; it loops in the scene and can send its own audio to the mixer. Text adds a styled text overlay. Color source adds a solid OBS-style color layer. Alert Box, Goal Bar, Countdown Timer and Chat Box add native broadcast widgets. Chat Box is a local chat overlay: Streamlabs Mode → Creator → Chat sends local messages, adds bot replies to !hello / !goal / !commands, deletes messages, clears the chat and blocks users locally. Screen and webcam captures need a click each session because browsers do not allow automatic capture; a screen share can be stopped from the browser share bar and started again from the source status in Source properties.',
      },
      {
        title: 'Arrange sources on the canvas',
        body: 'Click a source in the preview canvas or in the Sources list. Drag the box to move it, or drag any of the four red corner handles to resize it. In Source properties you can also type exact X, Y, W and H percentages, choose a fit mode for images and video (Contain, Cover or Stretch), set opacity and change the text. Use the eye button to hide or show a source, the lock button to protect its position, the arrows to change draw order and the trash button to delete it. Hidden sources are not drawn and their audio is not sent.',
        tip: 'Coordinates can go slightly off-canvas for slide-in effects. Values are saved in this browser automatically.',
      },
      {
        title: 'Style text overlays',
        body: 'Select a Text source to edit its text, font (Space Grotesk, Inter, Bebas Neue or JetBrains Mono), weight, font size, text color, background color and background opacity, alignment, outline and opacity. Use separate Text sources for a title, a lower third and a subtitle. The same controls work while live, so you can change a starting-soon message without stopping the stream.',
      },
      {
        title: 'Mix the audio',
        body: 'The Audio mixer shows Master output, Microphone, Desktop audio and an Audio strip for each video source, each with a real level meter. Press ENABLE on the Microphone strip to grant microphone permission for this session, then choose the input device, mute, set volume or use the headphone button to monitor it. Desktop audio comes from the Screen / window source when Share system audio is ticked. Video sources play through their own strip. Only audio from the active, visible scene goes to the stream; Master volume controls the final mix.',
        tip: 'Keep monitoring off unless you use headphones, or the microphone or desktop audio can feed back into the stream.',
      },
      {
        title: 'Add real filters in the Filters dock',
        body: 'Select a filter target in the Filters dock: any Image, Video, Webcam, Screen or Color source, or the Microphone, Desktop audio or Master output strip. Add a filter and adjust its sliders. Video filters are Chroma Key (key color, similarity, smoothness, spill reduction), Color Correction (brightness, contrast, saturation, hue), Crop / Pad, Sharpen and Scroll. Audio filters are Gain, Noise Gate, Compressor, Limiter, High-Pass and Low-Pass. Video filters render live into the program canvas; audio filters rebuild the real Web Audio chain. Media sources accept both video and audio filters. Text, Alert and Goal sources do not take filters in this build.',
        tip: 'Filters are saved with the scene. Disable a filter with its checkbox instead of deleting it when you want to compare.',
      },
      {
        title: 'Use Studio Mode and Multiview',
        body: 'Press Studio Mode in the menu bar or Controls dock (hotkey O). A Preview canvas appears above the Program canvas. Scene clicks load Preview only; drag or type values for the Preview scene and check it before it goes on air. Press Transition → Program (hotkey P) to put Preview on air with the selected transition. Press Multiview (hotkey V) to open a grid of Program, Preview and every scene: red borders mark Program, amber marks Preview. Up to 16 scenes show in the grid.',
        tip: 'Projector opens a dialog: choose Program or Preview (Studio Mode), pick a screen, then open a pop-out window in full screen or use This window · full screen. Press Esc or Exit projector to return to MODUS Broadcast Studio.',
      },
      {
        title: 'Use broadcast widgets and alerts',
        body: 'The Widgets & Alerts dock adds native Alert Box, Goal Bar and Countdown Timer sources and triggers local test alerts (Follow, Sub, Tip, Raid). A test alert draws a real animated alert for 5 seconds in the Program Alert Box; if the Program scene has no Alert Box, one is added automatically. The Alert Box is invisible when idle. Select a Goal Bar source to set its label, prefix, current value, target and accent color; it redraws live on the canvas. The Countdown Timer counts real wall-clock time: set the label, duration and accent, then use Restart, +1 minute or Stop while live. The Event log lists recent triggers in this session.',
        tip: 'Twitch, YouTube and Streamlabs webhooks are not connected. These buttons are local triggers, not live platform events.',
      },
      {
        title: 'Open MODUS Plugin Manager',
        body: 'Open Filters → Capabilities or Tools → MODUS Plugin Manager. The panel lists the native video and audio filters that run in this browser, checks FFmpeg tee support for multistreaming, and scans standard OBS Studio and Streamlabs folders read-only. Detected DLL, SO and dylib files are shown with size for information only: MODUS Broadcast Studio is a browser and Bun app, not a libobs host, so it cannot load or execute OBS binary plugins, VST3 plugins or Streamlabs plugins. Rescan folders refreshes the report without installing or running anything.',
      },
      {
        title: 'Set the output',
        body: 'In Output settings choose the resolution (1920×1080, 1280×720, 854×480 or 2560×1440), frame rate (24, 30, 48 or 60 fps), video bitrate, audio bitrate (AAC 96–320 kbps), keyframe interval and recording name. Pick the Software x264 encoder and an x264 speed preset, or NVIDIA NVENC · hardware if the badge shows NVENC ready. The badge confirms that FFmpeg with RTMP and H.264 support is available. Start near 4500 kbps for 1080p30 and 3000 kbps for 720p30, and check that your upload speed supports it.',
      },
      {
        title: 'Record to the Asset Library',
        body: 'Press Record to start a local-only recording without a live destination. The browser captures the program canvas and mixer audio as VP8/Opus WebM and sends it to the local server, which writes it to disk and remuxes it with FFmpeg when you stop. The finished file is saved as a .webm video in the Asset Library with its own metadata and shows in the result card with Open file and Download. Recordings also appear in Recent sessions while the server runs.',
        tip: 'A recording is saved even if a live destination fails after some media arrived, as long as enough video was written.',
      },
      {
        title: 'Go live to Twitch, YouTube, Facebook or a custom RTMP server',
        body: 'Press Go Live. In the Multistream dialog choose a platform preset (Twitch, YouTube, Facebook, Kick or Custom RTMP), enter the RTMP server URL and stream key, name the target and press Add target to list. Add up to six targets and tick each one you want. Press Go Live · N targets. FFmpeg encodes H.264/AAC once and fans it out with the tee muxer, so every target receives the same Program without extra encoding. Tick Record while live to save a WebM copy too. The live panel shows real encoder FPS, bitrate, speed, dropped frames, bytes sent, and a status line for every target (connecting, live or failed with a short reason).',
        tip: 'The first enabled target is primary: if it cannot connect, the session stops with an error. Later targets can fail without stopping the others. Saved targets and keys stay in this browser and are redacted from errors, status data and logs.',
      },
      {
        title: 'Stop, check results and fix problems',
        body: 'Press Stop to end the session. MODUS drains the queued media, closes all RTMP outputs and saves the recording. The result card shows whether the stream ended cleanly or with an error, plus the saved file when recording was on. If the encoder speed is below 1.0×, lower the resolution, frame rate or bitrate, or choose NVIDIA NVENC. If one target fails during a multistream, the others keep running. If the primary fails, read the error message (it names the host without the stream key), check the URL, port and key, then try again. Record-only mode works without an RTMP target. Still not included: platform account connections, Twitch / YouTube / Streamlabs platform chat, real donations and platform alert webhooks, OBS binary plugin loading, virtual camera output and stream automation rules.',
      },
    ],
    related: ['platforms', 'troubleshooting', 'quick-start'],
  },
  {
    id: 'ai-models-setup',
    title: 'Connect AI engines: ComfyUI, local LLM, Whisper, Blender and models',
    category: 'Automation & AI',
    summary: 'Set up the optional engines, understand what each unlocks, and manage model files and licenses with honest status.',
    readMinutes: 7,
    steps: [
      {
        title: 'Know the rule: nothing is installed or simulated for you',
        body: 'MODUS does not download model weights and does not pretend an engine is connected. Settings → Connectors shows live status for ComfyUI, the LLM endpoint, Whisper and Blender. Built-in tools (procedural images and motion, FFmpeg editing, DAW, Audio Editor) work without any of them. The Model Manager lists models, licenses and hardware fit for reference.',
      },
      {
        title: 'Connect ComfyUI for diffusion images',
        body: 'Install and start ComfyUI on this computer, then open Settings → Connectors. Enter the ComfyUI URL (for example http://127.0.0.1:8188). Refresh and choose the checkpoint you want from the list of checkpoints ComfyUI reports. Press Test connections. When it is reachable, Image Studio, Video Generation and Workflows enable the ComfyUI option. The connector builds a ComfyUI API workflow for text-to-image and image-to-image. It has not been tested against a live ComfyUI on a machine where ComfyUI is not installed.',
        tip: 'Only connect to a ComfyUI you trust. Prompts and references are sent to the URL you enter.',
      },
      {
        title: 'Connect a local LLM for richer planning and translation',
        body: 'Run any OpenAI-compatible chat server (Ollama, llama.cpp server, LM Studio) and load a model. In Settings → General enter the base URL (for example http://127.0.0.1:11434/v1) and the exact model tag the server expects. For remote servers that need a key, put MODUS_LLM_API_KEY in .env and restart the server. The LLM improves Creative Core wording and translates captions. If it is missing or fails, built-in rules still work.',
      },
      {
        title: 'Connect Whisper for automatic captions',
        body: 'Run a Whisper-compatible transcription server such as faster-whisper-server, whisper.cpp server or Speaches. In Settings → Connectors enter the Whisper URL and model name, then press Test connections. Caption Studio → Auto transcribe (Whisper) uses this endpoint. Without it, import SRT/VTT files or use Caption Studio by hand; no transcription is simulated.',
      },
      {
        title: 'Detect Blender',
        body: 'If Blender is installed, set its executable path in Settings → General or in BLENDER_PATH. MODUS detects it and shows the version in the Model Manager. Blender is not driven for renders from MODUS; use it for full rigging, simulation and conversion, and bring results back as assets. The built-in 3D & Animation studio handles simple scenes, keyframes, PNG, GLB and JSON exports.',
      },
      {
        title: 'Manage models, licenses and hardware fit',
        body: 'Open Model Manager. The catalog shows each model’s task, family, parameter count, size, VRAM need, license, commercial-use guidance, license link and hardware compatibility with your GPU and memory (Fits GPU, Tight fit, Offload/quantize, CPU/low-VRAM). Filters help you compare options. Music generation models and Demucs are listed with license notes but are not wired into MODUS.',
      },
      {
        title: 'Register model files you already have',
        body: 'The owner can register a model file that already exists on disk: open the model, enter the full local path and notes, and save. Registration records the file and metadata for your studio; it does not download, verify or run the model by itself. The runtime (for example ComfyUI) must support that file type. Removing a registration leaves the file on disk.',
        tip: 'Read each license before commercial use. No weights are bundled with MODUS and not every model allows every use.',
      },
      {
        title: 'Where to change credentials and URLs',
        body: 'Studio preferences (URLs, checkpoint, model tag, Blender path, defaults) are saved in Settings. Secrets and environment variables live in the .env file in the project folder; the Credentials tab shows only whether each key is present, never the value. Restart the MODUS server after editing .env so new values load.',
      },
    ],
    related: ['quick-start', 'platforms', 'captions', 'troubleshooting'],
  },

  // ------------------------------------------------------------------ PUBLISHING
  {
    id: 'platforms',
    title: 'Connect platforms and publish: YouTube, TikTok, Instagram, Facebook, Twitch',
    category: 'Publishing',
    summary: 'Set up official API connections, publish or schedule posts, import Twitch clips, and use export kits when a platform cannot post directly.',
    readMinutes: 12,
    steps: [
      {
        title: 'How publishing works in MODUS',
        body: 'Open Social Publisher. Platform cards show if each service is configured, connected and able to publish. A card turns green only when valid credentials and a stored account token exist and a real API operation succeeds; MODUS never fakes a connection or a published post. Direct publishing is available for YouTube, TikTok, Instagram Reels and Facebook Reels. Twitch is export-kit only for posting, but it can be connected to import clips. Every post also has an Export kit with title, description, hashtags, media links and a per-platform checklist.',
      },
      {
        title: 'Add credentials and register the redirect URI',
        body: 'Credentials go in the .env file in the project folder (copy .env.example), never in the browser. After you edit .env, restart the MODUS server. OAuth callback addresses follow the pattern <origin>/api/social/oauth/<platform>/callback, where <origin> is the address you open MODUS on (http://modus-studio.localhost:8787 or http://127.0.0.1:8787 for the production build, http://127.0.0.1:5173 for bun run dev; any *.localhost origin is accepted as loopback). Social Publisher shows the exact Redirect URI on each platform card: copy it into the provider developer console exactly as shown. For a non-loopback address, set MODUS_PUBLIC_URL in .env and restart. Connected account tokens are stored only in the local database; Disconnect removes them.',
        code: ['# .env example', 'YOUTUBE_CLIENT_ID="..."', 'YOUTUBE_CLIENT_SECRET="..."', 'TIKTOK_CLIENT_KEY="..."', 'TIKTOK_CLIENT_SECRET="..."', 'META_APP_ID="..."', 'META_APP_SECRET="..."', 'TWITCH_CLIENT_ID="..."', 'TWITCH_CLIENT_SECRET="..."', 'TWITCH_CHANNEL_LOGIN="yourchannel"'],
        tip: 'The browser popup or redirect ends the OAuth sign-in and returns to Social Publisher with a status message. If the provider reports redirect_uri_mismatch, the registered URL and the one shown in MODUS differ.',
      },
      {
        title: 'Connect YouTube',
        body: 'In Google Cloud Console create a project, enable YouTube Data API v3, configure the OAuth consent screen and create an OAuth client of type Web application. Add the YouTube Redirect URI shown in MODUS to Authorized redirect URIs. Put YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET in .env, restart MODUS and press Connect YouTube in Social Publisher. Approve the youtube.upload and youtube.readonly scopes. The upload scope lets MODUS publish; the readonly scope lets Social Publisher list your uploads and stream recordings. Optional settings: YOUTUBE_PRIVACY_STATUS (private, unlisted or public; default private) and YOUTUBE_CATEGORY_ID (default 10). Press Test to confirm the channel. Publish now makes a real resumable upload: titles up to 100 characters, descriptions up to 5000 characters with hashtags appended, tags up to 15.',
        tip: 'The Data API default quota allows about 100 uploads per day per project; extra quota needs an audit. Current Google guides say unverified projects can upload public or unlisted within quota. A legacy YOUTUBE_REFRESH_TOKEN in .env is still accepted if set.',
      },
      {
        title: 'Connect TikTok (Direct Post)',
        body: 'Create an app at developers.tiktok.com, add Login Kit and the Content Posting API product, enable Direct Post and request the video.publish scope. Add the TikTok Redirect URI shown in MODUS (TikTok requires HTTPS redirect URIs, so for a local install this usually means an HTTPS tunnel or proxy address and MODUS_PUBLIC_URL pointing to it). Put TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET in .env, restart MODUS, then press Connect TikTok and approve. Publishing uses the official Direct Post flow with FILE_UPLOAD: MODUS reads creator info, initializes the post, uploads the video in 5–64 MB chunks, then reports the publish status.',
        tip: 'Unaudited TikTok apps can post only to private viewing mode (SELF_ONLY). Public posting requires TikTok audit approval. Optional TIKTOK_PRIVACY_LEVEL chooses the privacy level, but it must be allowed by TikTok’s creator info. Video limits: up to 4 GB and about 10 minutes (the creator limit can be lower), MP4, MOV or WebM.',
      },
      {
        title: 'Connect Instagram Reels and Facebook Reels (Meta)',
        body: 'Create a Meta app at developers.facebook.com (Business type), add Facebook Login for Business, and link a Facebook Page plus a professional Instagram account. Permissions used: pages_show_list, pages_read_engagement, pages_manage_posts, instagram_basic and instagram_content_publish. Add the Redirect URI shown on the Instagram and Facebook cards in MODUS to the app’s Facebook Login settings. Put META_APP_ID and META_APP_SECRET in .env (optional META_GRAPH_VERSION, default v27.0), restart MODUS, then press Connect Instagram or Connect Facebook and approve. The flow exchanges the code for a long-lived token, finds your Page token and linked Instagram business account, and stores them. Press Test to check the account. Instagram publishes Reels with resumable upload (container, binary upload, publish); Facebook publishes Reels to your Page with resumable upload and finish/publish.',
        tip: 'Instagram Reels: up to 300 MB, 3 seconds to 15 minutes, 9:16 recommended, limit 100 API posts per 24 hours. Facebook Reels: Facebook Pages only, 3–90 seconds, 9:16 recommended (minimum 540×960), limit 30 API posts per 24 hours. Standard Access is for Pages and accounts you manage; serving other businesses needs App Review and Business Verification.',
      },
      {
        title: 'Connect Twitch to import clips and list recordings',
        body: 'Twitch does not offer general video publishing to third-party apps, so a Twitch post always uses the Export kit for manual upload. You can still connect Twitch and import your clips: create an app at dev.twitch.tv/console/apps, set the Twitch Redirect URI shown in MODUS as the OAuth redirect URL, add TWITCH_CLIENT_ID, TWITCH_CLIENT_SECRET and TWITCH_CHANNEL_LOGIN to .env, restart MODUS, press Connect Twitch and approve. The Twitch clip import panel lists recent clips from your channel; press Import to download a clip as a library asset for Auto Clipper, Video Studio Pro or Music Video. The Import stream recordings panel lists your past broadcasts (VODs) with the official Get Videos endpoint (type=archive). Listing needs the channel login; official clip downloads need the signed-in Twitch account to have clip management rights on that channel (scopes channel:manage:clips and editor:manage:clips).',
      },
      {
        title: 'Import stream recordings from YouTube and Twitch',
        body: 'In Social Publisher, open Import stream recordings. Press Refresh list on YouTube uploads & stream recordings or Twitch past broadcasts, then press Import on a recording, or paste a YouTube video link (youtube.com/watch?v=…, youtu.be/…, youtube.com/live/…) or a Twitch past-broadcast link (twitch.tv/videos/…) and press Import from link. The lists use the official APIs. Because neither platform offers an official download endpoint for recordings, the file is fetched by yt-dlp, a free open-source tool that runs on this PC. Install it once: download the single-file build (yt-dlp.exe on Windows) from github.com/yt-dlp/yt-dlp/releases/latest, put it in the data/tools folder inside the MODUS project (or set YTDLP_PATH in .env), then press Refresh status. Files save at up to 1080p into the active project. Progress, speed and time left show under Recording imports; you can cancel at any time. Only import recordings you own or have permission to save.',
        tip: 'Private or age-restricted YouTube videos and YouTube bot checks need cookies: set YTDLP_COOKIES_FROM_BROWSER=chrome (or edge / firefox) in .env and restart MODUS. Twitch has no download API, and subscriber-only VODs cannot be fetched by download tools: download those in the Twitch Video Producer dashboard and upload the file in Asset Library (up to 25 GB by default). Other sites are blocked on purpose.',
      },
      {
        title: 'Create a post and publish now',
        body: 'Press New post in Social Publisher. Add a title (up to 100 characters), description or caption (up to 5000 characters), hashtags, platforms, the video asset (optional, but required to publish), and an optional thumbnail and schedule. Save it as a draft or schedule it. On a post, Publish now is enabled only when every selected platform is connected and supports direct publishing. MODUS uploads to each platform in turn and records a separate result per platform with links and IDs. If one platform fails, the others keep their results and the error is shown for the failed one; fix the cause and press Publish now again to retry.',
      },
      {
        title: 'Use scheduling and export kits',
        body: 'A future date saves the post as scheduled. The MODUS server checks due posts every minute. A scheduled post is published automatically only when every selected platform is connected and supports direct publishing; otherwise it is flagged in the queue for manual upload. Export kit downloads a text package with the title, description, hashtags, download links for the video and thumbnail, and per-platform notes and limits. Use it for Twitch, for platforms without credentials, or whenever you prefer to upload by hand.',
      },
      {
        title: 'Troubleshooting platform connections',
        body: 'redirect_uri_mismatch: register the exact Redirect URI shown in MODUS and open MODUS on the same origin. Access token expired or revoked: press Disconnect, then Connect again. Missing scope or permission error: add the product or scope in the provider console, then reconnect. “Not configured” means the env keys are missing or the server was not restarted after editing .env. TikTok posts that stay private: the app is unaudited. Quota or rate errors: wait and check the provider limits. Every failure message from the platform appears on the post and in the activity log.',
      },
    ],
    related: ['auto-clipper', 'ai-models-setup', 'team-backups-security', 'troubleshooting'],
  },

  // ------------------------------------------------------------------ STUDIO ADMIN
  {
    id: 'team-backups-security',
    title: 'Project versions, backups and workspace recovery',
    category: 'Studio admin',
    summary: 'How project and asset versions, workspace backups, restore, the activity log and local security work.',
    readMinutes: 5,
    steps: [
      {
        title: 'Keep project and asset versions',
        body: 'Open a project in Projects and use Save version in Overview to store a restore point before big changes. Restoring a version saves the current state as a recovery version first, then applies the chosen version. Asset versions in the Asset Library work the same way: upload a new file over an asset, then restore an earlier version when you need it.',
      },
      {
        title: 'Review recent activity',
        body: 'The Dashboard shows the latest activity: uploads, project changes, renders, workflow runs, publish actions, settings changes and restores, each with a time and a short description. Use it to see what changed in the workspace. Project and asset versions let you restore earlier work separately.',
      },
      {
        title: 'Create a backup',
        body: 'Open Settings → Backups & recovery, add an optional note and press Create backup. MODUS snapshots the SQLite database with VACUUM INTO and copies uploads and thumbnails into data/backups. The list shows each backup’s date, note, size and contents. Download or copy the backups folder to another drive to protect against disk failure.',
        tip: 'A backup contains the complete database and all media, plus stored platform tokens. Keep backups private.',
      },
      {
        title: 'Restore a backup',
        body: 'Press Restore on a backup. MODUS first creates an automatic safety backup of the current state, then restores the database, uploads and thumbnails. The restored data appears after a reload. Restoring replaces everything that changed since that backup was made.',
      },
      {
        title: 'Local security practices',
        body: 'MODUS listens on 127.0.0.1 only and has no sign-in, so anyone who can use this computer can open the studio. The local address http://modus-studio.localhost:8787 is a loopback alias for 127.0.0.1:8787 and does not open the studio to other computers. Do not expose it directly to the public internet; if you need remote access, put it behind a TLS reverse proxy or a private network with its own access control. Secrets live only in .env; the browser sees only which keys are present. Keep backups private because they contain the database, media and stored platform tokens.',
      },
    ],
    related: ['quick-start', 'platforms', 'troubleshooting'],
  },

  // ------------------------------------------------------------------ HELP
  {
    id: 'troubleshooting',
    title: 'Troubleshooting common problems',
    category: 'Studio help',
    summary: 'Fixes for FFmpeg errors, upload limits, slow jobs, port conflicts, OAuth failures, missing AI engines and browser audio.',
    readMinutes: 6,
    steps: [
      {
        title: 'FFmpeg or FFprobe is missing',
        body: 'Video, audio, GIF, caption and conversion jobs need FFmpeg and FFprobe. If a job fails with “ffmpeg” or “ffprobe” not found, install FFmpeg (a build that includes libx264, libass and rubberband is recommended) and add it to PATH, or set FFMPEG_PATH in .env, restart MODUS and check the server log line that prints the FFmpeg path. The Dashboard system panel shows the detected FFmpeg status.',
      },
      {
        title: 'Upload fails or is rejected',
        body: 'Large files upload in resumable 32 MB chunks; the limit is MODUS_MAX_UPLOAD_GB (default 25 GB). If a file is larger, raise the value in .env and restart the server. A failed chunk is retried automatically and the upload resumes from the last saved byte. If an upload stops partway, check free disk space in the data folder and the server log, then start the upload again. Keep the browser tab open during upload: closing it cancels the transfer. For YouTube or Twitch recordings, you can also use Social Publisher → Import stream recordings (needs the free local yt-dlp tool in data/tools).',
      },
      {
        title: 'A render or analysis is slow',
        body: 'Everything runs on this computer. Long videos and 1080p/60 fps timelines take real time to decode and encode. Use MP4 instead of WebM for speed, lower the resolution or CRF for working copies, avoid running several heavy jobs together, and watch real progress in Render Center. Multi-hour analyses run in sampled passes but can still take minutes; keep the tab open. Do not close the MODUS server while a job is running.',
      },
      {
        title: 'Port already in use or server does not start',
        body: 'Set MODUS_PORT in .env to use another port for the servers. In development the Vite proxy forwards /api to port 8787, so if you change the API port either use the production build on the new port or update the proxy target in vite.config.ts. After any .env change, stop and start the server again.',
      },
      {
        title: 'OAuth or platform errors',
        body: 'For redirect_uri_mismatch, register the exact Redirect URI shown on the platform card and open MODUS on the same origin. For invalid state or expired login, press the Connect button again. If the app says credentials are not configured, check the env names on the card, save .env and restart the server. For permission errors, enable the required product or scope in the provider console (for example TikTok Content Posting API Direct Post, Meta pages and Instagram permissions, Twitch clip scopes) and reconnect. Disconnect and reconnect after changing account permissions.',
      },
      {
        title: 'A platform post stays private or fails',
        body: 'TikTok apps that have not passed audit can post only privately (SELF_ONLY). Facebook Reels need a Facebook Page and are limited to 3–90 seconds. Instagram Reels need a professional account and a maximum of 300 MB. YouTube uploads respect YOUTUBE_PRIVACY_STATUS and the daily API quota. Read the per-platform error on the post, adjust the file or account settings, and retry. Unsupported platforms (Twitch posting) always use the Export kit.',
      },
      {
        title: 'Optional AI features are off',
        body: 'If Image Studio shows ComfyUI as not connected, Video Generation cannot use ComfyUI, or Caption Studio reports no LLM or Whisper endpoint, open Settings → Connectors, check URL and model, press Test connections, and make sure the local server is running. Built-in rules and local analysis still work; nothing is faked.',
      },
      {
        title: 'No audio, microphone or browser storage problems',
        body: 'Browsers block audio until you click Play or interact with the page; press Play again and check the system output device. Microphone recording needs browser permission and a secure page (http://127.0.0.1 and *.localhost such as http://modus-studio.localhost:8787 are accepted). Some browser-only data, such as the 3D autosave, lives in this browser only: use Save to library or export to keep it. Clearing site data removes that data.',
      },
      {
        title: 'Reset or recover the workspace',
        body: 'Restore a backup first if you want your data back. To start completely fresh: stop the server, delete the data folder and start the server again; a local studio profile and the demo workspace are created again. This erases projects, assets, settings, credentials saved in the database and job history. To clear only the built front end, delete the dist folder and run bun run build again.',
      },
    ],
    related: ['quick-start', 'platforms', 'ai-models-setup'],
  },
  {
    id: 'vtuber-studio',
    title: 'MODUS VTuber Studio: avatars, tracking and output',
    category: 'Video & AI editing',
    summary: 'Use 2D vector, image, sprite or 3D avatars with automatic rigging, local face, hand and body tracking, a motion priority mixer, poses, keyframe animations, desktop and drawing modes, MIDI, emote and node automation, and a clean output window.',
    readMinutes: 6,
    steps: [
      {
        title: 'Open the studio and pick an avatar',
        body: 'Open Produce → MODUS VTuber Studio at /vtuber. Use Avatar Manager to choose Aki, Nova or Rei (original MODUS 2D vector rigs), upload an avatar, or open Importer & Auto-Rig for a format check. Supported: VRM 1.0 (sample included), VRM 0.x (untested with a sample), glTF/GLB, FBX, OBJ, PNG/JPG/WebP images, sprite sheets with columns/rows/frames/fps, VRMA on VRM, and MODUS avatar JSON. The importer lists missing parts before import. 2D images can use silhouette auto-rig (25 landmarks and a 6×8 mesh warp). FBX/OBJ/glTF meshes can use Auto-rig 3D: an approximate humanoid skeleton and distance weights; it does not generate facial blendshapes, exact IK or painted weights.',
        tip: 'Live2D Cubism, VTube Studio models, PSD layers and BVH are rejected with an explanation, not faked. Use Model Editor to check bones, expressions, meshes and missing rig parts.',
      },
      {
        title: 'Start the camera and track locally',
        body: 'Press Start camera. The browser asks for camera permission. MediaPipe Tasks Vision loads from bundled local files: face landmarks, two-hand landmarks and single-camera body pose. Tracking runs only while the camera is on and stops when you switch browser tabs or press Stop camera. Camera frames stay in this browser and are not sent to any external AI service. A live graph shows yaw, pitch, mouth and arm values.',
        tip: 'Build a balanced light source in front of your face. Use Advanced Tracking for smoothing, dead zones, confidence, mirror, per-region sensitivity, calibration and tracking profiles. You can test tracking on a still image in Advanced Settings while the camera is off.',
      },
      {
        title: 'Control expressions, poses, hands and body',
        body: 'Expression Studio mixes facial presets and custom layers with weights; Pose Studio has built-in poses in categories, plus custom poses with category names, pose blending, mirroring, favorites and import/export. Pose Studio has a clear Enable / Disable switch: when off, poses stop overriding arms and legs and live tracking or neutral standing takes control. The Motion Priority Mixer controls 12 systems (face, eyes, mouth, head, hands, fingers, arms, legs, body, pose, animation, physics) with enable, priority, sensitivity, blend and smoothing. Hands tracks both hands, finger bends and 17 gestures; bind gestures to poses, expressions, animations, accessories, backgrounds, physics or hotkeys. Motion Capture maps single-webcam arms, torso lean, hips and legs. Hidden joints are estimated, not measured in 3D; check per-part confidence in Advanced Tracking.',
        tip: 'When Pose is on and its priority is at least the Arm tracking priority, pose wins arm control. Lower pose priority or turn Pose off to let live arms through.',
      },
      {
        title: 'Animate, record and edit motion',
        body: 'Animation Studio plays built-in procedural animations with speed and intensity controls and has its own Enable / Disable switch. When disabled, procedural offsets and VRMA playback stop and live tracking is untouched. The Keyframe animation editor lets you add keys, set key time, arms, forearms, body lean/height, head tilt, legs and facial channels, choose loop or one-shot, save to the library, load the last custom animation and export/import JSON. Linear interpolation is applied between keys. For VRM models, load the bundled VRMA sample or your own .vrma. Motion Recording records live tracking, a still-image test frame or pose playback; Motion Editing trims, scales time, mirrors, loops, deletes and smooths clips.',
        tip: 'VRMA playback needs a VRM avatar. Keyframe animations are pose and facial channels only (no per-bone motion curves or separate hair keys); hair and clothing follow Physics Studio.',
      },
      {
        title: 'Customize accessories, wardrobe, physics and scenes',
        body: 'Accessory Studio equips up to several built-in accessories at once on head, face, eyes, ears, neck, chest, shoulders, arms, hands, waist, back, legs, feet or custom bones, with offset, rotation, scale, animation and physics toggles. Wardrobe edits hair, hair color, eye color, skin, outfit colors and blush, and saves outfits or custom looks without changing the original avatar. Physics Studio adjusts hair, clothing, accessory, skirt, tail and ear spring settings. Scene & Camera has backgrounds, green screen, transparent output, camera zoom, pan, orbit, target height, placement, scale and multiple scene and camera presets.',
        tip: '3D accessories on VRM models are simple primitives attached to bone positions. Importing custom 3D accessory meshes and editing model textures or materials is not included.',
      },
      {
        title: 'Mix live tracking, poses and animations',
        body: 'Open Motion Priority Mixer to decide which system controls each part. Face, eye, mouth, head, hand, finger, arm, leg and body switches mask live channels. Pose and animation have separate master switches in the mixer and quick chips in Live Tracking Studio. Every system has priority, sensitivity, blend and smoothing controls that change the real render gate. Animation layer weight = intensity × animation blend × min(1.4, animation priority ÷ pose priority).',
        tip: 'Turning Pose off sets arms and legs to neutral or live tracking. Turning Animation off stops all animation offsets while poses and tracking keep working.',
      },
      {
        title: 'Use external tracking and Desktop Avatar Mode',
        body: 'External Tracking connects to a real WebSocket sender (ws:// or wss://) that sends MODUS JSON frames with optional face, hands and body objects. It shows connection state, frame count, last fields and errors, lets you map face/hands/body, choose external-first or webcam-first priority, and apply a local test frame. Desktop Avatar Mode reacts to typing (mouth, nod, typing animation and idle return), pointer movement (look), clicks (bounce and chosen expression) and gamepad input while the studio tab is focused. In Desktop Avatar Mode, open a Document Picture-in-Picture window where the browser supports it, or a framed pop-up.',
        tip: 'Only WebSocket JSON is implemented. VMC, OSC, UDP, OpenSeeFace, iFacialMocap, VTube Studio API, OpenXR and SteamVR need an external bridge or are not included. A web page cannot capture keys or clicks from other applications or make a true borderless click-through overlay; the pop-up fallback has a browser frame.',
      },
      {
        title: 'Send the avatar to an output window',
        body: 'Press Output window to open /vtuber-output in a separate window. Move it to a second monitor and capture it in OBS, MODUS Broadcast Studio or another recorder with Window Capture or Display Capture. The output page needs the studio BroadcastChannel and localStorage, which an OBS Browser Source in a separate browser engine normally does not share, so do not rely on a Browser Source at /vtuber-output. Choose transparent, green or black background, resolution (1280×720 or 1920×1080), mirror and an optional banner. Output state syncs locally with BroadcastChannel and localStorage.',
        tip: 'The output window is not a direct Broadcast Studio source, virtual camera, Spout2 sender or NDI sender. WebM recording captures the stage canvas without audio; transparency in WebM depends on the browser.',
      },
      {
        title: 'Automate with hotkeys, gestures, plug-ins and the assistant',
        body: 'Bind actions to keys (single key or modifier + key) in Advanced Settings, or to hand gestures in Hands. The Assistant understands plain commands such as "make my avatar wave", "give my avatar a confused expression", "put my avatar in a sitting pose", "equip the black headphones", "make the hair move more naturally", "create a new idle animation", "create an angry expression" and "generate a new outfit concept". The assistant matches local rules, previews changes and offers Undo. Plugin Manager installs declarative JSON plug-ins only; it validates files and adds their actions, outfits, expressions, poses, animations and gesture presets. Plug-in JavaScript is not run.',
        tip: 'The assistant is not a cloud AI model: it does not generate images, meshes or textures. Unsupported commands get a clear reply that says what is not included.',
      },
      {
        title: 'Switch operating modes, draw and use MIDI',
        body: 'At the top of the workspace list choose Simple, Advanced, Creator or Pro MoCap. The mode filters the visible workspaces; all saved settings stay. Simple mode shows Simple Start, Avatar Manager, Importer, Output and the Assistant. Creator mode opens Drawing VTuber: turn Drawing VTuber on and move the pointer over the stage. The avatar arm, lean and head tilt follow the pointer and a pen ring shows pressure. Pen pressure, tilt and twist appear only when the pointer device and browser expose them; mouse input has no pressure or tilt. Seven creative modes apply pose presets. Optional window capture uses the browser picker to show a selected window, tab or screen as a stage overlay with X/Y/width/height controls; it is a DOM preview only and is not in the canvas, recording or output window. MIDI & Input Devices enables Web MIDI, adds note or Control Change bindings, and Learn captures the next control you move on a connected MIDI device.',
        tip: 'Drawing input is read only while the pointer is over the stage in the MODUS tab; MODUS does not read pen data from other apps. Web MIDI needs a Chromium browser and MIDI hardware. When you finish sharing a window, press Stop capture.',
      },
      {
        title: 'Use emotes, lip sync and node automation',
        body: 'Emote Studio triggers built-in and custom emotes: each runs a pose, expression, animation, Web Audio synthesized sound effect, visual FX, message and optional hotkey. Face & Lip Sync adds microphone lip sync: Web Audio spectrum analysis estimates mouth opening, wide/round shape and AA/EE/IH/OH/OU visemes with gain, sensitivity, smoothing and camera-mouth combination. FV, MBP, L and TH are not claimed. Interaction Studio is a node editor: add a template or a new workflow, drag trigger, condition and action nodes, and edit fields. Triggers are keyboard keys, detected hand gestures, timers, manual test, or JSON events ({event, user, text, reward, amount}) from a local WebSocket source you run. Actions run in order; per-action delay uses browser timers; cooldown limits repeats. The Test selected button simulates an event for the selected workflow and logs each step.',
        tip: 'Twitch, YouTube, Streamlabs, StreamElements, OBS, MODUS Broadcast and TTS nodes are not connected. A local WebSocket bridge is not included. Delays keep running while the page is open and are not cancelled by a new event; add actions to return the avatar to its previous state.',
      },
      {
        title: 'Know the limits',
        body: 'Not included: Live2D Cubism SDK, VTube Studio models and Live2D parameter mapping, PSD layer import, BVH retargeting, VMC protocol, OSC, raw UDP, OpenXR, SteamVR, IMU trackers, VTube Studio API, OpenSeeFace, iFacialMocap, ARKit/smartphone face tracking, multi-camera fusion, tongue and teeth detection, phoneme-exact lip sync, a manual 3D bone editor and weight-paint brush, facial blendshape generation, OS-wide keyboard/mouse/pen capture, true borderless click-through overlays, true 3D body recovery from one camera, AI image/mesh/texture generation, material or texture editing, imported clothing meshes, per-finger tracking on the 2D rig, native plug-ins, local WebSocket bridges for Twitch/YouTube/OBS, TTS, multiplayer/collab sessions, virtual camera, NDI, Spout, separate multi-view outputs, custom video backgrounds/3D environments and direct Broadcast Studio source integration. The window-capture monitor and FX particles/bubbles are preview layers, not part of canvas recording. The importer, Virtual Camera and External Tracking workspaces name each limit clearly instead of faking support.',
      },
    ],
    related: ['quick-start', 'streaming-studio'],
  },
];

export const GUIDE_CATEGORY_ORDER = [
  'Get started',
  'Video & AI editing',
  'Music & audio',
  'Images & design',
  'Automation & AI',
  'Publishing',
  'Studio admin',
  'Studio help',
];

export function getGuide(id: string): Guide | undefined {
  return GUIDES.find((g) => g.id === id);
}

export function guideMatches(guide: Guide, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const haystack = [
    guide.title,
    guide.category,
    guide.summary,
    ...guide.steps.flatMap((s) => [s.title, s.body, s.tip || '', ...(s.code || [])]),
  ].join(' ').toLowerCase();
  return q.split(/\s+/).every((word) => haystack.includes(word));
}
