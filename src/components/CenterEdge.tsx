import { memo, useRef, useState } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  useInternalNode,
  type EdgeProps,
  type InternalNode,
} from '@xyflow/react';
import { Lock, X } from 'lucide-react';
import { curvedEdge, type Rect } from '../edgeGeometry';
import { isEdgeLocked } from '../graph';
import { currentBoard, useStore } from '../store';

function rectOf(node: InternalNode | undefined): Rect | null {
  const width = node?.measured.width;
  const height = node?.measured.height;
  if (!node || !width || !height) return null;
  const { x, y } = node.internals.positionAbsolute;
  return { x, y, width, height };
}

/**
 * A smooth connection between two cards, drawn only between their facing borders so it
 * never crosses card content; the arrowhead lands on the target's border. Hovering or
 * focusing it (or selecting it) shows a control at its middle: × removes the connection, or
 * a lock explains why it cannot be removed once the card it feeds already has an answer.
 */
export const CenterEdge = memo(function CenterEdge({
  id,
  source,
  target,
  markerEnd,
  style,
  interactionWidth,
  selected,
}: EdgeProps) {
  const from = rectOf(useInternalNode(source));
  const to = rectOf(useInternalNode(target));
  const locked = useStore((s) => isEdgeLocked({ target }, currentBoard(s).nodes));
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const curve = from && to ? curvedEdge(from, to) : null;
  if (!curve) return null;
  const enter = () => {
    clearTimeout(timer.current);
    setHover(true);
  };
  const leave = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setHover(false), 140);
  };
  return (
    <>
      <g onPointerEnter={enter} onPointerLeave={leave}>
        <BaseEdge
          id={id}
          path={curve.path}
          markerEnd={markerEnd}
          style={style}
          interactionWidth={interactionWidth}
        />
      </g>
      {(hover || focus || selected) && (
        <EdgeLabelRenderer>
          <button
            type="button"
            className={`edge-control nodrag nopan ${locked ? 'locked' : ''}`}
            style={{
              transform: `translate(-50%, -50%) translate(${curve.midpoint.x}px, ${curve.midpoint.y}px)`,
            }}
            aria-label={locked ? 'Connection locked' : 'Disconnect cards'}
            aria-disabled={locked || undefined}
            title={
              locked
                ? 'Locked: the card this feeds already has an answer built from this context'
                : 'Disconnect: the card will no longer see this context'
            }
            onPointerEnter={enter}
            onPointerLeave={leave}
            onFocus={() => setFocus(true)}
            onBlur={() => setFocus(false)}
            onClick={() => {
              if (!locked) useStore.getState().disconnect(id);
            }}
          >
            {locked ? <Lock size={12} aria-hidden="true" /> : <X size={14} aria-hidden="true" />}
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
});

export const edgeTypes = { center: CenterEdge };
