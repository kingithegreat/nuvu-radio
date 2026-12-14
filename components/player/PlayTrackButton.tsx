"use client";
import type { PublicTrack } from "@/lib/types";
import { PauseIcon, PlayIcon, Spinner } from "./Icons";
import { usePlayer } from "./PlayerProvider";

export function PlayTrackButton({ track }: { track: PublicTrack }) {
  const p = usePlayer();
  const mine = p.mode === "ondemand" && p.ondemand?.id === track.id;
  const active = mine && p.playing;
  const busy = mine && (p.loading || p.status === "connecting" || p.status === "buffering");
  return (
    <button className="icon-btn" onClick={() => p.playOnDemand(track)} aria-label={`${active ? "Pause" : "Play"} ${track.title}${track.explicit ? " (explicit)" : ""}`} aria-busy={busy || undefined}>
      {busy ? <Spinner /> : active ? <PauseIcon /> : <PlayIcon />}
    </button>
  );
}
