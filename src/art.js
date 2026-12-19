export function art(kind,color){
  const light=color==='#f2f2f2',mark=light?'#111':'#fff',sh='rgba(0,0,0,.28)';
  const logo=`<g transform="translate(108 112)"><path d="M0 26 L22 0 L44 26 H36 L22 10 L8 26Z" fill="${mark}"/><path d="M12 26 L24 12 L27 15 L18 26Z" fill="#e0101f"/></g>`;
  const shapes={
    tee:`<path d="M90 60 L120 48 Q140 62 160 48 L190 60 L218 92 L196 112 L184 100 V200 H96 V100 L84 112 L62 92Z" fill="${color}"/><path d="M184 100 V200 H160 V96Z" fill="${sh}"/><path d="M120 48 Q140 62 160 48" stroke="${sh}" stroke-width="5" fill="none"/>${logo}`,
    hoodie:`<path d="M112 52 Q140 24 168 52 L196 64 L222 150 L198 156 L186 112 V204 H94 V112 L82 156 L58 150 L84 64Z" fill="${color}"/><path d="M118 56 Q140 78 162 56 Q150 44 140 44 Q128 44 118 56Z" fill="${sh}"/><rect x="108" y="160" width="64" height="26" rx="4" fill="${sh}"/><path d="M186 112 V204 H166 V108Z" fill="${sh}"/><path d="M132 70 V96 M148 70 V96" stroke="${mark}" stroke-width="2"/>${logo.replace('translate(108 112)','translate(118 118) scale(.8)')}`,
    cap:`<path d="M72 150 Q72 72 140 70 Q208 72 208 150Z" fill="${color}"/><path d="M140 70 Q208 72 208 150 H170 Q176 90 140 70Z" fill="${sh}"/><path d="M60 150 H236 Q240 166 220 168 H68 Q52 166 60 150Z" fill="${color}"/><path d="M60 150 H236 Q240 166 220 168 H68 Q52 166 60 150Z" fill="${sh}"/><circle cx="140" cy="70" r="5" fill="${mark}"/>${logo.replace('translate(108 112)','translate(117 104)')}`,
    tote:`<path d="M112 80 Q112 40 140 40 Q168 40 168 80" stroke="${color}" stroke-width="8" fill="none"/><path d="M84 78 H196 L204 204 H76Z" fill="${color}"/><path d="M170 78 H196 L204 204 H176Z" fill="${sh}"/>${logo.replace('translate(108 112)','translate(118 124)')}`
  };
  return `<svg viewBox="0 0 280 230" aria-hidden="true"><rect width="280" height="230" fill="#1a1a1a"/><ellipse cx="140" cy="212" rx="86" ry="8" fill="#000" opacity=".5"/>${shapes[kind]||shapes.tee}</svg>`;
}
