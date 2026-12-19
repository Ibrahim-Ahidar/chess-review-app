import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AnalyzeOptions, EngineSettings, GameReview, MoveReview, PositionAnalysis, PvLine, Score } from '../types';
import { CLASSIFICATION_INFO } from '../types';
import { GameTree, type TreeNode } from '../state/tree';
import { getEngine } from '../hooks/engine';
import { playSound, soundFor } from '../hooks/sound';
import { hashGame } from '../lib/hash';
import { getReview, saveReview } from '../lib/cache';
import { reviewGame, reviewSingleMove, type ReviewProgress } from '../lib/reviewGame';
import { clearActive, followReview, loadActive, reviewKnown, saveActive, submitReview } from '../engine/ServerEngine';
import { Board, type BoardArrow } from './Board';
import { EvalBar } from './EvalBar';
import { EvalGraph } from './EvalGraph';
import { MoveList } from './MoveList';
import { CoachPanel, prewarmCoaches, type RetryState } from './CoachPanel';
import { CoachBubble } from './CoachBubble';
import { MobileMoveStrip, useMobilePortrait, useSwipe } from './MobileMoveStrip';
import { OpeningExplorer } from './OpeningExplorer';
import { PlayEngine } from './PlayEngine';
import { EnginePanel } from './EnginePanel';
import { SummaryCard } from './SummaryCard';
import type { ReviewJob } from './InputPage';
import { TopbarMenu } from './TopbarMenu';
import * as Ic from './NavIcons';

interface Props {
  job?: ReviewJob;
  preloaded?: GameReview;
  settings: EngineSettings;
}

const BAD = ['inaccuracy', 'mistake', 'miss', 'blunder'];
const KEY = ['mistake', 'blunder', 'miss', 'brilliant'];

function optsFor(s: EngineSettings): AnalyzeOptions {
  return s.mode === 'depth' ? { depth: s.depth, multipv: s.multipv } : { movetime: s.movetime, multipv: s.multipv };
}

export function ReviewPage({ job, preloaded, settings }: Props) {
  const tree = useMemo(() => {
    if (preloaded) return GameTree.fromSans(preloaded.meta.startFen, preloaded.sans);
    return GameTree.fromSans(job!.startFen, job!.sans);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [tick, setTick] = useState(0);
  const [mainVer, setMainVer] = useState(0);
  /** immediate full refresh (mainline data or tree shape changed) */
  const bump = useCallback(() => {
    setMainVer((t) => t + 1);
    setTick((t) => t + 1);
  }, []);
  /** side-line progress: coalesce to one render per animation frame, mainline consumers untouched */
  const rafId = useRef(0);
  const bumpSide = useCallback(() => {
    if (rafId.current) return;
    rafId.current = requestAnimationFrame(() => {
      rafId.current = 0;
      setTick((t) => t + 1);
    });
  }, []);
  useEffect(() => () => cancelAnimationFrame(rafId.current), []);
  const [meta, setMeta] = useState(() => preloaded?.meta ?? job!.meta);
  const fenOnly = !!job?.fenOnly;
  const [cur, setCur] = useState<TreeNode>(tree.root);
  const [flipped, setFlipped] = useState(meta.mySide === 'b');
  const [review, setReview] = useState<GameReview | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [elapsed, setElapsed] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [liveOn, setLiveOn] = useState(false);
  const [live, setLive] = useState<PositionAnalysis | null>(null);
  const [pending, setPending] = useState(0);
  const [retry, setRetry] = useState<RetryState | null>(null);
  const [playing, setPlaying] = useState(false);
  const mobile = useMobilePortrait();
  const [sheet, setSheet] = useState(false);
  const reviewSettings = review?.settings ?? preloaded?.settings ?? settings;
  const curRef = useRef(cur);
  curRef.current = cur;

  const fill = useCallback(
    (r: GameReview) => {
      const nodes = [tree.root, ...tree.mainline()];
      nodes.forEach((n, i) => {
        n.analysis = r.positions[i];
        if (i > 0) n.review = r.moves[i - 1];
      });
      bump();
    },
    [tree, bump],
  );

  // load / run the review
  useEffect(() => {
    let cancel: (() => void) | null = null;
    let dead = false;
    (async () => {
      try {
        if (preloaded) {
          fill(preloaded);
          setReview(preloaded);
          return;
        }
        if (fenOnly) {
          setLiveOn(true);
          return;
        }
        const j = job!;
        const ucis = tree.mainline().map((n) => n.uci);
        const id = await hashGame(j.startFen, ucis, settings);
        const hit = await getReview(id);
        if (dead) return;
        if (hit) {
          const m = { ...hit.meta, white: j.meta.white, black: j.meta.black, mySide: j.meta.mySide, headers: j.meta.headers };
          const r = { ...hit, meta: m };
          if (hit.meta.white !== m.white || hit.meta.black !== m.black || hit.meta.mySide !== m.mySide) void saveReview(r);
          fill(r);
          setReview(r);
          setMeta(m);
          setElapsed(0);
          return;
        }
        const t0 = performance.now();
        setReviewing(true);
        setProgress({ done: 0, total: tree.fixedMain + 1 });
        const nodes = [tree.root, ...tree.mainline()];
        const onProgress = (p: ReviewProgress) => {
          const i = p.done - 1;
          if (p.position && nodes[i]) nodes[i].analysis = p.position;
          if (p.move && nodes[p.move.ply]) nodes[p.move.ply].review = p.move;
          setProgress({ done: p.done, total: p.total });
          bump();
        };
        let h: { promise: Promise<GameReview>; cancel: () => void };
        if (settings.engine === 'server') {
          // Reuse the review the server already has for this game (reopened tab), else submit it.
          const a = loadActive();
          const same = !!a && a.job.startFen === j.startFen && a.job.sans.join(' ') === j.sans.join(' ');
          let reviewId = same ? a!.reviewId : undefined;
          if (!reviewId || !(await reviewKnown(reviewId))) {
            reviewId = await submitReview({ startFen: j.startFen, sans: j.sans, meta: j.meta }, settings);
          }
          if (dead) return;
          saveActive({ reviewId, job: j, settings });
          h = followReview(reviewId, onProgress);
        } else {
          h = reviewGame({ startFen: j.startFen, sans: j.sans, meta: j.meta }, settings, getEngine(settings), onProgress);
        }
        cancel = h.cancel;
        const r = await h.promise;
        if (dead) return;
        clearActive();
        r.id = id;
        r.settings = settings;
        r.meta = { ...r.meta, white: j.meta.white, black: j.meta.black, mySide: j.meta.mySide, headers: j.meta.headers };
        await saveReview(r);
        fill(r);
        setReview(r);
        setElapsed((performance.now() - t0) / 1000);
        setReviewing(false);
      } catch (e) {
        if (!dead) {
          clearActive();
          setError(e instanceof Error ? e.message : String(e));
          setReviewing(false);
        }
      }
    })();
    return () => {
      dead = true;
      cancel?.();
      try {
        if (settings.engine !== 'server') getEngine(settings).cancelAll();
      } catch {
        /* ignore */
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const select = useCallback(
    (n: TreeNode, silent = false) => {
      setCur(n);
      setRetry(null);
      if (!silent && n.parent) playSound(soundFor(n.san));
    },
    [],
  );

  // Queue-based analysis of side-line nodes. Moving on never cancels a pending node;
  // newest node is processed first, and analyses are reused as the next node's parent analysis.
  const queue = useRef<TreeNode[]>([]);
  const pendingIds = useRef(new Set<number>());
  const running = useRef(false);
  const alive = useRef(true);
  const curCancel = useRef<{ id: number; cancel: () => void } | null>(null);
  const sideOpts = useCallback((): AnalyzeOptions => {
    const o = optsFor(reviewSettings);
    if (o.depth) o.depth = Math.min(o.depth, 14);
    if (o.movetime) o.movetime = Math.min(o.movetime, 1500);
    return o;
  }, [reviewSettings]);

  const pump = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      while (alive.current && queue.current.length) {
        const n = queue.current.pop()!;
        const p = n.parent;
        if (!p || !tree.get(n.id) || n.review) {
          pendingIds.current.delete(n.id);
          continue;
        }
        const engine = getEngine({ ...reviewSettings, engine: settings.engine });
        const o = sideOpts();
        try {
          for (const q of [p, n]) {
            if (!q.analysis) {
              const h = engine.analyze(q.fen, o);
              curCancel.current = { id: n.id, cancel: h.cancel };
              q.analysis = await h.promise;
            }
          }
          n.review = reviewSingleMove(p.fen, n.uci, p.analysis!, n.analysis!, p.review ?? null, p.review?.isBook ?? p === tree.root);
        } catch {
          /* cancelled or node deleted */
        }
        curCancel.current = null;
        pendingIds.current.delete(n.id);
        setPending(queue.current.length);
        bumpSide();
      }
    } finally {
      running.current = false;
      setPending(queue.current.length);
      bumpSide();
    }
  }, [tree, reviewSettings, sideOpts, bumpSide]);

  useEffect(() => {
    if (reviewing) return;
    const path: TreeNode[] = [];
    for (let c: TreeNode | null = cur; c && c.parent && !tree.isProtected(c); c = c.parent) path.unshift(c);
    let added = false;
    for (const n of path) {
      if (n.review || pendingIds.current.has(n.id)) continue;
      pendingIds.current.add(n.id);
      queue.current.push(n);
      added = true;
    }
    if (added) {
      setPending(queue.current.length + 1);
      void pump();
    }
  }, [cur, reviewing, tree, pump]);

  // live engine
  useEffect(() => {
    if (!liveOn || reviewing || pending > 0) return;
    const engine = getEngine({ ...reviewSettings, engine: settings.engine });
    const stop = engine.startInfinite(cur.fen, reviewSettings.multipv, setLive);
    return () => stop();
  }, [liveOn, reviewing, pending, cur.fen, reviewSettings]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      queue.current = [];
      curCancel.current?.cancel();
    };
  }, []);

  useEffect(() => {
    if (!review) return;
    return prewarmCoaches(tree.mainline());
  }, [review, tree]);

  const mine = meta.mySide;
  const moments = useMemo(
    () => tree.mainline().filter((n) => n.review && KEY.includes(n.review.classification) && (!mine || n.color === mine)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tree, tree.version, mine, mainVer],
  );
  const anchorPly = tree.gameAnchor(cur).ply;
  const nextMoment = moments.find((n) => n.ply > anchorPly);
  const prevMoment = [...moments].reverse().find((n) => n.ply < anchorPly);

  const goto = useCallback(
    (n: TreeNode) => select(n),
    [select],
  );

  const stripSwipe = useSwipe(
    () => cur.children[0] && goto(cur.children[0]),
    () => cur.parent && goto(cur.parent),
  );

  // keyboard
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
      const c = curRef.current;
      if (e.key === 'ArrowLeft') c.parent && goto(c.parent);
      else if (e.key === 'ArrowRight') c.children[0] && goto(c.children[0]);
      else if (e.key === 'ArrowUp') goto(tree.root);
      else if (e.key === 'ArrowDown') goto(tree.end(c));
      else if (e.key === 'Home') goto(tree.root);
      else if (e.key === 'End') goto(tree.end(c));
      else if (e.key === 'f' || e.key === 'F') setFlipped((f) => !f);
      else return;
      e.preventDefault();
      (document.activeElement as HTMLElement | null)?.blur?.();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [goto, tree]);

  const onMoveImpl = (from: string, to: string, promo?: string) => {
    if (retry) {
      const r = cur.review;
      const uci = from + to + (promo ?? '');
      const best = r?.bestMove ?? r?.topLines[0]?.uci[0];
      const ok = !!best && (uci === best || uci.slice(0, 4) === best.slice(0, 4));
      setRetry({ state: ok ? 'correct' : 'wrong', shown: retry.shown });
      if (ok) playSound('move');
      return false;
    }
    const n = tree.playMove(cur, from, to, promo);
    if (!n) return false;
    select(n);
    return true;
  };

  const onMoveRef = useRef(onMoveImpl);
  onMoveRef.current = onMoveImpl;
  const onMove = useCallback((from: string, to: string, promo?: string) => onMoveRef.current(from, to, promo), []);

  const playLine = (from: TreeNode, line: PvLine) => {
    let n: TreeNode | null = from;
    let first: TreeNode | null = null;
    for (const u of line.uci) {
      n = tree.playUci(n, u);
      if (!n) break;
      first ??= n;
    }
    if (first) select(first);
    bump();
  };

  const del = useCallback(
    (n: TreeNode) => {
      const p = tree.remove(n);
      if (curCancel.current?.id === n.id) curCancel.current.cancel();
      select(curRef.current === n || !tree.get(curRef.current.id) ? p : curRef.current, true);
      bump();
    },
    [tree, select, bump],
  );

  const undoSide = () => {
    if (!tree.inSideLine(cur) || cur.children.length) return;
    del(cur);
  };
  const fullMove = (n: TreeNode) => parseInt(n.fen.split(' ')[5] ?? '1', 10) || 1;

  const r: MoveReview | undefined = cur.review;
  const canRetry = !!r && BAD.includes(r.classification) && tree.isProtected(cur) && (!mine || cur.color === mine);

  // board overlays
  const bestShown = r && r.bestMove && r.bestMove !== cur.uci && (!retry || retry.shown);
  const bestMove = bestShown ? r?.bestMove : undefined;
  const arrows = useMemo<BoardArrow[]>(
    () => (bestMove ? [{ from: bestMove.slice(0, 2), to: bestMove.slice(2, 4), color: '#e0a526' }] : []),
    [bestMove],
  );
  const boardFen = retry && cur.parent ? cur.parent.fen : cur.fen;
  const lastCls = r?.classification;
  const hasLast = !retry && !!cur.parent;
  const last = useMemo(
    () => (hasLast ? { from: cur.from, to: cur.to, cls: lastCls } : null),
    [hasLast, cur.from, cur.to, lastCls],
  );
  const waiting = !retry && !r && pendingIds.current.has(cur.id);
  const badgeCls = !retry && lastCls ? lastCls : null;
  const showBadge = badgeCls !== null || waiting;
  const badge = useMemo(
    () => (showBadge ? { square: cur.to, cls: badgeCls } : null),
    [showBadge, cur.to, badgeCls],
  );

  const score: Score | null =
    live && live.fen === cur.fen && live.lines[0]
      ? live.lines[0].score
      : (r?.evalAfter ?? cur.analysis?.lines[0]?.score ?? null);

  const analyzing = pending > 0 || (reviewing && !r && !!cur.parent);
  const pct = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const mainNodes = useMemo(() => [tree.root, ...tree.mainline()], [tree, tree.version]);

  if (error)
    return (
      <div className="page">
        <div className="error" role="alert">
          {error}
        </div>
      </div>
    );

  const playerBar = (side: 'w' | 'b') => {
    const name = side === 'w' ? meta.white : meta.black;
    const elo = meta.headers?.[side === 'w' ? 'WhiteElo' : 'BlackElo'];
    return (
      <div className={'player-bar ' + (side === 'w' ? 'pb-white' : 'pb-black')} data-testid={'player-' + side}>
        <span className="pb-avatar" aria-hidden="true">{(name || '?').charAt(0).toUpperCase()}</span>
        <span className="pb-name">{name}</span>
        {elo && elo !== '?' && <span className="pb-rating">({elo})</span>}
      </div>
    );
  };

  return (
    <div className="page review-page">
      <header className="pagebar">
        <div className="players" title={`${meta.white} vs ${meta.black}`}>
          <span>{meta.white}</span> <span className="muted">vs</span> <span>{meta.black}</span>
        </div>
        <TopbarMenu
          items={[
            { key: 'flip', label: 'Flip', icon: <Ic.IconFlip />, onClick: () => setFlipped((f) => !f), testid: 'flip', title: 'Flip board (F)' },
            { key: 'play', label: 'Play from here', icon: <Ic.IconPlay />, onClick: () => setPlaying(true), testid: 'play-from-here', title: 'Play against Stockfish from this position' },
          ]}
        />
      </header>
      {mobile && sheet && (
        <div className="sheet-backdrop" data-testid="coach-sheet" onClick={() => setSheet(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <CoachBubble node={cur} analyzing={analyzing} retrying={!!retry} full />
            <button onClick={() => setSheet(false)}>Close</button>
          </div>
        </div>
      )}
      {playing && <PlayEngine engineMode={settings.engine} startFen={cur.fen} onExit={() => setPlaying(false)} />}
      {reviewing && (
        <div className="progress" data-testid="progress">
          <div className="bar" style={{ width: `${pct}%` }} />
          <span>
            Analyzing {progress.done}/{progress.total}
          </span>
        </div>
      )}
      <div className="layout">
        <div className="board-col">
          {playerBar(flipped ? 'w' : 'b')}
          <div className="review-hero">
            {mobile && (
              <div className="coach-strip" data-testid="coach-strip" {...stripSwipe}>
                {analyzing && (
                  <div className="strip-progress" data-testid="strip-progress">
                    <div style={reviewing ? { width: `${pct}%` } : undefined} className={reviewing ? '' : 'indet'} />
                  </div>
                )}
                <img className="coach-avatar" src={import.meta.env.BASE_URL + 'coach-avatar.svg'} alt="" width={84} height={84} />
                <div className="bubble-hit" onClick={() => setSheet(true)}>
                  <CoachBubble node={cur} analyzing={analyzing} retrying={!!retry} />
                </div>
              </div>
            )}
            {mobile && tree.inSideLine(cur) && (
              <button className="mobile-back-main" data-testid="mobile-back-main" onClick={() => select(tree.gameAnchor(cur))}>
                Back to game
              </button>
            )}
            <div className="board-wrap">
              <EvalBar score={score} flipped={flipped} />
              <Board fen={boardFen} flipped={flipped} last={last} badge={badge} arrows={arrows} compact={mobile} onMove={onMove} />
            </div>
            {mobile && <MobileMoveStrip tree={tree} cur={cur} goto={goto} ver={mainVer} />}
          </div>
          {playerBar(flipped ? 'b' : 'w')}
          {!fenOnly && <EvalGraph nodes={mainNodes} ver={mainVer} curPly={anchorPly} onJump={goto} />}
        </div>
        <div className="side-col">
          <div className="panel-head">
            <span className="panel-head-icon" aria-hidden="true">&#9822;</span>
            <span>Game Review</span>
          </div>
          <div className="panel-body">
          {review && <SummaryCard review={review} white={meta.white} black={meta.black} elapsed={elapsed} />}
          {tree.inSideLine(cur) && (
            <div className="sideline-banner" data-testid="sideline-banner" role="status">
              <span>Trying a line from move {fullMove(tree.gameAnchor(cur))}</span>
              <span className="grow" />
              {cur.children.length === 0 && (
                <button data-testid="undo-side" onClick={undoSide} title="Undo last move of this line">
                  Undo
                </button>
              )}
              <button className="primary" data-testid="back-main" onClick={() => select(tree.gameAnchor(cur))}>
                Back to game
              </button>
            </div>
          )}
          <CoachPanel
            node={cur}
            analyzing={analyzing}
            onPlayLine={playLine}
            retry={retry}
            canRetry={canRetry}
            onRetry={() => setRetry({ state: 'idle', shown: false })}
            onShowAnswer={() => setRetry((x) => (x ? { ...x, shown: true } : x))}
            onExitRetry={() => setRetry(null)}
          />
          <EnginePanel on={liveOn} setOn={setLiveOn} live={live} paused={reviewing || pending > 0} node={cur} onPlayLine={playLine} />
          <OpeningExplorer
            fen={cur.fen}
            playedUci={tree.inSideLine(cur) ? undefined : cur.children[0]?.uci}
            onPlay={(uci) => playLine(cur, { uci: [uci] } as unknown as PvLine)}
          />
          <MoveList tree={tree} cur={cur} onSelect={goto} onDelete={del} pendingIds={pendingIds.current} ver={tick} />
          {cur.review && (
            <div className="muted small">
              {CLASSIFICATION_INFO[cur.review.classification].label}
            </div>
          )}
          </div>
          <div className="panel-foot">
          <div className="nav">
            <div className="nav-arrows">
              <button onClick={() => goto(tree.root)} title="Start (Up)" aria-label="Start">
                <Ic.IconFirst />
              </button>
              <button onClick={() => cur.parent && goto(cur.parent)} title="Back (Left)" aria-label="Back" data-testid="prev">
                <Ic.IconPrev />
              </button>
              <button onClick={() => cur.children[0] && goto(cur.children[0])} title="Forward (Right)" aria-label="Forward" data-testid="next">
                <Ic.IconNext />
              </button>
              <button onClick={() => goto(tree.end(cur))} title="End (Down)" aria-label="End">
                <Ic.IconLast />
              </button>
            </div>
            <div className="nav-keys">
              <button className="nav-key" disabled={!prevMoment} onClick={() => prevMoment && goto(prevMoment)} data-testid="prev-moment">
                <Ic.IconPrev size={14} />
                <span>Prev key</span>
              </button>
              <button className="nav-key" disabled={!nextMoment} onClick={() => nextMoment && goto(nextMoment)} data-testid="next-moment">
                <span>Next key</span>
                <Ic.IconNext size={14} />
              </button>
            </div>
          </div>
          </div>
        </div>
      </div>
    </div>
  );
}
