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
    summary: 'How to start the Windows or Linux package, share it through a public link, and install updates from an update feed.',
    readMinutes: 3,
    steps: [
      {
        title: 'Install on Windows or Linux',
        body: 'Download modus-windows-x64.zip or modus-linux-x64.tar.gz from Studio → Download. On Windows, extract the ZIP and double-click MODUS.exe. It starts the server hidden, opens MODUS in its own app window and adds a tray icon with Open MODUS, Check for updates, Open data folder and Quit MODUS. Start MODUS.cmd is a console fallback. On Linux, run tar -xzf modus-linux-x64.tar.gz, then cd MODUS and bash start-modus.sh.',
        tip: 'MODUS.exe is unsigned, so Windows SmartScreen may show a warning. Choose More info → Run anyway if you trust the source.',
      },
      {
        title: 'Connect the update feed',
        body: 'Open Studio → Download and find the Standalone app & updates section. Paste the publisher link to latest.json and press Save feed. You can also set MODUS_UPDATE_URL in the .env file and restart. Packages built with an update host already have a default feed (update-defaults.json), so they need no setup.',
        tip: 'Remote feed URLs must use https://. Plain http:// works only for localhost testing.',
      },
      {
        title: 'Check, download and install',
        body: 'Press Check for updates. When a newer version exists, press Download update. MODUS saves the package to data/updates and checks its size and SHA-256. Press Install and restart. With MODUS.exe, the app closes, applies the update and opens again. With Start MODUS.cmd or Linux, close the server and start MODUS again; the update is applied before the server starts. Updates never overwrite data/, .env, runtime, MODUS.exe or start scripts.',
      },
      {
        title: 'Publish a public download link (publisher)',
        body: 'Upload modus-windows-x64.zip, modus-linux-x64.tar.gz and latest.json together to any HTTPS static host or GitHub Releases. Set MODUS_DOWNLOAD_BASE_URL and MODUS_UPDATE_URL in .env, restart MODUS, then share the public link shown on Download. To give new installs the feed automatically, run bun run downloads:build with those variables set before uploading. Hosting, a domain and code signing are not included.',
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
    related: ['long-videos', 'ai-models-setup', 'team-backups-security', 'troubleshooting'],
  },

  // ------------------------------------------------------------------ VIDEO & AI EDITING
  {
    id: 'long-videos',
    title: 'Long videos: upload and edit recordings over 25 minutes',
    category: 'Video & AI editing',
    summary: 'Recordings of 1–3 hours and up to 25 GB upload in resumable chunks, or import them from YouTube and Twitch. Learn how to upload, scan, edit and plan render time.',
    readMinutes: 6,
    steps: [
      {
        title: 'Understand the new limit: file size, not duration',
        body: 'The old web uploader stopped at 750 MB, which many 25-minute 1080p recordings already exceed. Uploads now go to disk in 32 MB chunks with resume support, and MODUS never holds the whole video in memory. Duration is not capped. The file size ceiling is set by MODUS_MAX_UPLOAD_GB, 25 GB by default, plus free disk space. A 1–3 hour 1080p stream recording of 4–20 GB works. MODUS checks free disk space before an upload starts.',
        tip: 'The uploader shows the real percent uploaded and retries a failed chunk. Keep the browser tab open until it reaches 100 percent; closing the tab cancels the upload.',
      },
      {
        title: 'Check disk space before a very large upload',
        body: 'Every source file is copied into the library, and renders create new outputs. Leave room for the source, any exports and temporary scratch files. The data folder lives in the project directory by default, or wherever MODUS_DATA_DIR points. Check free space in Dashboard or in the operating system before a multi-gigabyte session.',
      },
      {
        title: 'Upload the recording',
        body: 'Open Asset Library and press Upload files, or use the Upload button inside any studio picker. Set Upload into to the project you want, then select one or several files. Each file is sent in 32 MB chunks and reports progress as “Uploading N/M · percent”. MP4, WebM, MOV and MKV all work as video sources. A 25 GB file takes a while on a slow disk; MODUS resumes from the last saved chunk if a chunk fails.',
        tip: 'If the server answers “payload too large”, raise MODUS_MAX_UPLOAD_GB in .env, restart the server and upload again.',
      },
      {
        title: 'Or import the recording from YouTube or Twitch',
        body: 'Open Social Publisher and go to Import stream recordings. Connect YouTube or Twitch in Platform connections first. The panel lists YouTube uploads and past live streams with the official YouTube Data API, and Twitch past broadcasts with the official Twitch Helix API. Press Import on a recording, or paste a direct link. YouTube and Twitch have no official download endpoint for recordings, so MODUS downloads the file with the optional open-source yt-dlp tool on this PC. Install yt-dlp once: download the single-file build from github.com/yt-dlp/yt-dlp/releases and put it in the data/tools folder, then press Refresh status. Use this only for recordings you own or have permission to save. For private or age-restricted YouTube videos, set YTDLP_COOKIES_FROM_BROWSER=chrome (or edge / firefox) in .env and restart MODUS.',
        tip: 'Imported recordings are saved at up to 1080p. Follow progress, speed and time left under Recording imports; you can cancel at any time. Twitch past broadcasts expire after the channel retention period, and subscriber-only VODs cannot be downloaded: use the Download option in the Twitch Video Producer dashboard and upload the file here instead.',
      },
      {
        title: 'Scan a long recording in Auto Clipper',
        body: 'Open Auto Clipper, choose the video and pick a profile. Videos of 25 minutes or more show a Long recording badge. The scan samples the file locally: per-second loudness, speech and silence levels, and a reduced-resolution scene-change pass, so multi-hour streams finish in a reasonable time. A timer shows elapsed seconds while it runs. Keep the tab open; the scan can take a minute or several on very long files.',
      },
      {
        title: 'Let AI Edit rough-cut the recording',
        body: 'Open Video Editor, go to the AI Edit tab and choose the long video as SOURCE VIDEO. Press Analyze source, then use a quick action: Remove silences cuts out quiet gaps, Cut by scene splits at detected scene changes, Cut to beat cuts to a music track’s beat grid, or Short highlight picks strong moments into a short vertical clip. Review the plan and press Apply to timeline. Undo (Ctrl+Z) restores the old timeline.',
        tip: 'AI Edit replaces the V1 base track only. Existing V2 overlays, audio and titles stay, unless the plan adds its own.',
      },
      {
        title: 'Edit the long video on the timeline',
        body: 'Add the recording to V1 from the media bin, or start from the AI Edit result. Drag clip edges to trim, drag clips to move (0.1 second snap), click the ruler to seek and use Split at the playhead to cut at a precise point. Add music on A1/A2, overlays on V2 and titles on T1. Timeline drafts autosave locally and to the linked project.',
      },
      {
        title: 'Plan for render time',
        body: 'Export runs locally in the job queue and re-encodes the video. A long timeline or a 1080p/60 fps project can take several minutes to much longer. MP4 and MOV use H.264 and are fastest. WebM (VP9) is slower on CPU. Watch real progress in the export panel or Render Center, keep the tab and the server running, and do not start several heavy renders at once.',
      },
      {
        title: 'Make a smaller working copy if you need speed',
        body: 'If a multi-hour source is too slow to export, use Converter to make a smaller working copy (the video compression preset uses MP4, CRF 28 and caps width at 1280 px). Edit that copy and keep the original as the archive master. MODUS does not automatically swap proxies, so you choose the file you add to the timeline.',
        tip: 'If the server restarts while a job is running, the job is re-queued on the next start. Jobs that were only queued keep their place.',
      },
    ],
    related: ['ai-edit', 'auto-clipper', 'video-editor', 'platforms', 'troubleshooting'],
  },
  {
    id: 'ai-edit',
    title: 'AI Edit: automatic cuts, grades and captions in Video Editor',
    category: 'Video & AI editing',
    summary: 'Use the AI Edit tab to analyze footage, plan an edit from a description or quick action, and apply the result to the timeline.',
    readMinutes: 7,
    steps: [
      {
        title: 'Know what AI Edit really does',
        body: 'AI Edit runs local FFmpeg signal analysis on your source video: speech and silence segments, scene cuts, loudness and beat markers. The built-in planner turns those measurements into timeline edits. If you configure a local LLM in Settings, the model reads your written request and picks plan parameters such as goal, aspect, target length, grade and title text; every cut is still computed locally. There is no vision model that understands objects or game events.',
        tip: 'Nothing is sent to an external AI service by the built-in planner. An optional LLM receives only your request text and a short numeric analysis summary.',
      },
      {
        title: 'Open the AI Edit tab and choose a source',
        body: 'Open Video Editor and click AI Edit in the right sidebar (tabs: Inspector, AI Edit, Export). Pick the video in the SOURCE VIDEO list. It defaults to the selected V1 clip from that source, the first V1 video clip, or the first video in the library. Long recordings are supported.',
      },
      {
        title: 'Analyze the source',
        body: 'Press Analyze source. An elapsed timer runs while MODUS decodes a low-resolution sample pass. When it finishes you see LENGTH, SPEECH, SILENCE, SCENE CUTS, BEATS and TEMPO, plus the strongest scene cuts with a score bar. The analysis is cached for the asset; press Re-analyze source to refresh it after replacing the file.',
        tip: 'On multi-hour files the analysis can take a few minutes. Keep the tab open while it works.',
      },
      {
        title: 'Use a quick action',
        body: 'Remove silences builds a V1 edit from the non-silent parts with small padding. Cut by scene splits the source into shots at scene changes and adds fade transitions. Cut to beat uses the music selected under BEAT-SYNC MUSIC: it cuts the source into sequential clips aligned to the track’s beat grid and adds the music on A1 (choose a track with clear drums; a clear beat grid is required). Short highlight picks the strongest loudness, speech and scene moments to reach your SHORT-FORM TARGET LENGTH (15–180 seconds), applies a vivid grade and switches the export aspect to the selected 9:16, 16:9 or 1:1 size. Cinematic grade applies a film-style color look to V1 and V2.',
      },
      {
        title: 'Or describe the edit',
        body: 'Type a request into DESCRIBE THE EDIT, for example “Make a 45s vertical highlight, remove silences, cinematic look, add captions” or “Cut this stream to the beat of my intro track”, then press Plan edit from description. Without an LLM, built-in rules read keywords for goal, target length, aspect and grade. With a local LLM configured in Settings, the model reads the full request and chooses those parameters. A clear “no clear beat grid” note appears when the music cannot be synced.',
      },
      {
        title: 'Review the plan before it touches your timeline',
        body: 'The Proposed edit card shows the engine badge (BUILT-IN PLANNER or LLM + LOCAL ANALYSIS), a summary, the list of operations and any notes. Nothing changes until you press Apply to timeline. Discard closes the plan. Notes are honest blockers or hints, for example missing music for a beat cut or a missing Whisper server for captions.',
      },
      {
        title: 'Apply, then fine-tune and undo',
        body: 'Apply to timeline replaces all V1 clips with the planned clips, adds music on A1 when planned, adds title cues, applies the grade to video clips and changes the export resolution for the chosen aspect. V2 overlays, A1/A2 audio and existing titles are kept. The whole apply is one undo step: press Ctrl+Z or use Undo in the toolbar. Then polish trims, volume and titles in Inspector and export from the Export tab.',
      },
      {
        title: 'Add automatic captions with Whisper',
        body: 'Press Transcribe + add captions (Whisper). MODUS sends the source audio only to the Whisper-compatible server set in Settings → Connectors and turns the returned cues into title clips. Cues are aligned to V1 clips from the same source, taking in-points and speed into account. Without a Whisper server you get a clear error; in that case use Caption Studio with an imported SRT/VTT file instead.',
        tip: 'For exact caption styling, karaoke highlights and burned-in captions with full control, use Caption Studio. The AI Edit button is a fast rough caption pass.',
      },
    ],
    related: ['long-videos', 'video-editor', 'captions', 'ai-models-setup'],
  },
  {
    id: 'video-editor',
    title: 'Video Editor: timeline tracks, trims, overlays, titles and export',
    category: 'Video & AI editing',
    summary: 'The multitrack editor: V1 base, V2 overlay, T1 titles, A1/A2 audio, color, speed, reverse, shortcuts and real FFmpeg export.',
    readMinutes: 7,
    steps: [
      {
        title: 'Learn the layout',
        body: 'The media bin sits on the left with library assets and an Upload button. The preview shows the current frame, and the timeline fills the bottom: V1 for the base video or images, V2 for overlays and picture-in-picture, T1 for titles and A1/A2 for audio. The right sidebar has three tabs: Inspector (selected clip or title), AI Edit (automatic planning) and Export.',
      },
      {
        title: 'Add media to a track',
        body: 'In the media bin, press + V1 or + V2 for a video or image, and + A1 or + A2 for audio. New clips are added to the end of that track (drag them on the timeline to move them). Video and images go to V1 (base) or V2 (overlay); audio goes to A1/A2. Images can hold any duration. Video and audio clips start with their full source length and keep a source duration so you can trim or extend later without guessing.',
      },
      {
        title: 'Move, trim and split clips',
        body: 'Click the ruler to move the playhead. Drag a clip to move it with 0.1 second snapping. Drag either edge to trim the start or end. Select a clip and press Scissors / Split to cut it at the playhead. Duplicate makes a copy, Delete removes the selection. All edits are recorded in history: up to 80 steps with Ctrl+Z and Ctrl+Y (or Ctrl+Shift+Z).',
        tip: 'Autosave writes a local draft and stores the timeline in the linked project. The header shows the save status.',
      },
      {
        title: 'Shape clips in Inspector',
        body: 'Select a clip to change its start, duration, in-point, speed (0.25× to 4×, with speed preset chips), volume (0–200 percent, with volume presets and mute) and Reverse playback for video. TRANSITION offers 10 real transitions: Hard cut, Fade, Cross dissolve, Wipe left/right, Slide left/right/up, Zoom in and Circle open. On V1 a transition blends with the previous clip at the cut point (or opens from black at the start). COLOR LOOK applies a quick filter (Cinematic, Warm, Cool, Noir, Vivid, Teal & Orange, Vintage, VHS, Dream); looks and transitions are rendered by FFmpeg in the export, and the player shows a close preview. Custom color sliders set brightness, contrast and saturation after the look. Image clips take any duration but have no speed or volume.',
      },
      {
        title: 'Use V2 overlays and chroma key',
        body: 'Clips on V2 draw over V1 during their time range. Set OVERLAY SCALE (10–100 percent), optional X/Y position (percent of frame; leave empty for automatic bottom-right picture-in-picture when scale is under 100 percent) and OPACITY. Turn on Chroma key green screen to remove #00ff00. A full-frame cutaway is scale 100 percent with empty X/Y. The browser preview does not show chroma keying; check the exported file.',
      },
      {
        title: 'Add titles',
        body: 'Press Title templates in the timeline toolbar to add a styled title at the playhead (Intro title, Lower third, Caption bar, Quote card, End card, Bold impact), or press Add title / Add title at playhead. Select the title to edit its text, start and end times, font size, color, position (top, center, bottom) and Boxed caption background, or apply a quick style template. Exported titles use FFmpeg’s subtitle renderer with bold Arial Black, a dark outline and shadow; each title cue renders with its own size, color, position and boxed background.',
      },
      {
        title: 'Mix audio',
        body: 'Add music, voice or SFX to A1/A2 and set volume per clip. Audio from V1 video clips plays too when their volume is above zero. At export, MODUS trims each audio clip, applies speed changes, mixes all active tracks and limits the final mix to prevent clipping. Use Duck music to 30% to lower A1/A2 music where a video clip with sound overlaps on V1/V2 (or on the selected audio clip); the lowered volumes are saved on the clips and mixed in the export. Use Audio Editor or Caption Studio beforehand for noise cleanup, normalization, fades or SFX.',
      },
      {
        title: 'Export the timeline',
        body: 'Open the Export tab. Choose a resolution preset (720p, 1080p, 9:16 vertical, 1:1 square or 480p), format (MP4 H.264/AAC, WebM VP9/Opus or MOV H.264), frame rate (24, 30 or 60), CRF quality (lower is better and larger) and an export name. Press Export video. The job renders locally: each V1 clip becomes a segment, V2 overlays are composited, titles are burned, audio is mixed and the final encode is saved as a library asset with a download link.',
        tip: 'Keep the browser tab and server running while exporting. Check Render Center for the same job if you close the panel. WebM takes longer on CPU.',
      },
      {
        title: 'Shortcuts and limits',
        body: 'Space plays and pauses. Ctrl+Z undoes, Ctrl+Y or Ctrl+Shift+Z redoes. Ctrl+D duplicates the selected clip, Ctrl+C/Ctrl+V copies and pastes a clip at the playhead, Shift+Delete ripple deletes (closes the gap), S splits and Delete removes. Open Shortcuts in the timeline toolbar for the full list. Export needs at least one clip on V1; title-only timelines cannot export video. Preview audio uses the browser, so the first click starts sound. Looks, transitions, cross dissolves, chroma key and titles are approximated in the preview; exports render them exactly with FFmpeg.',
      },
    ],
    related: ['ai-edit', 'long-videos', 'captions', 'music-video'],
  },
  {
    id: 'auto-clipper',
    title: 'Auto Clipper: find and export highlight clips from long footage',
    category: 'Video & AI editing',
    summary: 'How MODUS scores and ranks candidate moments, labels game events and streamer reactions with an optional vision model, auto-crops stream panels with check boxes, and exports vertical or wide clips.',
    readMinutes: 8,
    steps: [
      {
        title: 'Choose the source video',
        body: 'Open Auto Clipper and press Choose video. Pick any video asset from the library or upload a recording (MP4, WebM, MOV or MKV). Long recordings of many hours work: the header shows a Long recording badge for videos of 25 minutes or more. Clips belong to the active project.',
      },
      {
        title: 'Understand how moments are scored and ranked',
        body: 'MODUS runs FFmpeg signal analysis on this computer: per-second loudness (RMS), speech and silence activity, scene cuts from a reduced-resolution sampled scan, and sudden loudness jumps that mark reaction peaks (shouts, laughs, hype). Two-second windows are scored against the selected game profile and the best moments are ranked #1, #2 and so on, so reaction spikes and fast cuts rise to the top. Signal analysis cannot see what happens on screen. Kills, deaths, objectives, boss fights and streamer reactions get labels only when the Vision model check box is on and a vision-capable local LLM is set in Settings → Local LLM. The model looks at 3 frames per moment and returns guesses that you should review.',
      },
      {
        title: 'Set the scan options',
        body: 'Pick a profile: Universal, FPS/Shooter, Battle Royale, Horror, Racing, Stream/Chat or Custom (name it yourself; Custom uses Universal weighting). Choose how many candidates to find (1–20), a minimum length (3–60 seconds) and a maximum length (up to 180 seconds). Longer maximums give you room for full scenes on long videos. The Vision model check box (on by default) lets a vision-capable local LLM label kills, deaths, other game events and streamer reactions. Without a configured vision model the scan uses signals only, and the ENGINE note says so. Frames go only to the endpoint you set in Settings.',
      },
      {
        title: 'Analyze footage',
        body: 'Press Analyze footage. A live timer shows elapsed seconds; multi-hour recordings run in sampled passes and can take a minute or more, so keep the tab open. When finished, MODUS replaces the pending candidates for this video and project with ranked moments, shows detected speech, silence, scene cuts and peak energy, and draws the activity strip across the timeline. The same run scans the video for stream elements (HUD bars, health bars, chat columns, webcam or VTuber boxes and other fixed panels) and lists them under Stream elements in the Frame sections panel. The ENGINE note states what ran: signal analysis, vision pass or layout scan.',
        tip: 'If no strong moment is found, try another profile, a higher clip count, or a lower minimum length. Quiet or visually flat gameplay scores low on this detector.',
      },
      {
        title: 'Review candidates',
        body: 'Candidate cards appear under Pending, Approved, Rejected and All tabs, ranked with a #1, #2 … badge and score on each card and in the score row; rank 1 has the highest highlight score. Press Preview on a card to watch the range in the player; playback stops at the clip end. Edit the title, start and end times, then press Save to store the change. Approve or Reject moves a candidate; Delete removes it from the list. Vision tags such as kill, death, objective, streamer laugh or streamer shout are model guesses; change the title if they are wrong.',
      },
      {
        title: 'Make a manual cut from the playhead',
        body: 'Scrub the preview to the exact moment. In Manual cut from playhead choose LENGTH (1–600 seconds), ASPECT (9:16 vertical 1080×1920, 1:1 square 1080×1080 or 16:9 wide 1920×1080) and an optional TITLE. Press Export cut. The end is clamped to the real video length, so you cannot export past the file.',
      },
      {
        title: 'Auto-crop stream elements and arrange frame sections',
        body: 'Use Stream elements (auto crop) at the top of the Frame sections panel. Each detected panel has a check box: tick it to add that crop to the output, untick it to remove it. Detected boxes show as dashed outlines on the preview until you tick them, so you can check where they sit first. With a vision model, labels come from the model (for example Webcam, Chat or HUD / health bar). Without one, the layout scan finds fixed edge panels and names them by shape and position (Corner panel, Chat / side, HUD / bar, HUD panel), so treat those names as guesses. Press Scan video or Rescan video to run the element scan again. You can also start from a layout preset: Full frame, Webcam corner, Webcam top, Webcam bottom or Webcam + chat. Each section crops an area from the source video and puts it in its own box in the output. Tick or untick the box at the start of any section to add or remove it from the export (at least one section must stay ticked). Drag a coloured box label on the video preview to move that source area; drag the corner dot to resize it. Use the X/Y/W/H boxes for exact percentages. In the Output frame map, drag boxes to place them in the final clip and resize them there. Press Add section to add another area (up to 6 including auto crops). Fit keeps the whole area visible inside its box; Fill crops it to fill the box. Turn on borders to draw thin lines between sections. Layouts and element candidates are saved in this browser for each video.',
        tip: 'The default webcam and chat boxes are only starting positions. Always drag them to match your recording before you export. Unchecked sections stay in the list but are left out of the export.',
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
        body: 'Open Social Publisher to attach a title, description, hashtags and a connected platform to an exported clip. Open Video Editor to combine clips, add music, overlays or titles. Keep the original recording in the library; every export is a new versioned asset.',
      },
    ],
    related: ['long-videos', 'platforms', 'ai-edit', 'video-editor'],
  },

  // ------------------------------------------------------------------ MUSIC & AUDIO
  {
    id: 'music-studio',
    title: 'Music Studio: step sequencer, Beat Factory, Sample Pool, Song Maker, Synth Lab, mixer and master rack',
    category: 'Music & audio',
    summary: 'Build original songs in the browser DAW, generate beats in Beat Factory with samples from your own Sample Pool, generate full songs from a prompt in Song Maker, and design your own sounds in Synth Lab: creation levels, patterns, composer, feel controls, arrangement repeats, per-track FX, master rack, song files and exports.',
    readMinutes: 8,
    steps: [
      {
        title: 'Start from a preset or compose',
        body: 'Music Studio is a browser DAW. Nine tracks are available: kick, snare, clap, closed hat, open hat, sampler, bass, lead and pad. Pick a song preset for an instant starting point, or use the Algorithmic composer: type a description, enable style hints, choose genre, mood, key, scale, pattern length (16, 32 or 64 steps) and a seed, then press Compose patterns A + B. The same seed and settings always write the same patterns. Composing replaces patterns A and B but keeps your arrangement and mixer.',
        tip: 'The composer writes original music from rules and chance. It is not a neural model. Neural generators such as MusicGen or ACE-Step and stem separation (Demucs) need separate runtimes that are not bundled.',
      },
      {
        title: 'Generate a full song in Song Maker and shape sounds in Synth Lab',
        body: 'Music Studio has five workspaces at the top: Patterns (the step sequencer and mixer), Beat Factory, Song Maker, Synth Lab and Sample Pool. Song Maker is a Suno-style local song builder: type a song description, choose genre, mood, key, scale, tempo and target length (30 s, 1 min, 2 min or 3 min), then pick Instrumental or Vocal melody + lyrics. Press Write lyrics to write an original lyric sheet from your prompt (or type your own), then press Generate song. MODUS builds named sections (Intro, Verse 1, Pre-Chorus, Chorus, Verse 2, Bridge, Outro) with chord progressions, four patterns (A verse, B pre-chorus, C chorus, D bridge/intro/outro) and a structure timeline. Press Play to preview, Open in Patterns to edit every note, or Render WAV / MP3 / FLAC / OGG to the library. Song Maker writes music and lyrics locally with rules and chance: it is not a neural model and does not produce realistic sung vocals; in Vocal mode the lead synth plays the vocal melody line and the lyrics follow the sections. Synth Lab is an advanced Web Audio synthesizer: 3 oscillators plus sub and noise, resonant filter with envelope and keytrack, amp and filter ADSR, LFO, drive, unison, glide, arpeggiator, 12 presets and saved patches. Play the 25-key piano with the mouse or computer keys, use the 16-step loop sequencer, then Render loop to library as WAV, Download WAV or Send to sampler.',
      },
      {
        title: 'Build beats in Beat Factory and fill the Sample Pool',
        body: 'The Creation level bar at the top sets how much of the studio you see. Easy keeps only the controls you need for a first song, Advanced adds the mixer, FX, master rack, song files, stems, sample kit and pool management, and Expert adds the Beat Factory Start/Length sample trims and the Synth Lab expert controls. The level is saved in this browser and does not change your song or renders. Sample Pool is the dedicated home for your samples: upload several audio files at once (they are saved to the library as audio assets tagged sample-pool with a category), add audio from your library, choose a category (Kick, Snare, Clap, Hi-Hat, Open Hat, Percussion, 808, Bass, Melody, Vocal, FX, Loop or Other), audition, rename, change category or remove samples. Beat Factory writes a complete beat from rules and chance: pick one of 10 styles, a loop length of 1, 2, 4 or 8 bars, complexity (Simple, Standard, Busy), key, scale, mood, BPM and seed, choose Bass line, Chords, Melody and Fills, then press Generate beat. MODUS loads the patterns and arrangement into the DAW: press Play loop to hear it, Open in Patterns to edit it, or Render loop to library to keep a WAV, MP3, FLAC or OGG file. The same seed and settings always write the same beat.',
        tip: 'Beat Factory and Song Maker use local rules and chance, not a neural model. They do not generate vocals.',
      },
      {
        title: 'Use pool samples in the Beat Factory drum kit',
        body: 'In Beat Factory, the Drum kit & sample options panel assigns a sound to each drum slot: Kick, Snare, Clap, Hi-Hat, Open Hat and Chop/Sampler. Choose Synth for the built-in voice or pick any sample from your Sample Pool. Press Audition to hear the slot. At Advanced and Expert level, Tune (±12 semitones) and Level (0–150%) shape each sample, and at Expert level you can also trim the Start (0–90%) and Length of the slice. The kit is saved in this browser and is used in live playback and in renders; if a chosen sample is missing, the built-in synth voice plays instead and a note tells you. The Patterns Sampler also has a From Sample Pool quick list beside the Sample Pool button.',
      },
      {
        title: 'Edit the step sequencer',
        body: 'Use the pattern tabs (A, B, C and D) to switch patterns. Drum cells cycle off → normal → accent. Bass and lead lanes show note names from the selected key and scale; click a step to add or remove a note. The Pad row cycles chord degrees I to VII. Changes apply live while playing. Use the copy and paste pattern buttons, undo/redo, and change key or scale at any time.',
      },
      {
        title: 'Add a sampler sound',
        body: 'In the Sampler panel press Choose sampler sound and pick any audio asset from your library. MODUS decodes it in the browser and shows LOADED. Sampler cells stay off until a sample loads. Use Sample pitch (±12 semitones) to tune the slice. The quick list above the picker loads any Sample Pool sample with one click. The sample stays on this computer and is not stored inside exported song JSON files; only the pitch is saved.',
      },
      {
        title: 'Shape feel: swing and humanize',
        body: 'Set the tempo from 40 to 220 BPM. Swing (0–60 percent) delays odd-numbered steps for a shuffled groove. Humanize (0–100 percent) adds a small deterministic timing variation to notes. Both controls apply identically in live playback and in the offline render, so the exported WAV matches what you hear.',
      },
      {
        title: 'Arrange the song',
        body: 'The Arrangement panel chains blocks of pattern A, B, C or D. Add up to 16 blocks with the Add pattern buttons. Click the repeat badge on a block to cycle 1 → 2 → 3 → 4 → 6 → 8 plays. Total length is capped at 128 bars; the panel shows bars, blocks and estimated time. Clear removes all blocks.',
      },
      {
        title: 'Mix the tracks and use the master rack',
        body: 'The Mixer has a strip for each of the 9 tracks: mute (M), solo (S), volume, pan, reverb send, delay send and a filter (low-pass/high-pass with cutoff). The Master rack adds master gain, a low shelf (140 Hz), a high shelf (5.5 kHz), compressor threshold and ratio, and an output limiter (−2 dB ceiling). Changes apply live during playback. Reset track FX restores the defaults. All mixer and master settings feed both playback and the offline render.',
      },
      {
        title: 'Save and load songs',
        body: 'Save slot stores the current song in this browser (name, Load, delete). Export file writes a .modus-song.json file, and Import file loads one back. Save to library stores the song JSON as a library asset so it follows your backups and works on other machines; Load from library reopens it. Song files keep patterns, arrangement repeats, tempo, swing, humanize, mixer settings and the master rack. Browser slots and sampler audio stay on this computer.',
        tip: 'Clearing browser site data removes browser slots. Use Save to library or Export file for anything you want to keep.',
      },
      {
        title: 'Render and export',
        body: 'Pick the Library format: WAV renders in the browser at 16-bit, 44.1 kHz stereo with your master rack. MP3, FLAC and OGG first render the WAV master in the browser, then MODUS encodes a loudness-normalized copy (−14 LUFS) with FFmpeg on this computer. Press Render WAV to library, or Render MP3/FLAC/OGG to library for the mastered copy, to save the result; Download WAV gives a direct file. Finished tracks appear in the Rendered music panel with Open in Audio Editor and Download buttons. Render stems creates one WAV per active track (stems are WAV only). Download MIDI writes a 5-track Standard MIDI file from the expanded arrangement with straight timing.',
        tip: 'Long arrangements take a little longer to render. Rendering happens locally in the browser; nothing is sent to an external service.',
      },
      {
        title: 'Read what is playing in the Now Playing bar and local API',
        body: 'The Now Playing bar sits under the top bar on every page. While music plays it shows NOW PLAYING — the track title — FROM where it plays — WHAT it is, for example "Trap beat — from Music Studio · Beat Factory — Generated beat · 140 BPM", with the playing time and a Stop button that stops that player. It follows Music Studio (Patterns arrangement, Beat Factory loop, Song Maker song, Synth Lab loop and the Rendered music player), Audio Editor files and results, Asset Library audio previews, Music Video Studio song preview and Caption Studio audio. On Windows 10 and 11 it also detects music playing in other apps on this PC through Windows media controls (SMTC): Spotify, YouTube and web players in Edge, Chrome, Firefox or other browsers, VLC, Media Player and other apps that publish a media session. Those entries show the app as FROM, Browser media or App media as WHAT, plus artist and album when the app gives them, a red device chip and no Stop button. MODUS playback keeps priority; when a MODUS player stops, the bar shows the device track that is still playing. Apps must publish a media session to Windows; silent apps and apps without media controls cannot be detected. When nothing plays it reads "Now Playing — Nothing playing". Local tools can read the local API: GET /api/now-playing returns nowPlaying (the MODUS studio track or the active device track), studio, device, deviceSupported and deviceError. The studio sends playback changes to POST /api/now-playing, and DELETE /api/now-playing clears it. The state is kept in memory only and is not written to the database.',
        tip: 'The Now Playing bar follows real playback. If you pause or stop a studio player, the bar goes back to any music still playing in another app. Device detection works on Windows only and needs an app that publishes a Windows media session.',
      },
    ],
    related: ['audio-editor', 'music-video', 'captions', 'ai-models-setup'],
  },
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
    related: ['music-studio', 'captions', 'music-video', 'troubleshooting'],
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
        body: 'Select a video asset, choose your style and press Burn captions into MP4. MODUS renders a new MP4 (H.264 + AAC) with FFmpeg libass, shows cue count and output size, and saves the captioned video to the library with a Download button, an Open Video Editor shortcut and a Render Center link. Audio assets cannot show burned-in text; export SRT/VTT for those instead.',
        tip: 'You can also get a quick caption pass in Video Editor → AI Edit → Transcribe + add captions (Whisper), which adds editable title clips to the timeline.',
      },
    ],
    related: ['music-video', 'video-editor', 'ai-edit', 'ai-models-setup'],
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
        body: 'Open the finished file from the result card or library, or send it onward: open Social Publisher to prepare a post for connected platforms, use Caption Studio to add subtitles, or put the video on the Video Editor timeline for extra overlays, titles and trims.',
      },
    ],
    related: ['music-studio', 'captions', 'platforms', 'video-editor'],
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
    related: ['long-videos', 'ai-models-setup', 'image-design-photo', 'music-studio'],
  },
  {
    id: 'streaming-studio',
    title: 'Streaming Studio: OBS-style scenes, filters, Studio Mode, widgets, multistream and recording',
    category: 'Video & AI editing',
    summary: 'Build scenes, arrange sources on the program canvas, add real video and audio filters, mix audio, use Studio Mode and Multiview, trigger Alert and Goal widgets, and go live to up to six RTMP targets at once or record to the Asset Library.',
    readMinutes: 10,
    steps: [
      {
        title: 'Open Streaming Studio',
        body: 'Open the top command deck, choose Produce and then Streaming Studio (or go to /streaming). The page has an OBS-style menu bar (File, View, Profile, Tools, Help) and three columns: Scenes, Sources and Filters on the left; Studio Mode preview and the 16:9 program canvas in the center; Controls, Source properties, Multistream, Widgets, Stats, Audio mixer and Output settings on the right. Only one stream or recording runs at a time. The studio stays alive when you switch to another MODUS tab, so a live stream or recording keeps going until you press Stop, but closing or reloading the browser tab ends the session.',
        tip: 'This is an original studio with an OBS- and Streamlabs-style workflow, not a copy of their code or binary plugins. Stream keys stay in this browser. Platform chat and real platform alert webhooks are not connected.',
      },
      {
        title: 'Create and switch scenes',
        body: 'A new setup starts with two scenes, Main (with an Alert Box and a title) and Starting Soon. Press the + button in Scenes to create another, edit the scene name under the list, or use Duplicate and Delete. Every scene has its own sources. Normally a scene click switches the Program with the selected transition (Cut, Fade, Wipe or Slide; duration from 0.1 to 2 seconds). With Studio Mode on, a scene click loads Preview instead: edit it, check the Preview canvas, then press Transition → Program (hotkey P). Red PROGRAM and amber PREVIEW badges show the role of each scene.',
      },
      {
        title: 'Add sources',
        body: 'Select a scene and press Add source. Screen / window opens the browser share picker: tick Share system audio to capture desktop sound too, and use a full screen or a single window. Webcam asks for camera permission. Image picks an image or animated GIF from the Asset Library. Video file picks a library video; it loops in the scene and can send its own audio to the mixer. Text adds a styled text overlay. Color source adds a solid OBS-style color layer. Alert Box and Goal Bar add native Streamlabs-style widgets. Screen and webcam captures need a click each session because browsers do not allow automatic capture; a screen share can be stopped from the browser share bar and started again from the source status in Source properties.',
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
        tip: 'Projector opens a dialog: choose Program or Preview (Studio Mode), pick a screen, then open a pop-out window in full screen or use This window · full screen. Press Esc or Exit projector to return to Streaming Studio.',
      },
      {
        title: 'Trigger Streamlabs-style widgets',
        body: 'The Widgets & Alerts dock adds native Alert Box and Goal Bar sources and triggers local test alerts (Follow, Sub, Tip, Raid). A test alert draws a real animated alert for 5 seconds in the Program Alert Box; if the Program scene has no Alert Box, one is added automatically. The Alert Box is invisible when idle. Select a Goal Bar source to set its label, prefix, current value, target and accent color; it redraws live on the canvas. The Event log lists recent triggers in this session.',
        tip: 'Twitch, YouTube and Streamlabs webhooks are not connected. These buttons are local triggers, not live platform events.',
      },
      {
        title: 'Check plugin capabilities',
        body: 'Open Filters → Capabilities or Tools → Plugin capabilities. The panel lists the native video and audio filters that run in this browser, checks FFmpeg tee support for multistreaming, and scans standard OBS Studio and Streamlabs folders read-only. Detected DLL, SO and dylib files are shown with size for information only: a browser page cannot load or execute OBS binary plugins, and this studio does not claim otherwise. Rescan folders refreshes the report without installing or running anything.',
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
        body: 'Press Stop to end the session. MODUS drains the queued media, closes all RTMP outputs and saves the recording. The result card shows whether the stream ended cleanly or with an error, plus the saved file when recording was on. If the encoder speed is below 1.0×, lower the resolution, frame rate or bitrate, or choose NVIDIA NVENC. If one target fails during a multistream, the others keep running. If the primary fails, read the error message (it names the host without the stream key), check the URL, port and key, then try again. Record-only mode works without an RTMP target. Still not included: platform chat, donations, real platform alert webhooks and OBS binary plugin loading.',
      },
    ],
    related: ['video-editor', 'platforms', 'troubleshooting', 'quick-start'],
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
        body: 'Run any OpenAI-compatible chat server (Ollama, llama.cpp server, LM Studio) and load a model. In Settings → General enter the base URL (for example http://127.0.0.1:11434/v1) and the exact model tag the server expects. For remote servers that need a key, put MODUS_LLM_API_KEY in .env and restart the server. The LLM improves Creative Core wording, picks AI Edit plan parameters, and translates captions. If it is missing or fails, built-in rules still work.',
      },
      {
        title: 'Connect Whisper for automatic captions',
        body: 'Run a Whisper-compatible transcription server such as faster-whisper-server, whisper.cpp server or Speaches. In Settings → Connectors enter the Whisper URL and model name, then press Test connections. Caption Studio → Auto transcribe (Whisper) and Video Editor → AI Edit → Transcribe + add captions (Whisper) use this endpoint. Without it, import SRT/VTT files or use Caption Studio by hand; no transcription is simulated.',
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
        body: 'Twitch does not offer general video publishing to third-party apps, so a Twitch post always uses the Export kit for manual upload. You can still connect Twitch and import your clips: create an app at dev.twitch.tv/console/apps, set the Twitch Redirect URI shown in MODUS as the OAuth redirect URL, add TWITCH_CLIENT_ID, TWITCH_CLIENT_SECRET and TWITCH_CHANNEL_LOGIN to .env, restart MODUS, press Connect Twitch and approve. The Twitch clip import panel lists recent clips from your channel; press Import to download a clip as a library asset for Auto Clipper, Video Editor or Music Video. The Import stream recordings panel lists your past broadcasts (VODs) with the official Get Videos endpoint (type=archive). Listing needs the channel login; official clip downloads need the signed-in Twitch account to have clip management rights on that channel (scopes channel:manage:clips and editor:manage:clips).',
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
        body: 'If Image Studio shows ComfyUI as not connected, Video Generation cannot use ComfyUI, or AI Edit and Caption Studio report no LLM or Whisper endpoint, open Settings → Connectors, check URL and model, press Test connections, and make sure the local server is running. Built-in rules and local analysis still work; nothing is faked.',
      },
      {
        title: 'No audio, microphone or browser storage problems',
        body: 'Browsers block audio until you click Play or interact with the page; press Play again and check the system output device. Microphone recording needs browser permission and a secure page (http://127.0.0.1 and *.localhost such as http://modus-studio.localhost:8787 are accepted). Music Studio browser slots and the 3D autosave live in this browser only: use Save to library or Export file to keep them. Clearing site data removes browser slots.',
      },
      {
        title: 'Reset or recover the workspace',
        body: 'Restore a backup first if you want your data back. To start completely fresh: stop the server, delete the data folder and start the server again; a local studio profile and the demo workspace are created again. This erases projects, assets, settings, credentials saved in the database and job history. To clear only the built front end, delete the dist folder and run bun run build again.',
      },
    ],
    related: ['quick-start', 'long-videos', 'platforms', 'ai-models-setup'],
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
