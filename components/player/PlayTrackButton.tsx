"use client";
import type { PublicTrack } from "@/lib/types";
import { PauseIcon, PlayIcon } from "./Icons";
import { usePlayer } from "./PlayerProvider";

export function PlayTrackButton({ track }: { track: PublicTrack }) {
  const p = usePlayer();
  const active = p.mode === "ondemand" && p.ondemand?.id === track.id && p.playing;
  return (
    <button className="icon-btn" onClick={() => p.playOnDemand(track)} aria-label={`${active ? "Pause" : "Play"} ${track.title}`}>
      {active ? <PauseIcon /> : <PlayIcon />}
    </button>
  );
}
