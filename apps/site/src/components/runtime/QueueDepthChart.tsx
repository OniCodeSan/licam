/**
 * Tiny SVG sparkline of queue depth across the last 24 ticks. No chart
 * library; this is an inline polyline.
 */
import { cx } from '../../lib/classnames';

interface QueueDepthChartProps {
  values: number[];
  height?: number;
  className?: string;
}

export function QueueDepthChart({
  values,
  height = 36,
  className,
}: QueueDepthChartProps): JSX.Element {
  const w = 240;
  const h = height;
  const max = Math.max(1, ...values);
  const step = w / Math.max(1, values.length - 1);
  const points = values
    .map((v, i) => `${(i * step).toFixed(1)},${(h - (v / max) * (h - 4) - 2).toFixed(1)}`)
    .join(' ');

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      className={cx('w-full', className)}
      aria-label="Queue depth, last 24 ticks"
      role="img"
    >
      <polyline
        points={points}
        fill="none"
        stroke="var(--info)"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.85"
      />
    </svg>
  );
}
