"use client";

import { useEffect } from "react";

export default function PieceRouteClient({ collectionId, pieceId, title }: { collectionId: string; pieceId: string; title: string }) {
  const destination = `/?collection=${encodeURIComponent(collectionId)}&piece=${encodeURIComponent(pieceId)}`;

  useEffect(() => {
    window.location.replace(destination);
  }, [destination]);

  return (
    <main style={{ display: "grid", minHeight: "100vh", placeItems: "center", padding: "32px", background: "#e6e0d5", color: "#272520" }}>
      <p style={{ fontFamily: "var(--font-serif)", fontSize: "clamp(26px, 5vw, 52px)", textAlign: "center" }}>
        Opening <a href={destination} style={{ color: "inherit" }}>{title}</a>…
      </p>
    </main>
  );
}
