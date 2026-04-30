import type { LayerKind } from "../types";
import { WIND_BANDS } from "../utils/wind";

interface Props {
  layer: LayerKind;
  stepDeg: number;
}

function describeStep(stepDeg: number): { res: string; model: string } {
  // Approx km per degree latitude.
  const km = stepDeg * 111;
  if (stepDeg <= 0.02) return { res: `~${km.toFixed(1)} km`, model: "AROME HD (W. Europe)" };
  if (stepDeg <= 0.05) return { res: `~${km.toFixed(1)} km`, model: "AROME / ICON-D2" };
  if (stepDeg <= 0.15) return { res: `~${Math.round(km)} km`, model: "AROME / ICON" };
  return { res: `~${Math.round(km)} km`, model: "GFS / ECMWF / ARPEGE" };
}

export default function Legend({ layer, stepDeg }: Props) {
  const { res, model } = describeStep(stepDeg);
  const source = (
    <div className="kw-legend-source">
      Grid {res} · {model}
    </div>
  );

  if (layer === "wind") {
    return (
      <div className="kw-legend">
        <div className="kw-legend-title">Wind (kn)</div>
        <div className="kw-legend-bands">
          {WIND_BANDS.map((b) => (
            <span key={b.label} className="kw-legend-band">
              <span className="kw-legend-swatch" style={{ background: b.color }} />
              {b.label}
            </span>
          ))}
        </div>
        {source}
      </div>
    );
  }
  if (layer === "temperature") {
    return (
      <div className="kw-legend">
        <div className="kw-legend-title">Temp (°C)</div>
        <div className="kw-legend-bands">
          {[
            ["#1f4e9d", "<−5"],
            ["#3b82f6", "−5..5"],
            ["#22c1c3", "5..12"],
            ["#5dd35d", "12..18"],
            ["#f5d24a", "18..24"],
            ["#f5a623", "24..30"],
            ["#e74c3c", "30+"],
          ].map(([c, l]) => (
            <span key={l} className="kw-legend-band">
              <span className="kw-legend-swatch" style={{ background: c }} />
              {l}
            </span>
          ))}
        </div>
        {source}
      </div>
    );
  }
  return (
    <div className="kw-legend">
      <div className="kw-legend-title">Cloud cover · UV</div>
      <div className="kw-legend-bands">
        {[
          ["#ffd84a", "0-10%"],
          ["#ffe680", "10-30%"],
          ["#e0e0c0", "30-50%"],
          ["#b0b0b0", "50-70%"],
          ["#7d8590", "70-90%"],
          ["#4b5563", "90%+"],
        ].map(([c, l]) => (
          <span key={l} className="kw-legend-band">
            <span className="kw-legend-swatch" style={{ background: c }} />
            {l}
          </span>
        ))}
      </div>
      {source}
    </div>
  );
}
