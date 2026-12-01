import { Star } from 'lucide-react';
import { useEffect, useRef } from 'react';

/** Canvas rows can be dragged onto a group header (desktop); touch uses the actions menu. */
export const CANVAS_DRAG_TYPE = 'application/x-branchboard-canvas';

export function CanvasListItem({
  id,
  name,
  number,
  active,
  favorite = false,
  menuOpen,
  onSelect,
  onMenu,
}: {
  id: string;
  name: string;
  favorite?: boolean;
  number: number;
  active: boolean;
  menuOpen: boolean;
  onSelect: () => void;
  onMenu: (x: number, y: number) => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const gesture = useRef<{ x: number; y: number } | null>(null);
  const suppressClick = useRef(false);
  const cancelPress = () => {
    clearTimeout(timer.current);
    gesture.current = null;
  };
  useEffect(() => cancelPress, []);
  const open = (x: number, y: number) => {
    button.current?.focus({ preventScroll: true });
    onMenu(x, y);
  };
  return (
    <div
      className="board-row"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(CANVAS_DRAG_TYPE, id);
        e.dataTransfer.effectAllowed = 'move';
      }}
    >
      <button
        ref={button}
        aria-label={name}
        aria-description="Right-click, press Shift+F10, or long-press for canvas actions."
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        title={`${name}. Right-click or long-press for actions.`}
        className={`board-link ${active ? 'active' : ''}`}
        aria-current={active ? 'page' : undefined}
        onClick={(e) => {
          if (suppressClick.current && e.detail !== 0) {
            e.preventDefault();
            suppressClick.current = false;
            return;
          }
          onSelect();
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (gesture.current) suppressClick.current = true;
          cancelPress();
          const rect = e.currentTarget.getBoundingClientRect();
          open(e.clientX || rect.right, e.clientY || rect.top);
        }}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') return;
          e.stopPropagation();
          if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
            e.preventDefault();
            const rect = e.currentTarget.getBoundingClientRect();
            open(rect.right + 4, rect.top);
          }
        }}
        onPointerDown={(e) => {
          cancelPress();
          suppressClick.current = false;
          if (e.pointerType !== 'touch' || !e.isPrimary) return;
          gesture.current = { x: e.clientX, y: e.clientY };
          timer.current = setTimeout(() => {
            const start = gesture.current;
            if (!start || !button.current?.isConnected) return;
            suppressClick.current = true;
            // Open just below the finger so the release never lands on the menu itself.
            open(start.x, start.y + 16);
            cancelPress();
          }, 550);
        }}
        onPointerMove={(e) => {
          const start = gesture.current;
          if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) cancelPress();
        }}
        onTouchMove={(e) => {
          // A scroll gesture may not deliver pointer moves; touch moves still cancel it.
          const start = gesture.current;
          const touch = e.touches[0];
          if (start && touch && Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > 8)
            cancelPress();
        }}
        onPointerUp={cancelPress}
        onPointerCancel={cancelPress}
        onPointerLeave={cancelPress}
      >
        <span className="canvas-number" aria-hidden="true">
          {number}
        </span>
        <span>{name}</span>
        {favorite && (
          <Star className="canvas-star" size={12} aria-label="Favorite" fill="currentColor" />
        )}
        {active && <span className="active-dot" />}
      </button>
    </div>
  );
}
