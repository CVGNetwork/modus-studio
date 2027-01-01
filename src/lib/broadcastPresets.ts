// Scene collection templates for MODUS Broadcast Studio.
// Every preset creates real scenes and sources that render in the canvas and output.
import { newId, newSource, textSource, type StreamScene, type StreamSource } from './streaming';

export type BroadcastPreset = {
  id: string;
  name: string;
  description: string;
  scenes: () => StreamScene[];
};

function scene(name: string, sources: StreamSource[]): StreamScene {
  return { id: newId('scene'), name, sources };
}

function title(name: string, text: string, x: number, y: number, w: number, h: number, extra: Partial<StreamSource> = {}): StreamSource {
  return textSource({
    name,
    text,
    x, y, w, h,
    fontSize: extra.fontSize ?? 64,
    ...extra,
  });
}

function bg(color: string, name = 'Background'): StreamSource {
  return newSource('color', { name, backgroundColor: color, x: 0, y: 0, w: 1, h: 1 });
}

function alert(x = 0.24, y = 0.06, w = 0.52, h = 0.2): StreamSource {
  return newSource('alert', { name: 'Alert Box', x, y, w, h });
}

function goal(label = 'Follower Goal', x = 0.18, y = 0.05, w = 0.64, h = 0.085): StreamSource {
  return newSource('goal', { name: 'Goal Bar', widgetLabel: label, x, y, w, h });
}

function countdown(name = 'Countdown', label = 'Starting in', seconds = 300, x = 0.3, y = 0.52, w = 0.4, h = 0.16): StreamSource {
  return newSource('countdown', { name, widgetLabel: label, widgetTarget: seconds, x, y, w, h });
}

function display(x = 0, y = 0, w = 1, h = 1): StreamSource {
  return newSource('display', { name: 'Screen / window', x, y, w, h });
}

function camera(name = 'Webcam', x = 0.7, y = 0.66, w = 0.27, h = 0.27): StreamSource {
  return newSource('camera', { name, x, y, w, h });
}

function startingSoonScene(minutes = 5): StreamScene {
  return scene('Starting Soon', [
    alert(),
    title('Starting soon title', 'STARTING SOON', 0.12, 0.22, 0.76, 0.2, {
      fontSize: 120, fontFamily: 'Bebas Neue', fontWeight: 400, backgroundColor: '#0a0a0a', backgroundOpacity: 0.9,
    }),
    countdown('Countdown', 'Stream starts in', minutes * 60, 0.32, 0.48, 0.36, 0.16),
    title('Subtitle', 'Grab a drink and get comfortable', 0.2, 0.69, 0.6, 0.08, {
      fontSize: 38, fontWeight: 500, color: '#ff5b66', backgroundColor: '#0a0a0a', backgroundOpacity: 0,
    }),
    goal('Follower Goal', 0.2, 0.84, 0.6, 0.08),
  ]);
}

function brbScene(label = 'BE RIGHT BACK', minutes = 5): StreamScene {
  return scene('Be Right Back', [
    bg('#0b0b12'),
    title('BRB title', label, 0.1, 0.26, 0.8, 0.2, {
      fontSize: 124, fontFamily: 'Bebas Neue', fontWeight: 400, backgroundColor: '#0b0b12', backgroundOpacity: 0,
    }),
    countdown('Countdown', 'Back in', minutes * 60, 0.32, 0.52, 0.36, 0.16),
    title('BRB subtitle', 'The stream will continue shortly', 0.2, 0.74, 0.6, 0.08, {
      fontSize: 34, fontWeight: 500, color: '#ff5b66', backgroundColor: '#0b0b12', backgroundOpacity: 0,
    }),
  ]);
}

function endingScene(): StreamScene {
  return scene('Ending', [
    bg('#0b0b12'),
    title('Ending title', 'THANKS FOR WATCHING', 0.08, 0.26, 0.84, 0.2, {
      fontSize: 112, fontFamily: 'Bebas Neue', fontWeight: 400, backgroundColor: '#0b0b12', backgroundOpacity: 0,
    }),
    title('Ending subtitle', 'Follow to catch the next stream', 0.2, 0.5, 0.6, 0.09, {
      fontSize: 38, fontWeight: 500, color: '#ff5b66', backgroundColor: '#0b0b12', backgroundOpacity: 0,
    }),
    goal('Follower Goal', 0.2, 0.78, 0.6, 0.085),
    alert(),
  ]);
}

export const BROADCAST_PRESETS: BroadcastPreset[] = [
  {
    id: 'gaming',
    name: 'Gaming',
    description: 'Gameplay scene with screen capture, webcam, alerts and goal bar, plus Starting Soon, Be Right Back and Ending.',
    scenes: () => [
      scene('Gameplay', [
        alert(),
        display(),
        camera('Webcam', 0.72, 0.68, 0.26, 0.26),
        title('Game label', 'LIVE GAMEPLAY', 0.03, 0.88, 0.34, 0.085, {
          fontSize: 40, align: 'left', backgroundColor: '#0b0b12', backgroundOpacity: 0.82,
        }),
        goal('Follower Goal', 0.63, 0.04, 0.34, 0.07),
      ]),
      startingSoonScene(),
      brbScene(),
      endingScene(),
    ],
  },
  {
    id: 'just-chatting',
    name: 'Just Chatting',
    description: 'Full camera layout with alerts and goal bar, a full-screen camera scene and a Be Right Back scene.',
    scenes: () => [
      scene('Just Chatting', [
        alert(),
        bg('#0d0d14'),
        camera('Webcam', 0.16, 0.06, 0.68, 0.74),
        title('Stream title', 'Good to see you', 0.2, 0.82, 0.6, 0.09, {
          fontSize: 46, backgroundColor: '#0b0b12', backgroundOpacity: 0.72,
        }),
        goal('Follower Goal', 0.2, 0.92, 0.6, 0.06),
      ]),
      scene('Full Camera', [
        alert(),
        camera('Webcam', 0.08, 0.06, 0.84, 0.82),
        goal('Follower Goal', 0.24, 0.9, 0.52, 0.07),
      ]),
      brbScene(),
    ],
  },
  {
    id: 'starting-soon',
    name: 'Starting Soon',
    description: 'A title screen with the live Countdown Timer, a follower goal and an alert box ready before you go live.',
    scenes: () => [startingSoonScene()],
  },
  {
    id: 'brb',
    name: 'Be Right Back',
    description: 'A short break screen with the live Countdown Timer and a message for your viewers.',
    scenes: () => [brbScene()],
  },
  {
    id: 'intermission',
    name: 'Intermission',
    description: 'Break screen with a 10 minute Countdown Timer, subtitle, follower goal and alert box.',
    scenes: () => [{ ...brbScene('INTERMISSION', 10), name: 'Intermission' }],
  },
  {
    id: 'ending',
    name: 'Ending',
    description: 'A thank-you screen with a follower goal and alert box for your outro.',
    scenes: () => [endingScene()],
  },
  {
    id: 'podcast',
    name: 'Podcast',
    description: 'Two camera seats with name labels, a title bar and intro countdown.',
    scenes: () => [
      scene('Podcast', [
        alert(),
        bg('#0d0d14'),
        camera('Host camera', 0.04, 0.1, 0.44, 0.68),
        camera('Guest camera', 0.52, 0.1, 0.44, 0.68),
        title('Host name', 'HOST', 0.06, 0.8, 0.4, 0.08, { fontSize: 38, backgroundColor: '#0b0b12', backgroundOpacity: 0.8 }),
        title('Guest name', 'GUEST', 0.54, 0.8, 0.4, 0.08, { fontSize: 38, backgroundColor: '#0b0b12', backgroundOpacity: 0.8 }),
        title('Show title', 'THE PODCAST', 0.24, 0.02, 0.52, 0.07, {
          fontSize: 42, fontFamily: 'Bebas Neue', backgroundColor: '#0b0b12', backgroundOpacity: 0,
        }),
      ]),
      scene('Podcast Intro', [
        bg('#0b0b12'),
        title('Intro title', 'THE PODCAST', 0.12, 0.24, 0.76, 0.22, {
          fontSize: 120, fontFamily: 'Bebas Neue', fontWeight: 400, backgroundColor: '#0b0b12', backgroundOpacity: 0,
        }),
        countdown('Countdown', 'Starts in', 60, 0.32, 0.56, 0.36, 0.16),
      ]),
    ],
  },
  {
    id: 'interviews',
    name: 'Interviews',
    description: 'Remote or local interview layout with two camera seats, question labels and an intro screen.',
    scenes: () => [
      scene('Interview', [
        alert(),
        bg('#0b0b12'),
        camera('Interviewer', 0.03, 0.08, 0.46, 0.72),
        camera('Guest', 0.51, 0.08, 0.46, 0.72),
        title('Interviewer name', 'Interviewer', 0.05, 0.82, 0.42, 0.08, { fontSize: 34, backgroundColor: '#0b0b12', backgroundOpacity: 0.8 }),
        title('Guest name', 'Guest', 0.53, 0.82, 0.42, 0.08, { fontSize: 34, backgroundColor: '#0b0b12', backgroundOpacity: 0.8 }),
      ]),
      scene('Interview Intro', [
        bg('#0b0b12'),
        title('Intro title', 'LIVE INTERVIEW', 0.1, 0.3, 0.8, 0.2, {
          fontSize: 112, fontFamily: 'Bebas Neue', fontWeight: 400, backgroundColor: '#0b0b12', backgroundOpacity: 0,
        }),
        countdown('Countdown', 'Starting in', 120, 0.32, 0.56, 0.36, 0.16),
      ]),
    ],
  },
  {
    id: 'tutorials',
    name: 'Tutorials',
    description: 'Screen capture with a webcam corner, topic title and alerts, plus a Starting Soon screen.',
    scenes: () => [
      scene('Tutorial', [
        alert(),
        display(),
        camera('Presenter', 0.74, 0.7, 0.23, 0.23),
        title('Topic title', 'HOW TO', 0.03, 0.05, 0.4, 0.085, {
          fontSize: 42, align: 'left', backgroundColor: '#0b0b12', backgroundOpacity: 0.84,
        }),
      ]),
      startingSoonScene(3),
    ],
  },
  {
    id: 'screen-recording',
    name: 'Screen Recording',
    description: 'A clean full-screen capture scene for recording and a screen-plus-camera scene for commentary.',
    scenes: () => [
      scene('Screen Recording', [display()]),
      scene('Screen + Camera', [
        display(),
        camera('Webcam', 0.75, 0.72, 0.22, 0.22),
      ]),
    ],
  },
  {
    id: 'music-production',
    name: 'Music Production',
    description: 'Studio screen capture with camera, session label, alerts and a follower goal.',
    scenes: () => [
      scene('Studio Session', [
        alert(),
        display(),
        camera('Studio camera', 0.73, 0.69, 0.24, 0.24),
        title('Session label', 'LIVE SESSION', 0.03, 0.88, 0.36, 0.08, {
          fontSize: 38, align: 'left', backgroundColor: '#0b0b12', backgroundOpacity: 0.82,
        }),
        goal('Follower Goal', 0.63, 0.04, 0.34, 0.07),
      ]),
      scene('Now Playing', [
        bg('#0b0b12'),
        title('Now playing label', 'NOW PLAYING', 0.14, 0.26, 0.72, 0.18, {
          fontSize: 104, fontFamily: 'Bebas Neue', fontWeight: 400, backgroundColor: '#0b0b12', backgroundOpacity: 0,
        }),
        title('Track title', 'Track title', 0.2, 0.52, 0.6, 0.1, {
          fontSize: 46, color: '#ff5b66', backgroundColor: '#0b0b12', backgroundOpacity: 0,
        }),
        goal('Follower Goal', 0.2, 0.78, 0.6, 0.085),
      ]),
    ],
  },
  {
    id: 'vtubing',
    name: 'VTubing',
    description: 'Avatar capture layout with a backdrop, alerts, goal bar and a Starting Soon scene. Connect an avatar app through a virtual camera or webcam source.',
    scenes: () => [
      scene('Avatar Live', [
        alert(),
        bg('#10101a'),
        camera('Avatar capture', 0.22, 0.04, 0.56, 0.84),
        title('Avatar name', 'VTuber', 0.34, 0.89, 0.32, 0.075, {
          fontSize: 38, backgroundColor: '#0b0b12', backgroundOpacity: 0.8,
        }),
        goal('Follower Goal', 0.04, 0.05, 0.3, 0.075),
      ]),
      startingSoonScene(),
    ],
  },
  {
    id: 'presentations',
    name: 'Presentations',
    description: 'Slide capture with a presenter camera, topic label and a Q&A layout with alert box.',
    scenes: () => [
      scene('Presentation', [
        display(),
        camera('Presenter', 0.77, 0.72, 0.2, 0.22),
        title('Topic label', 'PRESENTATION', 0.03, 0.05, 0.42, 0.075, {
          fontSize: 38, align: 'left', backgroundColor: '#0b0b12', backgroundOpacity: 0.84,
        }),
      ]),
      scene('Q&A', [
        alert(),
        bg('#0b0b12'),
        camera('Presenter', 0.24, 0.08, 0.52, 0.72),
        title('Q&A label', 'Q & A', 0.3, 0.83, 0.4, 0.1, {
          fontSize: 54, backgroundColor: '#0b0b12', backgroundOpacity: 0,
        }),
      ]),
    ],
  },
  {
    id: 'custom',
    name: 'Custom Productions',
    description: 'A clean starter scene with a title, alert box, goal bar and countdown so you can build any show.',
    scenes: () => [
      scene('Main', [
        alert(),
        bg('#0d0d14'),
        title('Title', 'MODUS LIVE', 0.08, 0.73, 0.5, 0.16, {
          fontSize: 92, align: 'left', backgroundColor: '#ff2333', backgroundOpacity: 0.95,
        }),
        countdown('Countdown', 'Starting in', 300, 0.56, 0.72, 0.36, 0.16),
        goal('Follower Goal', 0.3, 0.05, 0.4, 0.08),
      ]),
      startingSoonScene(5),
    ],
  },
];

export function broadcastPresetById(id: string): BroadcastPreset | undefined {
  return BROADCAST_PRESETS.find((p) => p.id === id);
}

