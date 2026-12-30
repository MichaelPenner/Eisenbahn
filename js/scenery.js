/**
 * 2.5D Shaded Scenery & Train SVG Artwork
 * - Seamless terrain integration: soft contact shadows instead of opaque sticker ovals
 * - Strict tile-safe bounds (14..86) so scenery never overflows onto adjacent railway tracks
 * - Upright 2.5D variant positioning (trees, buildings & mountains never stand upside down)
 */

export const SCENERY_CATALOG = {
  forest: {
    name: 'Tannenwald',
    category: 'nature',
    hasCustomVariants: true,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      const pineTree = (cx, cy, scale = 1, swayClass = 'forest-sway', tint = '#2D6A4F') => `
        <g transform="translate(${cx}, ${cy}) scale(${scale})">
          <ellipse cx="0" cy="48" rx="20" ry="7" fill="#132A1E" opacity="0.34"/>
          <path d="M-16,48 Q-8,38 0,43 Q8,38 16,48 Q0,53 -16,48 Z" fill="${tint}" stroke="#1B314C" stroke-width="1.5"/>
          <g class="${swayClass}">
            <rect x="-3.8" y="34" width="7.6" height="14" rx="2" fill="#5C3A21" stroke="#1B314C" stroke-width="1.8"/>
            <polygon points="0,-6 -16,18 16,18" fill="#52B788" stroke="#1B314C" stroke-width="2" stroke-linejoin="round"/>
            <polygon points="0,8 -19,31 19,31" fill="#40916C" stroke="#1B314C" stroke-width="2" stroke-linejoin="round"/>
            <polygon points="0,20 -22,42 22,42" fill="${tint}" stroke="#1B314C" stroke-width="2" stroke-linejoin="round"/>
            <polygon points="0,-6 -6,18 -16,18" fill="#95D5B2" opacity="0.48"/>
          </g>
          <path d="M-12,48 Q-7,40 -3,48 Q2,39 6,48 Q10,41 13,48 Z" fill="#40916C" stroke="#1B314C" stroke-width="1.3"/>
        </g>
      `;
      if (v === 1) {
        return `<g class="scenery-forest">${pineTree(24, 16, 1.05, 'forest-sway-alt')}${pineTree(74, 18, 1.0, 'forest-sway')}${pineTree(50, 28, 1.12, 'forest-sway-alt', '#245840')}</g>`;
      }
      if (v === 2) {
        return `<g class="scenery-forest">${pineTree(50, 4, 1.15, 'forest-sway-alt', '#1F563D')}${pineTree(16, 26, 0.96, 'forest-sway')}${pineTree(84, 28, 0.96, 'forest-sway')}${pineTree(48, 36, 0.98, 'forest-sway-alt')}</g>`;
      }
      if (v === 3) {
        return `
          <g class="scenery-forest">
            ${pineTree(20, 14, 1.08, 'forest-sway', '#245840')}
            ${pineTree(80, 16, 1.06, 'forest-sway-alt')}
            <path d="M28,79 Q42,63 54,69 Q66,64 74,79 Z" fill="#64748B" stroke="#1B314C" stroke-width="1.8"/>
            <path d="M35,76 Q43,66 50,70" fill="none" stroke="#94A3B8" stroke-width="2" stroke-linecap="round"/>
            ${pineTree(50, 32, 0.92, 'forest-sway')}
          </g>
        `;
      }
      return `<g class="scenery-forest">${pineTree(24, 18, 1.02, 'forest-sway')}${pineTree(56, 8, 1.16, 'forest-sway-alt', '#245840')}${pineTree(80, 28, 0.94, 'forest-sway')}</g>`;
    },
  },

  green_hill: {
    name: 'Grüner Hügel',
    category: 'nature',
    hasCustomVariants: true,
    renderBase: () => `
      <g class="scenery-hill-base">
        <ellipse cx="50" cy="86" rx="78" ry="15" fill="#1D4026" opacity="0.26"/>
        <path d="M-30,86 Q-8,64 26,68 Q50,62 78,68 Q112,64 130,86 Q90,99 50,97 Q10,99 -30,86 Z" fill="#469650" opacity="0.72"/>
      </g>
    `,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      // Stepped Duplo/Playmobil 3D terraced hill with visible limestone/earth cliff risers & overhanging grass caps
      const body = `
        <!-- Lower Terrace: Sculpted Earth/Stone Riser -->
        <path d="M-6,84 Q-4,66 10,60 L90,60 Q104,66 106,84 Q50,94 -6,84 Z" fill="#8B6F4E" stroke="#1B314C" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M18,64 L16,84 M44,66 L44,88 M72,65 L74,85 M88,63 L90,82" stroke="#6B5339" stroke-width="1.4" opacity="0.55"/>
        <path d="M-6,74 Q22,68 50,72 Q78,68 106,74" fill="none" stroke="#B69974" stroke-width="1.5" opacity="0.5"/>
        <!-- Lower Overhanging Sunlit Emerald Meadow Cap -->
        <path d="M-10,63 Q-4,34 26,32 L76,32 Q104,34 110,63 Q84,72 50,67 Q18,72 -10,63 Z" fill="#3D9A4E" stroke="#1B314C" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M-8,61 Q18,68 50,63 Q82,68 108,61 L106,66 Q82,73 50,68 Q18,73 -6,66 Z" fill="#2A723A" opacity="0.48"/>
        <!-- Middle Terrace Riser -->
        <path d="M6,44 Q8,28 22,22 L78,22 Q92,28 94,44 Q50,51 6,44 Z" fill="#9E8362" stroke="#1B314C" stroke-width="2" stroke-linejoin="round"/>
        <path d="M26,26 L25,44 M52,26 L53,46 M76,26 L77,44" stroke="#735B40" stroke-width="1.3" opacity="0.55"/>
        <!-- Upper Overhanging Duplo Meadow Dome -->
        <path d="M2,28 Q12,-8 50,-14 Q88,-8 98,28 Q74,36 50,31 Q26,36 2,28 Z" fill="#52C06B" stroke="#1B314C" stroke-width="2.3" stroke-linejoin="round"/>
        <path d="M12,18 Q32,-8 66,-6 Q52,4 32,8 Q20,12 12,18 Z" fill="#86EFAC" opacity="0.62"/>
        <!-- Subtle Winding Trail & Wooden Steps -->
        <path d="M36,86 Q44,72 48,58 Q56,42 52,26" fill="none" stroke="#E4CE9F" stroke-width="6.5" stroke-linecap="round"/>
        <path d="M34,76 L44,76 M38,68 L48,68 M48,48 L56,48 M50,40 L58,40" stroke="#7D4E32" stroke-width="2" stroke-linecap="round"/>
      `;
      if (v === 1) {
        // Hay bales, alpine cow & wooden pasture fence
        return `<g class="scenery-hill">${body}
          <rect x="16" y="42" width="16" height="10" rx="3.5" fill="#EAB308" stroke="#1B314C" stroke-width="1.5"/>
          <line x1="20" y1="42" x2="20" y2="52" stroke="#B45309" stroke-width="1.2"/>
          <rect x="66" y="10" width="15" height="9" rx="3" fill="#FACC15" stroke="#1B314C" stroke-width="1.4"/>
          <g transform="translate(28, 16)">
            <ellipse cx="0" cy="6" rx="9" ry="5" fill="#FFFDF8" stroke="#1B314C" stroke-width="1.4"/>
            <ellipse cx="-2" cy="5" rx="3.4" ry="2.6" fill="#7D4E32"/>
            <circle cx="8" cy="3" r="3" fill="#FFFDF8" stroke="#1B314C" stroke-width="1.3"/>
            <circle cx="9" cy="2.5" r="0.9" fill="#1E293B"/>
          </g>
          <path d="M62,56 L92,56 M66,49 L66,60 M79,49 L79,60 M90,49 L90,60" stroke="#7D4E32" stroke-width="2.4" stroke-linecap="round"/>
        </g>`;
      }
      if (v === 2) {
        // Limestone rock outcrop, grazing sheep & small pine
        return `<g class="scenery-hill">${body}
          <path d="M62,28 Q74,2 90,26 Z" fill="#94A3B8" stroke="#1B314C" stroke-width="1.8" stroke-linejoin="round"/>
          <path d="M62,28 Q74,2 76,26 Z" fill="#CBD5E1" opacity="0.55"/>
          <g transform="translate(26, 14)">
            <ellipse cx="0" cy="5" rx="7.5" ry="5" fill="#FFFDF8" stroke="#1B314C" stroke-width="1.3"/>
            <circle cx="6.5" cy="3.5" r="2.7" fill="#1E293B"/>
          </g>
          <g transform="translate(72, 48)">
            <ellipse cx="0" cy="5" rx="6.5" ry="4.5" fill="#FFFDF8" stroke="#1B314C" stroke-width="1.3"/>
            <circle cx="-5.5" cy="3.5" r="2.4" fill="#1E293B"/>
          </g>
          <polygon points="14,34 6,54 22,54" fill="#245840" stroke="#1B314C" stroke-width="1.4" stroke-linejoin="round"/>
          <polygon points="14,24 7,42 21,42" fill="#40916C" stroke="#1B314C" stroke-width="1.4" stroke-linejoin="round"/>
        </g>`;
      }
      if (v === 3) {
        // Summit Cross (Gipfelkreuz), rock cairn & alpine wildflowers
        return `<g class="scenery-hill">${body}
          <ellipse cx="50" cy="2" rx="14" ry="5" fill="#94A3B8" stroke="#1B314C" stroke-width="1.5"/>
          <line x1="50" y1="2" x2="50" y2="-28" stroke="#5C3A21" stroke-width="4" stroke-linecap="round"/>
          <line x1="39" y1="-19" x2="61" y2="-19" stroke="#5C3A21" stroke-width="3.6" stroke-linecap="round"/>
          <line x1="50" y1="-26" x2="50" y2="-1" stroke="#A66D40" stroke-width="1.4"/>
          <polygon points="16,24 8,44 24,44" fill="#245840" stroke="#1B314C" stroke-width="1.4"/>
          <polygon points="84,26 76,46 92,46" fill="#2D6A4F" stroke="#1B314C" stroke-width="1.4"/>
          <circle cx="28" cy="14" r="3" fill="#FDE047"/><circle cx="72" cy="14" r="2.8" fill="#F87171"/>
          <circle cx="22" cy="52" r="2.6" fill="#FFFDF8"/><circle cx="76" cy="54" r="2.8" fill="#60A5FA"/>
        </g>`;
      }
      // Classic lush Playmobil terraced hill with pines & wildflowers
      return `<g class="scenery-hill">${body}
        <polygon points="18,4 9,26 27,26" fill="#245840" stroke="#1B314C" stroke-width="1.5" stroke-linejoin="round"/>
        <polygon points="18,-6 11,13 25,13" fill="#40916C" stroke="#1B314C" stroke-width="1.4" stroke-linejoin="round"/>
        <polygon points="82,2 73,25 91,25" fill="#245840" stroke="#1B314C" stroke-width="1.5" stroke-linejoin="round"/>
        <polygon points="82,-8 75,12 89,12" fill="#52B788" stroke="#1B314C" stroke-width="1.4" stroke-linejoin="round"/>
        <circle cx="38" cy="12" r="3" fill="#FDE047"/><circle cx="62" cy="14" r="2.6" fill="#FFFFFF"/>
        <circle cx="20" cy="52" r="2.8" fill="#FF85A1"/><circle cx="78" cy="50" r="2.8" fill="#FDE047"/>
        <circle cx="66" cy="56" r="2.4" fill="#FFFFFF"/>
      </g>`;
    },
  },

  oak_trees: {
    name: 'Laubwald / Eichen',
    category: 'nature',
    hasCustomVariants: true,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      // Molded Playmobil broadleaf deciduous trees with root-flared trunks & lush tiered green clumps
      const oak = (cx, cy, s = 1, sway = 'forest-sway', dark = '#1F6E43', mid = '#38A169', hi = '#7AE582') => `
        <g transform="translate(${cx}, ${cy}) scale(${s})">
          <ellipse cx="0" cy="48" rx="22" ry="7.5" fill="#132A1E" opacity="0.30"/>
          <g class="${sway}">
            <path d="M-9,48 Q-4,36 -5,18 L5,18 Q4,36 9,48 Q0,51 -9,48 Z" fill="#6F472B" stroke="#1B314C" stroke-width="1.8" stroke-linejoin="round"/>
            <path d="M-2,20 L-2,46" stroke="#9C6B43" stroke-width="1.8" opacity="0.55" stroke-linecap="round"/>
            <!-- Deep shadow underside clumps -->
            <circle cx="-13" cy="17" r="12.5" fill="${dark}" stroke="#1B314C" stroke-width="1.8"/>
            <circle cx="13" cy="18" r="12" fill="${dark}" stroke="#1B314C" stroke-width="1.8"/>
            <circle cx="0" cy="12" r="14.5" fill="${dark}" stroke="#1B314C" stroke-width="1.8"/>
            <!-- Mid lush Playmobil molded lobes -->
            <circle cx="-11" cy="10" r="11" fill="${mid}"/>
            <circle cx="11" cy="11" r="10.5" fill="${mid}"/>
            <circle cx="0" cy="-2" r="13.5" fill="${mid}" stroke="#1B314C" stroke-width="1.8"/>
            <!-- Sunlit highlight crowns -->
            <circle cx="-5" cy="-7" r="7.5" fill="${hi}" opacity="0.72"/>
            <circle cx="-13" cy="6" r="5" fill="${hi}" opacity="0.58"/>
            <circle cx="8" cy="2" r="5.5" fill="${hi}" opacity="0.55"/>
          </g>
        </g>
      `;
      if (v === 1) {
        // Autumn/Golden oak accent pair
        return `<g class="scenery-oaks">
          ${oak(26, 22, 0.98, 'forest-sway', '#B45309', '#EA580C', '#FDBA74')}
          ${oak(72, 24, 0.94, 'forest-sway-alt', '#1F6E43', '#38A169', '#86EFAC')}
          <ellipse cx="48" cy="78" rx="9" ry="5" fill="#64748B" stroke="#1B314C" stroke-width="1.4"/>
          <circle cx="38" cy="80" r="3" fill="#DC2626"/><circle cx="38" cy="82" r="1.4" fill="#FFFDF8"/>
        </g>`;
      }
      if (v === 2) {
        // Dense sunlit grove with mossy boulder & mushrooms
        return `<g class="scenery-oaks">
          ${oak(48, 8, 1.12, 'forest-sway-alt')}
          ${oak(18, 30, 0.88, 'forest-sway', '#166534', '#22C55E', '#86EFAC')}
          ${oak(80, 32, 0.88, 'forest-sway', '#1F6E43', '#40916C', '#95D5B2')}
          <path d="M32,82 Q44,68 58,72 Q66,76 68,82 Z" fill="#64748B" stroke="#1B314C" stroke-width="1.6"/>
        </g>`;
      }
      if (v === 3) {
        // Flowering orchard / apple trees
        return `<g class="scenery-oaks">
          ${oak(28, 22, 0.96, 'forest-sway')}
          ${oak(72, 24, 0.96, 'forest-sway-alt', '#166534', '#2FB36D', '#86EFAC')}
          <circle cx="22" cy="18" r="2.6" fill="#EF4444"/><circle cx="33" cy="24" r="2.5" fill="#EF4444"/>
          <circle cx="67" cy="20" r="2.6" fill="#FDE047"/><circle cx="77" cy="28" r="2.5" fill="#EF4444"/>
        </g>`;
      }
      return `<g class="scenery-oaks">
        ${oak(24, 24, 0.95, 'forest-sway')}
        ${oak(64, 14, 1.08, 'forest-sway-alt', '#166534', '#2F9E5B', '#7AE582')}
        ${oak(80, 36, 0.82, 'forest-sway')}
        <circle cx="44" cy="78" r="3" fill="#DC2626"/><circle cx="44" cy="81" r="1.4" fill="#FFFDF8"/>
        <circle cx="52" cy="80" r="2.6" fill="#FACC15"/>
      </g>`;
    },
  },

  lake_pond: {
    name: 'Bergsee / Lagune',
    category: 'nature',
    hasCustomVariants: true,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      const waterCol = v === 1 ? '#06B6D4' : v === 2 ? '#0284C7' : '#0EA5E9';
      const shoreCol = v === 1 ? '#E9C46A' : '#94A3B8';
      return `
        <g class="scenery-lake">
          <ellipse cx="50" cy="58" rx="64" ry="30" fill="${shoreCol}" stroke="#1B314C" stroke-width="2.2"/>
          <ellipse cx="50" cy="57" rx="56" ry="24" fill="#0369A1" stroke="#1B314C" stroke-width="1.6"/>
          <ellipse cx="48" cy="56" rx="50" ry="20" fill="${waterCol}"/>
          <ellipse cx="44" cy="51" rx="28" ry="6.5" fill="#7DD3FC" opacity="0.48" class="water-shimmer"/>
          <ellipse cx="56" cy="61" rx="20" ry="4.5" fill="#E0F2FE" opacity="0.42" class="water-shimmer"/>
          <ellipse cx="32" cy="52" rx="10" ry="2.2" fill="#FFFFFF" opacity="0.34" class="water-shimmer"/>
          ${v === 3
            ? `<ellipse cx="32" cy="50" rx="6" ry="3" fill="#22C55E" stroke="#1B314C" stroke-width="1.1"/><circle cx="32" cy="49" r="2" fill="#F472B6"/>`
            : `<ellipse cx="68" cy="48" rx="5" ry="2.8" fill="#16A34A" stroke="#1B314C" stroke-width="1.1"/>`}
          <path d="M-2,44 L-5,26 M2,45 L3,28 M98,46 L102,28 M102,48 L107,32" stroke="#15803D" stroke-width="2.4" stroke-linecap="round"/>
          <circle cx="-1" cy="46" r="5" fill="#64748B" stroke="#1B314C" stroke-width="1.4"/>
          <circle cx="96" cy="54" r="6" fill="#475569" stroke="#1B314C" stroke-width="1.4"/>
        </g>
      `;
    },
  },

  canyon: {
    name: 'Roter Canyon',
    category: 'nature',
    render: () => `
      <g class="scenery-canyon">
        <ellipse cx="52" cy="88" rx="68" ry="12" fill="#5C240E" opacity="0.26"/>
        <!-- Integrated Warm Redrock Foothills -->
        <path d="M-20,88 Q4,68 32,74 Q64,62 96,74 Q112,72 122,88 Z" fill="#9A3412" stroke="#1B314C" stroke-width="2" stroke-linejoin="round"/>
        <!-- Rear Sculpted Sandstone Spire -->
        <path d="M-12,84 Q-2,42 10,16 Q18,-8 28,2 Q40,28 52,84 Z" fill="#B83B45" stroke="#1B314C" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M10,16 Q18,-8 28,2 Q24,26 18,52 L-2,52 Z" fill="#DC5D56" opacity="0.55"/>
        <!-- Main Layered Canyon Butte -->
        <path d="M22,86 Q34,36 46,6 Q58,-26 70,-18 Q84,6 96,42 Q104,64 112,86 Z" fill="#C2410C" stroke="#1B314C" stroke-width="2.4" stroke-linejoin="round"/>
        <path d="M58,-26 Q70,-18 84,6 Q72,12 62,18 L54,84 L22,86 Q34,36 46,6 Z" fill="#EA580C" opacity="0.52"/>
        <!-- Stratified Erosion Ledges -->
        <path d="M40,24 Q62,18 85,26 M32,46 Q62,38 96,48 M26,66 Q64,58 104,68" fill="none" stroke="#7C2D12" stroke-width="2.6" stroke-linecap="round"/>
        <path d="M42,21 Q62,15 80,22 M34,43 Q62,35 90,44" fill="none" stroke="#FDBA74" stroke-width="1.8" stroke-linecap="round" opacity="0.72"/>
        <!-- Base Boulders & Scrub -->
        <path d="M2,86 Q10,73 20,76 Q26,80 28,86 Z" fill="#7C2D12" stroke="#1B314C" stroke-width="1.6"/>
        <path d="M74,88 Q84,74 96,76 Q104,80 108,88 Z" fill="#9A3412" stroke="#1B314C" stroke-width="1.6"/>
        <circle cx="32" cy="84" r="4.5" fill="#4D7C0F" stroke="#1B314C" stroke-width="1.3"/>
      </g>
    `,
  },

  canyon_mesa: {
    name: 'Canyon-Felsen',
    category: 'nature',
    render: () => `
      <g class="scenery-canyon-mesa">
        <ellipse cx="52" cy="88" rx="68" ry="12" fill="#78350F" opacity="0.28"/>
        <path d="M-18,88 Q10,70 42,76 Q74,66 106,76 Q116,78 122,88 Z" fill="#92400E" stroke="#1B314C" stroke-width="2"/>
        <!-- Stepped Flat-Top Mesa -->
        <path d="M-8,84 Q2,46 8,16 Q12,2 38,4 Q64,2 68,14 Q74,48 82,84 Z" fill="#B45309" stroke="#1B314C" stroke-width="2.3" stroke-linejoin="round"/>
        <path d="M8,16 Q12,2 38,4 Q64,2 68,14 L70,22 Q38,16 6,22 Z" fill="#F59E0B" stroke="#1B314C" stroke-width="1.9" stroke-linejoin="round"/>
        <path d="M4,38 Q38,32 72,40 M-1,58 Q38,51 76,60 M-5,73 Q38,68 79,75" fill="none" stroke="#78350F" stroke-width="2.5" stroke-linecap="round"/>
        <path d="M8,35 Q36,30 62,36 M4,55 Q34,49 60,55" fill="none" stroke="#FDE68A" stroke-width="1.6" stroke-linecap="round" opacity="0.65"/>
        <!-- Flanking Eroded Crag -->
        <path d="M60,86 Q68,52 78,34 Q90,30 104,36 Q110,60 116,86 Z" fill="#D97706" stroke="#1B314C" stroke-width="2.1" stroke-linejoin="round"/>
        <path d="M78,34 Q90,30 104,36 L104,44 Q90,40 76,44 Z" fill="#FCD34D" opacity="0.65"/>
        <circle cx="56" cy="84" r="5" fill="#65A30D" stroke="#1B314C" stroke-width="1.4"/>
      </g>
    `,
  },

  abyss_peak: {
    name: 'Berg-Massiv',
    category: 'nature',
    hasCustomVariants: true,
    renderBase: () => `
      <g class="scenery-abyss-peak-base">
        <ellipse cx="50" cy="88" rx="92" ry="20" fill="#1E3A2A" opacity="0.22"/>
        <path d="M-38,88 Q-12,62 24,68 Q54,56 84,68 Q118,60 140,88 Q96,100 50,98 Q4,100 -38,88 Z" fill="#488E56" opacity="0.72"/>
      </g>
    `,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      const rockLight = v === 2 ? '#A89F91' : '#94A3B8';
      const rockMain = v === 2 ? '#6E665C' : '#64748B';
      const rockDeep = v === 2 ? '#443E37' : '#334155';
      const snowLight = v === 1 ? '#F0F9FF' : '#FFFFFF';
      const snowShade = v === 1 ? '#BAE6FD' : '#CBD5E1';
      return `
        <g class="scenery-abyss-peak">
          <!-- Left Towering Dolomite Shoulder Peak -->
          <path d="M-12,86 Q-2,36 10,0 Q18,-26 26,-32 Q36,-16 48,20 L58,86 Z" fill="${rockMain}" stroke="#1B314C" stroke-width="2.2" stroke-linejoin="round"/>
          <path d="M26,-32 Q18,-26 10,0 Q2,28 -4,60 L20,86 L26,-32 Z" fill="${rockLight}" opacity="0.52"/>
          <path d="M26,-32 Q34,-12 40,6 L26,-2 L16,8 L8,2 Q16,-24 26,-32 Z" fill="${snowLight}" stroke="#1B314C" stroke-width="1.5" stroke-linejoin="round"/>
          <!-- Right Dramatic Spire Peak -->
          <path d="M46,86 Q60,28 74,-4 Q82,-24 90,-24 Q100,4 112,50 L114,86 Z" fill="${rockDeep}" stroke="#1B314C" stroke-width="2.2" stroke-linejoin="round"/>
          <path d="M90,-24 Q82,-24 74,-4 L86,14 L92,86 L114,86 Q104,28 90,-24 Z" fill="${rockMain}" opacity="0.42"/>
          <path d="M90,-24 Q98,-4 104,12 L92,4 L82,14 L74,-4 Q82,-24 90,-24 Z" fill="${snowShade}" stroke="#1B314C" stroke-width="1.5" stroke-linejoin="round"/>
          <!-- Monumental Center Alpine Massif (soars to y = -60!) -->
          <path d="M2,90 Q18,30 34,-18 Q44,-50 52,-60 Q62,-38 74,-4 Q88,36 100,90 Z" fill="${rockMain}" stroke="#1B314C" stroke-width="2.6" stroke-linejoin="round"/>
          <path d="M52,-60 Q62,-38 74,-4 Q88,36 100,90 L52,90 L46,24 L56,-14 Z" fill="${rockDeep}" opacity="0.74"/>
          <path d="M52,-60 Q44,-50 34,-18 Q24,14 14,50 L38,54 L46,24 L56,-14 Z" fill="${rockLight}" opacity="0.50"/>
          <!-- Stepped Geological Ledges & Snow Couloirs -->
          <path d="M24,36 L44,26 M60,42 L80,50 M30,58 L54,50 M40,12 L52,6 L62,18" stroke="#1B314C" stroke-width="1.6" stroke-linecap="round" fill="none" opacity="0.55"/>
          <path d="M36,-2 Q40,18 32,38" stroke="${snowLight}" stroke-width="3.2" stroke-linecap="round" opacity="0.65"/>
          <!-- Sculpted Glacier Snow Cap -->
          <path d="M52,-60 Q60,-38 70,-8 L58,-16 L50,6 L42,-8 L30,4 Q40,-28 52,-60 Z" fill="${snowLight}" stroke="#1B314C" stroke-width="1.7" stroke-linejoin="round"/>
          <path d="M52,-60 Q60,-38 70,-8 L58,-16 L50,6 Z" fill="${snowShade}" opacity="0.65"/>
          <!-- Mossy Scree Apron, Boulders & Clinging Alpine Conifers -->
          <path d="M-8,88 Q12,68 40,78 Q68,66 96,78 Q106,76 112,88 Q52,98 -8,88 Z" fill="#40916C" stroke="#1B314C" stroke-width="1.8"/>
          <path d="M24,88 Q34,70 48,74 Q58,80 62,88 Z" fill="#64748B" stroke="#1B314C" stroke-width="1.5"/>
          <path d="M68,89 Q76,75 88,78 Q94,84 96,89 Z" fill="#475569" stroke="#1B314C" stroke-width="1.5"/>
          <g fill="#1F5E3F" stroke="#1B314C" stroke-width="1.2" stroke-linejoin="round">
            <polygon points="8,62 -2,84 18,84"/>
            <polygon points="22,68 14,86 30,86"/>
            <polygon points="84,64 74,84 94,84"/>
            <polygon points="96,70 88,88 104,88"/>
            <polygon points="56,72 48,88 64,88"/>
          </g>
          <polygon points="8,53 0,68 16,68" fill="#40916C" stroke="#1B314C" stroke-width="1.1"/>
          <polygon points="84,55 76,70 92,70" fill="#40916C" stroke="#1B314C" stroke-width="1.1"/>
        </g>
      `;
    },
  },

  waterfall_cliff: {
    name: 'Klippen-Wasserfall',
    category: 'nature',
    hasCustomVariants: true,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      const cliffMain = v === 1 ? '#7B6F67' : '#475569';
      const cliffDark = v === 1 ? '#4E4640' : '#2D3A4B';
      const cliffLight = v === 1 ? '#9C9086' : '#64748B';
      return `
        <g class="scenery-waterfall">
          <ellipse cx="50" cy="90" rx="68" ry="14" fill="#0C4A6E" opacity="0.28"/>
          <!-- Towering Stepped 3D Rocky Gorge Cliff (reaches y = -44!) -->
          <path d="M-8,86 Q-6,32 0,-6 Q8,-38 30,-42 Q52,-46 74,-40 Q94,-34 100,-4 Q106,36 108,86 Q50,96 -8,86 Z"
                fill="${cliffDark}" stroke="#1B314C" stroke-width="2.4" stroke-linejoin="round"/>
          <!-- Left & Right Sunlit Crag Buttresses -->
          <path d="M-6,84 Q0,30 8,-18 Q18,-34 30,-30 L32,84 Z" fill="${cliffMain}" stroke="#1B314C" stroke-width="1.8"/>
          <path d="M68,-30 Q84,-34 94,-16 Q102,30 106,84 L66,84 Z" fill="${cliffMain}" stroke="#1B314C" stroke-width="1.8"/>
          <path d="M4,18 Q16,12 28,20 M72,22 Q86,16 98,24 M6,50 Q18,44 26,52 M74,54 Q88,48 98,54" fill="none" stroke="${cliffLight}" stroke-width="2.2" stroke-linecap="round"/>
          <!-- Overhanging Mossy Highland Meadow & Clustered Pines -->
          <path d="M-10,-22 Q12,-46 38,-38 Q52,-34 68,-40 Q90,-46 110,-22 Q96,-8 78,-14 Q62,-22 50,-14 Q36,-22 20,-14 Q4,-8 -10,-22 Z"
                fill="#40916C" stroke="#1B314C" stroke-width="2" stroke-linejoin="round"/>
          <path d="M-2,-24 Q18,-36 38,-30 Q68,-36 100,-24" fill="none" stroke="#86EFAC" stroke-width="2.4" opacity="0.65"/>
          <g fill="#1F5E3F" stroke="#1B314C" stroke-width="1.2" stroke-linejoin="round">
            <polygon points="4,-40 -4,-22 12,-22"/>
            <polygon points="18,-50 8,-28 28,-28"/>
            <polygon points="84,-48 74,-26 94,-26"/>
            <polygon points="98,-38 90,-20 106,-20"/>
          </g>
          <!-- Upper Cascade Tier -->
          <path d="M26,-20 C24,2 24,18 22,36 L44,36 C42,18 42,2 40,-20 Z" fill="#0EA5E9" stroke="#1B314C" stroke-width="1.3"/>
          <path d="M44,-22 C44,0 44,18 44,38 L62,38 C62,18 60,0 58,-22 Z" fill="#38BDF8" stroke="#1B314C" stroke-width="1.3"/>
          <path d="M62,-20 C64,2 64,18 66,36 L78,36 C76,18 74,2 72,-20 Z" fill="#7DD3FC" stroke="#1B314C" stroke-width="1.3"/>
          <!-- Intermediate Rock Plunge Shelf & Foam Spray -->
          <path d="M18,34 Q36,28 50,34 Q66,28 84,34 L82,42 Q50,48 20,42 Z" fill="${cliffLight}" stroke="#1B314C" stroke-width="1.6"/>
          <ellipse cx="50" cy="34" rx="32" ry="6" fill="#E0F2FE" opacity="0.9"/>
          <!-- Lower Cascade Tier -->
          <path d="M20,40 C16,58 14,72 14,88 L40,88 C38,72 38,58 38,40 Z" fill="#0EA5E9" stroke="#1B314C" stroke-width="1.3"/>
          <path d="M42,40 C40,58 40,72 40,88 L62,88 C62,72 62,58 60,40 Z" fill="#38BDF8" stroke="#1B314C" stroke-width="1.3"/>
          <path d="M62,40 C66,58 68,72 68,88 L86,88 C84,72 80,58 76,40 Z" fill="#7DD3FC" stroke="#1B314C" stroke-width="1.3"/>
          <path d="M32,-16 L29,82 M51,-18 L51,84 M70,-16 L73,82" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round" class="waterfall-fall"/>
          <!-- Foaming Turquoise Plunge Pool & Mossy Boulders -->
          <ellipse cx="50" cy="88" rx="58" ry="12" fill="#0EA5E9" stroke="#1B314C" stroke-width="1.8"/>
          <ellipse cx="28" cy="85" rx="18" ry="6" fill="#FFFFFF" opacity="0.9"/>
          <ellipse cx="52" cy="87" rx="24" ry="7.5" fill="#FFFFFF" opacity="0.94"/>
          <ellipse cx="74" cy="85" rx="16" ry="5.5" fill="#FFFFFF" opacity="0.88"/>
          <path d="M-8,86 Q0,70 14,74 Q20,80 22,88 Z" fill="${cliffLight}" stroke="#1B314C" stroke-width="1.7"/>
          <path d="M78,88 Q86,72 100,74 Q108,80 110,86 Z" fill="${cliffLight}" stroke="#1B314C" stroke-width="1.7"/>
          <path d="M-2,76 Q6,70 14,75 M86,76 Q94,70 102,75" fill="none" stroke="#52B788" stroke-width="3" stroke-linecap="round"/>
        </g>
      `;
    },
  },

  volcano_crater: {
    name: 'Vulkan-Krater',
    category: 'nature',
    render: () => `
      <g class="scenery-volcano">
        <ellipse cx="50" cy="90" rx="70" ry="13" fill="#0D1F33" opacity="0.30"/>
        <polygon points="-22,88 18,-20 82,-20 122,88" fill="#572616" stroke="#1B314C" stroke-width="2.6" stroke-linejoin="round"/>
        <polygon points="-4,88 26,-16 54,-12 40,88" fill="#7C2D12" opacity="0.88"/>
        <!-- Glowing Flowing Lava Veins -->
        <path d="M40,-10 C32,20 44,44 26,84 M60,-10 C68,18 58,42 78,86" fill="none" stroke="#F97316" stroke-width="4.5" stroke-linecap="round" class="fireplace-flame"/>
        <path d="M40,-10 C32,20 44,44 26,84 M60,-10 C68,18 58,42 78,86" fill="none" stroke="#FACC15" stroke-width="2" stroke-linecap="round"/>
        <path d="M16,-18 Q36,-8 50,-12 Q66,-8 84,-18 L78,-4 Q62,2 50,-2 Q36,2 22,-4 Z" fill="#E2E8F0" stroke="#1B314C" stroke-width="1.7"/>
        <ellipse cx="50" cy="-20" rx="32" ry="10" fill="#451A03" stroke="#1B314C" stroke-width="2.2"/>
        <ellipse cx="50" cy="-19" rx="25" ry="7.2" fill="#EA580C"/>
        <ellipse cx="48" cy="-19" rx="16" ry="4.5" fill="#FACC15" class="charger-bolt-pulse"/>
        <!-- Subtle Rising Smoke Wisps -->
        <circle cx="44" cy="-34" r="9" fill="#CBD5E1" opacity="0.55" class="steam-puff"/>
        <circle cx="58" cy="-42" r="11" fill="#E2E8F0" opacity="0.45" class="steam-puff-2"/>
      </g>
    `,
  },

  river: {
    name: 'Fluss / See',
    category: 'nature',
    render: () => `
      <g class="scenery-river-icon">
        <path d="M54,10 C38,28 68,50 48,72 C38,82 44,88 50,90" fill="none" stroke="#97C9EC" stroke-width="22" stroke-linecap="round"/>
        <path d="M54,10 C38,28 68,50 48,72 C38,82 44,88 50,90" fill="none" stroke="#38BDF8" stroke-width="15" stroke-linecap="round"/>
        <path d="M54,12 C40,28 66,50 48,72 C40,80 44,86 49,88" fill="none" stroke="#E0F3FF" stroke-width="2.5" stroke-linecap="round" class="river-flow"/>
      </g>
    `,
  },

  palm_grove: {
    name: 'Palmen-Hain',
    category: 'pirate',
    hasCustomVariants: true,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      const palm = (bx, by, tx, ty, s = 1, sway = 'forest-sway') => `
        <g class="${sway}">
          <!-- Segmented curved Playmobil trunk -->
          <path d="M${bx},${by} Q${(bx + tx) * 0.5 - 6},${(by + ty) * 0.5} ${tx},${ty}" fill="none" stroke="#5C3A21" stroke-width="${(8.6 * s).toFixed(1)}" stroke-linecap="round"/>
          <path d="M${bx},${by} Q${(bx + tx) * 0.5 - 6},${(by + ty) * 0.5} ${tx},${ty}" fill="none" stroke="#9C6B43" stroke-width="${(5.4 * s).toFixed(1)}" stroke-dasharray="5 3" stroke-linecap="round"/>
          <!-- Broad curved Playmobil palm fronds with ribs -->
          <g transform="translate(${tx}, ${ty}) scale(${s})">
            <path d="M0,0 Q-22,-10 -30,10 Q-14,0 0,0 Z" fill="#1F8A4C" stroke="#1B314C" stroke-width="1.3"/>
            <path d="M0,0 Q-18,-22 -4,-28 Q-6,-12 0,0 Z" fill="#2FB36D" stroke="#1B314C" stroke-width="1.3"/>
            <path d="M0,0 Q14,-24 24,-10 Q10,-8 0,0 Z" fill="#48BB78" stroke="#1B314C" stroke-width="1.3"/>
            <path d="M0,0 Q24,-4 30,16 Q14,4 0,0 Z" fill="#229954" stroke="#1B314C" stroke-width="1.3"/>
            <path d="M0,0 Q8,14 14,24 Q2,12 0,0 Z" fill="#1F8A4C" stroke="#1B314C" stroke-width="1.2"/>
            <path d="M0,0 Q-12,12 -18,22 Q-6,10 0,0 Z" fill="#2FB36D" stroke="#1B314C" stroke-width="1.2"/>
            <circle cx="-4" cy="4" r="3.4" fill="#6F3E1D" stroke="#1B314C" stroke-width="1.1"/>
            <circle cx="4" cy="4" r="3.4" fill="#6F3E1D" stroke="#1B314C" stroke-width="1.1"/>
            <circle cx="0" cy="7" r="3.2" fill="#8C522B" stroke="#1B314C" stroke-width="1"/>
          </g>
        </g>
      `;
      const reeds = `
        <path d="M8,80 L4,66 M12,80 L12,64 M16,80 L20,67 M82,82 L78,68 M86,82 L88,64 M90,82 L94,69" stroke="#C49A45" stroke-width="2.2" stroke-linecap="round"/>
      `;
      if (v === 1) {
        return `<g class="scenery-palm-grove">
          <ellipse cx="50" cy="84" rx="46" ry="11" fill="#132A1E" opacity="0.26"/>
          <ellipse cx="50" cy="80" rx="38" ry="9" fill="#65A30D" opacity="0.72"/>
          ${reeds}
          ${palm(48, 82, 46, 8, 1.15, 'forest-sway-alt')}
          ${palm(24, 80, 14, 34, 0.85, 'forest-sway')}
          <circle cx="62" cy="79" r="3.4" fill="#FF595E"/><circle cx="70" cy="82" r="3" fill="#FFCA3A"/>
        </g>`;
      }
      if (v === 2) {
        return `<g class="scenery-palm-grove">
          <ellipse cx="50" cy="84" rx="46" ry="11" fill="#132A1E" opacity="0.26"/>
          <ellipse cx="50" cy="80" rx="40" ry="9.5" fill="#4D7C0F" opacity="0.75"/>
          ${reeds}
          ${palm(30, 82, 16, 18, 1.0, 'forest-sway')}
          ${palm(68, 82, 82, 22, 1.02, 'forest-sway-alt')}
          <path d="M40,84 Q50,70 62,76 Q66,80 68,84 Z" fill="#64748B" stroke="#1B314C" stroke-width="1.5"/>
        </g>`;
      }
      if (v === 3) {
        return `<g class="scenery-palm-grove">
          <ellipse cx="50" cy="84" rx="46" ry="11" fill="#132A1E" opacity="0.26"/>
          ${reeds}
          ${palm(36, 82, 22, 24, 0.96, 'forest-sway')}
          ${palm(64, 82, 76, 14, 1.08, 'forest-sway-alt')}
          <circle cx="46" cy="79" r="3.6" fill="#FF85A1"/><circle cx="56" cy="82" r="3.2" fill="#FFCA3A"/>
          <circle cx="38" cy="84" r="3.0" fill="#EF4444"/>
        </g>`;
      }
      return `<g class="scenery-palm-grove">
        <ellipse cx="50" cy="84" rx="46" ry="11" fill="#132A1E" opacity="0.26"/>
        <ellipse cx="50" cy="80" rx="38" ry="9" fill="#65A30D" opacity="0.72"/>
        ${reeds}
        ${palm(34, 82, 20, 14, 1.05, 'forest-sway')}
        ${palm(68, 82, 82, 26, 0.96, 'forest-sway-alt')}
        <circle cx="46" cy="79" r="3.5" fill="#FF595E"/><circle cx="56" cy="82" r="3.2" fill="#FFCA3A"/>
        <circle cx="50" cy="74" r="3" fill="#FF85A1"/>
      </g>`;
    },
  },

  pirate_tavern: {
    name: 'Piraten-Taverne',
    category: 'pirate',
    hasCustomVariants: true,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      const roofMain = v === 1 ? '#C28A2E' : v === 2 ? '#8B5A2B' : v === 3 ? '#B45309' : '#D9A441';
      const roofShade = v === 1 ? '#8E621C' : v === 2 ? '#5C3A21' : v === 3 ? '#7C2D12' : '#A67723';
      const flagCol = v === 1 ? '#DC2626' : '#0F172A';
      return `
        <g class="scenery-pirate-tavern">
          <ellipse cx="50" cy="87" rx="54" ry="11" fill="#0C4A6E" opacity="0.26"/>
          <!-- Dark Timber Stilt Pilings & Weathered Boardwalk Deck -->
          <rect x="6" y="72" width="7" height="16" rx="1.5" fill="#4A2D19" stroke="#1B314C" stroke-width="1.4"/>
          <rect x="34" y="72" width="7" height="16" rx="1.5" fill="#4A2D19" stroke="#1B314C" stroke-width="1.4"/>
          <rect x="62" y="72" width="7" height="16" rx="1.5" fill="#4A2D19" stroke="#1B314C" stroke-width="1.4"/>
          <rect x="88" y="72" width="7" height="16" rx="1.5" fill="#4A2D19" stroke="#1B314C" stroke-width="1.4"/>
          <rect x="0" y="64" width="102" height="11" rx="2.5" fill="#8C5A3C" stroke="#1B314C" stroke-width="2"/>
          <path d="M12,64 L12,75 M26,64 L26,75 M40,64 L40,75 M54,64 L54,75 M68,64 L68,75 M82,64 L82,75" stroke="#5C3A21" stroke-width="1.4"/>
          <!-- Ground-Floor Half-Timbered Tavern -->
          <rect x="10" y="34" width="74" height="32" rx="2" fill="#EFE4CE" stroke="#1B314C" stroke-width="2.2"/>
          <rect x="10" y="54" width="74" height="12" fill="#6B4226" stroke="#1B314C" stroke-width="1.6"/>
          <!-- Timber Fachwerk Framing -->
          <path d="M24,34 L24,54 M52,34 L52,54 M70,34 L70,54 M10,44 L84,44 M24,34 L38,54" stroke="#5C3A21" stroke-width="2.8"/>
          <!-- Glowing Leaded Tavern Windows & Arched Oak Door -->
          <rect x="14" y="38" width="9" height="10" rx="2" fill="#FDE047" stroke="#1B314C" stroke-width="1.4" class="mine-lantern-glow"/>
          <rect x="57" y="38" width="10" height="10" rx="2" fill="#FDE047" stroke="#1B314C" stroke-width="1.4" class="mine-lantern-glow"/>
          <path d="M32,66 L32,46 Q41,38 50,46 L50,66 Z" fill="#451A03" stroke="#1B314C" stroke-width="1.8"/>
          <!-- Upper Smuggler's Attic & Steep Layered Golden-Straw Thatch Gable Roof -->
          <path d="M2,38 L22,2 L74,2 L92,38 Z" fill="${roofMain}" stroke="#1B314C" stroke-width="2.3" stroke-linejoin="round"/>
          <path d="M52,2 L74,2 L92,38 L58,38 Z" fill="${roofShade}" opacity="0.52"/>
          <path d="M12,18 L82,18 M6,30 L88,30" stroke="#78350F" stroke-width="1.8" stroke-dasharray="9 4" opacity="0.55"/>
          <!-- Gable Dormer Window & Jolly Roger Sign -->
          <polygon points="32,26 46,8 60,26" fill="${roofMain}" stroke="#1B314C" stroke-width="1.8"/>
          <rect x="40" y="16" width="12" height="10" rx="2" fill="#FDE047" stroke="#1B314C" stroke-width="1.3"/>
          <line x1="78" y1="2" x2="78" y2="-16" stroke="#451A03" stroke-width="2.6"/>
          <path d="M78,-16 L98,-11 L92,-7 L98,-3 L78,-2 Z" fill="${flagCol}" stroke="#1B314C" stroke-width="1.2" class="pennant-wave"/>
          <circle cx="85" cy="-9" r="2.2" fill="#FFFFFF"/>
          <!-- Hanging Dock Lantern, Rum Barrels & Brass Cannon -->
          <line x1="90" y1="40" x2="90" y2="50" stroke="#1B314C" stroke-width="1.6"/>
          <circle cx="90" cy="52" r="3.8" fill="#FDE047" stroke="#1B314C" stroke-width="1.3" class="mine-lantern-glow"/>
          <rect x="6" y="54" width="10" height="12" rx="3" fill="#7D4E32" stroke="#1B314C" stroke-width="1.4"/>
          <line x1="6" y1="58" x2="16" y2="58" stroke="#1E293B" stroke-width="1.4"/>
          <rect x="78" y="55" width="14" height="6" rx="2" fill="#1E293B" stroke="#1B314C" stroke-width="1.2"/>
          <circle cx="82" cy="63" r="3" fill="#7D4E32" stroke="#1B314C" stroke-width="1.1"/>
        </g>
      `;
    },
  },

  beacon_tower: {
    name: 'Feuerturm-Ausguck',
    category: 'pirate',
    hasCustomVariants: true,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      const wood = v === 1 ? '#6F4324' : '#7D4E32';
      const dark = '#4A2D19';
      return `
        <g class="scenery-beacon-tower">
          <ellipse cx="50" cy="86" rx="36" ry="9" fill="#0D1F33" opacity="0.28"/>
          <path d="M18,86 Q50,74 82,86 Z" fill="#64748B" stroke="#1B314C" stroke-width="2"/>
          <!-- Lashed Crossed-Timber Playmobil A-Frame Legs & X-Bracing -->
          <g stroke="#1B314C" stroke-width="7.2" stroke-linecap="round">
            <line x1="22" y1="84" x2="40" y2="8"/>
            <line x1="78" y1="84" x2="60" y2="8"/>
            <line x1="50" y1="84" x2="50" y2="12"/>
          </g>
          <g stroke="${wood}" stroke-width="4.2" stroke-linecap="round">
            <line x1="22" y1="84" x2="40" y2="8"/>
            <line x1="78" y1="84" x2="60" y2="8"/>
            <line x1="50" y1="84" x2="50" y2="12"/>
          </g>
          <!-- Diagonal X-bracing -->
          <g stroke="${dark}" stroke-width="3" stroke-linecap="round">
            <line x1="28" y1="62" x2="68" y2="42"/>
            <line x1="72" y1="62" x2="32" y2="42"/>
            <line x1="34" y1="38" x2="62" y2="20"/>
            <line x1="66" y1="38" x2="38" y2="20"/>
            <line x1="26" y1="62" x2="74" y2="62"/>
            <line x1="33" y1="38" x2="67" y2="38"/>
          </g>
          <!-- Rope Ladder -->
          <g stroke="#D9B372" stroke-width="1.6">
            <line x1="46" y1="82" x2="46" y2="14"/><line x1="54" y1="82" x2="54" y2="14"/>
            <line x1="46" y1="70" x2="54" y2="70"/><line x1="46" y1="58" x2="54" y2="58"/>
            <line x1="46" y1="46" x2="54" y2="46"/><line x1="46" y1="34" x2="54" y2="34"/>
            <line x1="46" y1="22" x2="54" y2="22"/>
          </g>
          <!-- Upper Lookout Platform & Guardrail -->
          <rect x="28" y="4" width="44" height="8" rx="2.5" fill="${wood}" stroke="#1B314C" stroke-width="2"/>
          <path d="M30,4 L30,-6 L70,-6 L70,4" fill="none" stroke="${dark}" stroke-width="2.4" stroke-linejoin="round"/>
          <!-- Roaring Iron Fire Brazier -->
          <circle cx="50" cy="-16" r="24" fill="#FDE047" opacity="0.24" class="mine-lantern-glow"/>
          <path d="M39,-6 L43,-16 L57,-16 L61,-6 Z" fill="#334155" stroke="#1B314C" stroke-width="1.8"/>
          <path d="M41,-15 Q46,-36 50,-22 Q55,-40 59,-15 Z" fill="#EA580C" stroke="#9A3412" stroke-width="1.4" class="fireplace-flame"/>
          <path d="M44,-15 Q50,-32 56,-15 Z" fill="#FACC15" class="fireplace-flame"/>
          <!-- Soft Rising Smoke -->
          <circle cx="48" cy="-42" r="6.5" fill="#CBD5E1" opacity="0.48" class="steam-puff"/>
        </g>
      `;
    },
  },

  pirate_camp: {
    name: 'Schmuggler-Lager',
    category: 'pirate',
    hasCustomVariants: true,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      const tentA = v === 1 ? '#DC2626' : v === 2 ? '#1D4ED8' : '#E5D5B5';
      const tentB = v === 1 ? '#FFFDF8' : v === 2 ? '#FEF3C7' : '#C7B293';
      return `
        <g class="scenery-pirate-camp">
          <ellipse cx="50" cy="84" rx="46" ry="11" fill="#A16207" opacity="0.26"/>
          <!-- Canvas A-frame pirate tents -->
          <polygon points="8,72 28,36 48,72" fill="${tentA}" stroke="#1B314C" stroke-width="2" stroke-linejoin="round"/>
          <polygon points="28,36 38,72 48,72" fill="${tentB}" opacity="0.65"/>
          <polygon points="20,72 28,50 36,72" fill="#1E293B"/>
          <polygon points="56,68 74,40 94,68" fill="#52525B" stroke="#1B314C" stroke-width="2" stroke-linejoin="round"/>
          <polygon points="68,68 74,52 80,68" fill="#0F172A"/>
          <!-- Stone-ringed campfire & tripod iron cooking pot -->
          <ellipse cx="52" cy="80" rx="14" ry="5.5" fill="#64748B" stroke="#1B314C" stroke-width="1.5"/>
          <path d="M45,79 Q52,60 59,79 Z" fill="#F97316" class="fireplace-flame"/>
          <path d="M48,79 Q52,66 56,79 Z" fill="#FACC15" class="fireplace-flame"/>
          <path d="M41,80 L52,55 L63,80" fill="none" stroke="#451A03" stroke-width="2.2" stroke-linecap="round"/>
          <ellipse cx="52" cy="69" rx="6" ry="4.5" fill="#1E293B" stroke="#1B314C" stroke-width="1.2"/>
          <!-- Rum barrel & parchment treasure map -->
          <rect x="6" y="68" width="11" height="14" rx="3" fill="#7D4E32" stroke="#1B314C" stroke-width="1.4"/>
          <line x1="6" y1="72" x2="17" y2="72" stroke="#1E293B" stroke-width="1.3"/>
          <rect x="74" y="72" width="15" height="9" rx="1.5" fill="#FEF3C7" stroke="#A16207" stroke-width="1.3" transform="rotate(-8 81 76)"/>
          <path d="M77,76 L85,75" stroke="#DC2626" stroke-width="1.2" stroke-dasharray="2 1.5"/>
        </g>
      `;
    },
  },

  karst_hill: {
    name: 'Karst-Felsinsel',
    category: 'pirate',
    hasCustomVariants: true,
    renderBase: () => `
      <g class="scenery-karst-base">
        <ellipse cx="50" cy="84" rx="68" ry="20" fill="#22D3EE" opacity="0.28"/>
        <ellipse cx="50" cy="82" rx="60" ry="16" fill="#F2D07E" stroke="#C29B3F" stroke-width="1.6" opacity="0.92"/>
        <ellipse cx="50" cy="80" rx="50" ry="12" fill="#FDF0C2" opacity="0.72"/>
      </g>
    `,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      const rockHi = v === 2 ? '#CBD5E1' : '#BAC7D4';
      const rockMid = v === 1 ? '#64748B' : '#7E8E9F';
      const rockDark = v === 1 ? '#334155' : '#435366';
      const palm = (px, py, lean) => `
        <path d="M${px},${py} Q${px + lean * 0.5},${py - 16} ${px + lean},${py - 28}" fill="none" stroke="#7D4E32" stroke-width="4" stroke-linecap="round"/>
        <path d="M${px + lean},${py - 28} Q${px + lean - 16},${py - 32} ${px + lean - 20},${py - 20} M${px + lean},${py - 28} Q${px + lean - 8},${py - 42} ${px + lean + 4},${py - 40} M${px + lean},${py - 28} Q${px + lean + 14},${py - 36} ${px + lean + 18},${py - 22}" fill="none" stroke="#2FB36D" stroke-width="4" stroke-linecap="round"/>
        <path d="M${px + lean},${py - 28} Q${px + lean - 11},${py - 34} ${px + lean - 15},${py - 25} M${px + lean},${py - 28} Q${px + lean + 10},${py - 34} ${px + lean + 13},${py - 24}" fill="none" stroke="#7AE582" stroke-width="1.6" stroke-linecap="round"/>
      `;
      return `
        <g class="scenery-karst-hill">
          <ellipse cx="50" cy="84" rx="58" ry="12" fill="#0C4A6E" opacity="0.28"/>
          <!-- Back Towering Pale-Limestone Karst Pillar -->
          <path d="M4,80 L10,-14 Q16,-50 34,-54 Q52,-56 58,-24 L62,80 Z" fill="${rockDark}" stroke="#1B314C" stroke-width="2.2" stroke-linejoin="round"/>
          <path d="M8,78 L14,-10 Q20,-42 36,-46 L38,78 Z" fill="${rockHi}" opacity="0.72"/>
          <!-- Secondary Steep Karst Crag -->
          <path d="M46,82 L50,4 Q58,-34 78,-36 Q94,-36 98,6 L102,82 Z" fill="${rockMid}" stroke="#1B314C" stroke-width="2.2" stroke-linejoin="round"/>
          <path d="M74,-34 Q90,-32 95,6 L98,80 L70,80 Z" fill="${rockDark}" opacity="0.65"/>
          <!-- Vertical Limestone Flutes & Fissures -->
          <g stroke="#283546" stroke-width="1.6" stroke-linecap="round" opacity="0.58">
            <line x1="20" y1="-34" x2="18" y2="66"/>
            <line x1="30" y1="-44" x2="29" y2="56"/>
            <line x1="42" y1="-28" x2="42" y2="70"/>
            <line x1="64" y1="-20" x2="63" y2="68"/>
            <line x1="80" y1="-22" x2="82" y2="72"/>
          </g>
          <!-- Wave-Undercut Dark Cave Arch / Sea-Arch -->
          ${v === 1
            ? `<path d="M32,82 L36,38 Q52,18 68,38 L72,82 Z" fill="#0B2538" stroke="#1B314C" stroke-width="2"/><ellipse cx="52" cy="82" rx="22" ry="6" fill="#0EA5E9" opacity="0.88"/>`
            : `<path d="M22,82 Q36,56 54,60 Q68,64 72,82 Z" fill="#0F172A" stroke="#1B314C" stroke-width="1.8"/>`}
          ${v === 2
            ? `<path d="M68,-14 C68,14 66,44 64,80 L78,80 C78,44 76,14 76,-14 Z" fill="#38BDF8" opacity="0.9"/><path d="M72,-12 L71,78" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round" class="waterfall-fall"/>`
            : ''}
          <!-- Lush Overhanging Jungle Canopy Cap & Cascading Vines -->
          <path d="M4,-22 Q18,-62 36,-58 Q54,-56 62,-26 Q48,-18 32,-24 Q16,-16 4,-22 Z" fill="#2D8A4E" stroke="#1B314C" stroke-width="2"/>
          <path d="M12,-34 Q28,-58 50,-42 Q44,-26 24,-30 Z" fill="#52C06B" opacity="0.72"/>
          <path d="M48,-18 Q62,-44 82,-40 Q96,-38 100,-14 Q84,-8 66,-14 Q56,-10 48,-18 Z" fill="#2FB36D" stroke="#1B314C" stroke-width="1.9"/>
          <path d="M16,-18 Q18,8 14,32 M56,-12 Q52,16 58,36 M86,-10 Q88,12 84,28" fill="none" stroke="#22C55E" stroke-width="2.6" stroke-linecap="round"/>
          <!-- Swaying Summit Coconut Palms -->
          ${palm(28, -50, -8)}
          ${palm(78, -32, 9)}
          ${v === 3
            ? `<line x1="36" y1="-54" x2="36" y2="-76" stroke="#451A03" stroke-width="2.4"/><polygon points="36,-76 58,-69 36,-62" fill="#0F172A" stroke="#1B314C" stroke-width="1.2" class="pennant-wave"/><circle cx="44" cy="-69" r="2.2" fill="#FFFDF8"/>`
            : ''}
          <ellipse cx="50" cy="83" rx="54" ry="8" fill="#E0F7FA" opacity="0.42" class="surf-pulse"/>
        </g>
      `;
    },
  },

  treehouse_hill: {
    name: 'Baumhaus-Hügel',
    category: 'pirate',
    hasCustomVariants: true,
    renderBase: () => `
      <g class="scenery-treehouse-base">
        <ellipse cx="50" cy="84" rx="70" ry="20" fill="#64748B" opacity="0.28"/>
        <ellipse cx="50" cy="82" rx="64" ry="17" fill="#3B944E" stroke="#2D6A4F" stroke-width="1.6"/>
        <path d="M36,92 Q48,80 62,88 Q74,94 84,84" fill="none" stroke="#E4CE9F" stroke-width="8" stroke-linecap="round" opacity="0.72"/>
      </g>
    `,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      const thatch = v === 2 ? '#CA8A04' : '#E2AD46';
      const thatchDark = v === 2 ? '#A16207' : '#B88424';
      const flagCol = v === 1 ? '#DC2626' : '#0F172A';
      return `
        <g class="scenery-treehouse-hill">
          <ellipse cx="50" cy="86" rx="60" ry="12" fill="#0D1F33" opacity="0.30"/>
          <!-- Tall Stepped Pale-Limestone & Jungle Hill Base (y = 86 -> 16) -->
          <path d="M-8,84 L0,46 Q18,34 50,36 Q82,34 100,46 L108,84 Q50,94 -8,84 Z" fill="#64748B" stroke="#1B314C" stroke-width="2.2" stroke-linejoin="round"/>
          <path d="M-10,50 Q16,28 50,30 Q84,28 110,50 Q88,60 50,58 Q12,60 -10,50 Z" fill="#3B944E" stroke="#1B314C" stroke-width="2"/>
          <path d="M8,44 L14,14 Q30,2 50,4 Q72,2 86,14 L92,44 Q50,52 8,44 Z" fill="#7E8E9F" stroke="#1B314C" stroke-width="2"/>
          <path d="M6,18 Q26,-2 50,0 Q74,-2 94,18 Q74,26 50,24 Q26,26 6,18 Z" fill="#52C06B" stroke="#1B314C" stroke-width="2"/>
          <!-- Massive Gnarled Banyan Tree Trunk & Roots Anchored into Hill Crest -->
          <path d="M36,20 Q42,-10 42,-28 L58,-28 Q58,-10 64,20 Q50,26 36,20 Z" fill="#6B3E26" stroke="#1B314C" stroke-width="2.1"/>
          <path d="M40,18 L24,26 M60,18 L76,26" stroke="#5C3A21" stroke-width="4.5" stroke-linecap="round"/>
          <!-- Golden-Green Bamboo Stilt Legs & X-Bracing Supporting the Elevated Treehouse -->
          <g stroke="#1B314C" stroke-width="1.3">
            <line x1="20" y1="22" x2="26" y2="-16" stroke="#A39B43" stroke-width="5.2" stroke-linecap="round"/>
            <line x1="80" y1="22" x2="74" y2="-16" stroke="#A39B43" stroke-width="5.2" stroke-linecap="round"/>
            <line x1="22" y1="12" x2="76" y2="-12" stroke="#C8B968" stroke-width="2.8" stroke-linecap="round"/>
            <line x1="78" y1="12" x2="24" y2="-12" stroke="#C8B968" stroke-width="2.8" stroke-linecap="round"/>
          </g>
          <!-- Dangling Rope Ladder down to Hill Terrace -->
          <g stroke="#B88830" stroke-width="1.8" stroke-linecap="round">
            <line x1="68" y1="-12" x2="68" y2="28"/>
            <line x1="76" y1="-12" x2="76" y2="28"/>
            <line x1="68" y1="-4" x2="76" y2="-4"/>
            <line x1="68" y1="6" x2="76" y2="6"/>
            <line x1="68" y1="16" x2="76" y2="16"/>
            <line x1="68" y1="25" x2="76" y2="25"/>
          </g>
          <!-- Lush Framing Banyan & Palm Canopy Behind Cabin -->
          <circle cx="18" cy="-22" r="16" fill="#1F6E43" stroke="#1B314C" stroke-width="1.8"/>
          <circle cx="82" cy="-22" r="16" fill="#1F6E43" stroke="#1B314C" stroke-width="1.8"/>
          <circle cx="24" cy="-36" r="14" fill="#38A169" stroke="#1B314C" stroke-width="1.6"/>
          <circle cx="76" cy="-36" r="14" fill="#38A169" stroke="#1B314C" stroke-width="1.6"/>
          <!-- Elevated Wrap-Around Wooden Balcony Deck & Hemp Rope Railing -->
          <rect x="12" y="-20" width="76" height="9" rx="2.5" fill="#8C5A3C" stroke="#1B314C" stroke-width="1.9"/>
          <path d="M12,-28 Q30,-22 50,-28 Q70,-22 88,-28" fill="none" stroke="#D9A441" stroke-width="2.4" stroke-linecap="round"/>
          <line x1="14" y1="-20" x2="14" y2="-30" stroke="#5C3A21" stroke-width="3"/>
          <line x1="86" y1="-20" x2="86" y2="-30" stroke="#5C3A21" stroke-width="3"/>
          ${v === 0
            ? `<circle cx="20" cy="-22" r="4.5" fill="#FDE047" stroke="#1B314C" stroke-width="1.2" class="mine-lantern-glow"/><rect x="70" y="-27" width="12" height="5.5" rx="2" fill="#334155" stroke="#1B314C" stroke-width="1.2"/>`
            : v === 1
            ? `<path d="M88,-16 L112,-12 M88,-22 L112,-18" stroke="#A39B43" stroke-width="3" stroke-linecap="round"/>`
            : `<rect x="19" y="-29" width="9" height="9" rx="2" fill="#7D4E32" stroke="#1B314C" stroke-width="1.2"/>`}
          <!-- Dark-Timber Pirate Treehouse Cabin & Glowing Amber Portholes -->
          <rect x="24" y="-48" width="52" height="29" rx="2" fill="#7D4E32" stroke="#1B314C" stroke-width="2"/>
          <line x1="24" y1="-39" x2="76" y2="-39" stroke="#5C3A21" stroke-width="1.5"/>
          <line x1="24" y1="-30" x2="76" y2="-30" stroke="#5C3A21" stroke-width="1.5"/>
          <rect x="44" y="-40" width="12" height="21" rx="2" fill="#3E2723" stroke="#1B314C" stroke-width="1.4"/>
          <circle cx="34" cy="-36" r="5.2" fill="#FDE047" stroke="#1B314C" stroke-width="1.4"/>
          <circle cx="66" cy="-36" r="5.2" fill="#FDE047" stroke="#1B314C" stroke-width="1.4"/>
          <!-- Golden-Straw Thatch Pitched Roof & Jolly Roger Lookout Flag -->
          <polygon points="14,-44 50,-70 86,-44" fill="${thatch}" stroke="#1B314C" stroke-width="2.2" stroke-linejoin="round"/>
          <polygon points="50,-70 86,-44 50,-44" fill="${thatchDark}" opacity="0.45"/>
          <path d="M24,-50 L76,-50 M34,-58 L66,-58" stroke="#9C6B1D" stroke-width="1.6" opacity="0.6"/>
          <line x1="50" y1="-70" x2="50" y2="-86" stroke="#451A03" stroke-width="2.8"/>
          <polygon points="50,-86 72,-79 50,-72" fill="${flagCol}" stroke="#1B314C" stroke-width="1.3" class="pennant-wave"/>
          <circle cx="57" cy="-79" r="2.2" fill="#FFFDF8"/>
        </g>
      `;
    },
  },

  pirate_ship: {
    name: 'Piratenschiff',
    category: 'pirate',
    hasCustomVariants: true,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      const sailCol = v === 1 ? '#DC2626' : v === 2 ? '#1E293B' : v === 3 ? '#F8FAFC' : '#FEF3C7';
      const emblemCol = v === 2 ? '#FFFDF8' : '#0F172A';
      const stripeCol = v === 1 ? '#1E293B' : v === 2 ? '#DC2626' : '#991B1B';
      return `
        <g class="scenery-pirate-ship">
          <!-- Turquoise Lagoon Reflection & Animated Wake -->
          <ellipse cx="50" cy="86" rx="62" ry="14" fill="#0E7490" opacity="0.48"/>
          <ellipse cx="48" cy="89" rx="56" ry="7.5" fill="#E0F7FA" opacity="0.34" class="surf-pulse"/>
          <path d="M-8,86 Q22,94 52,88 Q82,94 112,84 Q86,98 48,96 Q12,98 -8,86 Z" fill="#BAE6FD" opacity="0.52" class="surf-pulse"/>
          <g class="boat-bob">
            <!-- Bowsprit & Forward Jib Sail -->
            <line x1="94" y1="54" x2="128" y2="30" stroke="#451A03" stroke-width="4.4" stroke-linecap="round"/>
            <path d="M66,-22 Q98,2 122,32 Q100,40 82,46 Q78,12 66,-22 Z" fill="${sailCol}" stroke="#1B314C" stroke-width="1.9" opacity="0.96"/>
            <!-- Golden Figurehead -->
            <circle cx="106" cy="53" r="3.8" fill="#FACC15" stroke="#1B314C" stroke-width="1.3"/>
            <!-- Rigging Lines & Ratline Shrouds -->
            <g stroke="#3E2723" stroke-width="1.1" opacity="0.82">
              <line x1="36" y1="-10" x2="12" y2="52"/>
              <line x1="36" y1="-10" x2="66" y2="-28"/>
              <line x1="66" y1="-28" x2="96" y2="52"/>
              <line x1="36" y1="6" x2="26" y2="56"/>
              <line x1="66" y1="-6" x2="52" y2="56"/>
              <line x1="66" y1="-6" x2="80" y2="56"/>
              <line x1="20" y1="36" x2="34" y2="36"/>
              <line x1="17" y1="44" x2="31" y2="44"/>
              <line x1="56" y1="38" x2="76" y2="38"/>
              <line x1="54" y1="46" x2="78" y2="46"/>
            </g>
            <!-- Fore & Main Masts + Wooden Crow's Nest -->
            <line x1="36" y1="56" x2="36" y2="-14" stroke="#451A03" stroke-width="4.4" stroke-linecap="round"/>
            <line x1="66" y1="56" x2="66" y2="-30" stroke="#451A03" stroke-width="5.2" stroke-linecap="round"/>
            <rect x="58" y="-12" width="16" height="6" rx="1.8" fill="#7D4E32" stroke="#1B314C" stroke-width="1.4"/>
            <!-- Dramatic Billowing Fore Sail -->
            <path d="M12,4 Q36,-5 52,4 Q46,28 50,48 Q30,42 10,48 Q20,26 12,4 Z" fill="${sailCol}" stroke="#1B314C" stroke-width="2" stroke-linejoin="round"/>
            <path d="M14,22 L49,22" stroke="${stripeCol}" stroke-width="4" opacity="0.65"/>
            <!-- Dramatic Billowing Main Sail with Crisp Jolly Roger Skull & Crossbones -->
            <path d="M42,-6 Q68,-18 94,-6 Q86,22 92,48 Q66,40 40,48 Q50,22 42,-6 Z" fill="${sailCol}" stroke="#1B314C" stroke-width="2.2" stroke-linejoin="round"/>
            <line x1="56" y1="10" x2="80" y2="29" stroke="${emblemCol}" stroke-width="2.8" stroke-linecap="round"/>
            <line x1="80" y1="10" x2="56" y2="29" stroke="${emblemCol}" stroke-width="2.8" stroke-linecap="round"/>
            <circle cx="68" cy="17" r="7.2" fill="${emblemCol}"/>
            <rect x="64" y="21" width="8" height="4.8" rx="1.2" fill="${emblemCol}"/>
            <circle cx="65.2" cy="16.5" r="1.7" fill="${sailCol}"/>
            <circle cx="70.8" cy="16.5" r="1.7" fill="${sailCol}"/>
            <!-- Fluttering Black Jolly Roger Flag & Fore Pennant (reaches y = -34!) -->
            <path d="M66,-34 L96,-27 Q88,-23 96,-19 L66,-18 Z" fill="#0F172A" stroke="#1B314C" stroke-width="1.3" class="pennant-wave"/>
            <circle cx="75" cy="-26" r="2.4" fill="#FFFFFF"/>
            <polygon points="36,-14 52,-10 36,-6" fill="#DC2626" stroke="#1B314C" stroke-width="1.1" class="pennant-wave"/>
            <!-- Ornate Raised Stern Castle & 3 Glowing Captain Cabin Lanterns -->
            <path d="M-8,54 L-4,38 L22,38 L28,56 Z" fill="#522F1C" stroke="#1B314C" stroke-width="2.1" stroke-linejoin="round"/>
            <rect x="-1" y="45" width="5.5" height="6" rx="1.2" fill="#FDE047" stroke="#1B314C" stroke-width="1.2" class="mine-lantern-glow"/>
            <rect x="7" y="45" width="5.5" height="6" rx="1.2" fill="#FDE047" stroke="#1B314C" stroke-width="1.2" class="mine-lantern-glow"/>
            <rect x="15" y="45" width="5.5" height="6" rx="1.2" fill="#FDE047" stroke="#1B314C" stroke-width="1.2" class="mine-lantern-glow"/>
            <circle cx="-8" cy="38" r="3.6" fill="#FDE047" stroke="#1B314C" stroke-width="1.3" class="mine-lantern-glow"/>
            <!-- Curved 3D-Shaded Dark Oak Galleon Hull -->
            <path d="M-8,54 L26,56 L78,56 L104,48 L92,76 Q50,86 6,78 Z" fill="#6B3E26" stroke="#1B314C" stroke-width="2.4" stroke-linejoin="round"/>
            <path d="M2,64 Q48,72 98,62 L92,76 Q50,86 6,78 Z" fill="#4A2714" opacity="0.72"/>
            <!-- Golden Rail Trim & Plank Seam -->
            <path d="M-6,56 Q48,63 102,52" fill="none" stroke="#F59E0B" stroke-width="2.6" stroke-linecap="round"/>
            <path d="M0,66 Q48,73 94,65" fill="none" stroke="#3E2723" stroke-width="1.6"/>
            <!-- 4 Brass Cannons Peeking from Gunports -->
            <rect x="18" y="69" width="7" height="5" rx="1.2" fill="#0F172A"/><circle cx="25" cy="71.5" r="2.2" fill="#F59E0B"/>
            <rect x="34" y="70" width="7" height="5" rx="1.2" fill="#0F172A"/><circle cx="41" cy="72.5" r="2.2" fill="#F59E0B"/>
            <rect x="50" y="70" width="7" height="5" rx="1.2" fill="#0F172A"/><circle cx="57" cy="72.5" r="2.2" fill="#F59E0B"/>
            <rect x="66" y="69" width="7" height="5" rx="1.2" fill="#0F172A"/><circle cx="73" cy="71.5" r="2.2" fill="#F59E0B"/>
            <!-- Ship's Anchor -->
            <path d="M84,60 L84,71 M79,68 Q84,75 89,68" fill="none" stroke="#CBD5E1" stroke-width="1.8" stroke-linecap="round"/>
          </g>
        </g>
      `;
    },
  },

  skull_rock: {
    name: 'Totenkopf-Felsen',
    category: 'pirate',
    hasCustomVariants: true,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      const eyeGlow = v === 1 ? '#38BDF8' : v === 2 ? '#22C55E' : '#FACC15';
      const rockDark = v === 3 ? '#3F4A59' : '#2D3748';
      const rockMid = v === 3 ? '#64748B' : '#475569';
      return `
        <g class="scenery-skull-rock">
          <!-- Turquoise Reef Glow & Surf Shadow -->
          <ellipse cx="50" cy="88" rx="64" ry="14" fill="#22D3EE" opacity="0.34"/>
          <ellipse cx="50" cy="86" rx="54" ry="10" fill="#0E7490" opacity="0.45"/>
          <!-- Towering Stepped Basalt Sea-Stack Columns (soars to y = -48!) -->
          <path d="M-8,86 L-4,20 Q4,-38 30,-46 Q50,-50 72,-44 Q98,-36 104,20 L108,86 Z"
                fill="${rockDark}" stroke="#1B314C" stroke-width="2.6" stroke-linejoin="round"/>
          <!-- Draped Tropical Vines, Moss Cap & Summit Palm Fronds -->
          <path d="M12,-30 Q30,-48 52,-44 Q74,-48 88,-28 Q72,-20 60,-28 Q48,-18 34,-28 Q22,-18 12,-30 Z"
                fill="#2F855A" stroke="#1B314C" stroke-width="1.8"/>
          <path d="M36,-44 Q20,-58 10,-46 M36,-44 Q42,-64 56,-54 M66,-44 Q82,-58 92,-46" fill="none" stroke="#2FB36D" stroke-width="4.5" stroke-linecap="round"/>
          <path d="M18,-22 Q14,2 16,20 M82,-20 Q86,4 84,22" fill="none" stroke="#48BB78" stroke-width="3.2" stroke-linecap="round"/>
          <!-- Carved Weathered Giant Skull Dome -->
          <path d="M14,18 Q12,-28 50,-30 Q88,-28 86,18 Q88,44 70,52 L68,66 L32,66 L30,52 Q12,44 14,18 Z"
                fill="${rockMid}" stroke="#1B314C" stroke-width="2.4" stroke-linejoin="round"/>
          <path d="M20,6 Q28,-22 52,-24 Q68,-22 72,-8 Q56,-12 40,-8 Q28,-4 20,6 Z" fill="#94A3B8" opacity="0.52"/>
          <path d="M58,-24 L52,-8 L58,0 M22,0 L30,8 M74,10 L66,18" fill="none" stroke="#1B314C" stroke-width="1.6" stroke-linecap="round"/>
          <!-- Deep Torch-Lit Eye Caverns -->
          <ellipse cx="35" cy="18" rx="11.5" ry="12.5" fill="#0F172A" stroke="#1B314C" stroke-width="1.8"/>
          <ellipse cx="65" cy="18" rx="11.5" ry="12.5" fill="#0F172A" stroke="#1B314C" stroke-width="1.8"/>
          <circle cx="35" cy="19" r="6.8" fill="${eyeGlow}" opacity="0.36" class="fireplace-flame"/>
          <circle cx="65" cy="19" r="6.8" fill="${eyeGlow}" opacity="0.36" class="fireplace-flame"/>
          <circle cx="35" cy="20" r="4.2" fill="${eyeGlow}" class="fireplace-flame"/>
          <circle cx="65" cy="20" r="4.2" fill="${eyeGlow}" class="fireplace-flame"/>
          <!-- Nose Cavern & Toothy Jaw Grotto Archway -->
          <polygon points="50,28 42,42 58,42" fill="#0F172A"/>
          <path d="M24,86 L28,56 Q50,46 72,56 L76,86 Z" fill="#090F1A" stroke="#1B314C" stroke-width="2.1"/>
          <rect x="35" y="52" width="6.5" height="9.5" rx="1.2" fill="#CBD5E1" stroke="#1B314C" stroke-width="1.1"/>
          <rect x="46.5" y="50" width="7" height="10.5" rx="1.2" fill="#CBD5E1" stroke="#1B314C" stroke-width="1.1"/>
          <rect x="58.5" y="52" width="6.5" height="9.5" rx="1.2" fill="#CBD5E1" stroke="#1B314C" stroke-width="1.1"/>
          <circle cx="50" cy="76" r="6" fill="#F97316" opacity="0.52" class="mine-lantern-glow"/>
          <!-- Flanking Surf Boulders & Crashing Foam -->
          <path d="M-8,86 Q2,72 14,78 Q20,84 20,88 Z" fill="#475569" stroke="#1B314C" stroke-width="1.7"/>
          <path d="M80,88 Q86,74 98,76 Q106,82 108,86 Z" fill="#475569" stroke="#1B314C" stroke-width="1.7"/>
          <ellipse cx="50" cy="87" rx="58" ry="8" fill="#E0F7FA" opacity="0.44" class="surf-pulse"/>
          <ellipse cx="26" cy="86" rx="18" ry="4.2" fill="#FFFFFF" opacity="0.5" class="surf-pulse"/>
          <ellipse cx="76" cy="86" rx="16" ry="4" fill="#FFFFFF" opacity="0.46" class="surf-pulse"/>
        </g>
      `;
    },
  },

  treasure_chest: {
    name: 'Schatzkiste',
    category: 'pirate',
    hasCustomVariants: true,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      const gemA = v === 1 ? '#38BDF8' : v === 2 ? '#22C55E' : '#EF4444';
      return `
        <g class="scenery-treasure">
          <ellipse cx="50" cy="78" rx="44" ry="12" fill="#E9C46A" stroke="#C29B3F" stroke-width="1.8"/>
          <ellipse cx="50" cy="75" rx="34" ry="8" fill="#A16207" opacity="0.22"/>
          <!-- Wooden Barrel & Gold Mound -->
          <rect x="70" y="54" width="16" height="22" rx="4" fill="#7D4E32" stroke="#1B314C" stroke-width="1.8"/>
          <line x1="70" y1="60" x2="86" y2="60" stroke="#1E293B" stroke-width="2"/>
          <line x1="70" y1="70" x2="86" y2="70" stroke="#1E293B" stroke-width="2"/>
          <!-- Open Chest Lid -->
          <path d="M22,48 L22,32 Q44,18 66,32 L66,48 Z" fill="#5C3A21" stroke="#1B314C" stroke-width="2.2"/>
          <path d="M22,36 Q44,24 66,36" fill="none" stroke="#EAB308" stroke-width="3.2"/>
          <!-- Overflowing Gold Coins & Gems -->
          <ellipse cx="44" cy="49" rx="20" ry="9" fill="#FACC15" stroke="#B45309" stroke-width="1.4"/>
          <circle cx="36" cy="46" r="4" fill="#FEF08A" stroke="#CA8A04" stroke-width="1"/>
          <circle cx="52" cy="45" r="4.2" fill="#FEF08A" stroke="#CA8A04" stroke-width="1"/>
          <polygon points="44,38 50,45 44,51 38,45" fill="${gemA}" stroke="#1B314C" stroke-width="1.1"/>
          <!-- Chest Base -->
          <rect x="20" y="48" width="48" height="26" rx="3" fill="#7D4E32" stroke="#1B314C" stroke-width="2.4"/>
          <rect x="20" y="56" width="48" height="5" fill="#EAB308" stroke="#1B314C" stroke-width="1.2"/>
          <rect x="39" y="50" width="10" height="12" rx="2" fill="#FACC15" stroke="#1B314C" stroke-width="1.4"/>
          <circle cx="44" cy="56" r="2" fill="#1B314C"/>
          <!-- Scattered Coins -->
          <circle cx="24" cy="79" r="3" fill="#FACC15" stroke="#A16207" stroke-width="1"/>
          <circle cx="32" cy="82" r="2.6" fill="#FEF08A" stroke="#A16207" stroke-width="1"/>
          <circle cx="62" cy="80" r="3" fill="#FACC15" stroke="#A16207" stroke-width="1"/>
        </g>
      `;
    },
  },

  lighthouse: {
    name: 'Leuchtturm',
    category: 'pirate',
    hasCustomVariants: true,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      const stripe = v === 1 ? '#1E3A8A' : v === 2 ? '#15803D' : '#DC2626';
      return `
        <g class="scenery-lighthouse">
          <!-- Warm Rotating Light Cone -->
          <polygon points="50,-24 -42,-42 -42,-2" fill="#FEF08A" opacity="0.28" class="charger-bolt-pulse"/>
          <polygon points="50,-24 142,-44 142,-4" fill="#FEF08A" opacity="0.22" class="charger-bolt-pulse"/>
          <!-- Multi-Stepped Grey Basalt Sea-Stack Outcrop -->
          <path d="M4,86 L12,62 Q28,50 50,52 Q74,50 90,62 L98,86 Z" fill="#475569" stroke="#1B314C" stroke-width="2.4" stroke-linejoin="round"/>
          <path d="M18,74 L24,54 Q50,46 76,54 L82,74 Z" fill="#64748B" stroke="#1B314C" stroke-width="1.8"/>
          <ellipse cx="50" cy="87" rx="48" ry="7" fill="#E0F7FA" opacity="0.46" class="surf-pulse"/>
          <ellipse cx="50" cy="89" rx="34" ry="4" fill="#FFFFFF" opacity="0.4" class="surf-pulse"/>
          <!-- Tapered Striped Lighthouse Tower -->
          <polygon points="32,62 40,-10 60,-10 68,62" fill="#FFFDF8" stroke="#1B314C" stroke-width="2.4" stroke-linejoin="round"/>
          <polygon points="34,44 66,44 64.2,28 35.8,28" fill="${stripe}"/>
          <polygon points="37.4,14 62.6,14 61,0 39,0" fill="${stripe}"/>
          <polygon points="32,62 40,-10 60,-10 68,62" fill="none" stroke="#1B314C" stroke-width="2.4" stroke-linejoin="round"/>
          <!-- Keeper's Stone Door & Glowing Windows -->
          <path d="M44,62 L44,50 Q50,45 56,50 L56,62 Z" fill="#5C3A21" stroke="#1B314C" stroke-width="1.5"/>
          <rect x="46" y="20" width="8" height="9" rx="2" fill="#FDE047" stroke="#1B314C" stroke-width="1.2"/>
          <!-- Iron Gallery Railing & Glowing Fresnel Lantern -->
          <rect x="34" y="-15" width="32" height="6" rx="2" fill="#1E293B" stroke="#1B314C" stroke-width="1.8"/>
          <path d="M36,-15 L36,-22 L64,-22 L64,-15" fill="none" stroke="#CBD5E1" stroke-width="1.6"/>
          <rect x="40" y="-30" width="20" height="15" rx="2" fill="#FEF08A" stroke="#1B314C" stroke-width="1.8" class="mine-lantern-glow"/>
          <polygon points="34,-30 50,-46 66,-30" fill="${stripe}" stroke="#1B314C" stroke-width="2" stroke-linejoin="round"/>
          <circle cx="50" cy="-47" r="2.8" fill="#FACC15" stroke="#1B314C" stroke-width="1.2"/>
        </g>
      `;
    },
  },

  castle_keep: {
    name: 'Ritterburg',
    category: 'knight',
    hasCustomVariants: true,
    renderBase: () => `
      <g class="scenery-castle-keep-base">
        <ellipse cx="50" cy="90" rx="76" ry="15" fill="#0D1F33" opacity="0.26"/>
        <path d="M-24,88 Q-12,70 20,72 Q50,68 82,72 Q112,70 124,88 Z" fill="#64748B" stroke="#1B314C" stroke-width="2"/>
      </g>
    `,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      const banner = v === 1 ? '#1D4ED8' : v === 2 ? '#15803D' : v === 3 ? '#7E22CE' : '#DC2626';
      const roof = v === 1 ? '#1E3A8A' : v === 2 ? '#7C2D12' : v === 3 ? '#581C87' : '#D9483B';
      const roofDark = v === 1 ? '#172554' : v === 2 ? '#5C200C' : v === 3 ? '#3B0764' : '#A93226';
      const stone = '#94A3B8';
      const stoneMid = '#7C8A9B';
      const stoneDark = '#475569';
      return `
        <g class="scenery-castle-keep">
          <!-- Gray-Brick Curtain Wall & Red-Tiled Wehrgang Gallery -->
          <rect x="-4" y="40" width="108" height="46" rx="2" fill="${stoneMid}" stroke="#1B314C" stroke-width="2.3"/>
          <path d="M-2,52 L102,52 M-2,64 L102,64 M-2,76 L102,76 M14,40 L14,52 M36,52 L36,64 M64,52 L64,64 M86,40 L86,52 M22,64 L22,76 M78,64 L78,76" stroke="${stoneDark}" stroke-width="1.35" opacity="0.78"/>
          <path d="M-6,42 L106,42 L102,34 L-2,34 Z" fill="${roof}" stroke="#1B314C" stroke-width="1.7" stroke-linejoin="round"/>
          <!-- Grand Central Royal Gray-Brick Keep with Gothic Rose Window & Bell Gable -->
          <rect x="20" y="-12" width="60" height="96" rx="2" fill="${stone}" stroke="#1B314C" stroke-width="2.5"/>
          <rect x="52" y="-12" width="28" height="96" fill="${stoneMid}" opacity="0.68"/>
          <path d="M22,2 L78,2 M22,16 L78,16 M22,30 L78,30 M22,44 L78,44 M38,2 L38,16 M62,16 L62,30 M32,30 L32,44" stroke="${stoneDark}" stroke-width="1.25" opacity="0.72"/>
          <!-- Gothic Rose Window -->
          <circle cx="50" cy="-2" r="8" fill="#1E293B" stroke="#1B314C" stroke-width="1.6"/>
          <circle cx="50" cy="-2" r="6" fill="#FDE047" opacity="0.88"/>
          <path d="M44,-2 L56,-2 M50,-8 L50,4 M46,-6 L54,2 M54,-6 L46,2" stroke="#1B314C" stroke-width="1"/>
          <!-- Steep Terracotta-Red Bell Tower Roof -->
          <polygon points="15,-10 50,-42 85,-10" fill="${roof}" stroke="#1B314C" stroke-width="2.3" stroke-linejoin="round"/>
          <polygon points="50,-42 85,-10 52,-10" fill="${roofDark}" opacity="0.42"/>
          <rect x="44" y="-26" width="12" height="10" rx="2" fill="${roofDark}" stroke="#1B314C" stroke-width="1.3"/>
          <rect x="46.5" y="-23" width="7" height="6" rx="1" fill="#FDE047"/>
          <line x1="50" y1="-42" x2="50" y2="-56" stroke="#1B314C" stroke-width="2.4"/>
          <path d="M50,-56 L72,-50 L66,-45 L72,-40 L50,-40 Z" fill="${banner}" stroke="#1B314C" stroke-width="1.4" class="pennant-wave"/>
          <circle cx="58" cy="-48" r="2.2" fill="#FACC15"/>
          <!-- Twin Flanking Sandstone Polygonal Turrets with Red Pyramidal Roofs & Dormers -->
          <rect x="-8" y="8" width="32" height="78" rx="3" fill="${stone}" stroke="#1B314C" stroke-width="2.4"/>
          <rect x="10" y="8" width="14" height="78" fill="${stoneMid}" opacity="0.55"/>
          <rect x="-10" y="4" width="36" height="8" rx="2" fill="#7D4E32" stroke="#1B314C" stroke-width="1.8"/>
          <polygon points="-13,6 8,-36 29,6" fill="${roof}" stroke="#1B314C" stroke-width="2.2" stroke-linejoin="round"/>
          <polygon points="8,-36 29,6 10,6" fill="${roofDark}" opacity="0.40"/>
          <rect x="4" y="-12" width="8" height="8" rx="1.5" fill="#FDE047" stroke="#1B314C" stroke-width="1.2"/>

          <rect x="76" y="8" width="32" height="78" rx="3" fill="${stone}" stroke="#1B314C" stroke-width="2.4"/>
          <rect x="94" y="8" width="14" height="78" fill="${stoneMid}" opacity="0.55"/>
          <rect x="74" y="4" width="36" height="8" rx="2" fill="#7D4E32" stroke="#1B314C" stroke-width="1.8"/>
          <polygon points="71,6 92,-36 113,6" fill="${roof}" stroke="#1B314C" stroke-width="2.2" stroke-linejoin="round"/>
          <polygon points="92,-36 113,6 94,6" fill="${roofDark}" opacity="0.40"/>
          <rect x="88" y="-12" width="8" height="8" rx="1.5" fill="#FDE047" stroke="#1B314C" stroke-width="1.2"/>
          <!-- Turret Flags -->
          <line x1="8" y1="-36" x2="8" y2="-49" stroke="#1B314C" stroke-width="2"/>
          <polygon points="8,-49 23,-44 8,-39" fill="${banner}" stroke="#1B314C" stroke-width="1.2" class="pennant-wave"/>
          <line x1="92" y1="-36" x2="92" y2="-49" stroke="#1B314C" stroke-width="2"/>
          <polygon points="92,-49 107,-44 92,-39" fill="${banner}" stroke="#1B314C" stroke-width="1.2" class="pennant-wave"/>
          <!-- Golden-Crowned Heraldic Shield Above Gate -->
          <path d="M43,22 L57,22 L57,33 Q50,40 43,33 Z" fill="${banner}" stroke="#FACC15" stroke-width="2"/>
          <line x1="50" y1="23" x2="50" y2="36" stroke="#FACC15" stroke-width="1.6"/>
          <line x1="44" y1="28.5" x2="56" y2="28.5" stroke="#FACC15" stroke-width="1.6"/>
          <!-- Arched Portcullis Gate & Flickering Torches -->
          <path d="M35,86 L35,54 Q50,40 65,54 L65,86 Z" fill="#1E293B" stroke="#1B314C" stroke-width="2.2"/>
          <path d="M43,49 L43,86 M50,46 L50,86 M57,49 L57,86 M35,62 L65,62 M35,73 L65,73" stroke="#64748B" stroke-width="1.8"/>
          <circle cx="28" cy="59" r="3.4" fill="#F97316" class="fireplace-flame"/>
          <circle cx="72" cy="59" r="3.4" fill="#F97316" class="fireplace-flame"/>
          <!-- Leaded Glowing Windows -->
          <rect x="30" y="10" width="8.5" height="13" rx="4" fill="#FDE047" stroke="#1B314C" stroke-width="1.5"/>
          <rect x="61.5" y="10" width="8.5" height="13" rx="4" fill="#FDE047" stroke="#1B314C" stroke-width="1.5"/>
          <rect x="3" y="28" width="7" height="12" rx="3.5" fill="#FDE047" stroke="#1B314C" stroke-width="1.3"/>
          <rect x="90" y="28" width="7" height="12" rx="3.5" fill="#FDE047" stroke="#1B314C" stroke-width="1.3"/>
        </g>
      `;
    },
  },

  castle_wall: {
    name: 'Burgmauer & Wehrgang',
    category: 'knight',
    hasCustomVariants: true,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      const stone = '#94A3B8';
      const stoneMid = '#7C8A9B';
      const stoneDark = '#475569';
      const roof = v === 1 ? '#1E3A8A' : '#D9483B';
      const banner = v === 1 ? '#1D4ED8' : v === 2 ? '#15803D' : '#DC2626';
      if (v === 2) {
        // Towering arched sally-port gray-brick fortress wall segment
        return `<g class="scenery-castle-wall">
          <ellipse cx="50" cy="87" rx="56" ry="9" fill="#0D1F33" opacity="0.26"/>
          <path d="M-6,86 L-2,12 L102,12 L106,86 Z" fill="${stone}" stroke="#1B314C" stroke-width="2.4"/>
          <path d="M0,26 L100,26 M-1,40 L101,40 M-2,54 L102,54 M-4,68 L104,68 M18,12 L18,26 M50,12 L50,26 M82,12 L82,26 M30,26 L30,40 M70,26 L70,40 M14,54 L14,68 M86,54 L86,68 M22,68 L22,86 M78,68 L78,86" stroke="${stoneDark}" stroke-width="1.35" opacity="0.78"/>
          <rect x="-4" y="2" width="108" height="12" fill="#7D4E32" stroke="#1B314C" stroke-width="2"/>
          <polygon points="-8,4 2,-16 98,-16 108,4" fill="${roof}" stroke="#1B314C" stroke-width="2.2" stroke-linejoin="round"/>
          <!-- Huge Arched Iron-Portcullis Sally-Port -->
          <path d="M30,86 L30,48 Q50,30 70,48 L70,86 Z" fill="#1E293B" stroke="#1B314C" stroke-width="2.3"/>
          <path d="M40,40 L40,86 M50,36 L50,86 M60,40 L60,86 M30,58 L70,58 M30,72 L70,72" stroke="#64748B" stroke-width="1.6"/>
          <circle cx="20" cy="52" r="3.6" fill="#F97316" class="fireplace-flame"/>
          <circle cx="80" cy="52" r="3.6" fill="#F97316" class="fireplace-flame"/>
          <!-- Heraldic Crest above Gate -->
          <path d="M42,16 L58,16 L58,28 Q50,34 42,28 Z" fill="${banner}" stroke="#FACC15" stroke-width="1.6"/>
        </g>`;
      }
      return `
        <g class="scenery-castle-wall">
          <ellipse cx="50" cy="88" rx="58" ry="10" fill="#0D1F33" opacity="0.28"/>
          <!-- Massive Battered Gray-Brick Outer Curtain Wall (y = 86 -> 10) -->
          <path d="M-8,86 L-2,10 L102,10 L108,86 Z" fill="${stoneMid}" stroke="#1B314C" stroke-width="2.4" stroke-linejoin="round"/>
          <path d="M-2,22 L102,22 M-3,36 L103,36 M-4,50 L104,50 M-5,64 L105,64 M-6,76 L106,76 M16,10 L16,22 M44,10 L44,22 M68,10 L68,22 M30,22 L30,36 M58,22 L58,36 M18,36 L18,50 M42,36 L42,50 M68,36 L68,50 M28,50 L28,64 M56,50 L56,64 M14,64 L14,76 M44,64 L44,76" stroke="${stoneDark}" stroke-width="1.35" opacity="0.78"/>
          <!-- Projecting Battered Gray Ashlar Buttresses -->
          <path d="M4,86 L8,22 L20,22 L22,86 Z" fill="${stone}" stroke="#1B314C" stroke-width="1.7"/>
          <path d="M46,86 L49,22 L61,22 L64,86 Z" fill="${stone}" stroke="#1B314C" stroke-width="1.7"/>
          <path d="M8,36 L20,36 M7,52 L21,52 M5,68 L22,68 M48,36 L61,36 M47,52 L62,52 M46,68 L63,68" stroke="${stoneDark}" stroke-width="1.15" opacity="0.72"/>
          <!-- Arrow Slits -->
          <rect x="33" y="24" width="4" height="16" rx="1" fill="#1E293B"/>
          <rect x="33" y="54" width="4" height="16" rx="1" fill="#1E293B"/>
          <!-- Overhanging Dark Oak Wehrgang Wall-Walk Hoarding & Steep Terracotta Roof -->
          <rect x="-5" y="0" width="110" height="12" fill="#7D4E32" stroke="#1B314C" stroke-width="2"/>
          <path d="M8,0 L8,12 M26,0 L26,12 M44,0 L44,12 M62,0 L62,12" stroke="#451A03" stroke-width="1.4"/>
          <polygon points="-8,2 2,-18 98,-18 108,2" fill="${roof}" stroke="#1B314C" stroke-width="2.2" stroke-linejoin="round"/>
          <!-- Towering Corner Bastion Watch-Turret -->
          <rect x="68" y="-22" width="34" height="108" rx="3" fill="${stone}" stroke="#1B314C" stroke-width="2.4"/>
          <rect x="88" y="-22" width="14" height="108" fill="${stoneMid}" opacity="0.55"/>
          <path d="M68,-6 L102,-6 M68,12 L102,12 M68,30 L102,30 M68,48 L102,48 M68,66 L102,66 M84,-6 L84,12 M78,12 L78,30 M90,30 L90,48 M82,48 L82,66" stroke="${stoneDark}" stroke-width="1.25" opacity="0.72"/>
          <rect x="65" y="-26" width="40" height="9" rx="2" fill="#7D4E32" stroke="#1B314C" stroke-width="1.8"/>
          <polygon points="62,-24 85,-62 108,-24" fill="${roof}" stroke="#1B314C" stroke-width="2.2" stroke-linejoin="round"/>
          <line x1="85" y1="-62" x2="85" y2="-76" stroke="#1B314C" stroke-width="2.2"/>
          <polygon points="85,-76 105,-69 85,-62" fill="${banner}" stroke="#1B314C" stroke-width="1.2" class="pennant-wave"/>
          <rect x="80" y="-10" width="10" height="13" rx="3" fill="#FDE047" stroke="#1B314C" stroke-width="1.3"/>
          <circle cx="14" cy="40" r="3.4" fill="#F97316" class="fireplace-flame"/>
          ${v === 3 ? `<path d="M26,22 L42,22 L42,48 L34,42 L26,48 Z" fill="${banner}" stroke="#FACC15" stroke-width="1.7"/>` : `<path d="M26,24 L40,24 L40,36 Q33,42 26,36 Z" fill="${banner}" stroke="#FACC15" stroke-width="1.5"/>`}
        </g>
      `;
    },
  },

  medieval_house: {
    name: 'Fachwerkhaus',
    category: 'knight',
    hasCustomVariants: true,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      const roof = v === 1 ? '#475569' : v === 2 ? '#B45309' : '#D9483B';
      const plaster = v === 3 ? '#FDE68A' : '#F6EEE0';
      return `
        <g class="scenery-medieval-house">
          <ellipse cx="50" cy="86" rx="46" ry="10" fill="#1D4026" opacity="0.24"/>
          <!-- Stone Ground Floor -->
          <rect x="12" y="54" width="70" height="30" rx="2" fill="#B8A992" stroke="#1B314C" stroke-width="2.2"/>
          <!-- Cream Plaster Upper Story with Dark Oak Fachwerk Beams -->
          <rect x="8" y="26" width="78" height="30" rx="2" fill="${plaster}" stroke="#1B314C" stroke-width="2.2"/>
          <path d="M8,38 L86,38 M26,26 L26,56 M48,26 L48,56 M68,26 L68,56 M8,56 L26,26 M86,56 L68,26" stroke="#5C3A21" stroke-width="2.8"/>
          <!-- Steep Terracotta Shingled Gable Roof with Dormer -->
          <polygon points="2,28 47,-18 92,28" fill="${roof}" stroke="#1B314C" stroke-width="2.4" stroke-linejoin="round"/>
          <path d="M16,14 L78,14 M28,2 L66,2" stroke="#1B314C" stroke-width="1.2" opacity="0.35"/>
          <polygon points="34,14 47,-2 60,14" fill="${roof}" stroke="#1B314C" stroke-width="1.7"/>
          <rect x="42" y="4" width="10" height="9" rx="1.5" fill="#FDE047" stroke="#1B314C" stroke-width="1.2"/>
          <!-- Glowing Leaded Windows, Flower Boxes & Arched Door -->
          <rect x="15" y="34" width="9" height="10" rx="1.5" fill="#FDE047" stroke="#1B314C" stroke-width="1.3"/>
          <rect x="53" y="34" width="11" height="10" rx="1.5" fill="#FDE047" stroke="#1B314C" stroke-width="1.3"/>
          <rect x="14" y="44" width="11" height="3.5" fill="#15803D"/><circle cx="17" cy="43.5" r="1.6" fill="#EF4444"/><circle cx="22" cy="43.5" r="1.6" fill="#FDE047"/>
          <path d="M36,84 L36,64 Q44,57 52,64 L52,84 Z" fill="#5C3A21" stroke="#1B314C" stroke-width="1.8"/>
          <!-- Chimney -->
          <rect x="64" y="-12" width="11" height="22" rx="1.5" fill="#9A3412" stroke="#1B314C" stroke-width="1.8"/>
          <!-- Side Courtyard Prop (Well or Barrel Cart) -->
          ${v % 2 === 0
            ? `<ellipse cx="88" cy="80" rx="9" ry="5" fill="#94A3B8" stroke="#1B314C" stroke-width="1.5"/>
               <line x1="82" y1="78" x2="82" y2="62" stroke="#5C3A21" stroke-width="2"/><line x1="94" y1="78" x2="94" y2="62" stroke="#5C3A21" stroke-width="2"/>
               <polygon points="79,64 88,54 97,64" fill="#D9483B" stroke="#1B314C" stroke-width="1.4"/>`
            : `<rect x="81" y="68" width="13" height="15" rx="3.5" fill="#7D4E32" stroke="#1B314C" stroke-width="1.5"/>
               <line x1="81" y1="73" x2="94" y2="73" stroke="#1E293B" stroke-width="1.5"/>
               <line x1="81" y1="79" x2="94" y2="79" stroke="#1E293B" stroke-width="1.5"/>`}
        </g>
      `;
    },
  },

  knight_camp: {
    name: 'Ritter-Turnierzelt',
    category: 'knight',
    hasCustomVariants: true,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      const tentA = v === 1 ? '#1D4ED8' : v === 2 ? '#15803D' : '#DC2626';
      return `
        <g class="scenery-knight-camp">
          <ellipse cx="48" cy="82" rx="44" ry="10" fill="#14321E" opacity="0.28"/>
          <!-- Medieval Striped Pavilion Tent -->
          <rect x="14" y="42" width="52" height="36" fill="#FFFDF8" stroke="#1B314C" stroke-width="2.2"/>
          <rect x="24" y="42" width="10" height="36" fill="${tentA}"/>
          <rect x="46" y="42" width="10" height="36" fill="${tentA}"/>
          <path d="M32,78 L32,54 L48,54 L48,78 Z" fill="#1E293B"/>
          <polygon points="8,44 40,12 72,44" fill="${tentA}" stroke="#1B314C" stroke-width="2.3" stroke-linejoin="round"/>
          <polygon points="40,12 24,44 40,44" fill="#FFFDF8"/>
          <polygon points="8,44 40,12 72,44" fill="none" stroke="#1B314C" stroke-width="2.2" stroke-linejoin="round"/>
          <line x1="40" y1="12" x2="40" y2="0" stroke="#1B314C" stroke-width="2.2"/>
          <polygon points="40,0 56,4 40,9" fill="#FACC15" stroke="#1B314C" stroke-width="1.3" class="pennant-wave"/>
          <!-- Heraldic Shield & Campfire -->
          <path d="M74,56 L88,56 L88,68 Q81,78 74,68 Z" fill="${tentA}" stroke="#FACC15" stroke-width="2"/>
          <ellipse cx="82" cy="82" rx="9" ry="4" fill="#475569" stroke="#1B314C" stroke-width="1.3"/>
          <path d="M77,81 Q82,66 87,81 Z" fill="#F97316" class="fireplace-flame"/>
          <path d="M79.5,81 Q82,71 84.5,81 Z" fill="#FACC15" class="fireplace-flame"/>
        </g>
      `;
    },
  },

  watchtower: {
    name: 'Wachturm',
    category: 'knight',
    hasCustomVariants: true,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      const roofCol = v === 1 ? '#1E3A8A' : v === 2 ? '#14532D' : '#D9483B';
      return `
        <g class="scenery-watchtower">
          <ellipse cx="50" cy="86" rx="28" ry="8" fill="#0D1F33" opacity="0.28"/>
          <!-- Gray-Brick Stone Tower Masonry -->
          <rect x="28" y="10" width="44" height="74" rx="3" fill="#94A3B8" stroke="#1B314C" stroke-width="2.4"/>
          <rect x="52" y="10" width="20" height="74" fill="#7C8A9B" opacity="0.72"/>
          <path d="M28,24 L72,24 M28,38 L72,38 M28,52 L72,52 M28,66 L72,66 M44,10 L44,24 M60,24 L60,38 M38,38 L38,52 M56,52 L56,66 M44,66 L44,84" stroke="#475569" stroke-width="1.25" opacity="0.72"/>
          <!-- Dark Timber Machicolation Hoarding -->
          <rect x="22" y="2" width="56" height="14" rx="2" fill="#7D4E32" stroke="#1B314C" stroke-width="2.2"/>
          <path d="M32,2 L32,16 M44,2 L44,16 M56,2 L56,16 M68,2 L68,16" stroke="#4A2D19" stroke-width="1.6"/>
          <!-- Steep Red Shingled Roof & Banner -->
          <polygon points="18,4 50,-34 82,4" fill="${roofCol}" stroke="#1B314C" stroke-width="2.3" stroke-linejoin="round"/>
          <line x1="50" y1="-34" x2="50" y2="-48" stroke="#1B314C" stroke-width="2.2"/>
          <polygon points="50,-48 68,-43 50,-38" fill="#FACC15" stroke="#1B314C" stroke-width="1.2" class="pennant-wave"/>
          <rect x="44" y="26" width="12" height="18" rx="5" fill="#FDE047" stroke="#1B314C" stroke-width="1.6"/>
          <path d="M41,84 L41,66 Q50,58 59,66 L59,84 Z" fill="#451A03" stroke="#1B314C" stroke-width="1.8"/>
          <!-- Flickering Signal Brazier -->
          <circle cx="80" cy="54" r="5" fill="#334155" stroke="#1B314C" stroke-width="1.6"/>
          <path d="M76,52 Q80,36 84,52 Z" fill="#F97316" class="fireplace-flame"/>
        </g>
      `;
    },
  },

  windmill: {
    name: 'Windmühle',
    category: 'knight',
    hasCustomVariants: true,
    renderBase: () => `
      <g class="scenery-windmill-base">
        <ellipse cx="50" cy="86" rx="48" ry="12" fill="#1D4026" opacity="0.22"/>
        <path d="M-2,86 Q24,66 50,76 Q76,66 102,86 Q50,96 -2,86 Z" fill="#EAB308" stroke="#A16207" stroke-width="1.6"/>
        <path d="M12,84 L88,84" stroke="#CA8A04" stroke-width="1.6" stroke-dasharray="8 6"/>
      </g>
    `,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      const bodyCol = v === 1 ? '#FEF3C7' : '#EFE4CE';
      const capCol = v === 1 ? '#D9483B' : '#6B442A';
      return `
        <g class="scenery-windmill">
          <path d="M18,86 Q28,72 50,74 Q72,72 82,86 Z" fill="#64748B" stroke="#1B314C" stroke-width="1.8"/>
          <!-- Half-timbered / Stone Tapered Tower -->
          <polygon points="28,80 37,14 63,14 72,80" fill="${bodyCol}" stroke="#1B314C" stroke-width="2.4" stroke-linejoin="round"/>
          <polygon points="52,14 63,14 72,80 54,80" fill="#D5C5AA" opacity="0.6"/>
          <line x1="33" y1="42" x2="67" y2="42" stroke="#5C3A21" stroke-width="2.6"/>
          <line x1="36" y1="28" x2="64" y2="28" stroke="#5C3A21" stroke-width="2"/>
          <rect x="45" y="47" width="10" height="10" rx="4" fill="#FDE047" stroke="#1B314C" stroke-width="1.5"/>
          <path d="M43,80 L43,66 Q50,59 57,66 L57,80 Z" fill="#5C3A21" stroke="#1B314C" stroke-width="1.8"/>
          <!-- Shingled Dome Cap -->
          <path d="M31,17 Q50,-14 69,17 Z" fill="${capCol}" stroke="#1B314C" stroke-width="2.2" stroke-linejoin="round"/>
          <!-- Windmill Rotor -->
          <g transform="translate(50, 22)">
            <g class="windmill-rotor">
              <line x1="-42" y1="0" x2="42" y2="0" stroke="#5C3A21" stroke-width="3.6" stroke-linecap="round"/>
              <line x1="0" y1="-42" x2="0" y2="42" stroke="#5C3A21" stroke-width="3.6" stroke-linecap="round"/>
              <rect x="-40" y="2" width="29" height="11" rx="1.5" fill="#FFFDF8" stroke="#1B314C" stroke-width="1.3"/>
              <path d="M-32,2 L-32,13 M-23,2 L-23,13 M-15,2 L-15,13" stroke="#94A3B8" stroke-width="1"/>
              <rect x="11" y="-13" width="29" height="11" rx="1.5" fill="#FFFDF8" stroke="#1B314C" stroke-width="1.3"/>
              <path d="M19,-13 L19,-2 M28,-13 L28,-2 M36,-13 L36,-2" stroke="#94A3B8" stroke-width="1"/>
              <rect x="2" y="11" width="11" height="29" rx="1.5" fill="#FFFDF8" stroke="#1B314C" stroke-width="1.3"/>
              <path d="M2,19 L13,19 M2,28 L13,28 M2,36 L13,36" stroke="#94A3B8" stroke-width="1"/>
              <rect x="-13" y="-40" width="11" height="29" rx="1.5" fill="#FFFDF8" stroke="#1B314C" stroke-width="1.3"/>
              <path d="M-13,-32 L-2,-32 M-13,-23 L-2,-23 M-13,-15 L-2,-15" stroke="#94A3B8" stroke-width="1"/>
            </g>
            <circle cx="0" cy="0" r="5.2" fill="#D84B55" stroke="#1B314C" stroke-width="1.8"/>
            <circle cx="0" cy="0" r="2" fill="#FACC15"/>
          </g>
        </g>
      `;
    },
  },

  ferris_wheel: {
    name: 'Riesenrad',
    category: 'park',
    render: () => {
      const gondolaColors = ['#D84B55', '#6E8CA0', '#F2B705', '#2FB36D', '#E8636D', '#2D8CE0', '#F2B705', '#6E8CA0'];
      const r = 34;
      const cx = 50;
      const cy = 38;
      let spokes = '';
      let gondolas = '';
      for (let i = 0; i < 8; i++) {
        const rad = (i * Math.PI) / 4;
        const gx = cx + r * Math.cos(rad);
        const gy = cy + r * Math.sin(rad);
        spokes += `<line x1="${cx}" y1="${cy}" x2="${gx.toFixed(1)}" y2="${gy.toFixed(1)}" stroke="#1B314C" stroke-width="1.8"/>`;
        gondolas += `
          <g transform="translate(${gx.toFixed(1)}, ${gy.toFixed(1)})">
            <g class="ferris-gondola">
              <line x1="0" y1="0" x2="0" y2="4.5" stroke="#1B314C" stroke-width="1.5"/>
              <rect x="-5" y="4" width="10" height="7.5" rx="2.5" fill="${gondolaColors[i]}" stroke="#1B314C" stroke-width="1.6"/>
            </g>
          </g>
        `;
      }
      return `
        <g class="scenery-ferris">
          <ellipse cx="50" cy="86" rx="34" ry="7" fill="#0D1F33" opacity="0.24"/>
          <path d="M26 84 L50 38 L74 84" fill="none" stroke="#1B314C" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M26 84 L50 38 L74 84" fill="none" stroke="#6E8CA0" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          <rect x="20" y="80" width="60" height="6" rx="2.5" fill="#D84B55" stroke="#1B314C" stroke-width="1.8"/>
          <g class="ferris-wheel-rotor">
            ${spokes}
            <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#1B314C" stroke-width="3.6"/>
            <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#FFFDF8" stroke-width="1.4"/>
            <circle cx="${cx}" cy="${cy}" r="22" fill="none" stroke="#6E8CA0" stroke-width="1.6" stroke-dasharray="4 3"/>
            ${gondolas}
          </g>
          <circle cx="${cx}" cy="${cy}" r="6" fill="#F2B705" stroke="#1B314C" stroke-width="2"/>
        </g>
      `;
    },
  },

  depot: {
    name: 'Solar-Bahnhof',
    category: 'park',
    render: () => `
      <g class="scenery-depot">
        <ellipse cx="50" cy="81" rx="34" ry="7.5" fill="#0D1F33" opacity="0.24"/>
        <rect x="18" y="42" width="64" height="38" rx="4" fill="#FFFDF8" stroke="#1B314C" stroke-width="2.2"/>
        <rect x="18" y="74" width="64" height="6" rx="2" fill="#94A3B8" stroke="#1B314C" stroke-width="1.6"/>
        <polygon points="12,44 50,18 88,44" fill="#D84B55" stroke="#1B314C" stroke-width="2.3" stroke-linejoin="round"/>
        <polygon points="34,37 50,25 66,37" fill="#0284C7" stroke="#1B314C" stroke-width="1.6"/>
        <line x1="50" y1="25" x2="50" y2="37" stroke="#BAE6FD" stroke-width="1.1"/>
        <rect x="26" y="52" width="12" height="12" rx="2" fill="#7DD3FC" stroke="#1B314C" stroke-width="1.8"/>
        <rect x="62" y="52" width="12" height="12" rx="2" fill="#7DD3FC" stroke="#1B314C" stroke-width="1.8"/>
        <rect x="44" y="54" width="12" height="24" rx="2.5" fill="#475569" stroke="#1B314C" stroke-width="1.8"/>
        <g class="charger-bolt-pulse">
          <circle cx="76" cy="24" r="9" fill="#F2B705" stroke="#1B314C" stroke-width="1.8"/>
          <polygon points="77,18 72,25 76,25 74,30 80,23 76,23" fill="#1B314C"/>
        </g>
      </g>
    `,
  },

  village: {
    name: 'Alpen-Chalet',
    category: 'park',
    hasCustomVariants: true,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      const roofCol = v === 1 ? '#64748B' : v === 2 ? '#7C2D12' : '#B45309';
      const trim = v === 3 ? '#15803D' : '#D84B55';
      return `
        <g class="scenery-village">
          <ellipse cx="50" cy="83" rx="38" ry="8.5" fill="#0D1F33" opacity="0.22"/>
          <!-- Stone Ground Floor & Stacked Firewood -->
          <rect x="16" y="54" width="68" height="28" rx="3" fill="#EAE2D3" stroke="#1B314C" stroke-width="2.1"/>
          <rect x="16" y="74" width="68" height="8" rx="2" fill="#94A3B8" stroke="#1B314C" stroke-width="1.5"/>
          <circle cx="23" cy="77" r="2.6" fill="#92400E"/><circle cx="28" cy="77" r="2.6" fill="#B45309"/>
          <!-- Timber Upper Chalet Story & Carved Balcony with Red Geraniums -->
          <rect x="14" y="34" width="72" height="22" rx="2" fill="#9C6B43" stroke="#1B314C" stroke-width="2.1"/>
          <rect x="10" y="50" width="80" height="7" rx="1.8" fill="#6F472B" stroke="#1B314C" stroke-width="1.6"/>
          <path d="M18,50 L18,57 M30,50 L30,57 M42,50 L42,57 M58,50 L58,57 M70,50 L70,57 M82,50 L82,57" stroke="#4A2D19" stroke-width="1.3"/>
          <circle cx="24" cy="49" r="2.2" fill="#EF4444"/><circle cx="36" cy="49" r="2.2" fill="#FDE047"/>
          <circle cx="64" cy="49" r="2.2" fill="#EF4444"/><circle cx="76" cy="49" r="2.2" fill="#F472B6"/>
          <!-- Overhanging Shingled Alpine Roof -->
          <polygon points="4,38 50,2 96,38" fill="${roofCol}" stroke="#1B314C" stroke-width="2.3" stroke-linejoin="round"/>
          ${v === 1
            ? `<rect x="44" y="-8" width="12" height="16" fill="#FFFDF8" stroke="#1B314C" stroke-width="1.6"/>
               <polygon points="41,-8 50,-22 59,-8" fill="${trim}" stroke="#1B314C" stroke-width="1.6"/>`
            : `<rect x="64" y="8" width="10" height="16" rx="1.5" fill="#9A3412" stroke="#1B314C" stroke-width="1.7"/>`}
          <!-- Glowing Windows & Arched Door -->
          <rect x="24" y="38" width="11" height="9" rx="1.5" fill="#FDE047" stroke="#1B314C" stroke-width="1.4"/>
          <rect x="65" y="38" width="11" height="9" rx="1.5" fill="#FDE047" stroke="#1B314C" stroke-width="1.4"/>
          <rect x="44" y="60" width="12" height="22" rx="2" fill="#5C3A21" stroke="#1B314C" stroke-width="1.7"/>
        </g>
      `;
    },
  },

  crane: {
    name: 'Baustellen-Kran',
    category: 'park',
    render: () => `
      <g class="scenery-crane">
        <path d="M14,79 Q36,70 58,79 Q36,86 14,79 Z" fill="#78350F" opacity="0.48"/>
        <rect x="17" y="75" width="38" height="6" rx="2.5" fill="#7D4E32" stroke="#1B314C" stroke-width="1.8"/>
        <rect x="22" y="66" width="28" height="11" rx="3" fill="#F2B705" stroke="#1B314C" stroke-width="2"/>
        <rect x="31" y="32" width="10" height="34" fill="#F2B705" stroke="#1B314C" stroke-width="2"/>
        <path d="M32 40 L40 48 M40 40 L32 48 M32 52 L40 60 M40 52 L32 60" stroke="#1B314C" stroke-width="1.5"/>
        <g class="crane-arm">
          <polygon points="25,34 80,20 80,27 25,39" fill="#F2B705" stroke="#1B314C" stroke-width="2" stroke-linejoin="round"/>
          <line x1="73" y1="26" x2="73" y2="50" stroke="#1B314C" stroke-width="1.8"/>
          <rect x="66" y="50" width="14" height="10" rx="2" fill="#D84B55" stroke="#1B314C" stroke-width="1.8"/>
        </g>
        <path d="M52,80 Q62,69 74,80 Z" fill="#B45309" stroke="#1B314C" stroke-width="1.7"/>
      </g>
    `,
  },

  quarry_pit: {
    name: 'Steinbruch-Grube',
    category: 'park',
    render: () => `
      <g class="scenery-quarry-pit">
        <path d="M10,32 L26,14 L76,16 L90,34 L84,78 L66,86 L24,84 L10,68 Z" fill="#B45309" stroke="#78350F" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M18,39 L32,25 L70,26 L82,39 L78,72 L62,79 L28,78 L18,65 Z" fill="#78350F" stroke="#1B314C" stroke-width="1.9" stroke-linejoin="round"/>
        <path d="M26,46 L38,35 L66,36 L74,47 L70,66 L57,72 L34,70 L26,60 Z" fill="#1E293B" stroke="#1B314C" stroke-width="1.7" stroke-linejoin="round"/>
        <polygon points="34,66 45,51 56,66" fill="#D97706" stroke="#1B314C" stroke-width="1.6" stroke-linejoin="round"/>
        <polygon points="49,68 59,54 68,68" fill="#64748B" stroke="#1B314C" stroke-width="1.6" stroke-linejoin="round"/>
        <circle cx="46" cy="43" r="2.6" fill="#FACC15" class="charger-bolt-pulse"/>
      </g>
    `,
  },

  quarry_excavator: {
    name: 'Schaufelrad-Bagger',
    category: 'park',
    render: () => `
      <g class="scenery-quarry-excavator">
        <path d="M10,77 Q48,68 88,78 Q48,86 10,77 Z" fill="#78350F" opacity="0.55"/>
        <polygon points="60,78 71,28 86,38 86,78" fill="#B45309" stroke="#1B314C" stroke-width="2" stroke-linejoin="round"/>
        <rect x="16" y="67" width="34" height="10" rx="4.5" fill="#334155" stroke="#1B314C" stroke-width="2"/>
        <circle cx="22" cy="72" r="2.5" fill="#94A3B8"/><circle cx="33" cy="72" r="2.5" fill="#94A3B8"/><circle cx="44" cy="72" r="2.5" fill="#94A3B8"/>
        <path d="M12,78 Q24,71 36,77 Q48,70 62,78 Q74,71 87,78 Z" fill="#92400E" stroke="#1B314C" stroke-width="1.6"/>
        <rect x="19" y="50" width="24" height="17" rx="3.5" fill="#F2B705" stroke="#1B314C" stroke-width="2"/>
        <rect x="31" y="53" width="9" height="8" rx="1.5" fill="#E0F2FE" stroke="#1B314C" stroke-width="1.5"/>
        <path d="M40,55 L64,41 L66,46 L42,60 Z" fill="#D97706" stroke="#1B314C" stroke-width="1.8" stroke-linejoin="round"/>
        <g transform="translate(65, 43)">
          <g class="ferris-wheel-rotor">
            <circle cx="0" cy="0" r="11" fill="#6E8CA0" stroke="#1B314C" stroke-width="2"/>
            <line x1="-11" y1="0" x2="11" y2="0" stroke="#1B314C" stroke-width="1.8"/>
            <line x1="0" y1="-11" x2="0" y2="11" stroke="#1B314C" stroke-width="1.8"/>
          </g>
          <circle cx="0" cy="0" r="3.5" fill="#F2B705" stroke="#1B314C" stroke-width="1.6"/>
        </g>
      </g>
    `,
  },

  basalt_stacks: {
    name: 'Basalt-Felsnadeln',
    category: 'nature',
    render: () => `
      <g class="scenery-basalt">
        <ellipse cx="50" cy="85" rx="48" ry="11" fill="#67E8F9" opacity="0.44" class="surf-pulse"/>
        <ellipse cx="50" cy="86" rx="40" ry="6.5" fill="#E0F7FA" opacity="0.55" class="surf-pulse"/>
        <path d="M2,84 L10,-4 Q24,-18 36,-4 L42,84 Z" fill="#475569" stroke="#1B314C" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M10,-2 L24,-12 L24,82 L6,82 Z" fill="#94A3B8" opacity="0.62"/>
        <path d="M8,-2 Q23,-14 38,-2 Q23,6 8,-2 Z" fill="#40A85E" stroke="#1B314C" stroke-width="1.6"/>
        <path d="M40,86 L48,-24 Q68,-38 84,-20 L92,86 Z" fill="#334155" stroke="#1B314C" stroke-width="2.4" stroke-linejoin="round"/>
        <path d="M48,-22 L64,-32 L64,84 L44,84 Z" fill="#94A3B8" opacity="0.58"/>
        <path d="M46,-20 Q66,-34 86,-20 Q66,-8 46,-20 Z" fill="#52C06B" stroke="#1B314C" stroke-width="1.6"/>
      </g>
    `,
  },

  carousel: {
    name: 'Karussell',
    category: 'park',
    render: () => `
      <g class="scenery-carousel">
        <ellipse cx="50" cy="83" rx="34" ry="8.5" fill="#0D1F33" opacity="0.28"/>
        <ellipse cx="50" cy="75" rx="31" ry="10" fill="#B87A44" stroke="#1B314C" stroke-width="2.2"/>
        <ellipse cx="50" cy="72" rx="28" ry="8.5" fill="#F3D6A4" stroke="#1B314C" stroke-width="1.6"/>
        <g class="carousel-horses">
          <line x1="32" y1="45" x2="32" y2="72" stroke="#F2B705" stroke-width="2.2"/>
          <line x1="44" y1="46" x2="44" y2="74" stroke="#F2B705" stroke-width="2.2"/>
          <line x1="56" y1="46" x2="56" y2="74" stroke="#F2B705" stroke-width="2.2"/>
          <line x1="68" y1="45" x2="68" y2="72" stroke="#F2B705" stroke-width="2.2"/>
          <rect x="27" y="57" width="10" height="6.5" rx="3" fill="#FFFDF8" stroke="#1B314C" stroke-width="1.4" class="horse-bob-a"/>
          <rect x="39" y="61" width="10" height="6.5" rx="3" fill="#FF85A1" stroke="#1B314C" stroke-width="1.4" class="horse-bob-b"/>
          <rect x="51" y="58" width="10" height="6.5" rx="3" fill="#7DD3FC" stroke="#1B314C" stroke-width="1.4" class="horse-bob-a"/>
          <rect x="63" y="60" width="10" height="6.5" rx="3" fill="#FDE047" stroke="#1B314C" stroke-width="1.4" class="horse-bob-b"/>
        </g>
        <g class="carousel-canopy">
          <path d="M16,47 L50,18 L84,47 Z" fill="#D84B55" stroke="#1B314C" stroke-width="2.3" stroke-linejoin="round"/>
          <polygon points="50,18 33,47 45,47" fill="#FFFDF8"/>
          <polygon points="50,18 55,47 67,47" fill="#FFFDF8"/>
          <polygon points="50,18 45,47 55,47" fill="#2D8CE0"/>
          <path d="M16,47 L50,18 L84,47 Z" fill="none" stroke="#1B314C" stroke-width="2.2" stroke-linejoin="round"/>
          <rect x="16" y="46" width="68" height="6.5" rx="3" fill="#F2B705" stroke="#1B314C" stroke-width="1.8"/>
          <circle cx="24" cy="49.2" r="2" fill="#FFF9C4" class="fairy-twinkle-a"/>
          <circle cx="37" cy="49.2" r="2" fill="#FFF9C4" class="fairy-twinkle-b"/>
          <circle cx="50" cy="49.2" r="2" fill="#FFF9C4" class="fairy-twinkle-a"/>
          <circle cx="63" cy="49.2" r="2" fill="#FFF9C4" class="fairy-twinkle-b"/>
          <circle cx="76" cy="49.2" r="2" fill="#FFF9C4" class="fairy-twinkle-a"/>
        </g>
        <line x1="50" y1="18" x2="50" y2="9" stroke="#1B314C" stroke-width="2.2" stroke-linecap="round"/>
        <polygon points="50,9 63,12.5 50,16" fill="#F2B705" stroke="#1B314C" stroke-width="1.5" class="pennant-wave"/>
      </g>
    `,
  },

  circus_tent: {
    name: 'Festzelt',
    category: 'park',
    render: () => `
      <g class="scenery-circus-tent">
        <ellipse cx="50" cy="82" rx="35" ry="8" fill="#0D1F33" opacity="0.26"/>
        <path d="M18,76 L18,48 L82,48 L82,76 Q50,83 18,76 Z" fill="#FFFDF8" stroke="#1B314C" stroke-width="2.2"/>
        <rect x="28" y="48" width="11" height="28" fill="#D84B55" opacity="0.9"/>
        <rect x="61" y="48" width="11" height="28" fill="#D84B55" opacity="0.9"/>
        <path d="M42,78 L42,60 Q50,53 58,60 L58,78 Z" fill="#1B314C"/>
        <path d="M13,50 Q50,14 87,50 Q50,56 13,50 Z" fill="#D84B55" stroke="#1B314C" stroke-width="2.3" stroke-linejoin="round"/>
        <path d="M50,22 L33,51 L46,52 Z" fill="#FFFDF8"/>
        <path d="M50,22 L54,52 L67,51 Z" fill="#FFFDF8"/>
        <path d="M13,50 Q50,14 87,50 Q50,56 13,50 Z" fill="none" stroke="#1B314C" stroke-width="2.2"/>
        <line x1="50" y1="22" x2="50" y2="10" stroke="#1B314C" stroke-width="2.2" stroke-linecap="round"/>
        <polygon points="50,10 64,14 50,18" fill="#F2B705" stroke="#1B314C" stroke-width="1.5" class="pennant-wave"/>
      </g>
    `,
  },

  drop_tower: {
    name: 'Freifallturm',
    category: 'park',
    render: () => `
      <g class="scenery-drop-tower">
        <ellipse cx="50" cy="84" rx="26" ry="7" fill="#0D1F33" opacity="0.28"/>
        <rect x="28" y="74" width="44" height="9" rx="4" fill="#2D8CE0" stroke="#1B314C" stroke-width="2"/>
        <rect x="44" y="14" width="12" height="62" rx="3" fill="#FFFDF8" stroke="#1B314C" stroke-width="2.2"/>
        <path d="M44,24 L56,24 M44,34 L56,34 M44,44 L56,44 M44,54 L56,54 M44,64 L56,64" stroke="#D84B55" stroke-width="3.2"/>
        <circle cx="50" cy="12" r="6.5" fill="#F2B705" stroke="#1B314C" stroke-width="2"/>
        <circle cx="50" cy="12" r="2.8" fill="#FFF9C4" class="fairy-twinkle-a"/>
        <g class="drop-tower-car">
          <rect x="31" y="54" width="38" height="10" rx="4.5" fill="#D84B55" stroke="#1B314C" stroke-width="2"/>
          <circle cx="37" cy="59" r="2.2" fill="#FDE047"/>
          <circle cx="45" cy="59" r="2.2" fill="#7DD3FC"/>
          <circle cx="55" cy="59" r="2.2" fill="#86EFAC"/>
          <circle cx="63" cy="59" r="2.2" fill="#FDE047"/>
        </g>
      </g>
    `,
  },

  water_ride: {
    name: 'Wildwasserbahn',
    category: 'park',
    render: () => `
      <g class="scenery-water-ride">
        <ellipse cx="50" cy="80" rx="38" ry="12" fill="#0D1F33" opacity="0.22"/>
        <path d="M22,68 C16,44 32,26 52,28 C72,30 84,48 76,68 C68,82 32,84 22,68 Z" fill="none" stroke="#1B314C" stroke-width="18" stroke-linejoin="round"/>
        <path d="M22,68 C16,44 32,26 52,28 C72,30 84,48 76,68 C68,82 32,84 22,68 Z" fill="none" stroke="#38BDF8" stroke-width="13.5" stroke-linejoin="round"/>
        <path d="M22,68 C16,44 32,26 52,28 C72,30 84,48 76,68 C68,82 32,84 22,68 Z" fill="none" stroke="#E0F7FA" stroke-width="3" stroke-linecap="round" class="river-flow"/>
        <rect x="44" y="23" width="14" height="7" rx="3" fill="#B87A44" stroke="#1B314C" stroke-width="1.6"/>
        <circle cx="38" cy="27" r="3" fill="#FFFFFF" opacity="0.85" class="fairy-twinkle-b"/>
        <ellipse cx="50" cy="54" rx="14" ry="9" fill="#65A30D" stroke="#1B314C" stroke-width="1.8"/>
        <circle cx="50" cy="48" r="6" fill="#2FB36D" stroke="#1B314C" stroke-width="1.6"/>
      </g>
    `,
  },

  park_stalls: {
    name: 'Jahrmarkt-Stände',
    category: 'park',
    render: () => `
      <g class="scenery-park-stalls">
        <ellipse cx="50" cy="81" rx="36" ry="8" fill="#0D1F33" opacity="0.22"/>
        <rect x="16" y="54" width="28" height="24" rx="3" fill="#FFFDF8" stroke="#1B314C" stroke-width="2"/>
        <rect x="20" y="60" width="20" height="10" rx="2" fill="#FDE68A" stroke="#1B314C" stroke-width="1.4"/>
        <path d="M13,55 L17,44 L43,44 L47,55 Z" fill="#D84B55" stroke="#1B314C" stroke-width="2" stroke-linejoin="round"/>
        <path d="M22,44 L20,55 M30,44 L30,55 M38,44 L40,55" stroke="#FFFDF8" stroke-width="2.5"/>
        <rect x="54" y="52" width="30" height="26" rx="3" fill="#FFFDF8" stroke="#1B314C" stroke-width="2"/>
        <rect x="58" y="58" width="22" height="10" rx="2" fill="#BAE6FD" stroke="#1B314C" stroke-width="1.4"/>
        <path d="M51,53 L55,42 L83,42 L87,53 Z" fill="#2D8CE0" stroke="#1B314C" stroke-width="2" stroke-linejoin="round"/>
        <path d="M61,42 L59,53 M70,42 L70,53 M79,42 L81,53" stroke="#FFFDF8" stroke-width="2.5"/>
        <g class="balloon-float">
          <line x1="48" y1="54" x2="45" y2="33" stroke="#1B314C" stroke-width="1.2"/>
          <line x1="48" y1="54" x2="53" y2="31" stroke="#1B314C" stroke-width="1.2"/>
          <circle cx="44" cy="28" r="6" fill="#FF595E" stroke="#1B314C" stroke-width="1.5"/>
          <circle cx="53" cy="26" r="6" fill="#FFCA3A" stroke="#1B314C" stroke-width="1.5"/>
          <circle cx="49" cy="21" r="5.5" fill="#1982C4" stroke="#1B314C" stroke-width="1.5"/>
        </g>
      </g>
    `,
  },

  mine_headframe: {
    name: 'Fördergerüst (Mine)',
    category: 'park',
    render: () => `
      <g class="scenery-mine-headframe">
        <ellipse cx="50" cy="82" rx="35" ry="9" fill="#0B1624" opacity="0.34"/>
        <path d="M16,80 Q32,71 50,74 Q68,71 84,80 Q50,88 16,80 Z" fill="#5C4430" stroke="#1B314C" stroke-width="1.8"/>
        <rect x="18" y="54" width="26" height="24" rx="3" fill="#7D4E32" stroke="#1B314C" stroke-width="2"/>
        <polygon points="15,56 31,44 47,56" fill="#475569" stroke="#1B314C" stroke-width="2" stroke-linejoin="round"/>
        <rect x="25" y="62" width="11" height="9" rx="1.8" fill="#FDE047" stroke="#1B314C" stroke-width="1.5" class="mine-lantern-glow"/>
        <rect x="46" y="64" width="28" height="14" rx="3" fill="#131922" stroke="#1B314C" stroke-width="2"/>
        <ellipse cx="60" cy="71" rx="10" ry="4" fill="#F59E0B" opacity="0.24" class="mine-lantern-glow"/>
        <g stroke="#1B314C" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
          <line x1="48" y1="76" x2="56" y2="20"/>
          <line x1="72" y1="76" x2="64" y2="20"/>
          <line x1="34" y1="54" x2="58" y2="24" stroke="#334155" stroke-width="2.2"/>
          <line x1="50" y1="58" x2="70" y2="58" stroke="#64748B" stroke-width="2"/>
          <line x1="52" y1="42" x2="68" y2="42" stroke="#64748B" stroke-width="2"/>
          <line x1="51" y1="58" x2="68" y2="42" stroke="#64748B" stroke-width="1.5"/>
          <line x1="69" y1="58" x2="52" y2="42" stroke="#64748B" stroke-width="1.5"/>
        </g>
        <line x1="56" y1="22" x2="31" y2="48" stroke="#1E293B" stroke-width="1.5" stroke-dasharray="3 2"/>
        <g transform="translate(60, 22)">
          <g class="mine-wheel-spin">
            <circle cx="0" cy="0" r="12" fill="none" stroke="#1B314C" stroke-width="3.6"/>
            <circle cx="0" cy="0" r="12" fill="none" stroke="#EAB308" stroke-width="1.8"/>
            <line x1="-11" y1="0" x2="11" y2="0" stroke="#1B314C" stroke-width="1.8"/>
            <line x1="0" y1="-11" x2="0" y2="11" stroke="#1B314C" stroke-width="1.8"/>
            <line x1="-8" y1="-8" x2="8" y2="8" stroke="#1B314C" stroke-width="1.4"/>
            <line x1="8" y1="-8" x2="-8" y2="8" stroke="#1B314C" stroke-width="1.4"/>
          </g>
          <circle cx="0" cy="0" r="3.4" fill="#D84B55" stroke="#1B314C" stroke-width="1.6"/>
        </g>
        <circle cx="60" cy="9" r="3.4" fill="#FDE047" stroke="#1B314C" stroke-width="1.3" class="mine-lantern-glow"/>
        <path d="M68,80 Q76,68 85,80 Z" fill="#1F2937" stroke="#1B314C" stroke-width="1.6"/>
      </g>
    `,
  },

  christmas_tree: {
    name: 'Weihnachtsbaum',
    category: 'christmas',
    hasCustomVariants: true,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      const orbA = v === 1 ? '#DC2626' : v === 2 ? '#38BDF8' : v === 3 ? '#F472B6' : '#D4AF37';
      const orbB = v === 1 ? '#FACC15' : v === 2 ? '#E2E8F0' : '#ECE2CE';
      const ribCol = v === 2 ? '#BAE6FD' : v === 1 ? '#DC2626' : '#EFE4CE';
      const rugCol = v === 1 ? '#7F1D1D' : v === 2 ? '#1E3A8A' : '#EFE6D5';
      return `
        <g class="scenery-christmas-tree">
          <!-- Warm Golden Floor Halo & Woven Tree Skirt -->
          <ellipse cx="50" cy="84" rx="54" ry="15" fill="#FDE047" opacity="0.22"/>
          <ellipse cx="50" cy="84" rx="44" ry="11" fill="${rugCol}" stroke="#C6B290" stroke-width="2"/>
          <rect x="44" y="68" width="12" height="16" rx="2" fill="#5C3A21" stroke="#1B314C" stroke-width="2"/>
          <!-- Lush Large Pine Boughs -->
          <polygon points="50,24 6,72 94,72" fill="#184A32" stroke="#1B314C" stroke-width="2.4" stroke-linejoin="round"/>
          <polygon points="50,8 14,50 86,50" fill="#1F5E3F" stroke="#1B314C" stroke-width="2.3" stroke-linejoin="round"/>
          <polygon points="50,-10 22,28 78,28" fill="#2A724D" stroke="#1B314C" stroke-width="2.2" stroke-linejoin="round"/>
          <!-- Satin Garlands -->
          <path d="M24,22 Q50,34 76,22" fill="none" stroke="${ribCol}" stroke-width="3.6" stroke-linecap="round"/>
          <path d="M16,44 Q50,58 84,44" fill="none" stroke="#D4AF37" stroke-width="3.8" stroke-linecap="round"/>
          <path d="M10,65 Q50,80 90,65" fill="none" stroke="${ribCol}" stroke-width="3.8" stroke-linecap="round"/>
          <!-- Ornaments -->
          <circle cx="42" cy="14" r="3.4" fill="${orbA}" stroke="#1B314C" stroke-width="1"/>
          <circle cx="60" cy="18" r="3.2" fill="${orbB}" stroke="#1B314C" stroke-width="1"/>
          <circle cx="34" cy="36" r="3.8" fill="${orbB}" stroke="#1B314C" stroke-width="1"/>
          <circle cx="54" cy="40" r="4" fill="${orbA}" stroke="#1B314C" stroke-width="1"/>
          <circle cx="70" cy="38" r="3.5" fill="${orbB}" stroke="#1B314C" stroke-width="1"/>
          <circle cx="24" cy="60" r="4" fill="${orbA}" stroke="#1B314C" stroke-width="1"/>
          <circle cx="46" cy="64" r="4.2" fill="${orbB}" stroke="#1B314C" stroke-width="1"/>
          <circle cx="74" cy="60" r="4" fill="${orbA}" stroke="#1B314C" stroke-width="1"/>
          <!-- Clustered Presents on Skirt -->
          <rect x="16" y="72" width="18" height="16" rx="2.5" fill="#DC2626" stroke="#1B314C" stroke-width="1.6"/>
          <rect x="23" y="72" width="4" height="16" fill="#FACC15"/>
          <rect x="64" y="70" width="22" height="18" rx="2.5" fill="#15803D" stroke="#1B314C" stroke-width="1.6"/>
          <rect x="73" y="70" width="4" height="18" fill="#EF4444"/>
          <rect x="44" y="77" width="15" height="13" rx="2" fill="#FACC15" stroke="#1B314C" stroke-width="1.5"/>
          <!-- Warm Fairy Lights & Radiant Star -->
          <circle cx="50" cy="10" r="2.6" fill="#FFF4B8" class="xmas-light-bulb xmas-light-a"/>
          <circle cx="32" cy="28" r="2.4" fill="#FFF4B8" class="xmas-light-bulb xmas-light-b"/>
          <circle cx="68" cy="30" r="2.4" fill="#FFF4B8" class="xmas-light-bulb xmas-light-c"/>
          <polygon points="50,-26 54,-16 64,-15 56,-8 58,2 50,-4 42,2 44,-8 36,-15 46,-16" fill="#FDE047" stroke="#1B314C" stroke-width="1.6" stroke-linejoin="round" class="xmas-light-bulb xmas-light-a"/>
        </g>
      `;
    },
  },

  gift_boxes: {
    name: 'Geschenke',
    category: 'christmas',
    hasCustomVariants: true,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      const runner = v === 1 ? '#1E3A8A' : v === 2 ? '#14532D' : '#991B1B';
      return `
        <g class="scenery-gifts">
          <!-- Festive Grounded Runner Rug -->
          <ellipse cx="50" cy="80" rx="52" ry="14" fill="${runner}" stroke="#FACC15" stroke-width="2.2"/>
          <ellipse cx="50" cy="80" rx="45" ry="10" fill="none" stroke="#FEF08A" stroke-width="1.2" stroke-dasharray="5 3"/>
          <!-- Tall Back Emerald Gift -->
          <rect x="44" y="20" width="38" height="54" rx="4" fill="${v === 2 ? '#1D4ED8' : '#15803D'}" stroke="#1B314C" stroke-width="2.2"/>
          <rect x="59" y="20" width="8" height="54" fill="#EF4444" stroke="#1B314C" stroke-width="1.2"/>
          <rect x="44" y="42" width="38" height="7" fill="#EF4444" stroke="#1B314C" stroke-width="1.2"/>
          <circle cx="63" cy="18" r="5" fill="#EF4444" stroke="#1B314C" stroke-width="1.6"/>
          <!-- Left Red Gift -->
          <rect x="8" y="38" width="36" height="40" rx="4" fill="${v === 3 ? '#7E22CE' : '#D84B55'}" stroke="#1B314C" stroke-width="2.2"/>
          <rect x="23" y="38" width="6.5" height="40" fill="#F2B705" stroke="#1B314C" stroke-width="1.2"/>
          <rect x="8" y="54" width="36" height="6.5" fill="#F2B705" stroke="#1B314C" stroke-width="1.2"/>
          <path d="M26,38 Q16,28 22,38 Q36,28 26,38" fill="none" stroke="#F2B705" stroke-width="3" stroke-linecap="round"/>
          <!-- Right Round Hat Box -->
          <rect x="74" y="52" width="22" height="24" rx="6" fill="#FDE68A" stroke="#1B314C" stroke-width="2"/>
          <rect x="72" y="49" width="26" height="7" rx="3" fill="#DC2626" stroke="#1B314C" stroke-width="1.5"/>
          <!-- Front Gold & Cream Gifts -->
          <rect x="28" y="58" width="26" height="24" rx="3.5" fill="#F2B705" stroke="#1B314C" stroke-width="2"/>
          <rect x="38" y="58" width="6" height="24" fill="#D84B55" stroke="#1B314C" stroke-width="1.1"/>
          <rect x="28" y="67" width="26" height="5.5" fill="#D84B55" stroke="#1B314C" stroke-width="1.1"/>
          <rect x="52" y="66" width="22" height="18" rx="3" fill="#FFFDF8" stroke="#1B314C" stroke-width="1.8"/>
          <rect x="61" y="66" width="4.5" height="18" fill="#15803D"/>
        </g>
      `;
    },
  },

  fireplace: {
    name: 'Kamin',
    category: 'christmas',
    hasCustomVariants: true,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      if (v === 1) {
        // Variante 2: Weißer Landhaus-Kamin mit goldenem Spiegel & Kerzen
        return `
          <g class="scenery-fireplace">
            <ellipse cx="50" cy="84" rx="52" ry="11" fill="#FDE68A" opacity="0.22"/>
            <!-- Goldener Wandspiegel über dem Sims -->
            <rect x="30" y="-12" width="40" height="32" rx="14" fill="#FEF3C7" stroke="#D4AF37" stroke-width="4"/>
            <rect x="34" y="-8" width="32" height="24" rx="11" fill="#BAE6FD" opacity="0.6"/>
            <!-- Weißer Landhaus-Korpus -->
            <rect x="10" y="26" width="80" height="56" rx="4" fill="#F8FAFC" stroke="#1B314C" stroke-width="2.4"/>
            <rect x="4" y="22" width="92" height="9" rx="3" fill="#E2E8F0" stroke="#1B314C" stroke-width="2.2"/>
            <rect x="18" y="34" width="12" height="48" fill="#E2E8F0" stroke="#1B314C" stroke-width="1.6"/>
            <rect x="70" y="34" width="12" height="48" fill="#E2E8F0" stroke="#1B314C" stroke-width="1.6"/>
            <!-- Kaminöffnung & Feuer -->
            <rect x="30" y="42" width="40" height="40" rx="4" fill="#1E293B" stroke="#1B314C" stroke-width="2"/>
            <ellipse cx="50" cy="70" rx="15" ry="10" fill="#F97316" opacity="0.52" class="fireplace-flame"/>
            <path d="M38,78 Q44,52 50,62 Q56,48 62,78 Z" fill="#FACC15" stroke="#EA580C" stroke-width="1.6" class="fireplace-flame"/>
            <!-- Kerzen auf dem Sims -->
            <rect x="14" y="10" width="6" height="12" fill="#FEF08A" stroke="#1B314C" stroke-width="1.3"/>
            <circle cx="17" cy="7" r="2.8" fill="#FACC15" class="xmas-light-bulb xmas-light-a"/>
            <rect x="80" y="10" width="6" height="12" fill="#FEF08A" stroke="#1B314C" stroke-width="1.3"/>
            <circle cx="83" cy="7" r="2.8" fill="#FACC15" class="xmas-light-bulb xmas-light-b"/>
          </g>
        `;
      }
      if (v === 2) {
        // Variante 3: Uriger Alpen-Natursteinkamin mit Kranz & Brennholz
        return `
          <g class="scenery-fireplace">
            <ellipse cx="50" cy="84" rx="54" ry="11" fill="#F97316" opacity="0.18"/>
            <rect x="28" y="-14" width="44" height="42" rx="4" fill="#64748B" stroke="#1B314C" stroke-width="2.4"/>
            <rect x="10" y="24" width="80" height="58" rx="6" fill="#475569" stroke="#1B314C" stroke-width="2.5"/>
            <circle cx="24" cy="40" r="8" fill="#94A3B8" stroke="#1B314C" stroke-width="1.4"/>
            <circle cx="76" cy="46" r="9" fill="#64748B" stroke="#1B314C" stroke-width="1.4"/>
            <rect x="6" y="20" width="88" height="10" rx="3" fill="#5C3A21" stroke="#1B314C" stroke-width="2.2"/>
            <!-- Weihnachtskranz -->
            <circle cx="50" cy="6" r="12" fill="none" stroke="#15803D" stroke-width="6"/>
            <circle cx="50" cy="-4" r="3.4" fill="#DC2626"/>
            <!-- Großes offenes Feuer & Holzscheite -->
            <path d="M26,82 L26,48 Q50,34 74,48 L74,82 Z" fill="#0F172A" stroke="#1B314C" stroke-width="2.2"/>
            <ellipse cx="50" cy="68" rx="18" ry="11" fill="#F97316" opacity="0.56" class="fireplace-flame"/>
            <path d="M35,78 Q42,46 50,60 Q58,44 65,78 Z" fill="#FACC15" stroke="#EA580C" stroke-width="1.6" class="fireplace-flame"/>
            <!-- Stapel Brennholz -->
            <circle cx="14" cy="76" r="5" fill="#92400E" stroke="#1B314C" stroke-width="1.4"/>
            <circle cx="22" cy="76" r="5" fill="#B45309" stroke="#1B314C" stroke-width="1.4"/>
            <circle cx="18" cy="69" r="5" fill="#78350F" stroke="#1B314C" stroke-width="1.4"/>
          </g>
        `;
      }
      if (v === 3) {
        // Variante 4: Gemütliches Kamin-Ensemble mit Teppich, Holzkorb & Laterne
        return `
          <g class="scenery-fireplace">
            <ellipse cx="50" cy="88" rx="60" ry="12" fill="#991B1B" stroke="#FACC15" stroke-width="2"/>
            <rect x="30" y="-6" width="40" height="32" rx="3" fill="#9A3412" stroke="#1B314C" stroke-width="2.2"/>
            <rect x="14" y="24" width="72" height="58" rx="4" fill="#B45309" stroke="#1B314C" stroke-width="2.4"/>
            <rect x="8" y="20" width="84" height="10" rx="3" fill="#5C3A21" stroke="#1B314C" stroke-width="2.2"/>
            <path d="M28,82 L28,48 Q50,34 72,48 L72,82 Z" fill="#1E293B" stroke="#1B314C" stroke-width="2.2"/>
            <ellipse cx="50" cy="68" rx="16" ry="10" fill="#FB923C" opacity="0.58" class="fireplace-flame"/>
            <path d="M38,78 Q44,52 50,62 Q56,48 62,78 Z" fill="#FEF08A" stroke="#EA580C" stroke-width="1.6" class="fireplace-flame"/>
            <!-- Holzkorb links -->
            <path d="M-4,66 L18,66 L15,82 L-1,82 Z" fill="#A16207" stroke="#1B314C" stroke-width="1.8"/>
            <circle cx="4" cy="64" r="4" fill="#78350F"/><circle cx="11" cy="64" r="4" fill="#92400E"/>
            <!-- Leuchtende Laterne rechts -->
            <rect x="82" y="58" width="16" height="24" rx="3" fill="#FEF08A" stroke="#1B314C" stroke-width="2" class="xmas-light-bulb xmas-light-b"/>
            <polygon points="79,58 90,48 101,58" fill="#1E293B" stroke="#1B314C" stroke-width="1.5"/>
          </g>
        `;
      }
      // Variante 1 (Standard): Klassischer roter Backstein-Kamin mit Girlande & Socken
      return `
        <g class="scenery-fireplace">
          <ellipse cx="50" cy="84" rx="50" ry="10" fill="#F97316" opacity="0.22"/>
          <rect x="30" y="-4" width="40" height="30" rx="2.5" fill="#9A3412" stroke="#1B314C" stroke-width="2.2"/>
          <rect x="12" y="24" width="76" height="58" rx="4" fill="#B45309" stroke="#1B314C" stroke-width="2.4"/>
          <rect x="6" y="20" width="88" height="10" rx="3" fill="#7D4E32" stroke="#1B314C" stroke-width="2.2"/>
          <!-- Tannengirlande auf dem Sims -->
          <path d="M8,30 Q30,39 50,30 Q70,39 92,30" fill="none" stroke="#15803D" stroke-width="5.5" stroke-linecap="round"/>
          <circle cx="30" cy="34" r="2.6" fill="#EF4444"/><circle cx="50" cy="31" r="2.6" fill="#FACC15"/><circle cx="70" cy="34" r="2.6" fill="#EF4444"/>
          <!-- Feuerraum -->
          <path d="M29,82 L29,50 Q50,37 71,50 L71,82 Z" fill="#1E293B" stroke="#1B314C" stroke-width="2.2"/>
          <ellipse cx="50" cy="69" rx="16" ry="10" fill="#F97316" opacity="0.52" class="fireplace-flame"/>
          <path d="M38,78 Q44,54 50,64 Q56,48 62,78 Z" fill="#FACC15" stroke="#EA580C" stroke-width="1.6" class="fireplace-flame"/>
          <!-- Strümpfe -->
          <path d="M18,34 L18,46 Q18,50 23,50 L26,50 L26,34 Z" fill="#D84B55" stroke="#1B314C" stroke-width="1.5"/>
          <path d="M74,34 L74,46 Q74,50 79,50 L82,50 L82,34 Z" fill="#15803D" stroke="#1B314C" stroke-width="1.5"/>
        </g>
      `;
    },
  },

  sofa: {
    name: 'Sofa-Ecke',
    category: 'christmas',
    hasCustomVariants: true,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      const sofaCol = v === 1 ? '#8B2635' : v === 2 ? '#2F5D50' : v === 3 ? '#C28A5B' : '#6E8CA0';
      const sofaLight = v === 1 ? '#B84A58' : v === 2 ? '#4D8B78' : v === 3 ? '#DEB186' : '#97B3C6';
      return `
        <g class="scenery-sofa">
          <!-- Warm Grounded Living-Room Area Rug -->
          <ellipse cx="50" cy="80" rx="58" ry="16" fill="#EFE6D5" stroke="#C6B290" stroke-width="2"/>
          <!-- Stehlampe links -->
          <line x1="2" y1="80" x2="2" y2="18" stroke="#5C3A21" stroke-width="3.2"/>
          <polygon points="-8,24 2,6 12,24" fill="#FEF08A" stroke="#1B314C" stroke-width="1.6"/>
          <circle cx="2" cy="18" r="14" fill="#FDE047" opacity="0.24" class="xmas-light-bulb xmas-light-a"/>
          <!-- Gemütliches Sofa -->
          <rect x="14" y="28" width="76" height="28" rx="8" fill="${sofaCol}" stroke="#1B314C" stroke-width="2.4"/>
          <rect x="20" y="42" width="64" height="22" rx="4" fill="${sofaLight}" stroke="#1B314C" stroke-width="2"/>
          <rect x="8" y="38" width="14" height="32" rx="6" fill="${sofaCol}" stroke="#1B314C" stroke-width="2.2"/>
          <rect x="82" y="38" width="14" height="32" rx="6" fill="${sofaCol}" stroke="#1B314C" stroke-width="2.2"/>
          <rect x="26" y="36" width="14" height="13" rx="3" fill="#D84B55" stroke="#1B314C" stroke-width="1.5" transform="rotate(-8 33 42)"/>
          <rect x="64" y="36" width="14" height="13" rx="3" fill="#F2B705" stroke="#1B314C" stroke-width="1.5" transform="rotate(8 71 42)"/>
          <rect x="18" y="64" width="68" height="8" rx="2" fill="#5C3A21" stroke="#1B314C" stroke-width="1.8"/>
          <!-- Kleiner Couchtisch mit Kakao-Tasse -->
          <rect x="30" y="74" width="42" height="10" rx="3" fill="#7D4E32" stroke="#1B314C" stroke-width="1.8"/>
          <rect x="46" y="68" width="8" height="8" rx="2" fill="#FFFDF8" stroke="#1B314C" stroke-width="1.3"/>
        </g>
      `;
    },
  },

  festive_deco: {
    name: 'Weihnachts-Deko',
    category: 'christmas',
    hasCustomVariants: true,
    render: (variant = 0) => {
      const v = (((Number(variant) || 0) % 4) + 4) % 4;
      return `
        <g class="scenery-festive-deco">
          <!-- Grounded Snowy / Warm Festive Mat -->
          <ellipse cx="50" cy="82" rx="54" ry="14" fill="${v === 1 ? '#E0F2FE' : '#EFE6D5'}" stroke="${v === 1 ? '#93C5FD' : '#D4AF37'}" stroke-width="2"/>
          <!-- Detailed Snowman with Scarf & Broom -->
          <circle cx="24" cy="64" r="15" fill="#FFFDF8" stroke="#1B314C" stroke-width="2.2"/>
          <circle cx="24" cy="44" r="10.5" fill="#FFFDF8" stroke="#1B314C" stroke-width="2.2"/>
          <rect x="15" y="30" width="18" height="5" rx="2" fill="#1B314C"/>
          <rect x="18" y="21" width="12" height="10" rx="1.5" fill="#D84B55" stroke="#1B314C" stroke-width="1.5"/>
          <path d="M15,52 Q24,56 33,52" fill="none" stroke="#D84B55" stroke-width="4" stroke-linecap="round"/>
          <polygon points="24,44 33,46 24,48" fill="#F97316"/>
          <!-- Glowing Schwibbogen / Advent Candle Arch -->
          <path d="M46,78 Q70,22 94,78" fill="none" stroke="#92400E" stroke-width="6" stroke-linecap="round"/>
          <rect x="44" y="74" width="52" height="8" rx="3" fill="#78350F" stroke="#1B314C" stroke-width="1.8"/>
          <rect x="52" y="48" width="5" height="22" fill="#FEF3C7" stroke="#1B314C" stroke-width="1.2"/>
          <rect x="67.5" y="36" width="5" height="34" fill="#FEF3C7" stroke="#1B314C" stroke-width="1.2"/>
          <rect x="83" y="48" width="5" height="22" fill="#FEF3C7" stroke="#1B314C" stroke-width="1.2"/>
          <circle cx="54.5" cy="44" r="3.4" fill="#FACC15" class="xmas-light-bulb xmas-light-a"/>
          <circle cx="70" cy="32" r="3.8" fill="#FACC15" class="xmas-light-bulb xmas-light-b"/>
          <circle cx="85.5" cy="44" r="3.4" fill="#FACC15" class="xmas-light-bulb xmas-light-c"/>
          <!-- Pine Wreath Foreground -->
          <circle cx="50" cy="76" r="10" fill="none" stroke="#15803D" stroke-width="5"/>
          <circle cx="50" cy="68" r="2.8" fill="#EF4444"/>
        </g>
      `;
    },
  },
};

/**
 * Renders any optional wide ground-level apron/base (underneath tracks) with identical transform.
 */
export function renderSceneryBaseSVG(item) {
  const def = SCENERY_CATALOG[item.type];
  if (!def || typeof def.renderBase !== 'function') return '';

  const variant =
    item.variant !== undefined
      ? (((Number(item.variant) || 0) % 4) + 4) % 4
      : ((Math.round((Number(item.rotation) || 0) / 90) % 4) + 4) % 4;

  const ox = Math.max(-40, Math.min(40, Number(item.offsetX) || 0));
  const oy = Math.max(-40, Math.min(40, Number(item.offsetY) || 0));
  const sScale = Math.max(0.6, Math.min(2.2, Number(item.scale) || 1));
  const flipX = def.hasCustomVariants ? 1 : variant % 2 === 1 ? -1 : 1;
  const tx = 50 + ox;
  const ty = 50 + oy;

  return `
    <g transform="translate(${tx.toFixed(1)}, ${ty.toFixed(1)}) scale(${(sScale * flipX).toFixed(2)}, ${sScale.toFixed(2)}) translate(-50, -50)">
      ${def.renderBase(variant)}
    </g>
  `;
}

/**
 * Renders base + upright preview combined for Editor Palette thumbnails.
 */
export function renderFullSceneryPreviewSVG(type, variant = 0) {
  const def = SCENERY_CATALOG[type];
  if (!def) return '';
  return `${typeof def.renderBase === 'function' ? def.renderBase(variant) : ''}${def.render(variant)}`;
}

/**
 * Renders any scenery item upright (never upside-down!) using 4 genuine visual variants
 * plus optional fine X/Y offset and generous scale (0.6..2.2).
 * Note: NO hidden dx/dy shifts are applied here — X/Y movement is solely controlled by offsetX/offsetY!
 */
export function renderUprightScenerySVG(item) {
  const def = SCENERY_CATALOG[item.type];
  if (!def) return '';

  const variant =
    item.variant !== undefined
      ? (((Number(item.variant) || 0) % 4) + 4) % 4
      : ((Math.round((Number(item.rotation) || 0) / 90) % 4) + 4) % 4;

  const ox = Math.max(-40, Math.min(40, Number(item.offsetX) || 0));
  const oy = Math.max(-40, Math.min(40, Number(item.offsetY) || 0));
  const sScale = Math.max(0.6, Math.min(2.2, Number(item.scale) || 1));

  // Items with custom multi-style render(variant) don't need redundant fake shifts or flipping.
  // Items without custom variants toggle flipX cleanly on odd variants.
  const flipX = def.hasCustomVariants ? 1 : variant % 2 === 1 ? -1 : 1;
  const tx = 50 + ox;
  const ty = 50 + oy;

  return `
    <g transform="translate(${tx.toFixed(1)}, ${ty.toFixed(1)}) scale(${(sScale * flipX).toFixed(2)}, ${sScale.toFixed(2)}) translate(-50, -50)">
      ${def.render(variant)}
    </g>
  `;
}

/**
 * Renders a 2.5D top-down SVG train marker centered at (0, 0), facing +X (East / 0 deg).
 */
export function renderTrainBodySVG(train, isSelected) {
  const color = train.color || '#D84B55';
  const type = train.type || 'steam';
  const lightOn = train.features?.light && train.runtimeState?.lightOn;
  const lightEffect = train.runtimeState?.lightEffect || 'Warmes Fahrlicht';
  const lightBri = Math.max(0.25, Math.min(1, (train.runtimeState?.lightBrightness ?? 85) / 100));
  const cabinLightOn = train.features?.light && train.runtimeState?.cabinLightOn;
  const cabinEffect = train.runtimeState?.cabinLightEffect || 'Kesselfeuer';
  const hornFlashing = (train.runtimeState?.hornFlashUntil || 0) > Date.now();
  const steamActive =
    train.features?.steam &&
    (train.runtimeState?.steamMode === 'on' || Boolean(train.runtimeState?.steamPuffing));
  const isCharging = train.runtimeState?.isCharging;

  // Map WS2812 LED effects directly onto the locomotive's front beam & headlights on the live map!
  let beamMarkup = '';
  let leftLampFill = '#FFFDF8';
  let rightLampFill = '#FFFDF8';
  let leftLampClass = '';
  let rightLampClass = '';
  let cabGlowMarkup = '';

  if (lightOn) {
    const beamOp = (0.72 * lightBri).toFixed(2);
    if (lightEffect === 'Fernlicht') {
      beamMarkup = `<polygon points="20,-6 68,-24 68,24 20,6" fill="url(#headlight-grad)" opacity="${Math.min(0.95, 0.9 * lightBri).toFixed(2)}" class="${hornFlashing ? 'led-horn-flash' : ''}" pointer-events="none"/>`;
      leftLampFill = '#FFFFFF';
      rightLampFill = '#FFFFFF';
    } else if (lightEffect === 'Frontblinker') {
      beamMarkup = `<polygon points="20,-6 54,-18 54,18 20,6" fill="url(#headlight-grad)" opacity="${beamOp}" class="led-beam-pulse" pointer-events="none"/>`;
      leftLampFill = '#FFF59D';
      rightLampFill = '#FFF59D';
      leftLampClass = 'led-alt-a';
      rightLampClass = 'led-alt-b';
    } else if (lightEffect === 'Doppelblitz') {
      beamMarkup = `<polygon points="20,-6 58,-20 58,20 20,6" fill="url(#headlight-grad)" opacity="${beamOp}" class="led-strobe-a" pointer-events="none"/>`;
      leftLampFill = '#FFFFFF';
      rightLampFill = '#FFFFFF';
      leftLampClass = 'led-strobe-a';
      rightLampClass = 'led-strobe-b';
    } else if (lightEffect === 'Warnblinker') {
      beamMarkup = `<polygon points="20,-6 48,-16 48,16 20,6" fill="#FFA726" opacity="${(0.42 * lightBri).toFixed(2)}" class="led-hazard" pointer-events="none"/>`;
      leftLampFill = '#FF9800';
      rightLampFill = '#FF9800';
      leftLampClass = 'led-hazard';
      rightLampClass = 'led-hazard';
    } else if (lightEffect === 'Kesselfeuer') {
      beamMarkup = `<polygon points="20,-6 50,-16 50,16 20,6" fill="#FFB74D" opacity="${(0.55 * lightBri).toFixed(2)}" class="led-firebox" pointer-events="none"/>`;
      leftLampFill = '#FFCC80';
      rightLampFill = '#FFCC80';
      leftLampClass = 'led-firebox';
      rightLampClass = 'led-firebox';
      cabGlowMarkup = `<circle cx="-10" cy="0" r="7" fill="#FF6D00" opacity="0.55" class="led-firebox" pointer-events="none"/>`;
    } else if (lightEffect === 'Blaulicht') {
      beamMarkup = `<polygon points="20,-6 52,-18 52,0 20,0" fill="#2979FF" opacity="${(0.5 * lightBri).toFixed(2)}" class="led-strobe-a" pointer-events="none"/><polygon points="20,0 52,0 52,18 20,6" fill="#FF1744" opacity="${(0.5 * lightBri).toFixed(2)}" class="led-strobe-b" pointer-events="none"/>`;
      leftLampFill = '#2979FF';
      rightLampFill = '#FF1744';
      leftLampClass = 'led-strobe-a';
      rightLampClass = 'led-strobe-b';
    } else if (lightEffect === 'Regenbogen') {
      beamMarkup = `<polygon points="20,-6 54,-18 54,18 20,6" fill="#FF80AB" opacity="${(0.55 * lightBri).toFixed(2)}" class="led-rainbow" pointer-events="none"/>`;
      leftLampFill = '#FF80AB';
      rightLampFill = '#80D8FF';
      leftLampClass = 'led-rainbow';
      rightLampClass = 'led-rainbow';
    } else {
      // Warmes Fahrlicht (default)
      beamMarkup = `<polygon points="20,-6 54,-18 54,18 20,6" fill="url(#headlight-grad)" opacity="${beamOp}" class="${hornFlashing ? 'led-horn-flash' : ''}" pointer-events="none"/>`;
      leftLampFill = hornFlashing ? '#FFFFFF' : '#FFF59D';
      rightLampFill = hornFlashing ? '#FFFFFF' : '#FFF59D';
    }
  }

  if (cabinLightOn) {
    if (cabinEffect === 'Kesselfeuer') {
      cabGlowMarkup = `<circle cx="-11" cy="0" r="8.5" fill="#FF6D00" opacity="0.72" class="led-firebox" pointer-events="none"/><circle cx="-11" cy="0" r="4.5" fill="#FFE082" opacity="0.88" class="led-firebox" pointer-events="none"/>`;
    } else if (cabinEffect === 'Glühende Kohle') {
      cabGlowMarkup = `<circle cx="-11" cy="0" r="7.5" fill="#E65100" opacity="0.65" class="led-firebox" pointer-events="none"/>`;
    } else if (cabinEffect === 'Gedimmtes Nachtlicht') {
      cabGlowMarkup = `<circle cx="-11" cy="0" r="6.5" fill="#90CAF9" opacity="0.45" pointer-events="none"/>`;
    } else {
      cabGlowMarkup = `<circle cx="-11" cy="0" r="7.5" fill="#FFE082" opacity="0.68" pointer-events="none"/>`;
    }
  }

  let bodyMarkup = '';
  if (type === 'express') {
    bodyMarkup = `
      <path d="M-21,-11 L11,-11 Q23,-11 25,0 Q23,11 11,11 L-21,11 Q-24,11 -24,6 L-24,-6 Q-24,-11 -21,-11 Z"
            fill="${color}" stroke="#1B314C" stroke-width="2.8"/>
      <path d="M-18,-5 L13,-5 Q18,-5 19,0 Q18,5 13,5 L-18,5 Z" fill="#FFFDF8" opacity="0.88" stroke="#1B314C" stroke-width="1.5"/>
      <rect x="-13" y="-4" width="12" height="8" rx="2" fill="#6E8CA0" stroke="#1B314C" stroke-width="1.4"/>
    `;
  } else if (type === 'cargo') {
    bodyMarkup = `
      <rect x="-23" y="-11" width="44" height="22" rx="4" fill="${color}" stroke="#1B314C" stroke-width="2.8"/>
      <rect x="-18" y="-8" width="18" height="16" rx="2" fill="#F2B705" stroke="#1B314C" stroke-width="1.8"/>
      <rect x="4" y="-8" width="12" height="16" rx="2.5" fill="#97B3C6" stroke="#1B314C" stroke-width="1.8"/>
    `;
  } else if (type === 'diesel') {
    bodyMarkup = `
      <rect x="-23" y="-11" width="46" height="22" rx="6" fill="${color}" stroke="#1B314C" stroke-width="2.8"/>
      <rect x="-6" y="-8" width="14" height="16" rx="3" fill="#FFFDF8" stroke="#1B314C" stroke-width="1.8"/>
      <line x1="-18" y1="-5" x2="-10" y2="-5" stroke="#1B314C" stroke-width="2" stroke-linecap="round"/>
      <line x1="-18" y1="0" x2="-10" y2="0" stroke="#1B314C" stroke-width="2" stroke-linecap="round"/>
      <line x1="-18" y1="5" x2="-10" y2="5" stroke="#1B314C" stroke-width="2" stroke-linecap="round"/>
    `;
  } else if (type === 'coal_steam') {
    // Physical 2-Wagon CAD Steam Locomotive (Wagon 1):
    // Red lower chassis + red wheels, sleek matte black boiler & cab, gleaming brass chimney & refill steam dome!
    bodyMarkup = `
      <!-- Red Lower Chassis Frame, Buffer Beam & Visible Red Driving/Pony Wheel Flanges -->
      <rect x="-21" y="-11.5" width="44" height="23" rx="4.5" fill="${color}" stroke="#1B314C" stroke-width="2.4"/>
      <rect x="-15" y="-13" width="11" height="2.6" rx="1.2" fill="${color}" stroke="#1B314C" stroke-width="1.3"/>
      <rect x="-15" y="10.4" width="11" height="2.6" rx="1.2" fill="${color}" stroke="#1B314C" stroke-width="1.3"/>
      <rect x="6" y="-12.5" width="8.5" height="2.2" rx="1" fill="${color}" stroke="#1B314C" stroke-width="1.2"/>
      <rect x="6" y="10.3" width="8.5" height="2.2" rx="1" fill="${color}" stroke="#1B314C" stroke-width="1.2"/>
      <!-- Twin Front European Steam Buffers -->
      <rect x="22" y="-7.2" width="3.5" height="3.2" rx="1" fill="#1F2937" stroke="#1B314C" stroke-width="1.1"/>
      <rect x="22" y="4.0" width="3.5" height="3.2" rx="1" fill="#1F2937" stroke="#1B314C" stroke-width="1.1"/>
      <!-- Matte Black Locomotive Cab & Curved Roof -->
      <rect x="-19.5" y="-10" width="16.5" height="20" rx="3.2" fill="#232B36" stroke="#111827" stroke-width="2"/>
      <rect x="-17" y="-7.5" width="11.5" height="15" rx="2" fill="#323D4D" stroke="#111827" stroke-width="1.2"/>
      <!-- Sleek Matte Black Cylindrical Steam Boiler -->
      <rect x="-4.5" y="-8.6" width="24.5" height="17.2" rx="6.8" fill="#1E2530" stroke="#111827" stroke-width="2.2"/>
      <line x1="-2" y1="-4.2" x2="16" y2="-4.2" stroke="#475569" stroke-width="2.2" stroke-linecap="round" opacity="0.65"/>
      <!-- Boiler Brass Trim Rings -->
      <line x1="6.5" y1="-8.2" x2="6.5" y2="8.2" stroke="#EAB308" stroke-width="1.4" opacity="0.82"/>
      <!-- Rear Gleaming Brass Refill Steam Dome -->
      <circle cx="1.8" cy="0" r="4.4" fill="#EAB308" stroke="#111827" stroke-width="1.6"/>
      <circle cx="0.6" cy="-1.2" r="1.5" fill="#FEF08A" opacity="0.85"/>
      <!-- Front Gleaming Brass Piezo Smokestack (Chimney) -->
      <circle cx="13.2" cy="0" r="5.2" fill="#EAB308" stroke="#111827" stroke-width="1.7"/>
      <circle cx="13.2" cy="0" r="2.7" fill="#111827"/>
    `;
  } else {
    bodyMarkup = `
      <rect x="-22" y="-11" width="18" height="22" rx="4" fill="#1B314C" stroke="#1B314C" stroke-width="2.5"/>
      <rect x="-19" y="-8" width="12" height="16" rx="2.5" fill="#97B3C6" stroke="#1B314C" stroke-width="1.6"/>
      <rect x="-6" y="-9.5" width="27" height="19" rx="7" fill="${color}" stroke="#1B314C" stroke-width="2.8"/>
      <circle cx="12" cy="0" r="5" fill="#1B314C" stroke="#FFFDF8" stroke-width="1.5"/>
      <circle cx="1" cy="0" r="3.5" fill="#F2B705" stroke="#1B314C" stroke-width="1.6"/>
    `;
  }

  return `
    ${isSelected ? `<circle cx="0" cy="0" r="27" fill="none" stroke="#F2B705" stroke-width="3.2" stroke-dasharray="6 4"/>` : ''}
    ${isCharging ? `<circle cx="0" cy="0" r="25" fill="#2D8CE0" opacity="0.25"/>` : ''}
    ${beamMarkup}
    <!-- Deep 2.5D Drop Shadow -->
    <ellipse cx="1" cy="6" rx="23" ry="12" fill="#0B1624" opacity="0.34"/>
    ${bodyMarkup}
    ${cabGlowMarkup}
    <circle cx="${type === 'coal_steam' ? '20.2' : '19'}" cy="-4.5" r="2.4" fill="${leftLampFill}" stroke="#1B314C" stroke-width="1" class="${leftLampClass}"/>
    <circle cx="${type === 'coal_steam' ? '20.2' : '19'}" cy="4.5" r="2.4" fill="${rightLampFill}" stroke="#1B314C" stroke-width="1" class="${rightLampClass}"/>
    ${
      steamActive
        ? `
        <g pointer-events="none">
          <circle cx="${type === 'coal_steam' ? '13' : '10'}" cy="-2" r="4.6" fill="#FFFFFF" stroke="#6E8CA0" stroke-width="1.3" class="steam-puff"/>
          <circle cx="${type === 'coal_steam' ? '11' : '8'}" cy="2" r="3.8" fill="#FFFFFF" stroke="#6E8CA0" stroke-width="1.2" class="steam-puff-2"/>
          <circle cx="${type === 'coal_steam' ? '14' : '11'}" cy="0" r="4.2" fill="#FFFFFF" stroke="#6E8CA0" stroke-width="1.2" class="steam-puff-3"/>
        </g>`
        : ''
    }
  `;
}

/**
 * Renders Wagon 2 (Articulated Coal Tender) centered at (0, 0), facing +X (coupled behind Wagon 1).
 * Matches the real 3D-printed CAD Coal Tender: red chassis & wheels, matte black flared coal bunker,
 * and sculpted dark anthracite coal heap insert!
 */
export function renderCoalTenderSVG(train, isSelected) {
  const color = train.color || '#D84B55';
  const isCharging = train.runtimeState?.isCharging;
  return `
    ${isCharging ? `<circle cx="0" cy="0" r="22" fill="#2D8CE0" opacity="0.22"/>` : ''}
    <!-- 2.5D Contact Drop Shadow -->
    <ellipse cx="0" cy="5.5" rx="20" ry="11" fill="#0B1624" opacity="0.32"/>
    <!-- Red Lower Chassis & Tender Wheels -->
    <rect x="-19" y="-11" width="38" height="22" rx="4" fill="${color}" stroke="#1B314C" stroke-width="2.2"/>
    <rect x="-14" y="-12.4" width="8.5" height="2.2" rx="1" fill="${color}" stroke="#1B314C" stroke-width="1.2"/>
    <rect x="-14" y="10.2" width="8.5" height="2.2" rx="1" fill="${color}" stroke="#1B314C" stroke-width="1.2"/>
    <rect x="6" y="-12.4" width="8.5" height="2.2" rx="1" fill="${color}" stroke="#1B314C" stroke-width="1.2"/>
    <rect x="6" y="10.2" width="8.5" height="2.2" rx="1" fill="${color}" stroke="#1B314C" stroke-width="1.2"/>
    <!-- Matte Black Flared Coal Bunker Walls -->
    <rect x="-17" y="-9.6" width="34" height="19.2" rx="3" fill="#232B36" stroke="#111827" stroke-width="2"/>
    <rect x="-14.5" y="-7.4" width="29" height="14.8" rx="2" fill="#12171E" stroke="#3B4658" stroke-width="1.2"/>
    <!-- Recessed Sculpted Anthracite Coal Heap (W2_Tender_Coal_Insert) -->
    <g>
      <polygon points="-12,-5 -4,-6.5 6,-5.5 12,-3.5 11,4.5 3,6 -7,5.5 -12.5,3" fill="#1C232D" stroke="#0B0F14" stroke-width="1.1" stroke-linejoin="round"/>
      <polygon points="-9,-3 -2,-5 5,-2.5 8,2.5 1,4.5 -6,3.5" fill="#2A3342" stroke="#0F141B" stroke-width="1"/>
      <polygon points="-4,-2.2 2.5,-3 5,0.8 -1,2.5" fill="#3B475C"/>
      <!-- Glossy Anthracite Coal Facet Glints -->
      <circle cx="-6" cy="-1.5" r="1.4" fill="#64748B" opacity="0.7"/>
      <circle cx="1.5" cy="-0.8" r="1.6" fill="#94A3B8" opacity="0.75"/>
      <circle cx="6.5" cy="1.5" r="1.2" fill="#64748B" opacity="0.65"/>
      <circle cx="-2.5" cy="2.6" r="1.2" fill="#64748B" opacity="0.6"/>
    </g>
    <!-- Subtle Brass Front Rim Accent & Rear Tail Buffers -->
    <line x1="16" y1="-7.5" x2="16" y2="7.5" stroke="#EAB308" stroke-width="1.3" opacity="0.75"/>
    <circle cx="-18" cy="-5.2" r="1.6" fill="#FF4D57" stroke="#1B314C" stroke-width="0.9"/>
    <circle cx="-18" cy="5.2" r="1.6" fill="#FF4D57" stroke="#1B314C" stroke-width="0.9"/>
    ${isSelected ? `<rect x="-22" y="-14" width="44" height="28" rx="8" fill="none" stroke="#F2B705" stroke-width="2" stroke-dasharray="5 4" opacity="0.75"/>` : ''}
  `;
}

/**
 * Small side-profile icon for Fleet cards.
 */
export function renderTrainCardIconSVG(type, color) {
  if (type === 'coal_steam') {
    return `
      <svg viewBox="0 0 56 32" width="44" height="26">
        <!-- Wagon 2: Coal Tender -->
        <path d="M4,15 Q9,10 15,12 Q18,10 20,15 Z" fill="#1F2937" stroke="#111827" stroke-width="1.4"/>
        <rect x="3" y="14" width="18" height="8" rx="1.5" fill="#232B36" stroke="#111827" stroke-width="1.8"/>
        <rect x="3" y="20" width="18" height="3.5" rx="1" fill="${color}" stroke="#1B314C" stroke-width="1.4"/>
        <circle cx="7.5" cy="24.5" r="3" fill="${color}" stroke="#1B314C" stroke-width="1.6"/>
        <circle cx="16.5" cy="24.5" r="3" fill="${color}" stroke="#1B314C" stroke-width="1.6"/>
        <!-- Drawbar Coupler -->
        <line x1="21" y1="21.5" x2="25.5" y2="21.5" stroke="#1B314C" stroke-width="2.2"/>
        <!-- Wagon 1: Red/Black/Brass Steam Locomotive -->
        <rect x="25" y="9" width="10" height="13" rx="2" fill="#232B36" stroke="#111827" stroke-width="1.8"/>
        <rect x="27" y="11.5" width="5.5" height="4.5" rx="1" fill="#FDE047"/>
        <rect x="34.5" y="13" width="17" height="9" rx="2.5" fill="#1E2530" stroke="#111827" stroke-width="1.8"/>
        <!-- Brass Steam Dome & Chimney -->
        <rect x="38" y="9.5" width="4" height="4" rx="1.5" fill="#EAB308" stroke="#111827" stroke-width="1.3"/>
        <rect x="45.5" y="6.5" width="4.2" height="7" rx="1.2" fill="#EAB308" stroke="#111827" stroke-width="1.4"/>
        <!-- Red Chassis & Wheels -->
        <rect x="25" y="20" width="27" height="3.5" rx="1" fill="${color}" stroke="#1B314C" stroke-width="1.4"/>
        <circle cx="31.5" cy="24.5" r="3.8" fill="${color}" stroke="#1B314C" stroke-width="1.8"/>
        <circle cx="45.5" cy="24.8" r="3" fill="${color}" stroke="#1B314C" stroke-width="1.6"/>
      </svg>`;
  }
  if (type === 'express') {
    return `
      <svg viewBox="0 0 44 32" width="34" height="26">
        <path d="M4,22 L4,12 Q4,8 9,8 L29,8 Q38,8 41,22 Z" fill="${color}" stroke="#1B314C" stroke-width="2.4" stroke-linejoin="round"/>
        <rect x="9" y="12" width="16" height="5" rx="2" fill="#FFFDF8" stroke="#1B314C" stroke-width="1.6"/>
        <circle cx="12" cy="24" r="3.8" fill="#F2B705" stroke="#1B314C" stroke-width="2"/>
        <circle cx="30" cy="24" r="3.8" fill="#F2B705" stroke="#1B314C" stroke-width="2"/>
      </svg>`;
  }
  if (type === 'cargo') {
    return `
      <svg viewBox="0 0 44 32" width="34" height="26">
        <rect x="4" y="11" width="18" height="12" rx="2" fill="#F2B705" stroke="#1B314C" stroke-width="2.2"/>
        <rect x="22" y="7" width="17" height="16" rx="3" fill="${color}" stroke="#1B314C" stroke-width="2.4"/>
        <rect x="26" y="10" width="9" height="6" rx="1.5" fill="#FFFDF8" stroke="#1B314C" stroke-width="1.6"/>
        <circle cx="12" cy="24" r="3.8" fill="#6E8CA0" stroke="#1B314C" stroke-width="2"/>
        <circle cx="31" cy="24" r="3.8" fill="#6E8CA0" stroke="#1B314C" stroke-width="2"/>
      </svg>`;
  }
  if (type === 'diesel') {
    return `
      <svg viewBox="0 0 44 32" width="34" height="26">
        <rect x="5" y="10" width="34" height="13" rx="4" fill="${color}" stroke="#1B314C" stroke-width="2.4"/>
        <rect x="16" y="12" width="10" height="6" rx="1.5" fill="#FFFDF8" stroke="#1B314C" stroke-width="1.6"/>
        <circle cx="13" cy="24" r="3.8" fill="#F2B705" stroke="#1B314C" stroke-width="2"/>
        <circle cx="31" cy="24" r="3.8" fill="#F2B705" stroke="#1B314C" stroke-width="2"/>
      </svg>`;
  }
  return `
    <svg viewBox="0 0 44 32" width="34" height="26">
      <rect x="5" y="7" width="13" height="16" rx="3" fill="#6E8CA0" stroke="#1B314C" stroke-width="2.4"/>
      <rect x="18" y="12" width="19" height="11" rx="3" fill="${color}" stroke="#1B314C" stroke-width="2.4"/>
      <rect x="28" y="5" width="5" height="7" rx="1.5" fill="#1B314C"/>
      <circle cx="12" cy="24" r="4" fill="#F2B705" stroke="#1B314C" stroke-width="2.2"/>
      <circle cx="29" cy="24" r="4" fill="#F2B705" stroke="#1B314C" stroke-width="2.2"/>
    </svg>`;
}
