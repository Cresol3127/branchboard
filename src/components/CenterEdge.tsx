import { memo } from 'react';
import { BaseEdge, useInternalNode, type EdgeProps, type InternalNode } from '@xyflow/react';
import { curvedEdge, type Rect } from '../edgeGeometry';

function rectOf(node: InternalNode | undefined): Rect | null {
  const width = node?.measured.width;
  const height = node?.measured.height;
  if (!node || !width || !height) return null;
  const { x, y } = node.internals.positionAbsolute;
  return { x, y, width, height };
}

/**
 * A smooth connection between two cards, drawn only between their facing borders so it
 * never crosses card content; the arrowhead lands on the target's border.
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
  const curve = from && to ? curvedEdge(from, to) : null;
  if (!curve) return null;
  return (
    <BaseEdge
      id={id}
      path={curve.path}
      markerEnd={markerEnd}
      style={style}
      interactionWidth={interactionWidth}
    />
  );
});

export const edgeTypes = { center: CenterEdge };
