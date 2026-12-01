import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPublishedPieceForBuild, getPublishedPiecesForBuild } from "@/lib/published-content";
import PieceRouteClient from "./piece-route-client";

export const dynamicParams = false;

export async function generateStaticParams() {
  const pieces = await getPublishedPiecesForBuild();
  return pieces.map((piece) => ({ id: piece.id }));
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const piece = await getPublishedPieceForBuild(id);
  if (!piece) return {};
  const description = piece.excerpt || piece.body.split(/\r?\n/).find(Boolean) || "A piece from the Marginalia archive.";
  return {
    title: `${piece.title} — Marginalia`,
    description,
    alternates: { canonical: `/p/${piece.id}/` },
    openGraph: {
      type: "article",
      title: piece.title,
      description,
      url: `/p/${piece.id}/`,
      siteName: "Marginalia",
    },
    twitter: {
      card: "summary_large_image",
      title: piece.title,
      description,
    },
  };
}

export default async function PieceRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const piece = await getPublishedPieceForBuild(id);
  if (!piece) notFound();
  return <PieceRouteClient collectionId={piece.collection} pieceId={piece.id} title={piece.title} />;
}
