import { useEffect, useRef } from 'react';

/** A dial that turns the moving unit as a formation (iPhone and Android skins; Classic hides it). Drag round the ring;
 *  the value is in radians, kept within a half turn either way. */
const SIZE = 116; // matches .turn-dial in skins.css
export function TurnDial({ value, onChange, onEnd }: { value: number; onChange: (rad: number) => void; onEnd: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const grab = useRef<{ id: number; from: number; base: number } | null>(null);
  const angleAt = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2));
  };
  const clamp = (v: number) => Math.max(-Math.PI, Math.min(Math.PI, v));
  const deg = Math.round((value * 180) / Math.PI);
  const knob = value - Math.PI / 2; // 0 degrees is the top of the ring
  const R = SIZE / 2 - 8;
  const knobEl = useRef<HTMLSpanElement>(null);
  useEffect(() => { if (knobEl.current) knobEl.current.style.transform = `translate(${Math.cos(knob) * R}px, ${Math.sin(knob) * R}px)`; }, [knob, R]);
  return (
    <div className="turn-dial">
      <div
        ref={box}
        className="turn-ring"
        role="slider"
        tabIndex={0}
        aria-label="Turn the unit"
        aria-valuemin={-180}
        aria-valuemax={180}
        aria-valuenow={deg}
        aria-valuetext={`${deg > 0 ? '+' : ''}${deg} degrees`}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { onChange(clamp(value + Math.PI / 12)); onEnd(); e.preventDefault(); }
          if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { onChange(clamp(value - Math.PI / 12)); onEnd(); e.preventDefault(); }
        }}
        onPointerDown={(e) => { box.current?.setPointerCapture(e.pointerId); grab.current = { id: e.pointerId, from: angleAt(e), base: value }; }}
        onPointerMove={(e) => {
          const g = grab.current;
          if (!g || g.id !== e.pointerId) return;
          let d = angleAt(e) - g.from;
          if (d > Math.PI) d -= 2 * Math.PI;
          if (d < -Math.PI) d += 2 * Math.PI;
          onChange(clamp(g.base + d));
        }}
        onPointerUp={(e) => { if (grab.current?.id === e.pointerId) { grab.current = null; onEnd(); } }}
        onPointerCancel={() => { grab.current = null; }}
      >
        <span className="turn-val num">{deg > 0 ? '+' : ''}{deg}&deg;</span>
        <span ref={knobEl} className="turn-knob" />
      </div>
    </div>
  );
}
