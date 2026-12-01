/** First-run spotlight tour: step content, seen-state and card placement. */

export const TOUR_KEY = 'branchboard.tour';

export type TourStep = {
  id: string;
  title: string;
  body: string;
  /** Wording for touch screens (≤700px) where it differs. */
  phoneBody?: string;
  /** Element to spotlight; none for a centered card over a dimmed screen. */
  target?: string;
  /** Steps inside the sidebar open the phone navigation drawer first. */
  area?: 'sidebar';
  /** Pill-shaped targets (buttons, single-row bars) get a pill-shaped spotlight. */
  pill?: boolean;
};

export const tourSteps: TourStep[] = [
  {
    id: 'welcome',
    title: 'Welcome to BranchBoard',
    body: 'A canvas where every question becomes a card you can branch, compare and merge. Here is a one-minute look around.',
  },
  {
    id: 'sidebar',
    target: '.workspace-sidebar',
    area: 'sidebar',
    title: 'Your canvases',
    body: 'Start a new canvas, switch between canvases, and sort them into projects, folders and favorites.',
  },
  {
    id: 'search',
    target: '.header-search',
    pill: true,
    title: 'Search everything',
    body: 'Press Ctrl / ⌘ K to find cards, canvases and every command in one place.',
    phoneBody: 'Tap search to find cards, canvases and every command in one place.',
  },
  {
    id: 'canvas',
    target: '.canvas-area .react-flow',
    title: 'The canvas',
    body: 'Each question lives on its own card. Ask again from a card to branch it. Drag to pan, and double-click empty space to create something.',
  },
  {
    id: 'tools',
    target: '.board-tools',
    pill: true,
    title: 'Board tools',
    body: 'Add a conversation or a note, draw and annotate, or switch to text selection to copy from cards.',
  },
  {
    id: 'composer',
    target: '.message-bar',
    title: 'Ask here',
    body: 'Type a question, pick the model, and press Enter. With a card selected, your question branches from it.',
  },
  {
    id: 'view',
    target: '.view-controls',
    pill: true,
    title: 'View controls',
    body: 'Zoom, fit everything on screen, toggle the grid, and undo or redo.',
  },
  {
    id: 'appearance',
    target: '.sidebar-bottom button[aria-label="Settings"]',
    area: 'sidebar',
    pill: true,
    title: 'Make it yours',
    body: 'Pick a palette in Settings, or create your own colors for light and dark mode and save them under your own name.',
  },
  {
    id: 'models',
    target: '.sidebar-bottom button[aria-label="Models"]',
    area: 'sidebar',
    pill: true,
    title: 'Models',
    body: 'Add API keys for providers and choose which models appear in the message bar. Keys stay on the server, never in the browser.',
  },
  {
    id: 'help',
    target: '.sidebar-bottom button[aria-label="Tips & shortcuts"]',
    area: 'sidebar',
    pill: true,
    title: 'Tips & shortcuts',
    body: 'Keyboard shortcuts and a getting-started guide. You can replay this tour from here any time.',
  },
];

export function tourSeen() {
  try {
    return localStorage.getItem(TOUR_KEY) === 'done';
  } catch {
    // Without storage the tour cannot remember; do not show it on every load.
    return true;
  }
}

export function markTourSeen() {
  try {
    localStorage.setItem(TOUR_KEY, 'done');
  } catch {
    /* Storage unavailable: nothing to remember. */
  }
}

export type Box = { left: number; top: number; width: number; height: number };
export type Size = { width: number; height: number };

const MARGIN = 16;
const GAP = 16;

/** Put the card beside the spotlight where it fits (below, above, right, left), inside the viewport. */
export function placeCard(target: Box | null, card: Size, viewport: Size) {
  const clamp = (value: number, max: number) => Math.max(MARGIN, Math.min(value, max - MARGIN));
  const clampLeft = (left: number) => clamp(left, viewport.width - card.width);
  const clampTop = (top: number) => clamp(top, viewport.height - card.height);
  if (!target)
    return {
      left: clampLeft((viewport.width - card.width) / 2),
      top: clampTop((viewport.height - card.height) / 2),
    };
  const centerX = target.left + target.width / 2 - card.width / 2;
  const centerY = target.top + target.height / 2 - card.height / 2;
  const below = target.top + target.height + GAP;
  const above = target.top - GAP - card.height;
  const right = target.left + target.width + GAP;
  const left = target.left - GAP - card.width;
  if (below + card.height <= viewport.height - MARGIN)
    return { left: clampLeft(centerX), top: below };
  if (above >= MARGIN) return { left: clampLeft(centerX), top: above };
  if (right + card.width <= viewport.width - MARGIN) return { left: right, top: clampTop(centerY) };
  if (left >= MARGIN) return { left, top: clampTop(centerY) };
  // The target fills the screen (the canvas): float the card over its lower middle.
  return {
    left: clampLeft(centerX),
    top: clampTop(target.top + target.height - card.height - GAP * 2),
  };
}
