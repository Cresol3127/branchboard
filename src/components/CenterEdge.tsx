import { memo } from 'react';
import { BaseEdge, useInternalNode, type EdgeProps, type InternalNode } from '@xyflow/react';
import { centerSegment, type Rect } from '../edgeGeometry';

function rectOf(node: InternalNode | undefined): Rect | null {
  const width = node?.measured.width;
  const height = node?.measured.height;
  if (!node || !width || !height) return null;
  const { x, y } = node.internals.positionAbsolute;
  return { x, y, width, height };
}

/**
 * A connection aimed from the centre of one card to the centre of the other. Only the
 * stretch between the two borders is drawn, so the line never crosses card content and
 * the arrowhead lands on the target's border pointing at its centre.
 */
export const CenterEdge = memo(function CenterEdge({
  id,
  source,
  target,
  markerEnd,
  style,
  interactionWidth,
}: EdgeProps) {
  const from = rectOf(useInternalNode(source));
  const to = rectOf(useInternalNode(target));
  const segment = from && to ? centerSegment(from, to) : null;
  if (!segment) return null;
  const path = `M ${segment.x1},${segment.y1} L ${segment.x2},${segment.y2}`;
  return (
    <BaseEdge
      id={id}
      path={path}
      markerEnd={markerEnd}
      style={style}
      interactionWidth={interactionWidth}
    />
  );
});

export const edgeTypes = { center: CenterEdge };
