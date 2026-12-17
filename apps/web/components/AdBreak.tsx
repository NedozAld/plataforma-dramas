"use client";
// Pausa publicitaria ENTRE capítulos (docs/07). Solo anuncios reales servidos por el SDK del
// proveedor (Google IMA para tags VAST). Si no hay anuncio, falla o tarda, se continúa con el
// capítulo: la publicidad nunca bloquea la reproducción ni se simula.
import { useEffect, useRef, useState } from "react";
import type { AdBreakDecision } from "@tramia/contracts";
import { api } from "@/lib/client";

type Unit = Extract<AdBreakDecision, { show: true }>["units"][number];
type Status = "completed" | "skipped" | "no_fill" | "error" | "timeout" | "blocked";

declare global {
  interface Window {
    google?: { ima: any }; // SDK de Google IMA (sin tipos oficiales en npm)
  }
}

const IMA_SRC = "https://imasdk.googleapis.com/js/sdkloader/ima3.js";

function loadIma(): Promise<boolean> {
  if (window.google?.ima) return Promise.resolve(true);
  return new Promise((resolve) => {
    const s = document.createElement("script");
    s.src = IMA_SRC;
    s.async = true;
    s.onload = () => resolve(Boolean(window.google?.ima));
    s.onerror = () => resolve(false); // bloqueador o red: se continúa sin anuncio
    document.head.appendChild(s);
  });
}

const sendEvents = (events: object[]) =>
  api("/v1/ads/events", { body: { platform: "web", events }, keepalive: true }).catch(() => {});

export function AdBreak({ decision, onDone }: { decision: Extract<AdBreakDecision, { show: true }>; onDone: () => void }) {
  const slotRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const finished = useRef(false);
  const [label, setLabel] = useState("Cargando anuncio…");

  useEffect(() => {
    const finish = (status: Status, unit?: Unit, errorCode?: string) => {
      if (finished.current) return;
      finished.current = true;
      void api(`/v1/ads/breaks/${decision.breakId}/result`, { body: { status, adUnitId: unit?.adUnitId, errorCode }, keepalive: true }).catch(() => {});
      onDone();
    };
    const ev = (type: string, unit?: Unit, errorCode?: string) => ({
      id: crypto.randomUUID(), type, placement: "episode_transition", adUnitId: unit?.adUnitId, breakId: decision.breakId, pageType: "player", errorCode,
    });

    const timeout = window.setTimeout(() => {
      void sendEvents([ev("timeout", decision.units[0])]);
      finish("timeout", decision.units[0]);
    }, decision.timeoutSeconds * 1000);

    const vast = decision.units.find((u) => u.format === "vast_preroll");
    if (!vast) {
      // Sin unidades de vídeo compatibles con la web: no hay pausa.
      window.clearTimeout(timeout);
      finish("no_fill");
      return;
    }

    let manager: any = null;
    (async () => {
      void sendEvents([ev("request", vast)]);
      if (!(await loadIma())) {
        void sendEvents([ev("blocked", vast)]);
        window.clearTimeout(timeout);
        return finish("blocked", vast);
      }
      const ima = window.google!.ima;
      const container = new ima.AdDisplayContainer(slotRef.current, videoRef.current);
      container.initialize();
      const loader = new ima.AdsLoader(container);
      loader.addEventListener(ima.AdErrorEvent.Type.AD_ERROR, (e: any) => {
        const code = String(e.getError?.().getErrorCode?.() ?? "error");
        const noFill = code === "1009" || code === "303";
        void sendEvents([ev(noFill ? "no_fill" : "error", vast, code)]);
        window.clearTimeout(timeout);
        finish(noFill ? "no_fill" : "error", vast, code);
      });
      loader.addEventListener(ima.AdsManagerLoadedEvent.Type.ADS_MANAGER_LOADED, (e: any) => {
        manager = e.getAdsManager(videoRef.current);
        const E = ima.AdEvent.Type;
        manager.addEventListener(E.LOADED, () => void sendEvents([ev("filled", vast)]));
        manager.addEventListener(E.IMPRESSION, () => void sendEvents([ev("impression", vast)]));
        manager.addEventListener(E.STARTED, () => {
          window.clearTimeout(timeout); // ya se está mostrando: el límite era para empezar
          setLabel("Publicidad");
          void sendEvents([ev("start", vast)]);
        });
        manager.addEventListener(E.CLICK, () => void sendEvents([ev("click", vast)]));
        manager.addEventListener(E.SKIPPED, () => {
          void sendEvents([ev("skip", vast)]);
          finish("skipped", vast);
        });
        manager.addEventListener(E.COMPLETE, () => void sendEvents([ev("complete", vast)]));
        manager.addEventListener(E.ALL_ADS_COMPLETED, () => finish("completed", vast));
        manager.addEventListener(ima.AdErrorEvent.Type.AD_ERROR, (err: any) => {
          void sendEvents([ev("error", vast, String(err.getError?.().getErrorCode?.() ?? ""))]);
          finish("error", vast);
        });
        const el = slotRef.current!;
        manager.init(el.clientWidth, el.clientHeight, ima.ViewMode.NORMAL);
        manager.start();
      });
      const req = new ima.AdsRequest();
      req.adTagUrl = vast.unitRef;
      req.linearAdSlotWidth = slotRef.current!.clientWidth;
      req.linearAdSlotHeight = slotRef.current!.clientHeight;
      loader.requestAds(req);
    })();

    return () => {
      window.clearTimeout(timeout);
      manager?.destroy?.();
    };
  }, [decision, onDone]);

  return (
    <div className="absolute inset-0 z-30 bg-black">
      <video ref={videoRef} className="hidden" playsInline muted />
      <div ref={slotRef} className="absolute inset-0" />
      <span className="pointer-events-none absolute left-3 top-3 rounded bg-black/70 px-2 py-1 text-xs font-semibold text-white">{label}</span>
    </div>
  );
}
