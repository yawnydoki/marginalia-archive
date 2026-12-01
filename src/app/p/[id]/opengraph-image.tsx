import { ImageResponse } from "next/og";
import { notFound } from "next/navigation";
import { getPublishedPieceForBuild, getPublishedPiecesForBuild } from "@/lib/published-content";
import { resolvePieceTone } from "@/lib/content";

export const alt = "A piece from the Marginalia archive";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const dynamic = "force-static";

export async function generateStaticParams() {
  const pieces = await getPublishedPiecesForBuild();
  return pieces.map((piece) => ({ id: piece.id }));
}

const toneColors = {
  ink: { background: "#232a30", ink: "#ebe7de" },
  paper: { background: "#f1eadc", ink: "#272520" },
  rose: { background: "#cda9a0", ink: "#3b2422" },
  blue: { background: "#a9bac2", ink: "#26363b" },
  sage: { background: "#8e9883", ink: "#172017" },
  clay: { background: "#b97856", ink: "#2f1d15" },
};

export default async function OpenGraphImage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const piece = await getPublishedPieceForBuild(id);
  if (!piece) notFound();
  const colors = toneColors[resolvePieceTone(piece.tone, piece.id)];
  const excerpt = piece.excerpt || piece.body.split(/\r?\n/).find(Boolean) || "A page kept in the archive.";

  return new ImageResponse(
    <div style={{ display: "flex", width: "100%", height: "100%", padding: "76px", background: "#ded7ca", color: colors.ink }}>
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: "100%", padding: "58px 64px", border: "1px solid rgba(39,37,32,.16)", background: colors.background }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontFamily: "monospace", fontSize: 18, letterSpacing: 4, textTransform: "uppercase", opacity: .62 }}>
          <span>Marginalia</span><span>{piece.date}</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", maxWidth: 920 }}>
          <div style={{ fontFamily: "Georgia, serif", fontSize: 76, lineHeight: .96, letterSpacing: -3 }}>{piece.title}</div>
          <div style={{ marginTop: 32, fontFamily: "Georgia, serif", fontSize: 29, lineHeight: 1.35, opacity: .72 }}>{excerpt.slice(0, 180)}</div>
        </div>
      </div>
    </div>,
    size,
  );
}
