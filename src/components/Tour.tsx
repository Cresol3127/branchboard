import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GitBranch, X } from 'lucide-react';
import { placeCard, tourSteps, type Box, type TourStep } from '../tour';
import { useIsPresent, useReducedMotion } from './Motion';

const PAD = 8;
const EDGE = 2;
/** Give up on a target that has not appeared after this many frames and skip its step. */
const MISSING_FRAMES = 40;

function findTarget(selector: string) {
  for (const element of document.querySelectorAll<HTMLElement>(selector)) {
    if (element.closest('[inert]')) continue;
    const rect = element.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return rect;
  }
  return null;
}

const same = (a: Box | null, b: Box | null) =>
  a === b ||
  (!!a &&
    !!b &&
    Math.abs(a.left - b.left) < 0.5 &&
    Math.abs(a.top - b.top) < 0.5 &&
    Math.abs(a.width - b.width) < 0.5 &&
    Math.abs(a.height - b.height) < 0.5);

export function Tour({
  hasProvider,
  onArea,
  onConnect,
  onClose,
}: {
  hasProvider: boolean;
  /** Called before each step so the app can open (or close) the phone navigation drawer. */
  onArea: (area: TourStep['area']) => void;
  onConnect: () => void;
  onClose: () => void;
}) {
  const present = useIsPresent();
  const reduce = useReducedMotion();
  const titleId = useId();
  const bodyId = useId();
  const [index, setIndex] = useState(0);
  const [spot, setSpot] = useState<Box | null>(null);
  const [card, setCard] = useState({ width: 340, height: 200 });
  const [viewport, setViewport] = useState({ width: innerWidth, height: innerHeight });
  const direction = useRef(1);
  const cardRef = useRef<HTMLElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const area = useRef(onArea);
  area.current = onArea;
  const close = useRef(onClose);
  close.current = onClose;
  const live = useRef(present);
  live.current = present;
  // Setup: the dimming lifts so the Models panel can be used; the tour waits for a connection.
  const [setup, setSetup] = useState(false);
  const [connected, setConnected] = useState(false);
  const setupRef = useRef(setup);
  setupRef.current = setup;
  const step = tourSteps[index];
  const last = index === tourSteps.length - 1;

  // Return focus to wherever it was before the tour.
  useLayoutEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    return () => {
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  useLayoutEffect(() => area.current(setup ? undefined : step.area), [setup, step.area]);
  useEffect(() => () => area.current(undefined), []);

  // Follow the target every frame: drawers slide, panels resize and the canvas re-lays out.
  useEffect(() => {
    let frame = 0;
    let missing = 0;
    const tick = () => {
      if (setupRef.current) {
        frame = requestAnimationFrame(tick);
        return;
      }
      const box = step.target ? findTarget(step.target) : null;
      if (step.target && !box && ++missing > MISSING_FRAMES) {
        const next = index + direction.current;
        if (next < 0 || next >= tourSteps.length) close.current();
        else setIndex(next);
        return;
      }
      // Pad the target, but keep the ring on screen for edge-to-edge areas like the sidebar.
      const padded = box && {
        left: Math.max(EDGE, box.left - PAD),
        top: Math.max(EDGE, box.top - PAD),
        width: Math.min(innerWidth - EDGE, box.right + PAD) - Math.max(EDGE, box.left - PAD),
        height: Math.min(innerHeight - EDGE, box.bottom + PAD) - Math.max(EDGE, box.top - PAD),
      };
      if (!step.target || box) setSpot((old) => (same(old, padded) ? old : padded));
      const element = cardRef.current;
      if (element)
        setCard((old) =>
          old.width === element.offsetWidth && old.height === element.offsetHeight
            ? old
            : { width: element.offsetWidth, height: element.offsetHeight },
        );
      setViewport((old) =>
        old.width === innerWidth && old.height === innerHeight
          ? old
          : { width: innerWidth, height: innerHeight },
      );
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [index, step.target]);

  useEffect(() => {
    if (present && !setup) primary.current?.focus({ preventScroll: true });
  }, [index, present, setup]);

  // A saved key resumes the tour on the step after Models.
  useEffect(() => {
    if (!setup || !hasProvider) return;
    setSetup(false);
    setConnected(true);
    direction.current = 1;
    setIndex((current) => Math.min(current + 1, tourSteps.length - 1));
  }, [hasProvider, setup]);

  const go = (delta: number) => {
    const next = index + delta;
    direction.current = delta < 0 ? -1 : 1;
    if (next >= tourSteps.length) close.current();
    else if (next >= 0) setIndex(next);
  };
  const goRef = useRef(go);
  goRef.current = go;

  // The tour is modal: app shortcuts stay quiet, and Tab cycles inside the card.
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (!live.current || setupRef.current) return;
      if (event.key === 'Escape') close.current();
      else if (event.key === 'ArrowRight') goRef.current(1);
      else if (event.key === 'ArrowLeft') goRef.current(-1);
      else if (event.key === 'Tab') {
        const buttons = [...(cardRef.current?.querySelectorAll('button') ?? [])];
        if (!buttons.length) return;
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next = event.shiftKey
          ? at <= 0
            ? buttons.length - 1
            : at - 1
          : at === buttons.length - 1
            ? 0
            : at + 1;
        buttons[next].focus();
      } else if (event.key === 'Enter' || event.key === ' ') {
        // Let the focused card button activate; nothing else on the page may react.
        if (cardRef.current?.contains(document.activeElement)) {
          event.stopImmediatePropagation();
          return;
        }
      } else {
        event.stopImmediatePropagation();
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);

  const position = placeCard(spot, card, viewport);
  const counted = tourSteps.length - 1;
  const connect = step.id === 'models' && !hasProvider;
  if (setup)
    return createPortal(
      <div className="tour" data-setup data-present={present}>
        <section className="tour-card tour-setup" aria-labelledby={titleId}>
          <div className="tour-content">
            <h2 id={titleId}>Connect a model</h2>
            <p className="tour-body">
              In Models, choose a provider, paste its API key and save. The tour continues once it
              connects.
            </p>
            <p className="tour-waiting" role="status">
              <span aria-hidden="true" />
              Waiting for a connected model
            </p>
          </div>
          <div className="tour-actions">
            <button type="button" className="text-button" onClick={() => close.current()}>
              Skip tour
            </button>
            <span className="tour-spacer" />
            <button type="button" className="tour-tonal" onClick={() => setSetup(false)}>
              Back to tour
            </button>
          </div>
        </section>
      </div>,
      document.body,
    );
  return createPortal(
    <div
      className="tour"
      data-present={present}
      data-step={step.id}
      data-reduced-motion={reduce || undefined}
    >
      <div
        className="tour-spotlight"
        data-pill={step.pill || undefined}
        data-empty={!spot || undefined}
        aria-hidden="true"
        style={
          spot
            ? { left: spot.left, top: spot.top, width: spot.width, height: spot.height }
            : { left: viewport.width / 2, top: viewport.height / 2, width: 0, height: 0 }
        }
      />
      <section
        ref={cardRef}
        className="tour-card"
        data-welcome={index === 0 || undefined}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        style={{ left: position.left, top: position.top }}
      >
        {index > 0 && (
          <button
            type="button"
            className="tour-close"
            aria-label="Close tour"
            title="Close tour"
            onClick={() => close.current()}
          >
            <X size={20} aria-hidden />
          </button>
        )}
        <div className="tour-content" key={step.id}>
          {index === 0 && (
            <span className="tour-mark" aria-hidden="true">
              <GitBranch size={30} />
            </span>
          )}
          <h2 id={titleId}>{step.title}</h2>
          <p id={bodyId} className="tour-body">
            {(viewport.width <= 700 && step.phoneBody) || step.body}
          </p>
          {connected && step.id === 'help' && (
            <p className="tour-hint" data-tone="success" role="status">
              Model connected. You are ready to ask your first question.
            </p>
          )}
        </div>
        {connect && (
          <div className="tour-hint tour-connect">
            <p>No model is connected yet. Add an API key now to start asking.</p>
            <button
              type="button"
              className="tour-tonal"
              onClick={() => {
                setSetup(true);
                onConnect();
              }}
            >
              Connect a model
            </button>
          </div>
        )}
        <div className="tour-actions">
          {index === 0 ? (
            <button type="button" className="text-button" onClick={() => close.current()}>
              Skip
            </button>
          ) : (
            <span className="tour-progress" role="img" aria-label={`Step ${index} of ${counted}`}>
              {tourSteps.slice(1).map((item, at) => (
                <span
                  key={item.id}
                  data-state={at + 1 === index ? 'current' : at + 1 < index ? 'done' : undefined}
                />
              ))}
            </span>
          )}
          <span className="tour-spacer" />
          {index > 0 && (
            <button type="button" className="text-button" onClick={() => go(-1)}>
              Back
            </button>
          )}
          <button ref={primary} type="button" className="primary" onClick={() => go(1)}>
            {index === 0 ? 'Start tour' : last ? 'Done' : 'Next'}
          </button>
        </div>
      </section>
    </div>,
    document.body,
  );
}
