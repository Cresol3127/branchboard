import { ChevronDown, FolderPlus, MoreHorizontal, Palette, Pencil, Ungroup } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { create } from 'zustand';
import { FOLDER_COLORS, folderPath } from '../organization';
import { useStore } from '../store';
import type { Board, WorkspaceFolder } from '../types';
import { CANVAS_DRAG_TYPE, CanvasListItem } from './CanvasListItem';
import { Presence } from './Motion';
import { Menu } from './ui';
import { motion } from '../motion';

/** Which group is being renamed in place (set when a group is created, from anywhere). */
export const useGroupEditor = create<{ renaming: string | null }>(() => ({ renaming: null }));

/** Create a group holding the given canvas and start naming it. */
export function createGroupWith(boardId: string) {
  const state = useStore.getState();
  const id = state.createFolder('New group');
  state.moveBoard(boardId, id);
  useGroupEditor.setState({ renaming: id });
  return id;
}

/**
 * The canvas list, grouped like browser tab groups: a coloured, collapsible header per group,
 * its canvases beneath, and everything not in a group at the top. Create a group from the
 * header button (it takes the current canvas), rename it in place, drag canvases onto a
 * header, or use a canvas's own menu ("Move to group"). Removing a group never deletes
 * canvases.
 */
export function CanvasGroups({
  boards,
  currentId,
  menuBoardId,
  onSelect,
  onMenu,
}: {
  boards: Board[];
  currentId: string;
  menuBoardId?: string;
  onSelect: (id: string) => void;
  onMenu: (id: string, x: number, y: number) => void;
}) {
  const organization = useStore((s) => s.organization);
  const state = useStore.getState();
  const renaming = useGroupEditor((s) => s.renaming);
  const setRenaming = (id: string | null) => useGroupEditor.setState({ renaming: id });
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const { folders, boardFolders, favoriteBoardIds } = organization;
  const known = new Set(folders.map((f) => f.id));
  const rows = (list: Board[]) =>
    [...list]
      .sort(
        (a, b) => Number(favoriteBoardIds.includes(b.id)) - Number(favoriteBoardIds.includes(a.id)),
      )
      .map((b) => (
        <CanvasListItem
          key={b.id}
          id={b.id}
          name={b.name || 'Untitled canvas'}
          number={boards.findIndex((item) => item.id === b.id) + 1}
          active={b.id === currentId}
          favorite={favoriteBoardIds.includes(b.id)}
          menuOpen={menuBoardId === b.id}
          onSelect={() => onSelect(b.id)}
          onMenu={(x, y) => onMenu(b.id, x, y)}
        />
      ));
  const drop = (event: React.DragEvent, folderId?: string) => {
    const id = event.dataTransfer.getData(CANVAS_DRAG_TYPE);
    setOver(null);
    if (!id) return;
    event.preventDefault();
    if (boards.some((b) => b.id === id)) state.moveBoard(id, folderId);
  };
  const allow = (event: React.DragEvent, key: string) => {
    if (!event.dataTransfer.types.includes(CANVAS_DRAG_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setOver(key);
  };
  const ungrouped = boards.filter((b) => !known.has(boardFolders[b.id]));
  return (
    <>
      <div className="section-head">
        <p className="section-label">Your canvases</p>
        <button
          type="button"
          className="icon-button group-new"
          aria-label="New group"
          title="New group with this canvas"
          onClick={() => createGroupWith(currentId)}
        >
          <FolderPlus size={18} aria-hidden="true" />
        </button>
      </div>
      <div
        className="canvas-ungrouped"
        data-over={over === 'none'}
        onDragOver={(e) => allow(e, 'none')}
        onDragLeave={() => setOver((v) => (v === 'none' ? null : v))}
        onDrop={(e) => drop(e)}
      >
        {rows(ungrouped)}
      </div>
      {folders.map((folder) => (
        <GroupSection
          key={folder.id}
          folder={folder}
          label={folderPath(folder.id, folders)}
          count={boards.filter((b) => boardFolders[b.id] === folder.id).length}
          renaming={renaming === folder.id}
          over={over === folder.id}
          onDragOver={(e) => allow(e, folder.id)}
          onDragLeave={() => setOver((v) => (v === folder.id ? null : v))}
          onDrop={(e) => drop(e, folder.id)}
          onRename={(name) => {
            if (name.trim()) state.renameFolder(folder.id, name);
            setRenaming(null);
          }}
          onCancelRename={() => setRenaming(null)}
          onMenu={(x, y) => setMenu({ id: folder.id, x, y })}
        >
          {rows(boards.filter((b) => boardFolders[b.id] === folder.id))}
        </GroupSection>
      ))}
      <Presence duration={motion.spatial.fast.duration}>
        {menu && folders.some((f) => f.id === menu.id) && (
          <GroupMenu
            folder={folders.find((f) => f.id === menu.id)!}
            x={menu.x}
            y={menu.y}
            onClose={() => setMenu(null)}
            onRename={() => {
              setMenu(null);
              setRenaming(menu.id);
            }}
          />
        )}
      </Presence>
    </>
  );
}

function GroupSection({
  folder,
  label,
  count,
  renaming,
  over,
  onDragOver,
  onDragLeave,
  onDrop,
  onRename,
  onCancelRename,
  onMenu,
  children,
}: {
  folder: WorkspaceFolder;
  label: string;
  count: number;
  renaming: boolean;
  over: boolean;
  onDragOver: (e: React.DragEvent) => void;
  onDragLeave: () => void;
  onDrop: (e: React.DragEvent) => void;
  onRename: (name: string) => void;
  onCancelRename: () => void;
  onMenu: (x: number, y: number) => void;
  children: React.ReactNode;
}) {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const collapsed = folder.collapsed === true;
  useEffect(() => {
    if (renaming) input.current?.select();
  }, [renaming]);
  return (
    <section
      className="canvas-group"
      data-color={folder.color ?? 'sage'}
      data-collapsed={collapsed}
      data-over={over}
      aria-label={`Group ${label}`}
    >
      <div
        className="canvas-group-head"
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        {renaming ? (
          <input
            ref={input}
            className="group-rename"
            aria-label="Group name"
            defaultValue={folder.name}
            maxLength={120}
            autoFocus
            onBlur={(e) => onRename(e.currentTarget.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape') onCancelRename();
            }}
          />
        ) : (
          <button
            type="button"
            className="group-toggle"
            aria-expanded={!collapsed}
            aria-controls={listId}
            title={collapsed ? 'Show canvases' : 'Hide canvases'}
            onClick={() => useStore.getState().setFolderCollapsed(folder.id, !collapsed)}
            onContextMenu={(e) => {
              e.preventDefault();
              onMenu(e.clientX, e.clientY);
            }}
          >
            <ChevronDown className="group-chevron" size={16} aria-hidden="true" />
            <span className="group-chip">{folder.name}</span>
            <span
              className="group-count"
              aria-label={`${count} ${count === 1 ? 'canvas' : 'canvases'}`}
            >
              {count}
            </span>
          </button>
        )}
        {!renaming && (
          <button
            type="button"
            className="icon-button group-more"
            aria-label={`Group actions: ${folder.name}`}
            aria-haspopup="menu"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              onMenu(rect.left, rect.bottom + 4);
            }}
          >
            <MoreHorizontal size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      <div id={listId} className="canvas-group-body" hidden={collapsed}>
        {children}
        {!count && <p className="group-empty">Drag canvases here.</p>}
      </div>
    </section>
  );
}

function GroupMenu({
  folder,
  x,
  y,
  onClose,
  onRename,
}: {
  folder: WorkspaceFolder;
  x: number;
  y: number;
  onClose: () => void;
  onRename: () => void;
}) {
  const state = useStore.getState();
  return (
    <Menu x={x} y={y} label={`Group actions: ${folder.name}`} onClose={onClose}>
      <button role="menuitem" onClick={onRename}>
        <Pencil size={18} aria-hidden="true" /> Rename group
      </button>
      <div className="color-options group-colors" role="group" aria-label="Group color">
        <Palette size={16} aria-hidden="true" />
        {FOLDER_COLORS.map((color) => (
          <button
            key={color}
            type="button"
            className="swatch"
            data-group-color={color}
            aria-label={`Color ${color}`}
            title={`Color ${color}`}
            aria-pressed={(folder.color ?? 'sage') === color}
            onClick={() => state.setFolderColor(folder.id, color)}
          />
        ))}
      </div>
      <button
        role="menuitem"
        onClick={() => {
          state.deleteFolder(folder.id);
          onClose();
        }}
      >
        <Ungroup size={18} aria-hidden="true" /> Ungroup (keeps canvases)
      </button>
    </Menu>
  );
}
