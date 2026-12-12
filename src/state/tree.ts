import { Chess } from 'chess.js';
import type { MoveReview, PositionAnalysis } from '../types';

export interface TreeNode {
  id: number;
  /** position after this node's move (root: the start position) */
  fen: string;
  san: string;
  uci: string;
  from: string;
  to: string;
  /** side that made the move leading here (root: the opposite of the side to move) */
  color: 'w' | 'b';
  /** number of plies from the root */
  ply: number;
  parent: TreeNode | null;
  /** children[0] is the main continuation, the rest are variations */
  children: TreeNode[];
  review?: MoveReview;
  /** engine analysis of this node's position */
  analysis?: PositionAnalysis;
}

export function uciOf(m: { from: string; to: string; promotion?: string }): string {
  return m.from + m.to + (m.promotion ?? '');
}

export class GameTree {
  root: TreeNode;
  private nextId = 1;
  private byId = new Map<number, TreeNode>();
  /** number of plies of the original game (these mainline nodes cannot be deleted) */
  fixedMain = 0;
  /** bumped on every structural mutation; use as a memo key since the tree mutates in place */
  version = 0;
  private mainCache: { v: number; nodes: TreeNode[] } | null = null;

  constructor(startFen: string) {
    const g = new Chess(startFen);
    this.root = {
      id: 0,
      fen: g.fen(),
      san: '',
      uci: '',
      from: '',
      to: '',
      color: g.turn() === 'w' ? 'b' : 'w',
      ply: 0,
      parent: null,
      children: [],
    };
    this.byId.set(0, this.root);
  }

  static fromSans(startFen: string, sans: string[]): GameTree {
    const t = new GameTree(startFen);
    let cur = t.root;
    const g = new Chess(t.root.fen);
    for (const san of sans) {
      const m = g.move(san);
      cur = t.addNode(cur, m.san, uciOf(m), m.from, m.to, g.fen(), m.color);
    }
    t.fixedMain = sans.length;
    return t;
  }

  get(id: number): TreeNode | undefined {
    return this.byId.get(id);
  }

  private addNode(parent: TreeNode, san: string, uci: string, from: string, to: string, fen: string, color: 'w' | 'b'): TreeNode {
    const n: TreeNode = { id: this.nextId++, fen, san, uci, from, to, color, ply: parent.ply + 1, parent, children: [] };
    parent.children.push(n);
    this.version++;
    this.byId.set(n.id, n);
    return n;
  }

  /** Play a move from `parent`. Reuses an existing child with the same move. Returns null if illegal. */
  playMove(parent: TreeNode, from: string, to: string, promotion?: string): TreeNode | null {
    const g = new Chess(parent.fen);
    let m;
    try {
      m = g.move({ from, to, promotion: promotion ?? 'q' });
    } catch {
      return null;
    }
    const uci = uciOf(m);
    const ex = parent.children.find((c) => c.uci === uci);
    if (ex) return ex;
    return this.addNode(parent, m.san, uci, m.from, m.to, g.fen(), m.color);
  }

  playUci(parent: TreeNode, uci: string): TreeNode | null {
    return this.playMove(parent, uci.slice(0, 2), uci.slice(2, 4), uci[4]);
  }

  isMainline(n: TreeNode): boolean {
    for (let c = n; c.parent; c = c.parent) if (c.parent.children[0] !== c) return false;
    return true;
  }

  /** Is this node part of the original game (cannot be deleted)? */
  isProtected(n: TreeNode): boolean {
    return n.ply <= this.fixedMain && this.isMainline(n);
  }

  /** Is this node inside a side line (off the original game)? Always false when there is no fixed game. */
  inSideLine(n: TreeNode): boolean {
    return this.fixedMain > 0 && !this.isProtected(n);
  }

  /** Nearest ancestor (or self) that belongs to the original game. */
  gameAnchor(n: TreeNode): TreeNode {
    let c = n;
    while (!this.isProtected(c) && c.parent) c = c.parent;
    return c;
  }

  /** Delete the node and everything below it. Returns the node to select afterwards. */
  remove(n: TreeNode): TreeNode {
    const p = n.parent;
    if (!p) return n;
    const drop = (x: TreeNode) => {
      this.byId.delete(x.id);
      x.children.forEach(drop);
    };
    drop(n);
    p.children = p.children.filter((c) => c !== n);
    this.version++;
    return p;
  }

  /** Cached per tree version: the returned array is shared, do not mutate it. */
  mainline(): TreeNode[] {
    if (this.mainCache && this.mainCache.v === this.version) return this.mainCache.nodes;
    const out: TreeNode[] = [];
    for (let c = this.root.children[0]; c; c = c.children[0]) out.push(c);
    this.mainCache = { v: this.version, nodes: out };
    return out;
  }

  /** Last node following children[0] from n. */
  end(n: TreeNode): TreeNode {
    let c = n;
    while (c.children[0]) c = c.children[0];
    return c;
  }

  /** Nearest ancestor (or self) that is on the main line. */
  mainlineAnchor(n: TreeNode): TreeNode {
    let c = n;
    while (!this.isMainline(c) && c.parent) c = c.parent;
    return c;
  }
}
