export function Wordmark({ compact = false }: { compact?: boolean }) {
  return (
    <span className="wordmark">
      <span className="sr-only">Nuvu Radio</span>
      <svg className="wordmark-mark" viewBox="0 0 40 40" aria-hidden="true">
        <defs>
          <linearGradient id="wm" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#8B5CFF" /><stop offset="1" stopColor="#FF4F8B" /></linearGradient>
        </defs>
        <circle cx="20" cy="20" r="17" fill="none" stroke="url(#wm)" strokeWidth="2.5" opacity=".45" />
        <circle cx="20" cy="20" r="11.5" fill="none" stroke="url(#wm)" strokeWidth="2.5" opacity=".8" />
        <path d="M14.5 25V15l11 10V15" fill="none" stroke="#C8FF3D" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="wordmark-text" aria-hidden="true">nuvu{!compact && <small>radio</small>}</span>
    </span>
  );
}
