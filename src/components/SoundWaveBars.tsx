interface SoundWaveBarsProps {
  active: boolean;
  color?: string;
  size?: "sm" | "md";
}

const BAR_CONFIGS = [
  { delay: "0ms", duration: "780ms", idleScale: 0.35 },
  { delay: "180ms", duration: "640ms", idleScale: 0.65 },
  { delay: "90ms", duration: "860ms", idleScale: 0.45 },
  { delay: "260ms", duration: "720ms", idleScale: 0.3 },
];

export function SoundWaveBars({
  active,
  color = "#1E3A8A",
  size = "sm",
}: SoundWaveBarsProps) {
  const containerClass = size === "md" ? "h-3.5 gap-[2.5px]" : "h-3 gap-[2px]";
  const barWidth = size === "md" ? "w-[2.5px]" : "w-[2px]";

  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-end ${containerClass} shrink-0`}
    >
      {BAR_CONFIGS.map((bar, idx) => (
        <span
          key={idx}
          className={`${barWidth} h-full rounded-full ${
            active ? "soundwave-bar" : "transition-transform duration-200"
          }`}
          style={{
            backgroundColor: color,
            animationDelay: active ? bar.delay : undefined,
            animationDuration: active ? bar.duration : undefined,
            transform: active ? undefined : `scaleY(${bar.idleScale})`,
            transformOrigin: "center bottom",
          }}
        />
      ))}
    </span>
  );
}
