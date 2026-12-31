import Animate from "react-smooth";
import { Sector } from "recharts/es6/shape/Sector";

// Same Recharts geometry and tween without the Cartesian chart, tooltip,
// event bus and axis machinery imported by the general PieChart container.
export default function LanguagePieChart({
  data,
  colors,
  activeLanguage,
  onActiveLanguageChange,
  reducedMotion,
}) {
  const total = data.reduce((sum, item) => sum + item.percentage, 0);
  const sweep = 360 - 3 * data.filter((item) => item.percentage > 0).length;
  return (
    <svg
      width="100%"
      height="100%"
      viewBox="0 0 208 208"
      aria-label="Language distribution"
      onMouseLeave={() => onActiveLanguageChange(null)}
    >
      <Animate
        begin={150}
        duration={1100}
        easing="ease-out"
        isActive={!reducedMotion}
        from={{ t: 0 }}
        to={{ t: 1 }}
      >
        {({ t }) => {
          let angle = 0;
          return (
            <g>
              {data.map(({ name, percentage }, i) => {
                if (!percentage) return null;
                const start = angle;
                const end = start + ((sweep * percentage) / total) * (reducedMotion ? 1 : t);
                angle = end + 3;
                return (
                  <Sector
                    key={name}
                    cx={104}
                    cy={104}
                    startAngle={start}
                    endAngle={end}
                    innerRadius={58}
                    outerRadius={82}
                    cornerRadius={4}
                    fill={colors[i % colors.length]}
                    fillOpacity={activeLanguage && activeLanguage !== name ? 0.28 : 1}
                    stroke="#fff"
                    strokeWidth={activeLanguage === name ? 4 : 2}
                    onMouseEnter={() => onActiveLanguageChange(name)}
                    style={{ transition: "fill-opacity 200ms, stroke-width 200ms", outline: "none" }}
                  />
                );
              })}
            </g>
          );
        }}
      </Animate>
    </svg>
  );
}
