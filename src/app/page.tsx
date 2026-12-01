"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { collection, doc, onSnapshot, query, serverTimestamp, setDoc, where } from "firebase/firestore";
import styles from "./page.module.css";
import {
  collectionFromDocument,
  formatPieceNumber,
  pieceFromDocument,
  resolvePieceLettering,
  resolvePieceSurface,
  resolvePieceTone,
  sortCollections,
  sortPieces,
  type ArchiveCollection,
  type Piece,
} from "@/lib/content";
import { getFirebaseServices, isFirebaseConfigured } from "@/lib/firebase";

type TimeMood = "morning" | "day" | "dusk" | "night" | "afterMidnight";

const VISITED_STORAGE_KEY = "marginalia.visited";
const REACHED_STORAGE_KEY = "marginalia.reached";
const VISITOR_STORAGE_KEY = "marginalia.visitor";
const TEST_COLLECTION_ID = "__test_interactions";
const REACH_COUNT_THRESHOLD = 5;
const WALL_BATCH_SIZE = 24;

const developmentTestCollection: ArchiveCollection | null = process.env.NODE_ENV === "development" ? {
  id: TEST_COLLECTION_ID,
  title: "Interaction studies",
  subtitle: "Local previews only",
  color: "#695b4d",
} : null;

const developmentTestPieces: Piece[] = process.env.NODE_ENV === "development" ? [
  {
    id: "__test_normal",
    title: "The quiet card",
    kind: "fragment",
    date: "Local preview",
    time: "",
    collection: TEST_COLLECTION_ID,
    excerpt: "One gesture. Nothing stands between the visitor and the page.",
    body: "This is the normal opening.\n\nOne click carries the visitor directly into the reader.",
    number: null,
    order: -4000,
    reachCount: 0,
    tone: "paper",
    size: "medium",
    surface: "paper",
    lettering: "editorial",
    interaction: "none",
    published: true,
  },
  {
    id: "__test_hold",
    title: "Held long enough",
    kind: "fragment",
    date: "Local preview",
    time: "",
    collection: TEST_COLLECTION_ID,
    excerpt: "Some pages ask for a moment of pressure before they give way.",
    body: "This page opens only after a deliberate hold.\n\nRelease too soon and it remains where it was.",
    number: null,
    order: -3000,
    reachCount: 0,
    tone: "sage",
    size: "medium",
    surface: "notes",
    lettering: "handwritten",
    interaction: "hold",
    published: true,
  },
  {
    id: "__test_uncover",
    title: "Under the seal",
    kind: "fragment",
    date: "Local preview",
    time: "",
    collection: TEST_COLLECTION_ID,
    excerpt: "A folded surface, a small seal, and something kept underneath.",
    body: "The first gesture breaks the seal.\n\nThe second opens what it was protecting.",
    number: null,
    order: -2000,
    reachCount: 0,
    tone: "rose",
    size: "large",
    surface: "plain",
    lettering: "typewriter",
    interaction: "uncover",
    published: true,
  },
  {
    id: "__test_turn",
    title: "On the reverse",
    kind: "fragment",
    date: "Local preview",
    time: "",
    collection: TEST_COLLECTION_ID,
    excerpt: "The other side knows how this page should begin.",
    body: "Turn the card once to find its reverse.\n\nA second gesture opens the complete page.",
    number: null,
    order: -1000,
    reachCount: 0,
    tone: "blue",
    size: "medium",
    surface: "notes",
    lettering: "typewriter",
    interaction: "turn",
    published: true,
  },
] : [];

function getStableSeed(id: string) {
  return Array.from(id).reduce((total, character) => total + character.charCodeAt(0), 0);
}

function getPresentationProfile(id: string) {
  const seed = getStableSeed(id);
  return {
    tilt: ((seed % 13) - 6) * 0.1,
    grain: 0.08 + (seed % 5) * 0.025,
  };
}

function getCollectionPersonality(id: string) {
  return getStableSeed(id) % 4;
}

function readRememberedSet(key: string) {
  try {
    const value = JSON.parse(window.localStorage.getItem(key) ?? "[]");
    return new Set<string>(Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
  } catch {
    return new Set<string>();
  }
}

function rememberSet(key: string, value: Set<string>) {
  try {
    window.localStorage.setItem(key, JSON.stringify([...value]));
  } catch {
    // Local memory is a convenience; the archive remains usable when storage is blocked.
  }
}

function useDialogFocus(isOpen: boolean, dialogRef: RefObject<HTMLElement | null>, onClose: () => void) {
  const closeRef = useRef(onClose);

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen || !dialogRef.current) return;
    const dialog = dialogRef.current;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusableSelector = "button:not([disabled]):not([tabindex='-1']), a[href]:not([tabindex='-1']), input:not([disabled]):not([tabindex='-1']), select:not([disabled]):not([tabindex='-1']), textarea:not([disabled]):not([tabindex='-1']), [tabindex]:not([tabindex='-1'])";
    const focusInitial = window.requestAnimationFrame(() => {
      const initial = dialog.querySelector<HTMLElement>("[data-dialog-initial-focus]")
        ?? dialog.querySelector<HTMLElement>(focusableSelector)
        ?? dialog;
      initial.focus();
    });
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = [...dialog.querySelectorAll<HTMLElement>(focusableSelector)]
        .filter((element) => !element.hasAttribute("disabled") && element.getClientRects().length > 0);
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(focusInitial);
      document.removeEventListener("keydown", handleKeyDown);
      previouslyFocused?.focus();
    };
  }, [dialogRef, isOpen]);
}

function getPieceUrl(piece: Piece) {
  const url = new URL(window.location.href);
  url.pathname = `/p/${encodeURIComponent(piece.id)}/`;
  url.search = "";
  url.hash = "";
  return url;
}

function updateCollectionUrl(collectionId: string | null, pieceId: string | null = null) {
  const url = new URL(window.location.href);
  const currentCollectionId = url.searchParams.get("collection");
  const currentPieceId = url.searchParams.get("piece");
  if (collectionId === currentCollectionId && pieceId === currentPieceId) return;

  if (collectionId) url.searchParams.set("collection", collectionId);
  else url.searchParams.delete("collection");
  if (collectionId && pieceId) url.searchParams.set("piece", pieceId);
  else url.searchParams.delete("piece");
  url.hash = "";
  window.history.pushState(null, "", `${url.pathname}${url.search}`);
}

async function shareLink({ title, text, url, fallbackLabel, onDone }: {
  title: string;
  text: string;
  url: string;
  fallbackLabel: string;
  onDone: () => void;
}) {
  try {
    if (navigator.share) {
      await navigator.share({ title, text, url });
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(url);
    } else {
      window.prompt(fallbackLabel, url);
    }
    onDone();
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return;
    window.prompt(fallbackLabel, url);
  }
}

export default function Home() {
  const [view, setView] = useState<"wall" | "shelf">("wall");
  const [pieces, setPieces] = useState<Piece[]>([]);
  const [collections, setCollections] = useState<ArchiveCollection[]>([]);
  const [archiveStatus, setArchiveStatus] = useState<"loading" | "ready" | "unconfigured" | "error">(
    isFirebaseConfigured ? "loading" : "unconfigured",
  );
  const [selected, setSelected] = useState<Piece | null>(null);
  const [driftPiece, setDriftPiece] = useState<Piece | null>(null);
  const [showTestEntries, setShowTestEntries] = useState(process.env.NODE_ENV === "development");
  const [reachedPieces, setReachedPieces] = useState<Set<string>>(() => new Set());
  const [visitedPieces, setVisitedPieces] = useState<Set<string>>(() => new Set());
  const [timeMood, setTimeMood] = useState<TimeMood>("day");
  const [isDraggingShelf, setIsDraggingShelf] = useState(false);
  const [sharedPieceId, setSharedPieceId] = useState<string | null>(null);
  const [reachingPieceId, setReachingPieceId] = useState<string | null>(null);
  const [reachError, setReachError] = useState<string | null>(null);
  const [visibleWallCount, setVisibleWallCount] = useState(WALL_BATCH_SIZE);
  const shelfRef = useRef<HTMLDivElement>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const readerDialogRef = useRef<HTMLDivElement>(null);
  const driftDialogRef = useRef<HTMLDivElement>(null);
  const readerSwipeStart = useRef<{ x: number; y: number } | null>(null);
  const shelfDrag = useRef({ active: false, moved: false, startX: 0, scrollLeft: 0 });
  const loadedArchiveData = useRef({ pieces: false, collections: false });
  const visitorIdRef = useRef<string | null>(null);

  useEffect(() => {
    const updateMood = () => {
      const hour = new Date().getHours();
      if (hour < 5) setTimeMood("afterMidnight");
      else if (hour < 12) setTimeMood("morning");
      else if (hour < 17) setTimeMood("day");
      else if (hour < 20) setTimeMood("dusk");
      else setTimeMood("night");
    };
    const loadRememberedState = window.requestAnimationFrame(() => {
      setVisitedPieces(readRememberedSet(VISITED_STORAGE_KEY));
      setReachedPieces(readRememberedSet(REACHED_STORAGE_KEY));
      updateMood();
    });
    const moodTimer = window.setInterval(updateMood, 60_000);
    return () => {
      window.cancelAnimationFrame(loadRememberedState);
      window.clearInterval(moodTimer);
    };
  }, []);

  useEffect(() => {
    const services = getFirebaseServices();
    if (!services) return;

    const publicPieces = query(collection(services.db, "pieces"), where("published", "==", true));
    return onSnapshot(
      publicPieces,
      (snapshot) => {
        const nextPieces = snapshot.docs.map((document) => pieceFromDocument(document.id, document.data()));
        setPieces(sortPieces(nextPieces));
        setSelected((current) => {
          if (!current || current.id.startsWith("__test_")) return current;
          return nextPieces.find((piece) => piece.id === current.id) ?? current;
        });
        loadedArchiveData.current.pieces = true;
        if (loadedArchiveData.current.collections) setArchiveStatus("ready");
      },
      () => setArchiveStatus("error"),
    );
  }, []);

  useEffect(() => {
    const services = getFirebaseServices();
    if (!services) return;

    return onSnapshot(
      collection(services.db, "collections"),
      (snapshot) => {
        const nextCollections = snapshot.docs.map((document) => collectionFromDocument(document.id, document.data()));
        setCollections(sortCollections(nextCollections));
        loadedArchiveData.current.collections = true;
        if (loadedArchiveData.current.pieces) setArchiveStatus("ready");
      },
      () => setArchiveStatus("error"),
    );
  }, []);

  const wallPieces = useMemo(
    () => showTestEntries ? [...developmentTestPieces, ...pieces] : pieces,
    [pieces, showTestEntries],
  );
  const renderedWallPieces = useMemo(
    () => wallPieces.slice(0, visibleWallCount),
    [visibleWallCount, wallPieces],
  );
  const hasMoreWallPieces = renderedWallPieces.length < wallPieces.length;

  useEffect(() => {
    if (!hasMoreWallPieces || !loadMoreRef.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleWallCount((current) => Math.min(current + WALL_BATCH_SIZE, wallPieces.length));
        }
      },
      { rootMargin: "700px 0px" },
    );
    observer.observe(loadMoreRef.current);
    return () => observer.disconnect();
  }, [hasMoreWallPieces, wallPieces.length]);

  const visibleCollections = useMemo(
    () => showTestEntries && developmentTestCollection ? [developmentTestCollection, ...collections] : collections,
    [collections, showTestEntries],
  );

  const activeCollection = useMemo(
    () => visibleCollections.find((collection) => collection.id === selected?.collection),
    [selected, visibleCollections],
  );

  const collectionPieces = useMemo(
    () => (selected ? wallPieces.filter((piece) => piece.collection === selected.collection) : []),
    [selected, wallPieces],
  );

  const shelfCollections = useMemo(
    () => collections.filter((item) => pieces.some((piece) => piece.collection === item.id)),
    [collections, pieces],
  );

  const collectionPieceIndex = selected
    ? collectionPieces.findIndex((piece) => piece.id === selected.id)
    : -1;
  const selectedSurface = selected ? resolvePieceSurface(selected.surface, selected.id) : "paper";
  const selectedLettering = selected ? resolvePieceLettering(selected.lettering, selected.id) : "editorial";

  const driftSeed = driftPiece ? getStableSeed(driftPiece.id) : 0;
  const driftCollection = driftPiece
    ? visibleCollections.find((collection) => collection.id === driftPiece.collection)
    : null;
  const driftStyle = driftPiece ? {
    "--drift-entry-x": `${driftSeed % 2 === 0 ? -64 : 64}px`,
    "--drift-entry-y": `${28 + driftSeed % 34}px`,
    "--drift-rotate": `${((driftSeed % 9) - 4) * .22}deg`,
  } as React.CSSProperties : undefined;

  useEffect(() => {
    document.body.style.overflow = selected || driftPiece ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [driftPiece, selected]);

  const openPiece = useCallback((piece: Piece, syncCollectionUrl = true) => {
    setSelected(piece);
    if (syncCollectionUrl && !piece.id.startsWith("__test_")) updateCollectionUrl(piece.collection, piece.id);
    if (piece.id.startsWith("__test_")) return;
    setVisitedPieces((current) => {
      if (current.has(piece.id)) return current;
      const next = new Set(current);
      next.add(piece.id);
      rememberSet(VISITED_STORAGE_KEY, next);
      return next;
    });
  }, []);

  const openCollection = (collectionId: string) => {
    const firstPiece = pieces.find((piece) => piece.collection === collectionId);
    if (firstPiece) openPiece(firstPiece);
  };

  const closeReader = () => {
    setSelected(null);
    updateCollectionUrl(null);
  };

  useDialogFocus(Boolean(selected), readerDialogRef, closeReader);
  useDialogFocus(Boolean(driftPiece), driftDialogRef, () => setDriftPiece(null));

  const sharePiece = async (piece: Piece) => {
    const url = getPieceUrl(piece).toString();
    await shareLink({
      title: `${piece.title} — Marginalia`,
      text: piece.excerpt || `Read ${piece.title} in the Marginalia archive.`,
      url,
      fallbackLabel: "Copy this piece link:",
      onDone: () => {
        setSharedPieceId(piece.id);
        window.setTimeout(() => {
          setSharedPieceId((current) => current === piece.id ? null : current);
        }, 1800);
      },
    });
  };

  useEffect(() => {
    if (archiveStatus !== "ready") return;

    const openLinkedCollection = () => {
      const url = new URL(window.location.href);
      const collectionId = url.searchParams.get("collection");
      const pieceId = url.searchParams.get("piece");
      if (!collectionId) {
        setSelected(null);
        return;
      }

      setView("shelf");
      const linkedPiece = pieces.find((piece) => piece.collection === collectionId && piece.id === pieceId)
        ?? pieces.find((piece) => piece.collection === collectionId);
      if (!linkedPiece) return;
      openPiece(linkedPiece, false);
    };

    openLinkedCollection();
    window.addEventListener("popstate", openLinkedCollection);
    return () => window.removeEventListener("popstate", openLinkedCollection);
  }, [archiveStatus, openPiece, pieces]);

  const drift = () => {
    if (wallPieces.length === 0) return;
    const unseenPieces = wallPieces.filter((piece) => piece.id.startsWith("__test_") || !visitedPieces.has(piece.id));
    const pool = unseenPieces.length > 0 ? unseenPieces : wallPieces;
    setDriftPiece(pool[Math.floor(Math.random() * pool.length)]);
  };

  const followDrift = () => {
    if (!driftPiece) return;
    const piece = driftPiece;
    setDriftPiece(null);
    openPiece(piece);
  };

  const moveReader = useCallback((direction: -1 | 1) => {
    if (collectionPieceIndex < 0 || collectionPieces.length === 0) return;
    const nextIndex = (collectionPieceIndex + direction + collectionPieces.length) % collectionPieces.length;
    openPiece(collectionPieces[nextIndex]);
  }, [collectionPieceIndex, collectionPieces, openPiece]);

  useEffect(() => {
    if (!selected) return;
    const handleReaderKeys = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        moveReader(-1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        moveReader(1);
      }
    };
    window.addEventListener("keydown", handleReaderKeys);
    return () => window.removeEventListener("keydown", handleReaderKeys);
  }, [moveReader, selected]);

  const startReaderSwipe = (event: React.TouchEvent<HTMLElement>) => {
    const touch = event.changedTouches[0];
    readerSwipeStart.current = { x: touch.clientX, y: touch.clientY };
  };

  const endReaderSwipe = (event: React.TouchEvent<HTMLElement>) => {
    const start = readerSwipeStart.current;
    readerSwipeStart.current = null;
    if (!start) return;
    const touch = event.changedTouches[0];
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    if (Math.abs(deltaX) < 56 || Math.abs(deltaX) < Math.abs(deltaY) * 1.2) return;
    moveReader(deltaX > 0 ? -1 : 1);
  };

  const startShelfDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" || event.button !== 0 || !shelfRef.current) return;
    shelfDrag.current = {
      active: true,
      moved: false,
      startX: event.clientX,
      scrollLeft: shelfRef.current.scrollLeft,
    };
  };

  const dragShelf = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!shelfDrag.current.active || !shelfRef.current) return;
    const distance = event.clientX - shelfDrag.current.startX;
    if (Math.abs(distance) > 5 && !shelfDrag.current.moved) {
      shelfDrag.current.moved = true;
      shelfRef.current.setPointerCapture(event.pointerId);
      setIsDraggingShelf(true);
    }
    if (!shelfDrag.current.moved) return;
    shelfRef.current.scrollLeft = shelfDrag.current.scrollLeft - distance * 1.15;
  };

  const endShelfDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!shelfDrag.current.active || !shelfRef.current) return;
    const moved = shelfDrag.current.moved;
    shelfDrag.current.active = false;
    if (shelfRef.current.hasPointerCapture(event.pointerId)) {
      shelfRef.current.releasePointerCapture(event.pointerId);
    }
    setIsDraggingShelf(false);
    if (moved) {
      window.setTimeout(() => {
        shelfDrag.current.moved = false;
      }, 0);
    }
  };

  const stopBookClickAfterDrag = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!shelfDrag.current.moved) return;
    event.preventDefault();
    event.stopPropagation();
    shelfDrag.current.moved = false;
  };

  const markReached = async (pieceId: string) => {
    if (reachedPieces.has(pieceId)) return;
    const services = getFirebaseServices();
    if (!services) {
      setReachError("The archive is not connected right now.");
      return;
    }
    setReachingPieceId(pieceId);
    setReachError(null);
    try {
      let visitorId = visitorIdRef.current;
      if (!visitorId) {
        try {
          visitorId = window.localStorage.getItem(VISITOR_STORAGE_KEY);
        } catch {
          visitorId = null;
        }
      }
      if (!visitorId) {
        visitorId = typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
        try {
          window.localStorage.setItem(VISITOR_STORAGE_KEY, visitorId);
        } catch {
          // Keep the generated identifier in memory for this visit.
        }
      }
      visitorIdRef.current = visitorId;
      await setDoc(doc(services.db, "responses", `${pieceId}_${visitorId}`), {
        pieceId,
        createdAt: serverTimestamp(),
      });
      setReachedPieces((current) => {
        const next = new Set(current);
        next.add(pieceId);
        rememberSet(REACHED_STORAGE_KEY, next);
        return next;
      });
      setSelected((current) => current?.id === pieceId
        ? { ...current, reachCount: current.reachCount + 1 }
        : current);
    } catch {
      setReachError("That could not be kept. Please try again.");
    } finally {
      setReachingPieceId(null);
    }
  };

  return (
    <main className={`${styles.page} ${styles[`mood_${timeMood}`]}`}>
      <header className={styles.header}>
        <button className={styles.wordmark} onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>
          Marginalia<span>archive</span>
        </button>
        <nav className={styles.nav} aria-label="Archive views">
          <button className={view === "wall" ? styles.activeNav : ""} onClick={() => setView("wall")}>
            Wall
          </button>
          <button className={view === "shelf" ? styles.activeNav : ""} onClick={() => setView("shelf")}>
            Shelf
          </button>
          <button className={styles.driftTrigger} onClick={drift}>Drift</button>
        </nav>
        <p className={styles.issue}>2026</p>
      </header>

      {view === "wall" ? (
        <section className={styles.archive} aria-label="Archive">
          {process.env.NODE_ENV === "development" && (
            <div className={`${styles.sectionMeta} ${styles.wallDevTools}`}>
              <button onClick={() => { setShowTestEntries((current) => !current); setVisibleWallCount(WALL_BATCH_SIZE); }}>{showTestEntries ? "Hide test entries" : "Show test entries"}</button>
            </div>
          )}
          {archiveStatus === "loading" && (
            <div className={styles.archiveNotice} role="status">
              <p>Opening the archive</p>
              <span>Gathering the published pieces…</span>
            </div>
          )}
          {archiveStatus === "unconfigured" && (
            <div className={styles.archiveNotice}>
              <p>The archive is waiting to be connected.</p>
              <span>Add the Firebase web configuration to begin publishing.</span>
            </div>
          )}
          {archiveStatus === "error" && (
            <div className={styles.archiveNotice} role="alert">
              <p>The archive could not be opened.</p>
              <span>Check the Firestore connection and public read rules.</span>
            </div>
          )}
          {archiveStatus === "ready" && wallPieces.length === 0 && (
            <div className={styles.archiveNotice}>
              <p>Nothing has been placed here yet.</p>
              <span>The first published piece will appear on this wall.</span>
            </div>
          )}
          {archiveStatus === "ready" && wallPieces.length > 0 && <div className={styles.masonry}>
            {renderedWallPieces.map((piece, index) => {
              const profile = getPresentationProfile(piece.id);
              const tone = resolvePieceTone(piece.tone, piece.id);
              const surface = resolvePieceSurface(piece.surface, piece.id);
              const lettering = resolvePieceLettering(piece.lettering, piece.id);
              const pieceCollection = visibleCollections.find((item) => item.id === piece.collection);
              const isVisited = visitedPieces.has(piece.id);
              const cardExcerpt = piece.excerpt.trim()
                || piece.body.split(/\r?\n/).find((line) => line.trim())?.trim()
                || "";
              const cardStyle = {
                "--card-tilt": `${profile.tilt}deg`,
                "--grain-opacity": profile.grain,
                "--card-enter-delay": `${Math.min(index, 12) * 55}ms`,
              } as React.CSSProperties;

              return (
                <article
                  key={piece.id}
                  className={[
                    styles.card,
                    styles[tone],
                    surface === "paper" ? null : styles[`surface_${surface}`],
                    lettering === "editorial" ? null : styles[`lettering_${lettering}`],
                    isVisited ? styles.visited : null,
                  ].filter(Boolean).join(" ")}
                  style={cardStyle}
                >
                  <button className={styles.cardOpen} onClick={() => openPiece(piece)} aria-label={`Read: ${piece.title}`}>
                    <span className={styles.cardFace}>
                      <span className={styles.cardBody}>
                        <strong>{piece.title}</strong>
                        {cardExcerpt && <span>{cardExcerpt}</span>}
                      </span>
                    </span>
                  </button>
                  <footer className={styles.cardMeta}>
                    <span className={styles.cardKind}>{pieceCollection?.title ?? "Unfiled"}</span>
                    <span className={styles.cardDate}>
                      {piece.date}{piece.time ? ` · ${piece.time}` : ""}
                    </span>
                  </footer>
                  <button className={styles.cardShare} onClick={() => void sharePiece(piece)} aria-label={`Share: ${piece.title}`} title={sharedPieceId === piece.id ? "Link copied" : "Share"}>
                    {sharedPieceId === piece.id ? (
                      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m5 12.5 4.2 4.2L19 7" /></svg>
                    ) : (
                      <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="18" cy="5" r="2.5" /><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="19" r="2.5" /><path d="m8.2 10.8 7.5-4.4M8.2 13.2l7.5 4.4" /></svg>
                    )}
                  </button>
                </article>
              );
            })}
          </div>}
          {archiveStatus === "ready" && hasMoreWallPieces && (
            <div ref={loadMoreRef} className={styles.wallLoader}>
              <span>Showing {renderedWallPieces.length} of {wallPieces.length}</span>
              <button onClick={() => setVisibleWallCount((current) => Math.min(current + WALL_BATCH_SIZE, wallPieces.length))}>Load more</button>
            </div>
          )}
        </section>
      ) : (
        <section className={styles.shelfRoom} aria-labelledby="shelf-heading">
          <div className={styles.shelfHeading}>
            <div>
              <h2 id="shelf-heading">Collections</h2>
            </div>
            <p>Drag to browse</p>
          </div>
          {archiveStatus === "ready" && shelfCollections.length > 0 ? <div
            ref={shelfRef}
            className={`${styles.books} ${isDraggingShelf ? styles.dragging : ""}`}
            onPointerDown={startShelfDrag}
            onPointerMove={dragShelf}
            onPointerUp={endShelfDrag}
            onPointerCancel={endShelfDrag}
            onClickCapture={stopBookClickAfterDrag}
          >
            {shelfCollections.map((collection, index) => {
              const count = pieces.filter((piece) => piece.collection === collection.id).length;
              return (
                <button
                  className={[styles.book, styles[`personality${getCollectionPersonality(collection.id)}`]].filter(Boolean).join(" ")}
                  style={{ "--book-color": collection.color } as React.CSSProperties}
                  key={collection.id}
                  onClick={() => openCollection(collection.id)}
                >
                  <span className={styles.bookIndex}>Volume {String(index + 1).padStart(2, "0")}</span>
                  <span className={styles.bookTitle}>{collection.title}</span>
                  <span className={styles.bookRule} />
                  <span className={styles.bookSubtitle}>{collection.subtitle}</span>
                  <span className={styles.bookCount}>{count} pieces</span>
                </button>
              );
            })}
          </div> : (
            <div className={`${styles.archiveNotice} ${styles.shelfNotice}`}>
              <p>{archiveStatus === "loading" ? "Opening the volumes" : "The shelf is waiting."}</p>
              <span>Published pieces will gather here by collection.</span>
            </div>
          )}
          {archiveStatus === "ready" && shelfCollections.length > 0 && <div className={styles.shelfEdge} />}
        </section>
      )}

      <footer className={styles.footer}>
        <p>Marginalia · 2026</p>
      </footer>

      {driftPiece && (
        <div ref={driftDialogRef} className={styles.driftScene} role="dialog" aria-modal="true" aria-labelledby="drift-fragment" tabIndex={-1}>
          <button className={styles.driftBackdrop} tabIndex={-1} aria-label="Let the fragment pass" onClick={() => setDriftPiece(null)} />
          <div className={styles.driftAtmosphere} aria-hidden="true"><span /><span /><span /></div>
          <div className={styles.driftArrival} style={driftStyle}>
            <section className={styles.driftFragment}>
              <header><p>Drift</p><span>{driftCollection?.title ?? "Unfiled"}</span></header>
              <blockquote id="drift-fragment">
                {driftPiece.excerpt || driftPiece.body.split(/\r?\n/).find(Boolean) || "A page without a beginning."}
              </blockquote>
              <small>{driftPiece.title}</small>
              <footer className={styles.driftActions}>
                <button data-dialog-initial-focus onClick={() => setDriftPiece(null)}>Let it pass</button>
                <button onClick={followDrift}>Follow →</button>
              </footer>
            </section>
          </div>
        </div>
      )}

      {selected && (
        <div ref={readerDialogRef} className={styles.reader} role="dialog" aria-modal="true" aria-labelledby="reader-title" tabIndex={-1}>
          <button className={styles.readerBackdrop} tabIndex={-1} onClick={closeReader} aria-label="Close reader" />
          <article
            className={[
              styles.readerBook,
              selectedSurface === "paper" ? null : styles[`surface_${selectedSurface}`],
              selectedLettering === "editorial" ? null : styles[`lettering_${selectedLettering}`],
              styles[`personality${getCollectionPersonality(selected.collection)}`],
            ].filter(Boolean).join(" ")}
            style={{ "--collection-color": activeCollection?.color ?? "#756b5f" } as React.CSSProperties}
            onTouchStart={startReaderSwipe}
            onTouchEnd={endReaderSwipe}
          >
            <header className={styles.readerHeader}>
              <button className={styles.closeButton} data-dialog-initial-focus onClick={closeReader}>
                <span aria-hidden="true">←</span> Put it back
              </button>
              <p>{selected.date}{selected.time ? ` · ${selected.time}` : ""}</p>
            </header>
            <div className={styles.bookSpread}>
              <aside className={styles.readerVerso}>
                <p className={styles.volumeLabel}>
                  {selected.id.startsWith("__test_")
                    ? "Test volume"
                    : activeCollection
                    ? `Volume ${String(shelfCollections.findIndex((item) => item.id === selected.collection) + 1).padStart(2, "0")}`
                    : "Unfiled"}
                </p>
                <div className={styles.collectionMark} aria-hidden="true">
                  {activeCollection?.title.charAt(0) ?? "·"}
                </div>
                <div className={styles.readerCollection}>
                  <h3>{activeCollection?.title ?? "Unfiled"}</h3>
                </div>
              </aside>
              <div className={styles.readerRecto}>
                <p className={styles.readerKicker}>{formatPieceNumber(selected)}</p>
                <h2 id="reader-title">{selected.title}</h2>
                <div className={styles.poem}>{selected.body}</div>
                {selected.reachCount >= REACH_COUNT_THRESHOLD && (
                  <p className={styles.reachCount}>Reached {selected.reachCount} {selected.reachCount === 1 ? "person" : "people"}</p>
                )}
                {!selected.id.startsWith("__test_") && <div className={styles.readerActions}>
                  <button
                    className={`${styles.reachedButton} ${reachedPieces.has(selected.id) ? styles.reached : ""}`}
                    aria-pressed={reachedPieces.has(selected.id)}
                    onClick={() => void markReached(selected.id)}
                    disabled={reachedPieces.has(selected.id) || reachingPieceId === selected.id}
                  >
                    <span aria-hidden="true">{reachedPieces.has(selected.id) ? "●" : "○"}</span>
                    {reachedPieces.has(selected.id) ? "Kept with me" : reachingPieceId === selected.id ? "Keeping…" : "This reached me"}
                  </button>
                  <button className={styles.readerShare} onClick={() => void sharePiece(selected)}>
                    {sharedPieceId === selected.id ? "Link ready" : "Share"}
                  </button>
                </div>}
                {reachError && <p className={styles.reachError} role="status">{reachError}</p>}
              </div>
            </div>
            <footer className={styles.readerFooter}>
              <button onClick={() => moveReader(-1)}>← Previous</button>
              <div className={styles.pageProgress} aria-label={`Piece ${collectionPieceIndex + 1} of ${collectionPieces.length} in this volume`}>
                {collectionPieces.map((piece, index) => (
                  <span className={index === collectionPieceIndex ? styles.currentPage : ""} key={piece.id} />
                ))}
              </div>
              <button onClick={() => moveReader(1)}>Next →</button>
            </footer>
          </article>
        </div>
      )}
    </main>
  );
}
