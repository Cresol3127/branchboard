import { useMemo } from 'react';
import { Lock, Unlink } from 'lucide-react';
import { currentBoard, useStore } from '../store';
import { canConnect, isEdgeLocked } from '../graph';
import { nodeLabel } from '../nodeLabel';
import type { BoardNode } from '../types';
import { IconButton, Modal } from './ui';

export function ConnectModal({
  sourceNode,
  onClose,
}: {
  sourceNode: BoardNode;
  onClose: () => void;
}) {
  const state = useStore();
  const board = currentBoard(state);

  // Targets where sourceNode can send context to: sourceNode -> target
  const sendTargets = useMemo(
    () =>
      board.nodes.filter(
        (n) =>
          n.id !== sourceNode.id &&
          n.type !== 'group' &&
          canConnect(sourceNode.id, n.id, board.edges),
      ),
    [board.nodes, board.edges, sourceNode.id],
  );

  // Sources where sourceNode can receive context from: source -> sourceNode
  const receiveSources = useMemo(
    () =>
      board.nodes.filter(
        (n) =>
          n.id !== sourceNode.id &&
          n.type !== 'group' &&
          canConnect(n.id, sourceNode.id, board.edges),
      ),
    [board.nodes, board.edges, sourceNode.id],
  );

  // Existing connections
  const outboundEdges = board.edges.filter((e) => e.source === sourceNode.id);
  const inboundEdges = board.edges.filter((e) => e.target === sourceNode.id);

  const handleConnect = (fromId: string, toId: string) => {
    state.connect(fromId, toId);
    const fromNode = board.nodes.find((n) => n.id === fromId);
    const toNode = board.nodes.find((n) => n.id === toId);
    if (fromNode && toNode) {
      useStore.setState({
        toast: `Connected “${nodeLabel(fromNode)}” → “${nodeLabel(toNode)}”`,
      });
    }
    onClose();
  };

  const handleDisconnect = (edgeId: string) => {
    if (state.disconnect(edgeId)) useStore.setState({ toast: 'Connection removed.' });
  };
  /** Unlink, or a lock when the card it feeds already has an answer. */
  const unlinkControl = (edgeId: string, edge: { target: string }, name: string) =>
    isEdgeLocked(edge, board.nodes) ? (
      <span
        className="connect-locked"
        role="img"
        aria-label={`Locked: ${name} already has an answer built from this context`}
        title="Locked: the card this feeds already has an answer built from this context"
      >
        <Lock size={16} aria-hidden="true" />
      </span>
    ) : (
      <IconButton label={`Disconnect from ${name}`} onClick={() => handleDisconnect(edgeId)}>
        <Unlink size={16} />
      </IconButton>
    );

  return (
    <Modal
      title={`Connect “${nodeLabel(sourceNode)}”`}
      onClose={onClose}
      transient={true}
      className="connect-cards-modal"
    >
      <div className="connect-modal-body">
        <p className="connect-modal-description">
          A connection sends a card's context to another card, even far across the canvas. It shapes
          answers the receiving card gives next. Cards that already have an answer keep their
          connections.
        </p>

        {/* Existing Connections */}
        {(outboundEdges.length > 0 || inboundEdges.length > 0) && (
          <div className="connect-modal-section">
            <h4 className="connect-modal-section-title">Connected now</h4>
            <ul className="connect-modal-list">
              {outboundEdges.map((e) => {
                const target = board.nodes.find((n) => n.id === e.target);
                if (!target) return null;
                return (
                  <li key={e.id} className="connect-modal-item">
                    <div className="connect-modal-item-info">
                      <span className="connect-direction-badge">Sends to</span>
                      <strong className="connect-modal-item-title">{nodeLabel(target)}</strong>
                    </div>
                    {unlinkControl(e.id, e, nodeLabel(target))}
                  </li>
                );
              })}
              {inboundEdges.map((e) => {
                const src = board.nodes.find((n) => n.id === e.source);
                if (!src) return null;
                return (
                  <li key={e.id} className="connect-modal-item">
                    <div className="connect-modal-item-info">
                      <span className="connect-direction-badge">Receives from</span>
                      <strong className="connect-modal-item-title">{nodeLabel(src)}</strong>
                    </div>
                    {unlinkControl(e.id, e, nodeLabel(src))}
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {/* Send context to other cards */}
        <div className="connect-modal-section">
          <h4 className="connect-modal-section-title">Send context to</h4>
          {sendTargets.length === 0 ? (
            <p className="connect-modal-empty">No cards can receive from this one.</p>
          ) : (
            <ul className="connect-modal-list">
              {sendTargets.map((target) => (
                <li key={target.id} className="connect-modal-item">
                  <div className="connect-modal-item-info">
                    <strong className="connect-modal-item-title">{nodeLabel(target)}</strong>
                    <span className="connect-modal-item-sub">
                      {target.type === 'note' ? 'Note' : 'Conversation'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="connect-modal-btn"
                    onClick={() => handleConnect(sourceNode.id, target.id)}
                  >
                    Connect
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Receive context from other cards */}
        <div className="connect-modal-section">
          <h4 className="connect-modal-section-title">Receive context from</h4>
          {receiveSources.length === 0 ? (
            <p className="connect-modal-empty">No cards can send to this one.</p>
          ) : (
            <ul className="connect-modal-list">
              {receiveSources.map((src) => (
                <li key={src.id} className="connect-modal-item">
                  <div className="connect-modal-item-info">
                    <strong className="connect-modal-item-title">{nodeLabel(src)}</strong>
                    <span className="connect-modal-item-sub">
                      {src.type === 'note' ? 'Note' : 'Conversation'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="connect-modal-btn"
                    onClick={() => handleConnect(src.id, sourceNode.id)}
                  >
                    Connect
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}
