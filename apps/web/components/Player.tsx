"use client";
// Reproductor: HLS con hls.js (Safari reproduce HLS de forma nativa), fuentes por prioridad con
// cambio automático si una falla, estadísticas por heartbeats y pausa publicitaria solo
// ANTES de empezar un capítulo (nunca a mitad).
import Hls from "hls.js";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AdBreakDecision, EpisodePlayback } from "@tramia/contracts";
import { api, ClientApiError } from "@/lib/client";
import { AdBreak } from "./AdBreak";

type Phase = "loading" | "ad" | "playing" | "error";
const HEARTBEAT_MS = 15_000;
const NEXT_COUNTDOWN = 5;

export function Player({ episodeId }: { episodeId: string }) {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [data, setData] = useState<EpisodePlayback | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [error, setError] = useState("");
  const [sourceIdx, setSourceIdx] = useState(0);
  const [adDecision, setAdDecision] = useState<Extract<AdBreakDecision, { show: true }> | null>(null);
  const [needsTap, setNeedsTap] = useState(false);
  const [countdown, setCountdown] = useState(NEXT_COUNTDOWN);
  const [showNext, setShowNext] = useState(false);

  // Estado de la sesión de reproducción (no provoca renders).
  const session = useRef<{ id: string | null; watched: number; lastTime: number; starting: boolean }>({ id: null, watched: 0, lastTime: 0, starting: false });

  // 1. Datos del capítulo y decisión de pausa publicitaria.
  useEffect(() => {
    let cancelled = false;
    setPhase("loading");
    setSourceIdx(0);
    session.current = { id: null, watched: 0, lastTime: 0, starting: false };
    (async () => {
      try {
        const d = await api<EpisodePlayback>(`/v1/episodes/${episodeId}/play`);
        if (cancelled) return;
        setData(d);
        if (d.sources.length === 0) {
          setError("Este capítulo no tiene ninguna fuente disponible ahora mismo.");
          return setPhase("error");
        }
        const decision = await api<AdBreakDecision>("/v1/ads/breaks", { body: { nextEpisodeId: episodeId, platform: "web" } }).catch(() => ({ show: false as const, reason: "error" }));
        if (cancelled) return;
        if (decision.show) {
          setAdDecision(decision);
          setPhase("ad");
        } else setPhase("playing");
      } catch (e) {
        if (cancelled) return;
        setError(e instanceof ClientApiError && e.status === 404 ? "Este capítulo no existe o ya no está disponible." : "No se pudo cargar el capítulo.");
        setPhase("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [episodeId]);

  const endSession = useCallback((type: "end" | "complete") => {
    const s = session.current;
    const v = videoRef.current;
    if (!s.id) return;
    const id = s.id;
    s.id = null;
    void api(`/v1/playback/sessions/${id}/heartbeat`, { body: { positionSeconds: Math.floor(v?.currentTime ?? 0), watchedDeltaSeconds: Math.min(120, Math.round(s.watched)) }, keepalive: true })
      .catch(() => {})
      .finally(() => api(`/v1/playback/sessions/${id}/events`, { body: { type, positionSeconds: Math.floor(v?.currentTime ?? 0) }, keepalive: true }).catch(() => {}));
    s.watched = 0;
  }, []);

  // 2. Carga de la fuente actual en el <video>.
  useEffect(() => {
    if (phase !== "playing" || !data) return;
    const video = videoRef.current;
    const src = data.sources[sourceIdx];
    if (!video || !src) return;

    const nextSource = (code: string) => {
      const s = session.current;
      if (s.id) void api(`/v1/playback/sessions/${s.id}/events`, { body: { type: "source_error", sourceId: src.id, errorCode: code, positionSeconds: Math.floor(video.currentTime) } }).catch(() => {});
      if (sourceIdx + 1 < data.sources.length) {
        const next = data.sources[sourceIdx + 1]!;
        if (s.id) void api(`/v1/playback/sessions/${s.id}/events`, { body: { type: "source_switch", sourceId: next.id } }).catch(() => {});
        setSourceIdx((i) => i + 1);
      } else {
        setError("No se pudo reproducir el capítulo con ninguna de sus fuentes.");
        setPhase("error");
      }
    };

    let hls: Hls | null = null;
    const resumeAt = sourceIdx === 0 ? data.resumeAtSeconds : 0;
    const onMeta = () => {
      if (resumeAt > 0 && resumeAt < (video.duration || Infinity) - 5) video.currentTime = resumeAt;
      video.play().then(() => setNeedsTap(false), () => setNeedsTap(true));
    };
    video.addEventListener("loadedmetadata", onMeta, { once: true });
    const onVideoError = () => nextSource(`media_${video.error?.code ?? "x"}`);
    video.addEventListener("error", onVideoError);

    if (src.format === "hls" && Hls.isSupported()) {
      hls = new Hls({ maxBufferLength: 30 });
      hls.on(Hls.Events.ERROR, (_e, d) => {
        if (d.fatal) {
          hls?.destroy();
          nextSource(`hls_${d.details}`);
        }
      });
      hls.loadSource(src.url);
      hls.attachMedia(video);
    } else {
      video.src = src.url; // MP4, o HLS nativo en Safari
    }

    return () => {
      video.removeEventListener("loadedmetadata", onMeta);
      video.removeEventListener("error", onVideoError);
      hls?.destroy();
      video.removeAttribute("src");
      video.load();
    };
  }, [phase, data, sourceIdx]);

  // 3. Estadísticas: inicio, tiempo visto real y heartbeats.
  useEffect(() => {
    if (phase !== "playing" || !data) return;
    const video = videoRef.current!;
    const s = session.current;

    const onPlaying = async () => {
      s.lastTime = video.currentTime;
      if (s.id || s.starting) return;
      s.starting = true;
      try {
        const r = await api<{ sessionId: string }>("/v1/playback/sessions", {
          body: { episodeId, sourceId: data.sources[sourceIdx]?.id, platform: "web", positionSeconds: Math.floor(video.currentTime) },
        });
        s.id = r.sessionId;
      } catch {
        /* sin estadísticas, pero se sigue viendo */
      } finally {
        s.starting = false;
      }
    };
    const onTime = () => {
      const delta = video.currentTime - s.lastTime;
      // Solo cuenta el avance normal (no los saltos con la barra).
      if (!video.paused && delta > 0 && delta < 2) s.watched += delta * (video.playbackRate > 1 ? 1 / video.playbackRate : 1);
      s.lastTime = video.currentTime;
    };
    const onSeeked = () => (s.lastTime = video.currentTime);
    const onEnded = () => {
      endSession("complete");
      if (data.next) setShowNext(true);
    };
    const beat = window.setInterval(() => {
      if (!s.id || video.paused) return;
      const delta = Math.min(120, Math.round(s.watched));
      s.watched -= delta;
      void api(`/v1/playback/sessions/${s.id}/heartbeat`, { body: { positionSeconds: Math.floor(video.currentTime), watchedDeltaSeconds: delta } }).catch(() => {});
    }, HEARTBEAT_MS);
    const onHide = () => endSession("end");

    video.addEventListener("playing", onPlaying);
    video.addEventListener("timeupdate", onTime);
    video.addEventListener("seeked", onSeeked);
    video.addEventListener("ended", onEnded);
    window.addEventListener("pagehide", onHide);
    return () => {
      window.clearInterval(beat);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("ended", onEnded);
      window.removeEventListener("pagehide", onHide);
      if (s.id) endSession("end");
    };
  }, [phase, data, episodeId, sourceIdx, endSession]);

  // 4. Cuenta atrás hacia el siguiente capítulo.
  useEffect(() => {
    if (!showNext || !data?.next) return;
    setCountdown(NEXT_COUNTDOWN);
    const t = window.setInterval(() => setCountdown((c) => c - 1), 1000);
    return () => window.clearInterval(t);
  }, [showNext, data]);
  useEffect(() => {
    if (showNext && countdown <= 0 && data?.next) router.push(`/ver/${data.next.id}`);
  }, [countdown, showNext, data, router]);

  const onAdDone = useCallback(() => {
    setAdDecision(null);
    setPhase("playing");
  }, []);

  const ep = data?.episode;
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-white">
      <div className="flex items-center gap-3 bg-gradient-to-b from-black/80 to-transparent px-4 py-3">
        <Link href={ep ? `/drama/${ep.dramaSlug}` : "/"} className="rounded-full p-2 hover:bg-white/10" aria-label="Volver">
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
        </Link>
        {ep && (
          <div className="min-w-0">
            <p className="truncate text-sm font-bold">{ep.dramaTitle}</p>
            <p className="truncate text-xs text-mist">Capítulo {ep.number}{ep.title && ep.title !== `Capítulo ${ep.number}` ? ` · ${ep.title}` : ""}</p>
          </div>
        )}
        <div className="ml-auto flex gap-2">
          {data?.previous && (
            <Link href={`/ver/${data.previous.id}`} className="rounded-full bg-white/10 px-3 py-1.5 text-sm font-semibold hover:bg-white/20">‹ Cap. {data.previous.number}</Link>
          )}
          {data?.next && (
            <Link href={`/ver/${data.next.id}`} className="rounded-full bg-white/10 px-3 py-1.5 text-sm font-semibold hover:bg-white/20">Cap. {data.next.number} ›</Link>
          )}
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center">
        <video ref={videoRef} className="h-full max-h-full w-full object-contain" controls playsInline preload="auto" />

        {phase === "loading" && <div className="absolute inset-0 flex items-center justify-center"><span className="h-10 w-10 animate-spin rounded-full border-4 border-white/20 border-t-coral" /></div>}

        {phase === "ad" && adDecision && <AdBreak decision={adDecision} onDone={onAdDone} />}

        {phase === "playing" && needsTap && (
          <button onClick={() => videoRef.current?.play().then(() => setNeedsTap(false))} className="absolute inset-0 flex items-center justify-center bg-black/40" aria-label="Reproducir">
            <span className="flex h-20 w-20 items-center justify-center rounded-full bg-coral text-ink shadow-2xl">
              <svg viewBox="0 0 24 24" className="h-9 w-9" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
            </span>
          </button>
        )}

        {showNext && data?.next && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/75 text-center">
            <p className="text-mist">Siguiente capítulo en {Math.max(0, countdown)} s</p>
            <p className="text-2xl font-extrabold">Capítulo {data.next.number}</p>
            <div className="flex gap-3">
              <Link href={`/ver/${data.next.id}`} className="rounded-full bg-coral px-6 py-3 font-bold text-ink">Ver ahora</Link>
              <button onClick={() => setShowNext(false)} className="rounded-full bg-white/10 px-6 py-3 font-bold">Cancelar</button>
            </div>
          </div>
        )}

        {phase === "error" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center">
            <p className="max-w-sm text-lg font-semibold">{error}</p>
            <Link href={ep ? `/drama/${ep.dramaSlug}` : "/"} className="rounded-full bg-white/10 px-5 py-2 font-bold">Volver</Link>
          </div>
        )}
      </div>
    </div>
  );
}
