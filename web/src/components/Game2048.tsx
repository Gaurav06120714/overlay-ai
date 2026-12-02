"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { submit2048Score, getMy2048 } from "@/lib/gameApi";
import { CoinIcon } from "@/components/BadgeShop";

type Tile = {
  id: number;
  val: number;
  r: number;
  c: number;
  isNew: boolean;
};

export default function Game2048() {
  const [tiles, setTiles] = useState<Tile[]>([]);
  const [score, setScore] = useState(0);
  const [bestScore, setBestScore] = useState(0);
  const [status, setStatus] = useState<"playing" | "won" | "over">("playing");
  const [coinPop, setCoinPop] = useState<{ amount: number; isNewHigh: boolean } | null>(null);

  const tileIdCounter = useRef(0);
  const boardRef = useRef<HTMLDivElement>(null);
  const submittedRef = useRef(false);

  // On game end, submit the score → award coins (server) → celebrate.
  useEffect(() => {
    if (status === "playing") { submittedRef.current = false; return; }
    if (submittedRef.current || score <= 0) return;
    submittedRef.current = true;
    const bestTile = tiles.reduce((m, t) => Math.max(m, t.val), 0);
    submit2048Score(score, bestTile)
      .then((r) => {
        if (r.isNewHigh) {
          setBestScore(score);
        }
        if (r.coinsAwarded > 0) {
          setCoinPop({ amount: r.coinsAwarded, isNewHigh: r.isNewHigh });
          setTimeout(() => setCoinPop(null), 2600);
          window.dispatchEvent(new Event("cv:coins-updated"));
        }
      })
      .catch(() => {});
  }, [status, score, tiles]);

  // Initialize
  useEffect(() => {
    startNewGame();
    getMy2048().then(data => {
      if (data && data.bestScore) {
        setBestScore(data.bestScore);
      }
    }).catch(() => {});
  }, []);

  const createTile = (val: number, r: number, c: number): Tile => {
    tileIdCounter.current += 1;
    return { id: tileIdCounter.current, val, r, c, isNew: true };
  };

  const spawnRandomTile = (currentTiles: Tile[]) => {
    const emptyCells = [];
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        if (!currentTiles.find(t => t.r === r && t.c === c)) {
          emptyCells.push({ r, c });
        }
      }
    }
    if (emptyCells.length === 0) return currentTiles;
    const { r, c } = emptyCells[Math.floor(Math.random() * emptyCells.length)];
    const val = Math.random() < 0.9 ? 2 : 4;
    return [...currentTiles, createTile(val, r, c)];
  };

  const startNewGame = () => {
    let initialTiles = spawnRandomTile([]);
    initialTiles = spawnRandomTile(initialTiles);
    setTiles(initialTiles);
    setScore(0);
    setStatus("playing");
  };

  // Logic arrays are 4x4 of Tile | null
  const move = useCallback((direction: "up" | "down" | "left" | "right") => {
    if (status !== "playing") return;

    // Reset isNew
    const currentTiles = tiles.map(t => ({ ...t, isNew: false }));
    
    // Create 2D grid of current tiles
    const grid: (Tile | null)[][] = Array(4).fill(null).map(() => Array(4).fill(null));
    currentTiles.forEach(t => { grid[t.r][t.c] = t; });

    let scoreInc = 0;
    let moved = false;
    const newTiles: Tile[] = [];

    const traverse = (dir: string) => {
      for (let i = 0; i < 4; i++) {
        const row: (Tile | null)[] = [];
        for (let j = 0; j < 4; j++) {
          if (dir === "left") row.push(grid[i][j]);
          if (dir === "right") row.push(grid[i][3 - j]);
          if (dir === "up") row.push(grid[j][i]);
          if (dir === "down") row.push(grid[3 - j][i]);
        }

        // Slide logic
        let writeIdx = 0;
        let lastMerged = false;
        
        for (let j = 0; j < 4; j++) {
          const t = row[j];
          if (!t) continue;
          
          if (writeIdx > 0 && row[writeIdx - 1]?.val === t.val && !lastMerged) {
            // Merge
            const prevT = row[writeIdx - 1]!;
            prevT.val *= 2;
            scoreInc += prevT.val;
            
            // We only keep prevT, but we must mark that a move happened
            moved = true;
            lastMerged = true;
          } else {
            // Move to writeIdx
            row[writeIdx] = t;
            if (writeIdx !== j) {
              row[j] = null;
              moved = true;
            }
            lastMerged = false;
            writeIdx++;
          }
        }
        while(writeIdx < 4) { row[writeIdx++] = null; }

        // Update tile objects with new r, c
        for (let j = 0; j < 4; j++) {
          const t = row[j];
          if (t) {
            if (dir === "left") { t.r = i; t.c = j; }
            if (dir === "right") { t.r = i; t.c = 3 - j; }
            if (dir === "up") { t.r = j; t.c = i; }
            if (dir === "down") { t.r = 3 - j; t.c = i; }
            newTiles.push(t);
          }
        }
      }
    };

    traverse(direction);

    if (moved) {
      const finalTiles = spawnRandomTile(newTiles);
      setTiles(finalTiles);
      const newScore = score + scoreInc;
      setScore(newScore);

      if (finalTiles.some(t => t.val >= 2048)) {
        setStatus("won");
      } else if (!hasMoves(finalTiles)) {
        setStatus("over");
      }
    }
  }, [tiles, score, status]);

  const hasMoves = (currentTiles: Tile[]) => {
    if (currentTiles.length < 16) return true;
    const grid: (Tile | null)[][] = Array(4).fill(null).map(() => Array(4).fill(null));
    currentTiles.forEach(t => { grid[t.r][t.c] = t; });
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        const val = grid[r][c]?.val;
        if (c < 3 && val === grid[r][c + 1]?.val) return true;
        if (r < 3 && val === grid[r + 1][c]?.val) return true;
      }
    }
    return false;
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore if typing in input/textarea
      if (document.activeElement?.tagName === "INPUT" || document.activeElement?.tagName === "TEXTAREA") {
        return;
      }
      const keys = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "w", "a", "s", "d"];
      if (!keys.includes(e.key)) return;
      
      e.preventDefault(); // STOP SCROLLING
      
      if (e.key === "ArrowUp" || e.key === "w") move("up");
      if (e.key === "ArrowDown" || e.key === "s") move("down");
      if (e.key === "ArrowLeft" || e.key === "a") move("left");
      if (e.key === "ArrowRight" || e.key === "d") move("right");
    };

    window.addEventListener("keydown", handleKeyDown, { passive: false });
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [move]);

  // Touch logic
  const touchStart = useRef<{ x: number, y: number } | null>(null);
  const handleTouchStart = (e: React.TouchEvent) => {
    touchStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };
  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!touchStart.current) return;
    const touchEnd = { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY };
    const dx = touchEnd.x - touchStart.current.x;
    const dy = touchEnd.y - touchStart.current.y;
    const absDx = Math.abs(dx);
    const absDy = Math.abs(dy);

    if (Math.max(absDx, absDy) > 30) {
      if (absDx > absDy) {
        move(dx > 0 ? "right" : "left");
      } else {
        move(dy > 0 ? "down" : "up");
      }
    }
    touchStart.current = null;
  };

  return (
    <div className="g2048-panel" onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd} style={{ display: 'flex', flexDirection: 'column', gap: '16px', alignItems: 'center', justifyContent: 'center', padding: '12px 0', position: 'relative', width: '100%' }}>
      <style>{`@keyframes cvCoinFloat{0%{transform:translate(-50%,0) scale(.6);opacity:0}18%{transform:translate(-50%,-8px) scale(1);opacity:1}100%{transform:translate(-50%,-96px) scale(1);opacity:0}}`}</style>
      {coinPop && (
        <div style={{ position: 'absolute', top: 44, left: '50%', zIndex: 20, pointerEvents: 'none', textAlign: 'center', animation: 'cvCoinFloat 2.6s ease-out forwards' }}>
          <div style={{ fontWeight: 800, fontSize: 22, color: '#b8860b', textShadow: '0 2px 6px rgba(0,0,0,.15)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>+{coinPop.amount} <CoinIcon size={20} /></div>
          {coinPop.isNewHigh && <div style={{ fontWeight: 700, fontSize: 13, color: '#2B45D4' }}>🎉 New high score! +10</div>}
        </div>
      )}
      <div className="g2048-board" ref={boardRef} style={{ flexShrink: 0, width: '100%', maxWidth: '280px' }}>
        {Array(16).fill(0).map((_, i) => (
          <div key={i} className="g2048-cell" style={{ top: `${Math.floor(i / 4) * 25}%`, left: `${(i % 4) * 25}%` }} />
        ))}
        {tiles.map((t) => (
          <div key={t.id} className={`g2048-tile g2048-t${t.val} ${t.isNew ? 'g2048-tile-new' : ''}`} style={{ top: `${t.r * 25}%`, left: `${t.c * 25}%` }}>
            <div className="g2048-tile-inner">{t.val}</div>
          </div>
        ))}
        {status !== "playing" && (
          <div className="g2048-overlay">
            <h3>{status === "won" ? "You Win!" : "Game Over"}</h3>
            <div style={{ display: "flex", gap: "8px" }}>
              <button className="btn btn-primary" onClick={startNewGame}>Try Again</button>
              {status === "won" && <button className="btn" onClick={() => setStatus("playing")}>Keep Playing</button>}
            </div>
          </div>
        )}
      </div>
      
      <div style={{ display: 'flex', alignItems: 'center', gap: '20px', width: '100%', maxWidth: '280px', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: '20px' }}>
          <div>
            <div className="label-text faint" style={{ fontSize: '11px' }}>SCORE</div>
            <div className="mono ink bold" style={{ fontSize: '20px' }}>{score}</div>
          </div>
          <div>
            <div className="label-text faint" style={{ fontSize: '11px' }}>BEST</div>
            <div className="mono ink bold" style={{ fontSize: '20px' }}>{bestScore}</div>
          </div>
        </div>
        <button className="btn icon-btn" onClick={startNewGame} title="Restart" style={{ padding: '8px 14px', fontSize: '13px' }}>
          ⟲ Restart
        </button>
      </div>
    </div>
  );
}
