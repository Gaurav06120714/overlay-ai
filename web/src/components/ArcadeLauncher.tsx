"use client";

import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import Game2048 from "./Game2048";

export function ArcadeLauncher() {
  const [isOpen, setIsOpen] = useState(false);
  const [activeGame, setActiveGame] = useState<"2048" | null>(null);

  // Dragging state
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{ startX: number; startY: number; initialX: number; initialY: number }>({
    startX: 0, startY: 0, initialX: 0, initialY: 0
  });

  // Position the widget on mount — responsive
  useEffect(() => {
    if (isOpen) {
      const vw = window.innerWidth;
      const isMobile = vw < 500;
      if (isMobile) {
        // Center horizontally with small margin on mobile
        const x = Math.max(8, (vw - Math.min(vw - 16, 340)) / 2);
        const y = 60;
        setPosition({ x, y });
      } else {
        // Position on the top right on desktop/tablet
        const width = 340;
        const x = Math.max(20, vw - width - 40);
        const y = Math.max(20, 80);
        setPosition({ x, y });
      }
    }
  }, [isOpen]);

  const handlePointerDown = (e: React.PointerEvent) => {
    // Only allow dragging from the header
    if (!(e.target as HTMLElement).closest('.arcade-drag-handle')) return;
    setIsDragging(true);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initialX: position.x,
      initialY: position.y,
    };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setPosition({
      x: dragRef.current.initialX + dx,
      y: dragRef.current.initialY + dy,
    });
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    setIsDragging(false);
    (e.target as HTMLElement).releasePointerCapture(e.pointerId);
  };

  const openArcade = () => {
    setIsOpen(true);
    if (!activeGame) setActiveGame("2048"); // Default to 2048
  };

  const widgetContent = isOpen ? (
    <div
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        transform: `translate(${position.x}px, ${position.y}px)`,
        zIndex: 2147483647, // Maximum z-index
        width: "100%",
        maxWidth: "min(340px, calc(100vw - 16px))",
        background: "rgba(15, 23, 42, 0.85)",
        backdropFilter: "blur(16px)",
        WebkitBackdropFilter: "blur(16px)",
        border: "1px solid rgba(255, 255, 255, 0.15)",
        borderRadius: "16px",
        color: "#f8fafc",
        boxShadow: "0 24px 50px -12px rgba(0,0,0,0.6), 0 0 24px rgba(99, 102, 241, 0.25)",
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        pointerEvents: "auto",
        userSelect: isDragging ? "none" : "auto",
        // Force the typography to be standard and clean inside the widget
        fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
      }}
    >
      {/* Header / Drag Handle */}
      <div
        className="arcade-drag-handle"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "14px 18px",
          background: "linear-gradient(135deg, rgba(99, 102, 241, 0.85), rgba(236, 72, 153, 0.85))",
          borderBottom: "1px solid rgba(255, 255, 255, 0.1)",
          fontWeight: 600,
          fontSize: "15px",
          cursor: isDragging ? "grabbing" : "grab",
          touchAction: "none", // Prevent native scrolling on mobile when dragging
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "10px", color: "#fff", textShadow: "0 1px 3px rgba(0,0,0,0.3)" }}>
          <div style={{
            width: "8px", height: "8px", borderRadius: "50%", background: "#4ade80",
            boxShadow: "0 0 8px #4ade80",
            animation: "cv-pulse 2s infinite"
          }}></div>
          Overlay Arcade
        </div>
        <div style={{ display: "flex", gap: "8px" }}>
          <button
            onClick={() => setIsOpen(false)}
            style={{
              width: "24px", height: "24px", borderRadius: "50%",
              display: "flex", alignItems: "center", justifyContent: "center",
              fontSize: "14px", background: "rgba(255,255,255,0.2)",
              border: "none", color: "#fff", cursor: "pointer", transition: "background 0.2s"
            }}
            onMouseEnter={(e) => e.currentTarget.style.background = "rgba(255,255,255,0.4)"}
            onMouseLeave={(e) => e.currentTarget.style.background = "rgba(255,255,255,0.2)"}
          >
            ✕
          </button>
        </div>
      </div>

      {/* Body */}
      <div style={{ padding: "20px", maxHeight: "85vh", overflowY: "auto", overflowX: "hidden" }}>
        {/* Inject CSS animation for the dot */}
        <style>{`
          @keyframes cv-pulse {
            0%, 100% { opacity: 1; }
            50% { opacity: 0.5; }
          }
          /* Override Game2048 styles specific to this dark widget */
          .arcade-drag-handle * {
            user-select: none;
          }
        `}</style>
        {activeGame === "2048" && <Game2048 />}
      </div>
    </div>
  ) : null;

  return (
    <>
      <button className="ic-btn" title="Arcade" onClick={openArcade} style={{ position: "relative", color: isOpen ? "var(--brand)" : "inherit" }}>
        <svg className="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2" y="6" width="20" height="12" rx="2"></rect>
          <path d="M6 12h4"></path>
          <path d="M8 10v4"></path>
          <path d="M15 13h.01"></path>
          <path d="M18 11h.01"></path>
        </svg>
      </button>
      {isOpen && typeof document !== "undefined" && createPortal(widgetContent, document.body)}
    </>
  );
}
