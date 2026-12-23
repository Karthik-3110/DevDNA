import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";

export default function LanguagePieChart({ data, colors, activeLanguage, onActiveLanguageChange, reducedMotion }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <PieChart>
        <Pie
          data={data}
          dataKey="percentage"
          nameKey="name"
          innerRadius={58}
          outerRadius={82}
          paddingAngle={3}
          cornerRadius={4}
          animationBegin={150}
          animationDuration={1100}
          animationEasing="ease-out"
          isAnimationActive={!reducedMotion}
          onMouseLeave={() => onActiveLanguageChange(null)}
        >
          {data.map((entry, index) => (
            <Cell
              key={entry.name}
              fill={colors[index % colors.length]}
              fillOpacity={activeLanguage && activeLanguage !== entry.name ? 0.28 : 1}
              stroke="#FFFFFF"
              strokeWidth={activeLanguage === entry.name ? 4 : 2}
              onMouseEnter={() => onActiveLanguageChange(entry.name)}
              style={{ transition: "fill-opacity 200ms, stroke-width 200ms", outline: "none" }}
            />
          ))}
        </Pie>
      </PieChart>
    </ResponsiveContainer>
  );
}
