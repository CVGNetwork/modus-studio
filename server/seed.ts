import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { db, now, uid, json, SEED_DIR, logActivity } from './db';
import { createAssetFromPath } from './storage';
import { WORKFLOW_TEMPLATES } from './workflows';

export async function seedWorkspace(ownerId: string) {
  const existing = db.query('SELECT COUNT(*) AS n FROM assets').get() as { n: number };
  if (existing.n > 0) return;
  const ts = now();
  const folderId = (name: string) => {
    const id = uid('fld_');
    db.query('INSERT INTO folders (id, name, parent_id, created_at) VALUES (?, ?, NULL, ?)').run(id, name, ts);
    return id;
  };
  const fRefs = folderId('References');
  const fMusic = folderId('Music');
  const fFootage = folderId('Footage');
  const fGenerated = folderId('Generated');
  const fBrand = folderId('Brand');
  const fExports = folderId('Exports');

  const add = async (file: string, opts: any) => {
    const p = join(SEED_DIR, file);
    if (!existsSync(p)) return null;
    return await createAssetFromPath(p, { ...opts, ownerId, source: 'seed' });
  };

  const keyArt = await add('img/wasteland.jpg', { name: 'Wasteland Echoes — Key Art.jpg', folderId: fRefs, tags: ['key-art', 'wasteland', 'cover'], meta: { credit: 'Original procedural artwork, CVG Network Studios' } });
  const refA = await add('img/wasteland-a.jpg', { name: 'Ruined City — Scene Ref 01.jpg', folderId: fRefs, tags: ['reference', 'wasteland', 'city'], meta: { scene: 1 } });
  const refB = await add('img/wasteland-b.jpg', { name: 'Neon Alley — Scene Ref 02.jpg', folderId: fRefs, tags: ['reference', 'neon', 'alley'], meta: { scene: 2 } });
  const refC = await add('img/wasteland-c.jpg', { name: 'Emerald Skyline — Scene Ref 03.jpg', folderId: fRefs, tags: ['reference', 'city', 'neon'], meta: { scene: 3 } });
  const refD = await add('img/wasteland-d.jpg', { name: 'Signal Lost — Scene Ref 04.jpg', folderId: fRefs, tags: ['reference', 'horror', 'corridor'], meta: { scene: 4 } });
  const refE = await add('img/wasteland-e.jpg', { name: 'Afterglow — Scene Ref 05.jpg', folderId: fRefs, tags: ['reference', 'space', 'afterglow'], meta: { scene: 5 } });
  const avatar = await add('img/avatar.png', { name: 'Ranger Avatar — CVG.png', folderId: fBrand, tags: ['avatar', 'character', 'ranger'], meta: { preserve: 'character identity' } });
  const album = await add('img/album-cover.jpg', { name: 'Night Drive — Album Cover.jpg', folderId: fBrand, tags: ['album-cover', 'synthwave'], meta: { artwork: true } });
  const horror = await add('img/horror-poster.jpg', { name: 'Signal 13 — Poster.jpg', folderId: fBrand, tags: ['poster', 'horror'], meta: {} });
  const gaming = await add('img/gaming-thumb.jpg', { name: 'Battlestation — Thumbnail Background.jpg', folderId: fRefs, tags: ['gaming', 'thumbnail', 'background'], meta: {} });
  const space = await add('img/space.jpg', { name: 'Orbit — Key Art.jpg', folderId: fRefs, tags: ['space', 'key-art', 'reference'], meta: {} });
  const mark = await add('img/cvg-mark.png', { name: 'CVG Mark — Transparent Logo.png', folderId: fBrand, tags: ['logo', 'brand', 'transparent'], meta: { preserve: 'brand mark' } });
  const song = await add('audio/wasteland-echoes.mp3', { name: 'Wasteland Echoes — Master (100 BPM).mp3', folderId: fMusic, kind: 'audio', tags: ['music', 'synthwave', '100 bpm', 'master'], meta: { bpm: 100, bars: 16, key: 'A minor', ownership: 'Original composition generated locally for CVG Network Studios' } });
  const montage = await add('video/wasteland-montage.mp4', { name: 'Wasteland Echoes — Proof of Concept.mp4', folderId: fFootage, kind: 'video', tags: ['music-video', 'demo', 'procedural'], meta: { ownership: 'Original visuals and audio generated locally for CVG Network Studios' } });
  const gameplay = await add('video/gameplay-demo.mp4', { name: 'Gameplay Demo — Multi-scene Capture.mp4', folderId: fFootage, kind: 'video', tags: ['gameplay', 'capture', 'demo'], meta: { ownership: 'Demo capture generated locally for signal-based clipping tests' } });
  const captions = await add('subs/wasteland-sample.srt', { name: 'Wasteland Sample Captions.srt', folderId: fExports, kind: 'subtitle', tags: ['captions', 'srt'], meta: {} });

  const project = (name: string, description: string, type: string, status: string, accent: string, coverAssetId: string | null, meta: any) => {
    const id = uid('prj_');
    db.query('INSERT INTO projects (id, name, description, type, status, accent, owner_id, cover_asset_id, meta, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, name, description, type, status, accent, ownerId, coverAssetId, json(meta), ts, ts);
    return id;
  };

  const mvId = project(
    'Wasteland Echoes — Music Video',
    'Cinematic post-apocalyptic music video for the 100 BPM synth track. Build an original storyboard from the attached ranger avatar and scene references, sync cuts to the beat, and render the master.',
    'music-video', 'in_progress', '#ffb347', keyArt?.id || null,
    { style: 'Wasteland', palette: 'amber, rust, toxic teal and deep charcoal', audioAssetId: song?.id, avatarAssetId: avatar?.id, mode: 'cinematic' },
  );
  // Assign reference assets to the project and create its saved studio state.
  if (mvId) {
    for (const a of [refA, refB, refC, refD, refE, avatar, song, montage]) {
      if (a) db.query('UPDATE assets SET project_id = ? WHERE id = ?').run(mvId, a.id);
    }
    const scenes = [
      { id: 'scene-1', title: 'Opening signal', description: 'Wide establishing shot over the ruined city. Dust, amber sun, embers.', prompt: 'Wasteland wide establishing shot, ruined neon city at amber sunset, dust and embers, cinematic haze', style: 'Wasteland', seed: 'wasteland-1', assetId: refA?.id, motion: 'zoom-in', duration: 6.4, mood: 'intro' },
      { id: 'scene-2', title: 'Into the ruins', description: 'A hooded ranger walks through the abandoned streets as toxic haze drifts.', prompt: 'Wasteland hooded ranger walking through ruined city street, toxic teal haze, shafts of amber light', style: 'Wasteland', seed: 'wasteland-2', assetId: refB?.id, motion: 'pan-right', duration: 9.6, mood: 'verse' },
      { id: 'scene-3', title: 'The wasteland ranger', description: 'Hero close-up, visor glow, embers crossing the frame.', prompt: 'Wasteland hero portrait, hooded ranger with neon green visor, embers, dramatic rim light', style: 'Wasteland', seed: 'wasteland-3', assetId: avatar?.id, motion: 'zoom-in', duration: 9.6, mood: 'build' },
      { id: 'scene-4', title: 'Signal lost', description: 'Silence before the drop. A dead control room, teal monitors, fog on the floor.', prompt: 'Horror corridor, abandoned control room, teal monitors glowing in fog, dust in a single light beam', style: 'Horror', seed: 'wasteland-4', assetId: refD?.id, motion: 'pan-left', duration: 6.4, mood: 'breakdown' },
      { id: 'scene-5', title: 'Drop / full impact', description: 'Emerald neon floods the skyline. Fast cuts and maximum energy.', prompt: 'Neon cyberpunk city skyline, emerald neon explosion, rain, dynamic low angle', style: 'Neon Noir', seed: 'wasteland-5', assetId: refC?.id, motion: 'zoom-out', duration: 12.1, mood: 'drop' },
      { id: 'scene-6', title: 'Afterglow', description: 'A quiet horizon and a final wide frame. Fade to black.', prompt: 'Space nebula and ringed planet above a quiet horizon, lone astronaut, deep cosmos, afterglow', style: 'Cosmic', seed: 'wasteland-6', assetId: refE?.id || space?.id, motion: 'zoom-in', duration: 9.6, mood: 'outro' },
    ];
    const meta = { style: 'Wasteland', palette: 'amber, rust, toxic teal and deep charcoal', audioAssetId: song?.id, avatarAssetId: avatar?.id, mode: 'cinematic', studioState: { scenes, audioAssetId: song?.id, aspect: '16:9', mode: 'cinematic', title: 'Wasteland Echoes', bpm: 100, projectName: 'Wasteland Echoes — Music Video' } };
    db.query('UPDATE projects SET meta = ? WHERE id = ?').run(json(meta), mvId);
  }
  const designId = project(
    'CVG Channel Rebrand — December',
    'New thumbnail system, channel banner and social kit for the CVG gaming channel. Use the preserved CVG mark and battlestation background to build a bold 1280×720 thumbnail.',
    'design', 'in_progress', '#ff2333', gaming?.id || null,
    { style: 'Neon Noir', studioState: { canvas: 'yt-thumb', baseAssetId: gaming?.id || null, logoAssetId: mark?.id || null, headlinAssetId: avatar?.id || null, prompt: 'CVG channel rebrand thumbnail, neon green esports battlestation, bold headline' } },
  );
  if (designId) {
    for (const a of [gaming, mark, avatar]) if (a) db.query('UPDATE assets SET project_id = ? WHERE id = ?').run(designId, a.id);
  }
  const musicId = project(
    'Night Drive — Single Artwork',
    'Synthwave single release. Album cover, looped canvas visual and vertical lyric clip for the 120 BPM mix.',
    'music', 'review', '#ff7a3d', album?.id || null,
    { style: 'Retro Synth', studioState: { prompt: 'Retro synthwave album cover, eclipse sun, chrome mountains, neon grid sunset', style: 'Retro Synth' } },
  );
  if (musicId) for (const a of [album, horror]) if (a) db.query('UPDATE assets SET project_id = ? WHERE id = ?').run(musicId, a.id);
  const clipsId = project(
    'Twitch Highlights — December',
    'Auto-clip the multi-scene gameplay capture into vertical shorts. Run signal-based highlight detection, then review and approve each candidate.',
    'clips', 'in_progress', '#ff3b4a', gameplay?.id || null,
    { studioState: { videoAssetId: gameplay?.id || null, profile: 'fps' } },
  );
  if (clipsId && gameplay) db.query('UPDATE assets SET project_id = ? WHERE id = ?').run(clipsId, gameplay.id);

  // Reusable workflow templates
  for (const tpl of WORKFLOW_TEMPLATES) {
    let nodes = tpl.nodes;
    if (tpl.name.startsWith('Voice cleanup') && song) {
      nodes = nodes.map((n) => (n.type === 'input' ? { ...n, config: { ...(n.config || {}), assetId: song.id } } : n));
    }
    db.query('INSERT INTO workflows (id, name, description, nodes, edges, owner_id, is_template, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)').run(
      uid('wf_'), tpl.name, tpl.description, json(nodes), json(tpl.edges.map((e, i) => ({ ...e, id: `e${i}` }))), ownerId, ts, ts,
    );
  }
  // Draft social post for the proof-of-concept video
  if (montage) {
    db.query('INSERT INTO posts (id, title, description, hashtags, platforms, asset_id, thumb_asset_id, status, user_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      uid('post_'), 'Wasteland Echoes — Official Visualiser',
      'The signal survived. Wasteland Echoes is the first original music video production from CVG Network Studios, built end-to-end inside MODUS.',
      json(['#WastelandEchoes', '#CVGNetwork', '#Synthwave', '#MusicVideo', '#MODUS']),
      json(['youtube', 'tiktok', 'instagram']), montage.id, keyArt?.id || null, 'draft', ownerId, ts, ts,
    );
  }
  logActivity(ownerId, 'workspace.setup', 'Local studio workspace created.');
}
