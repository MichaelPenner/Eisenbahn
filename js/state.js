/**
 * Single Source of Truth State Store + Persistence (localStorage, Map Presets & JSON Export/Import)
 */

import { PORT, TILE_CATALOG, getDefaultPlacement, getTileWorldPorts, isGateTile } from './track-graph.js?v=2.29';
import { createDefaultPhysicsModel, normalizePhysicsModel } from './physics-model.js?v=2.29';

export const APP_VERSION = 'v2.29';
const CHRISTMAS_MAP_REV = 5;
const FERRIS_MAP_REV = 2;
const PIRATE_MAP_REV = 4;
const KNIGHT_MAP_REV = 7;
const ALPINE_MAP_REV = 4;
const STORAGE_KEY = 'smart_railway_control_center_state';
const INTEGRATION_BACKUP_KEY = 'smart_railway_control_center_integration';
const LEGACY_STORAGE_KEYS = [
  'smart_railway_control_center_v2_3',
  'smart_railway_control_center_v2_2',
  'smart_railway_control_center_v2_1',
  'smart_railway_control_center_v2_0',
  'smart_railway_control_center_v1_19',
  'smart_railway_control_center_v1',
];

/**
 * Primary Compact Demo Map (10×7, 27 printable tiles):
 * "Riesenrad-Insel & Tiefenmine" (Ferris Island + Underground Coal & Crystal Mine)
 *
 * Dramatic 11 cm height adventure (-4 cm Deep Mine -> +7 cm Sky Ferris Drawbridge):
 *  - South-West Beachfront (0 cm): Wonder Bay Solar Charger & Animated Promenade Schranke
 *  - West Wooden-Trestle Coaster Climb (0 -> +1.5 -> +3.5 -> +5.5 -> +7 cm)
 *  - North Skyline (+7 cm): 2-Tile Klappbrücke right in front of the Giant Illuminated Ferris Wheel
 *    spanning the sparkling turquoise lagoon!
 *  - Grade-Separated Overpass at (6,3): Sky Viaduct (+5 cm) flies 8 cm DIRECTLY OVER
 *    the Underground Mine Gallery (-3 cm)!
 *  - Deep Underground Mine (-1 -> -3 -> -4 -> -4 -> -4 -> -3 -> -2 -> 0 cm):
 *    Cut-away subterranean cavern with flickering lanterns, glowing ore crystals & mine shaft!
 *  - Inner Park Shortcut Switch (1,4) <-> (4,4): lets trains bypass the Klappbrücke when open!
 */
export function createFerrisMineTrack() {
  const tiles = [
    // 1. Wonder Bay Beachfront Promenade (y = 5, 0 cm ground level)
    { id: 't_1_5', x: 1, y: 5, type: 'curve_short_left',  rotation: 90,  label: 'Weststrand-Kurve',        lengthCm: 19, elevationCm: 0,   rfidUid: '',            state: {} },
    { id: 't_2_5', x: 2, y: 5, type: 'charger',           rotation: 0,   label: 'Karussell-Ladestation',   lengthCm: 24, elevationCm: 0,   rfidUid: '04:F1:M1:01', state: {} },
    { id: 't_3_5', x: 3, y: 5, type: 'crossing',          rotation: 0,   label: 'Promenaden-Schranke',     lengthCm: 22, elevationCm: 0,   rfidUid: '04:F1:M1:02', state: { active: false, autoOpen: false } },
    { id: 't_4_5', x: 4, y: 5, type: 'curve_short_left',  rotation: 0,   label: 'Flussmündungs-Kurve',     lengthCm: 19, elevationCm: 0,   rfidUid: '',            state: {} },

    // 2. Western Wooden-Trestle Coaster Climb (x = 1, climbing smoothly 0 -> +1.5 -> +3.5 -> +5.5 -> +7 cm!)
    { id: 't_1_4', x: 1, y: 4, type: 'ramp',              rotation: 90,  label: 'Rampe Ladestation',       lengthCm: 22, elevationCm: 1.5, rfidUid: '',            state: {} },
    { id: 't_1_3', x: 1, y: 3, type: 'elevated',          rotation: 90,  label: 'Achterbahn-Rampe West',   lengthCm: 24, elevationCm: 3.5, rfidUid: '04:F1:M1:03', state: {} },
    { id: 't_1_2', x: 1, y: 2, type: 'elevated',          rotation: 90,  label: 'Palmen-Steilrampe',       lengthCm: 24, elevationCm: 5.5, rfidUid: '',            state: {} },
    { id: 't_1_1', x: 1, y: 1, type: 'curve_short_left',  rotation: 180, label: 'Riesenrad-Gipfelkurve',   lengthCm: 19, elevationCm: 7,   rfidUid: '',            state: {} },

    // 3. Northern Sky-High Ferris Viaduct, River Klappbrücke & Ocean-Strait Bridge (y = 1, +7 cm!)
    { id: 't_2_1', x: 2, y: 1, type: 'elevated',          rotation: 0,   label: 'Riesenrad-Skywalk',       lengthCm: 24, elevationCm: 7,   rfidUid: '04:F1:M1:04', state: {} },
    { id: 't_3_1', x: 3, y: 1, type: 'bridge',            rotation: 0,   label: 'Fluss-Klappbrücke W',     lengthCm: 28, elevationCm: 7,   rfidUid: '04:F1:M1:05', state: { open: false } },
    { id: 't_4_1', x: 4, y: 1, type: 'bridge',            rotation: 0,   label: 'Fluss-Klappbrücke O',     lengthCm: 28, elevationCm: 7,   rfidUid: '',            state: { open: false } },
    { id: 't_5_1', x: 5, y: 1, type: 'elevated',          rotation: 0,   label: 'Meeres-Viadukt',          lengthCm: 24, elevationCm: 7,   rfidUid: '04:F1:M1:06', state: { seaBridge: true } },
    { id: 't_6_1', x: 6, y: 1, type: 'curve_short_right', rotation: 0,   label: 'Felsen-Gipfelkurve',      lengthCm: 19, elevationCm: 6,   rfidUid: '',            state: {} },

    // 4. Mountain Rock Island High Rim flying OVER the Deep Mine Overpass at (6,3) (+6 -> +5.5 -> +5 -> +3 -> +1 cm)
    { id: 't_6_2', x: 6, y: 2, type: 'elevated',          rotation: 90,  label: 'Felsen-Viadukt Nord',     lengthCm: 24, elevationCm: 5.5, rfidUid: '',            state: {} },
    {
      id: 't_6_3', x: 6, y: 3, type: 'overpass',          rotation: 90,  label: 'Minen-Überführung',       lengthCm: 24, elevationCm: 5,   lowerElevationCm: -2.5, rfidUid: '04:F1:M1:07', state: { undergroundLower: true },
    },
    { id: 't_6_4', x: 6, y: 4, type: 'elevated',          rotation: 90,  label: 'Schlucht-Abfahrt',        lengthCm: 24, elevationCm: 3,   rfidUid: '',            state: {} },
    { id: 't_6_5', x: 6, y: 5, type: 'curve_short_left',  rotation: 90,  label: 'Minen-Einfahrt West',     lengthCm: 19, elevationCm: 1,   rfidUid: '',            state: {} },

    // 5. Mountain Rock Island Deep Cut-Away Dark Mine (-1 -> -3 -> -4 -> -4 -> -4 -> -2.5 -> -1 cm!)
    { id: 't_7_5', x: 7, y: 5, type: 'straight',          rotation: 0,   label: 'Stollen-Abfahrt',         lengthCm: 22, elevationCm: -1,  rfidUid: '04:F1:M1:08', state: { underground: true } },
    { id: 't_8_5', x: 8, y: 5, type: 'curve_short_left',  rotation: 0,   label: 'Tiefen-Kaverne Süd',      lengthCm: 19, elevationCm: -3,  rfidUid: '',            state: { underground: true } },
    { id: 't_8_4', x: 8, y: 4, type: 'quarry_tunnel',     rotation: 90,  label: 'Tiefenmine Erzschacht',   lengthCm: 26, elevationCm: -4,  rfidUid: '04:F1:M1:09', state: { openCutaway: true } },
    { id: 't_8_3', x: 8, y: 3, type: 'curve_short_left',  rotation: 270, label: 'Kristall-Kammer',         lengthCm: 19, elevationCm: -4,  rfidUid: '',            state: { underground: true } },
    { id: 't_7_3', x: 7, y: 3, type: 'quarry_tunnel',     rotation: 0,   label: 'Tiefenmine Hauptstollen', lengthCm: 26, elevationCm: -4,  rfidUid: '04:F1:M1:10', state: { openCutaway: true } },
    // Passes W<->E at -2.5 cm directly UNDERNEATH Overpass t_6_3 (+5 cm upper = 7.5 cm separation!)
    { id: 't_5_3', x: 5, y: 3, type: 'straight',          rotation: 0,   label: 'Felsentor-Meeresbrücke',  lengthCm: 24, elevationCm: -1,  rfidUid: '',            state: { seaCauseway: true } },

    // 6. Emergence into Wonder Bay Park & Karussell-Passage
    { id: 't_4_3', x: 4, y: 3, type: 'curve_short_left',  rotation: 180, label: 'Park-Ausfahrt',           lengthCm: 19, elevationCm: 0,   rfidUid: '04:F1:M1:11', state: {} },
    { id: 't_4_4', x: 4, y: 4, type: 'straight',          rotation: 90,  label: 'Karussell-Passage',       lengthCm: 22, elevationCm: 0,   rfidUid: '',            state: {} },
  ];

  const scenery = [
    // PART 1: Small Ferris Island — Amusement Park Props strictly on SOLID island ground!
    { id: 'sc_carousel',     x: 3, y: 2, type: 'carousel',         label: 'Großes Karussell',       rotation: 0,   scale: 1.15, offsetX: -6,  offsetY: 14 },
    { id: 'sc_tent',         x: 2, y: 2, type: 'circus_tent',      label: 'Zirkus-Festzelt',        rotation: 0,   scale: 1.00, offsetX: -12, offsetY: 16 },
    { id: 'sc_stalls',       x: 2, y: 3, type: 'park_stalls',      label: 'Zuckerwatte & Ballons',  rotation: 0,   scale: 1.02, offsetX: -6,  offsetY: 4 },
    { id: 'sc_drop',         x: 3, y: 3, type: 'drop_tower',       label: 'Wonder Bay Freifallturm',rotation: 0,   scale: 1.08, offsetX: -4,  offsetY: 2 },
    { id: 'sc_park_trees_e', x: 4, y: 2, type: 'forest',           label: 'Flussufer-Parkbäume',    rotation: 0,   scale: 0.90, offsetX: 8,   offsetY: 10 },

    // PART 2: Mountain Rock Island — Firmly on Upper Mountain Ridge
    { id: 'sc_headframe',    x: 7, y: 1, type: 'mine_headframe',   label: 'Fördergerüst Tiefenmine', rotation: 0,  scale: 1.08, offsetX: -12, offsetY: 18 },
    { id: 'sc_peak_e',       x: 8, y: 1, type: 'abyss_peak',       label: 'Berg-Gipfel',            rotation: 0,   scale: 1.20, offsetX: -12, offsetY: 6 },
    { id: 'sc_crane',        x: 8, y: 2, type: 'crane',            label: 'Erz-Verladekran',        rotation: 0,   scale: 0.90, offsetX: -14, offsetY: -22 },
    { id: 'sc_forest_e',     x: 7, y: 2, type: 'forest',           label: 'Gipfel-Tannen',          rotation: 180, scale: 0.95, offsetX: -20, offsetY: -24 },
  ];

  return {
    theme: 'ferris_mine',
    builtinRev: FERRIS_MAP_REV,
    gridWidth: 10,
    gridHeight: 7,
    tiles,
    scenery,
  };
}

/**
 * Christmas Living Room Demo Map (10x8):
 * "Weihnachtsbaum im Wohnzimmer"
 * Smooth rounded oval loop using 45° curves & 45° switches around the centerpiece Christmas tree,
 * plus dedicated front charging siding and north parking spur.
 */
export function createChristmasLivingRoomTrack() {
  const tiles = [
    // South Main Loop (y = 6) with 45° switches splitting off the Charging Siding
    { id: 'x_1_6', x: 1, y: 6, type: 'curve_45_left',    rotation: 45,  label: 'Kurve Südwest',          lengthCm: 14.3, elevationCm: 0, rfidUid: '',            state: {} },
    { id: 'x_2_6', x: 2, y: 6, type: 'switch_45_right',  rotation: 0,   label: 'Weiche Ladegleis West',  lengthCm: 14.4, elevationCm: 0, rfidUid: '',            state: { branch: 'diverge' } },
    { id: 'x_3_6', x: 3, y: 6, type: 'straight',         rotation: 0,   label: 'Tannenbaum-Promenade W', lengthCm: 21.6, elevationCm: 0, rfidUid: '',            state: {} },
    { id: 'x_4_6', x: 4, y: 6, type: 'straight',         rotation: 0,   label: 'Tannenbaum-Promenade',   lengthCm: 21.6, elevationCm: 0, rfidUid: '',            state: {} },
    { id: 'x_5_6', x: 5, y: 6, type: 'crossing',         rotation: 0,   label: 'Weihnachts-Schranke',    lengthCm: 14.4, elevationCm: 0, rfidUid: '04:X1:01:02', state: { active: false, autoOpen: false } },
    { id: 'x_6_6', x: 6, y: 6, type: 'straight',         rotation: 0,   label: 'Tannenbaum-Promenade O', lengthCm: 21.6, elevationCm: 0, rfidUid: '',            state: {} },
    { id: 'x_7_6', x: 7, y: 6, type: 'switch_45_left',   rotation: 180, label: 'Weiche Ladegleis Ost',   lengthCm: 14.4, elevationCm: 0, rfidUid: '',            state: { branch: 'diverge' } },
    { id: 'x_8_6', x: 8, y: 6, type: 'curve_45_right',   rotation: 135, label: 'Kurve Südost',           lengthCm: 14.3, elevationCm: 0, rfidUid: '',            state: {} },

    // Dedicated Front Charging Siding (y = 7)
    { id: 'x_3_7', x: 3, y: 7, type: 'curve_45_right',   rotation: 180, label: 'Lade-Einfahrt West',     lengthCm: 14.3, elevationCm: 0, rfidUid: '',            state: {} },
    { id: 'x_4_7', x: 4, y: 7, type: 'charger',          rotation: 0,   label: 'Wohnzimmer-Tankstelle',  lengthCm: 21.6, elevationCm: 0, rfidUid: '04:43:D1:13:BD:2A:81', state: {} },
    { id: 'x_5_7', x: 5, y: 7, type: 'straight_short',   rotation: 0,   label: 'Ladegleis-Ausfahrt',     lengthCm: 10.8, elevationCm: 0, rfidUid: '04:X1:01:07', state: {} },
    { id: 'x_6_7', x: 6, y: 7, type: 'curve_45_left',    rotation: 0,   label: 'Lade-Ausfahrt Ost',      lengthCm: 14.3, elevationCm: 0, rfidUid: '',            state: {} },

    // East (x = 9)
    { id: 'x_9_5', x: 9, y: 5, type: 'curve_45_left',    rotation: 315, label: 'Bogen Südost Ost',       lengthCm: 14.3, elevationCm: 0, rfidUid: '',            state: {} },
    { id: 'x_9_4', x: 9, y: 4, type: 'wobbly_straight',  rotation: 90,  label: 'Wackel-Gleis Ost',       lengthCm: 21.6, elevationCm: 0, rfidUid: '04:X1:01:03', state: {} },
    { id: 'x_9_3', x: 9, y: 3, type: 'straight',         rotation: 90,  label: 'Ost-Gerade',             lengthCm: 21.6, elevationCm: 0, rfidUid: '',            state: {} },
    { id: 'x_9_2', x: 9, y: 2, type: 'curve_45_right',   rotation: 45,  label: 'Bogen Nordost Ost',      lengthCm: 14.3, elevationCm: 0, rfidUid: '',            state: {} },

    // North (y = 1) with 45° parking spur (y = 0)
    { id: 'x_8_1', x: 8, y: 1, type: 'curve_45_left',    rotation: 225, label: 'Kurve Nordost',          lengthCm: 14.3, elevationCm: 0, rfidUid: '',            state: {} },
    { id: 'x_7_1', x: 7, y: 1, type: 'straight',         rotation: 0,   label: 'Nord-Gerade Ost',        lengthCm: 21.6, elevationCm: 0, rfidUid: '04:X1:01:04', state: {} },
    { id: 'x_6_1', x: 6, y: 1, type: 'straight',         rotation: 0,   label: 'Nord-Gerade Mitte Ost',  lengthCm: 21.6, elevationCm: 0, rfidUid: '',            state: {} },
    { id: 'x_5_1', x: 5, y: 1, type: 'straight',         rotation: 0,   label: 'Nord-Gerade Mitte West', lengthCm: 21.6, elevationCm: 0, rfidUid: '04:X1:01:05', state: {} },
    { id: 'x_4_1', x: 4, y: 1, type: 'straight',         rotation: 0,   label: 'Nord-Gerade West',       lengthCm: 21.6, elevationCm: 0, rfidUid: '',            state: {} },
    { id: 'x_3_1', x: 3, y: 1, type: 'switch_45_left',   rotation: 0,   label: 'Weiche Abstellgleis',    lengthCm: 14.4, elevationCm: 0, rfidUid: '04:X1:01:06', state: { branch: 'straight' } },
    { id: 'x_4_0', x: 4, y: 0, type: 'curve_45_left',    rotation: 180, label: 'Einfahrt Parkgleis',     lengthCm: 14.3, elevationCm: 0, rfidUid: '',            state: {} },
    { id: 'x_5_0', x: 5, y: 0, type: 'construction',     rotation: 0,   label: 'Park-Prellbock',         lengthCm: 10.8, elevationCm: 0, rfidUid: '',            state: {} },
    { id: 'x_2_1', x: 2, y: 1, type: 'straight',         rotation: 0,   label: 'Nord-Zufahrt West',      lengthCm: 21.6, elevationCm: 0, rfidUid: '',            state: {} },
    { id: 'x_1_1', x: 1, y: 1, type: 'curve_45_left',    rotation: 180, label: 'Kurve Nordwest',         lengthCm: 14.3, elevationCm: 0, rfidUid: '',            state: {} },

    // West (x = 0)
    { id: 'x_0_2', x: 0, y: 2, type: 'curve_45_left',    rotation: 135, label: 'Bogen Nordwest West',    lengthCm: 14.3, elevationCm: 0, rfidUid: '',            state: {} },
    { id: 'x_0_3', x: 0, y: 3, type: 'straight',         rotation: 90,  label: 'West-Gerade Nord',       lengthCm: 21.6, elevationCm: 0, rfidUid: '',            state: {} },
    { id: 'x_0_4', x: 0, y: 4, type: 'straight',         rotation: 90,  label: 'West-Gerade Süd',        lengthCm: 21.6, elevationCm: 0, rfidUid: '',            state: {} },
    { id: 'x_0_5', x: 0, y: 5, type: 'curve_45_right',   rotation: 225, label: 'Bogen Südwest West',     lengthCm: 14.3, elevationCm: 0, rfidUid: '',            state: {} },
  ];

  const scenery = [
    { id: 'x_sc_gifts_l',    x: 2, y: 5, type: 'gift_boxes',    label: 'Geschenke West',        rotation: 0,   scale: 1.15, offsetX: -4, offsetY: -2 },
    { id: 'x_sc_gifts_r',    x: 7, y: 5, type: 'gift_boxes',    label: 'Geschenke Ost',         rotation: 90,  scale: 1.15, offsetX: 4,  offsetY: -2 },
    { id: 'x_sc_fireplace',  x: 1, y: 3, type: 'fireplace',     label: 'Wohnzimmer-Kamin',      rotation: 0,   scale: 1.25, offsetX: 6,  offsetY: 0 },
    { id: 'x_sc_sofa',       x: 8, y: 3, type: 'sofa',          label: 'Sofa-Ecke',             rotation: 0,   scale: 1.20, offsetX: -6, offsetY: 0 },
    { id: 'x_sc_festive',    x: 1, y: 4, type: 'festive_deco',  label: 'Schneemann & Lichterb.',rotation: 0,   scale: 1.15, offsetX: 6,  offsetY: 4 },
  ];

  return {
    theme: 'christmas_living_room',
    builtinRev: CHRISTMAS_MAP_REV,
    gridWidth: 10,
    gridHeight: 8,
    tiles,
    scenery,
  };
}

/**
 * Pirate Island Demo Map (11×7):
 * "Piraten-Insel & Schatzbucht"
 */
export function createPirateIslandTrack() {
  const tiles = [
    // South karst cove beach & hidden cove siding (y = 5..6)
    { id: 'p_1_5', x: 1, y: 5, type: 'curve_45_left',   rotation: 45,  label: 'Karst-Bucht West',         lengthCm: 14.3, elevationCm: 0,    rfidUid: '',            state: {} },
    { id: 'p_2_5', x: 2, y: 5, type: 'charger',         rotation: 0,   label: 'Hafen-Bucht Ladestation',  lengthCm: 21.6, elevationCm: 0,    rfidUid: '04:P1:01:01', state: {} },
    { id: 'p_3_5', x: 3, y: 5, type: 'crossing',        rotation: 0,   label: 'Strand-Schranke',          lengthCm: 14.4, elevationCm: 0,    rfidUid: '04:P1:01:02', state: { active: false, autoOpen: false } },
    { id: 'p_4_5', x: 4, y: 5, type: 'switch_45_right', rotation: 0,   label: 'Weiche Karst-Strand W',    lengthCm: 14.4, elevationCm: 0.4,  rfidUid: '',            state: { branch: 'straight' } },
    { id: 'p_5_5', x: 5, y: 5, type: 'pirate_bridge',   rotation: 0,   label: 'Bambus-Buchtsteg',         lengthCm: 21.6, elevationCm: 2.4,  rfidUid: '',            state: {} },
    { id: 'p_6_5', x: 6, y: 5, type: 'wobbly_straight', rotation: 0,   label: 'Planken-Welle',            lengthCm: 21.6, elevationCm: 1.4,  rfidUid: '04:P1:01:03', state: {} },
    { id: 'p_7_5', x: 7, y: 5, type: 'switch_45_left',  rotation: 180, label: 'Weiche Karst-Strand O',    lengthCm: 14.4, elevationCm: 0.6,  rfidUid: '',            state: { branch: 'straight' } },
    { id: 'p_5_6', x: 5, y: 6, type: 'curve_45_right',  rotation: 180, label: 'Schatzstrand-Kurve West',  lengthCm: 14.3, elevationCm: 0,    rfidUid: '',            state: {} },
    { id: 'p_6_6', x: 6, y: 6, type: 'curve_45_left',   rotation: 0,   label: 'Schatzstrand-Kurve Ost',   lengthCm: 14.3, elevationCm: 0,    rfidUid: '',            state: {} },
    { id: 'p_8_5', x: 8, y: 5, type: 'curve_45_right',  rotation: 135, label: 'Klippen-Rampe Südost',     lengthCm: 14.3, elevationCm: 1.6,  rfidUid: '',            state: {} },

    // East karst bamboo cliff climb & Skull Karst Tunnel #1 (x = 9)
    { id: 'p_9_4', x: 9, y: 4, type: 'curve_45_left',   rotation: 315, label: 'Bambus-Steilkurve Ost',    lengthCm: 14.3, elevationCm: 3.4,  rfidUid: '',            state: {} },
    { id: 'p_9_3', x: 9, y: 3, type: 'pirate_cave',     rotation: 90,  label: 'Schädel-Karsthöhle',       lengthCm: 21.6, elevationCm: 5.2,  rfidUid: '04:P1:01:04', state: {} },
    { id: 'p_9_2', x: 9, y: 2, type: 'curve_45_right',  rotation: 45,  label: 'Felswand-Ausfahrt Ost',    lengthCm: 14.3, elevationCm: 6.8,  rfidUid: '',            state: {} },

    // High Lagoon Bamboo Viaduct & S-Snake THROUGH the Central Karst Hills (y = 1 -> 2 -> 1, up to +10.2 cm!)
    { id: 'p_8_1', x: 8, y: 1, type: 'curve_45_left',   rotation: 225, label: 'Lagunen-Klippe Ost',       lengthCm: 14.3, elevationCm: 8.2,  rfidUid: '',            state: {} },
    { id: 'p_7_1', x: 7, y: 1, type: 'pirate_bridge',   rotation: 0,   label: 'Hohes Bambus-Viadukt',     lengthCm: 21.6, elevationCm: 9.6,  rfidUid: '04:P1:01:05', state: {} },
    { id: 'p_6_1', x: 6, y: 1, type: 'curve_45_left',   rotation: 180, label: 'Dschungel-Schlange Nord',  lengthCm: 14.3, elevationCm: 10.2, rfidUid: '',            state: {} },
    { id: 'p_5_2', x: 5, y: 2, type: 'curve_45_right',  rotation: 135, label: 'Baumhaus-Pass Ost',        lengthCm: 14.3, elevationCm: 9.4,  rfidUid: '',            state: {} },
    { id: 'p_4_2', x: 4, y: 2, type: 'pirate_cave',     rotation: 0,   label: 'Karst-Hügeltunnel',        lengthCm: 21.6, elevationCm: 8.6,  rfidUid: '04:P1:01:06', state: {} },
    { id: 'p_3_2', x: 3, y: 2, type: 'curve_45_right',  rotation: 180, label: 'Bambus-Schlange West',     lengthCm: 14.3, elevationCm: 7.2,  rfidUid: '',            state: {} },
    { id: 'p_2_1', x: 2, y: 1, type: 'curve_45_left',   rotation: 225, label: 'Leuchtturm-Klippe',        lengthCm: 14.3, elevationCm: 5.2,  rfidUid: '04:P1:01:07', state: {} },

    // West bamboo cliff descent (x = 0..1)
    { id: 'p_1_1', x: 1, y: 1, type: 'curve_45_left',   rotation: 180, label: 'Kap-Bambuskurve NW',       lengthCm: 14.3, elevationCm: 3.4,  rfidUid: '',            state: {} },
    { id: 'p_0_2', x: 0, y: 2, type: 'curve_45_left',   rotation: 135, label: 'Klippen-Abfahrt West',     lengthCm: 14.3, elevationCm: 2.0,  rfidUid: '',            state: {} },
    { id: 'p_0_3', x: 0, y: 3, type: 'straight',        rotation: 90,  label: 'West-Bambusgerüst',        lengthCm: 21.6, elevationCm: 0.8,  rfidUid: '',            state: {} },
    { id: 'p_0_4', x: 0, y: 4, type: 'curve_45_right',  rotation: 225, label: 'Karststrand-Zufahrt',      lengthCm: 14.3, elevationCm: 0.2,  rfidUid: '',            state: {} },
  ];

  const scenery = [
    { id: 'p_sc_treehouse_1', x: 4,  y: 3, type: 'treehouse_hill', label: 'Kapitäns-Baumhaus',   rotation: 0,   scale: 1.36, offsetX: 0,  offsetY: 8 },
    { id: 'p_sc_treehouse_2', x: 2,  y: 3, type: 'treehouse_hill', label: 'Dschungel-Baumhaus',  rotation: 90,  scale: 1.26, offsetX: 4,  offsetY: 4 },
    { id: 'p_sc_karst_n',     x: 3,  y: 1, type: 'karst_hill',     label: 'Nord-Karstfelsen',    rotation: 0,   scale: 1.32, offsetX: 6,  offsetY: 10 },
    { id: 'p_sc_karst_e',     x: 10, y: 2, type: 'karst_hill',     label: 'Ost-Karstfelsen',     rotation: 180, scale: 1.26, offsetX: -8, offsetY: 8 },
    { id: 'p_sc_skull',       x: 8,  y: 2, type: 'skull_rock',     label: 'Totenkopf-Felsen',    rotation: 0,   scale: 1.30, offsetX: -6, offsetY: 14 },
    { id: 'p_sc_ship',        x: 6,  y: 3, type: 'pirate_ship',    label: 'Piratengaleone',      rotation: 0,   scale: 1.32, offsetX: 12, offsetY: 6 },
    { id: 'p_sc_stacks',      x: 7,  y: 3, type: 'basalt_stacks',  label: 'Lagunen-Felsnadeln',  rotation: 0,   scale: 1.18, offsetX: 12, offsetY: -4 },
    { id: 'p_sc_tavern',      x: 3,  y: 4, type: 'pirate_tavern',  label: 'Schmuggler-Taverne',  rotation: 0,   scale: 1.14, offsetX: 4,  offsetY: -8 },
    { id: 'p_sc_beacon',      x: 5,  y: 3, type: 'beacon_tower',   label: 'Feuerturm-Ausguck',   rotation: 0,   scale: 1.14, offsetX: -8, offsetY: 0 },
    { id: 'p_sc_lighthouse',  x: 1,  y: 2, type: 'lighthouse',     label: 'Kap-Leuchtturm',      rotation: 0,   scale: 1.20, offsetX: 10, offsetY: 4 },
    { id: 'p_sc_treasure',    x: 8,  y: 4, type: 'treasure_chest', label: 'Goldschatz',          rotation: 0,   scale: 1.16, offsetX: -6, offsetY: 2 },
    { id: 'p_sc_camp',        x: 7,  y: 4, type: 'pirate_camp',    label: 'Piraten-Lager',       rotation: 0,   scale: 1.06, offsetX: 0,  offsetY: 4 },
    { id: 'p_sc_palm_1',      x: 1,  y: 4, type: 'palm_grove',     label: 'Karststrand-Palmen',  rotation: 0,   scale: 1.12, offsetX: 8,  offsetY: -4 },
    { id: 'p_sc_palm_2',      x: 10, y: 4, type: 'palm_grove',     label: 'Ostbucht-Palmen',     rotation: 90,  scale: 1.12, offsetX: -8, offsetY: -4 },
  ];

  return {
    theme: 'pirate_island',
    builtinRev: PIRATE_MAP_REV,
    gridWidth: 11,
    gridHeight: 7,
    tiles,
    scenery,
  };
}

/**
 * Grand Knight Castle Demo Map (10×7):
 * "Große Ritterburg & Wehrmauern" — Interlocking dual-loop gray-brick fortress with zero tunnels!
 */
export function createKnightCastleTrack() {
  const tiles = [
    // South Royal Approach & Courtyard (y = 5, 0.0 -> 3.0 cm)
    { id: 'k_1_5', x: 1, y: 5, type: 'curve_short_left',  rotation: 90,  label: 'Südwest-Eckbastion',     lengthCm: 14.1, elevationCm: 0,    rfidUid: '',            state: {} },
    { id: 'k_2_5', x: 2, y: 5, type: 'charger',           rotation: 0,   label: 'Ritter-Tankstelle',      lengthCm: 21.6, elevationCm: 0,    rfidUid: '04:K1:01:01', state: {} },
    { id: 'k_3_5', x: 3, y: 5, type: 'burgtor',           rotation: 0,   label: 'Königs-Burgtor',         lengthCm: 14.4, elevationCm: 0,    rfidUid: '04:K1:01:02', state: { active: false, autoOpen: false } },
    { id: 'k_4_5', x: 4, y: 5, type: 'station',           rotation: 0,   label: 'Burghof-Bahnhof',        lengthCm: 14.4, elevationCm: 0,    rfidUid: '04:K1:01:03', state: {} },
    { id: 'k_5_5', x: 5, y: 5, type: 'switch_45_left',    rotation: 0,   label: 'Weiche Burghof',         lengthCm: 14.4, elevationCm: 0,    rfidUid: '',            state: { branch: 'straight' } },
    { id: 'k_6_5', x: 6, y: 5, type: 'ramp',              rotation: 0,   label: 'Südost-Mauerrampe',      lengthCm: 15.8, elevationCm: 1.4,  rfidUid: '',            state: {} },
    { id: 'k_7_5', x: 7, y: 5, type: 'curve_45_left',     rotation: 0,   label: 'Bastions-Auffahrt',      lengthCm: 14.3, elevationCm: 3.0,  rfidUid: '',            state: {} },

    // East Gray-Brick Outer Wall Climb (x = 8..9, 4.6 -> 9.8 cm)
    { id: 'k_8_4', x: 8, y: 4, type: 'curve_45_right',    rotation: 315, label: 'Mauer-Terrasse Ost',     lengthCm: 14.3, elevationCm: 4.6,  rfidUid: '',            state: {} },
    { id: 'k_9_4', x: 9, y: 4, type: 'curve_short_left',  rotation: 0,   label: 'Südost-Wehrmauer',       lengthCm: 14.1, elevationCm: 6.2,  rfidUid: '',            state: {} },
    { id: 'k_9_3', x: 9, y: 3, type: 'castle_wall_track', rotation: 90,  label: 'Hohe Ost-Wehrmauer',     lengthCm: 21.6, elevationCm: 7.8,  rfidUid: '04:K1:01:04', state: {} },
    { id: 'k_9_2', x: 9, y: 2, type: 'castle_wall_track', rotation: 90,  label: 'Ost-Zinnenmauer',        lengthCm: 21.6, elevationCm: 9.2,  rfidUid: '',            state: {} },
    { id: 'k_9_1', x: 9, y: 1, type: 'curve_short_right', rotation: 0,   label: 'Nordost-Eckbastion',     lengthCm: 14.1, elevationCm: 9.8,  rfidUid: '',            state: {} },

    // North High Curtain Wall & Moat Drawbridges (y = 1, 10.2 -> 8.0 cm)
    { id: 'k_8_1', x: 8, y: 1, type: 'castle_wall_track', rotation: 0,   label: 'Nordost-Wehrgang',       lengthCm: 21.6, elevationCm: 10.2, rfidUid: '',            state: {} },
    { id: 'k_7_1', x: 7, y: 1, type: 'castle_bridge',     rotation: 0,   label: 'Burggraben-Zugbrücke O', lengthCm: 21.6, elevationCm: 10.2, rfidUid: '04:K1:01:05', state: {} },
    { id: 'k_6_1', x: 6, y: 1, type: 'castle_bridge',     rotation: 0,   label: 'Burggraben-Zugbrücke W', lengthCm: 21.6, elevationCm: 10.2, rfidUid: '',            state: {} },
    { id: 'k_5_1', x: 5, y: 1, type: 'castle_wall_track', rotation: 0,   label: 'Königsmauer Nord',       lengthCm: 21.6, elevationCm: 9.8,  rfidUid: '',            state: {} },
    { id: 'k_4_1', x: 4, y: 1, type: 'castle_wall_track', rotation: 0,   label: 'Nordwest-Wehrmauer',     lengthCm: 21.6, elevationCm: 9.2,  rfidUid: '04:K1:01:06', state: {} },
    { id: 'k_3_1', x: 3, y: 1, type: 'curve_45_left',     rotation: 180, label: 'Nordwest-Bastion',       lengthCm: 14.3, elevationCm: 8.0,  rfidUid: '',            state: {} },

    // West Gray-Brick Curtain Wall Descent (x = 1..2, 6.4 -> 0.8 cm)
    { id: 'k_2_2', x: 2, y: 2, type: 'curve_45_right',    rotation: 135, label: 'Terrassen-Mauer West',   lengthCm: 14.3, elevationCm: 6.4,  rfidUid: '',            state: {} },
    { id: 'k_1_2', x: 1, y: 2, type: 'curve_short_left',  rotation: 180, label: 'Nordwest-Eckturm',       lengthCm: 14.1, elevationCm: 4.8,  rfidUid: '',            state: {} },
    { id: 'k_1_3', x: 1, y: 3, type: 'castle_wall_track', rotation: 90,  label: 'West-Wehrmauer',         lengthCm: 21.6, elevationCm: 2.8,  rfidUid: '',            state: {} },
    { id: 'k_1_4', x: 1, y: 4, type: 'switch_45_right',   rotation: 270, label: 'Weiche Westbastion',     lengthCm: 14.4, elevationCm: 0.8,  rfidUid: '',            state: { branch: 'straight' } },

    // Inner Gray-Brick Castle-Wall Bailey Shortcut & Second Gatehouse (y = 3..4, 0.6 -> 1.8 -> 0.8 cm)
    { id: 'k_6_4', x: 6, y: 4, type: 'curve_45_left',     rotation: 315, label: 'Innenhof-Einfahrt',      lengthCm: 14.3, elevationCm: 0.6,  rfidUid: '',            state: {} },
    { id: 'k_6_3', x: 6, y: 3, type: 'curve_short_right', rotation: 0,   label: 'Waffenplatz-Kurve',      lengthCm: 14.1, elevationCm: 1.2,  rfidUid: '',            state: {} },
    { id: 'k_5_3', x: 5, y: 3, type: 'castle_wall_track', rotation: 0,   label: 'Innere Burgmauer Ost',   lengthCm: 21.6, elevationCm: 1.8,  rfidUid: '',            state: {} },
    { id: 'k_4_3', x: 4, y: 3, type: 'burgtor',           rotation: 0,   label: 'Inneres Burgtor',        lengthCm: 14.4, elevationCm: 1.8,  rfidUid: '04:K1:01:07', state: { active: false, autoOpen: false } },
    { id: 'k_3_3', x: 3, y: 3, type: 'castle_wall_track', rotation: 0,   label: 'Innere Burgmauer West',  lengthCm: 21.6, elevationCm: 1.4,  rfidUid: '',            state: {} },
    { id: 'k_2_3', x: 2, y: 3, type: 'curve_45_left',     rotation: 180, label: 'Westbastion-Abzweig',    lengthCm: 14.3, elevationCm: 0.8,  rfidUid: '',            state: {} },
  ];

  const scenery = [
    // Upper Citadel Terrace (y = 2)
    { id: 'k_sc_keep',     x: 4, y: 2, type: 'castle_keep',    label: 'Königsburg',       rotation: 0,   scale: 1.48, offsetX: 16, offsetY: 10 },
    { id: 'k_sc_wall_nw',  x: 3, y: 2, type: 'castle_wall',    label: 'Nordwest-Mauer',   rotation: 0,   scale: 1.24, offsetX: 6,  offsetY: 8 },
    { id: 'k_sc_wall_ne',  x: 6, y: 2, type: 'castle_wall',    label: 'Nordost-Mauer',    rotation: 90,  scale: 1.26, offsetX: 0,  offsetY: 8 },
    { id: 'k_sc_tower_ne', x: 7, y: 2, type: 'watchtower',     label: 'Ost-Bergfried',    rotation: 0,   scale: 1.28, offsetX: 2,  offsetY: 6 },
    { id: 'k_sc_wall_e',   x: 8, y: 2, type: 'castle_wall',    label: 'Ost-Wehrgang',     rotation: 180, scale: 1.24, offsetX: -6, offsetY: 8 },

    // East Inner Bastion (x = 7..8, y = 3..4)
    { id: 'k_sc_tower_e',  x: 8, y: 3, type: 'watchtower',     label: 'Außen-Wachturm',   rotation: 90,  scale: 1.22, offsetX: -6, offsetY: 4 },
    { id: 'k_sc_tavern',   x: 7, y: 3, type: 'medieval_house', label: 'Ritter-Schenke',   rotation: 90,  scale: 1.12, offsetX: 0,  offsetY: 6 },
    { id: 'k_sc_wall_se',  x: 7, y: 4, type: 'castle_wall',    label: 'Südost-Bastion',   rotation: 180, scale: 1.18, offsetX: 0,  offsetY: 4 },

    // Southern Castle Bailey (y = 4)
    { id: 'k_sc_wall_sw',  x: 2, y: 4, type: 'castle_wall',    label: 'Südwest-Mauer',    rotation: 0,   scale: 1.16, offsetX: 4,  offsetY: 4 },
    { id: 'k_sc_camp',     x: 3, y: 4, type: 'knight_camp',    label: 'Turnierzelt',      rotation: 0,   scale: 1.14, offsetX: 4,  offsetY: 4 },
    { id: 'k_sc_smithy',   x: 4, y: 4, type: 'medieval_house', label: 'Burg-Schmiede',    rotation: 0,   scale: 1.14, offsetX: 0,  offsetY: 4 },
    { id: 'k_sc_wall_mid', x: 5, y: 4, type: 'castle_wall',    label: 'Innenhof-Mauer',   rotation: 270, scale: 1.18, offsetX: 0,  offsetY: 4 },

    // Outer Grounds
    { id: 'k_sc_oaks_nw',     x: 0, y: 1, type: 'oak_trees',      label: 'Eichenhain West',   rotation: 0,   scale: 1.14, offsetX: 6,   offsetY: 6 },
    { id: 'k_sc_windmill_nw', x: 0, y: 2, type: 'windmill',       label: 'See-Windmühle',     rotation: 0,   scale: 1.08, offsetX: -4,  offsetY: 4 },
    { id: 'k_sc_tower_w',     x: 0, y: 3, type: 'watchtower',     label: 'West-Wachturm',     rotation: 0,   scale: 1.18, offsetX: 6,   offsetY: 4 },
    { id: 'k_sc_windmill',    x: 0, y: 4, type: 'windmill',       label: 'Burg-Windmühle',    rotation: 0,   scale: 1.14, offsetX: 4,   offsetY: 0 },
    { id: 'k_sc_oaks_w',      x: 0, y: 5, type: 'oak_trees',      label: 'Burggarten-West',   rotation: 90,  scale: 1.12, offsetX: 6,   offsetY: 18 },
    { id: 'k_sc_house_se',    x: 8, y: 5, type: 'medieval_house', label: 'Dorf-Bäckerei',     rotation: 0,   scale: 1.10, offsetX: 4,   offsetY: -4 },
    { id: 'k_sc_windmill_se', x: 9, y: 5, type: 'windmill',       label: 'Bäckerei-Windmühle',rotation: 0,   scale: 1.10, offsetX: -24, offsetY: -6 },
    { id: 'k_sc_oaks_se',     x: 7, y: 6, type: 'oak_trees',      label: 'Auenwald Süd',      rotation: 180, scale: 1.12, offsetX: 16,  offsetY: 20 },
    { id: 'k_sc_windmill_s',  x: 8, y: 6, type: 'windmill',       label: 'Südhang-Windmühle', rotation: 0,   scale: 1.04, offsetX: -24, offsetY: 22 },
  ];

  return {
    theme: 'knight_castle',
    builtinRev: KNIGHT_MAP_REV,
    gridWidth: 10,
    gridHeight: 7,
    tiles,
    scenery,
  };
}

/**
 * Alpine Hills & Mountains Demo Map (10×7):
 * "Hügel- & Bergland"
 */
export function createAlpineHillsTrack() {
  const tiles = [
    // South valley (y = 5)
    { id: 'h_1_5', x: 1, y: 5, type: 'curve_45_left',  rotation: 45,  label: 'Talsenke West',         lengthCm: 14.3, elevationCm: 0,   rfidUid: '',            state: {} },
    { id: 'h_2_5', x: 2, y: 5, type: 'charger',        rotation: 0,   label: 'Tal-Ladestation',       lengthCm: 21.6, elevationCm: 0,   rfidUid: '04:H1:01:01', state: {} },
    { id: 'h_3_5', x: 3, y: 5, type: 'station',        rotation: 0,   label: 'Almdorf-Bahnhof',       lengthCm: 14.4, elevationCm: 0,   rfidUid: '04:H1:01:02', state: {} },
    { id: 'h_4_5', x: 4, y: 5, type: 'crossing',       rotation: 0,   label: 'Alm-Schranke',          lengthCm: 14.4, elevationCm: 0,   rfidUid: '04:H1:01:03', state: { active: false, autoOpen: false } },
    { id: 'h_5_5', x: 5, y: 5, type: 'alpine_pass',    rotation: 0,   label: 'Blumenwiesen-Pass',     lengthCm: 21.6, elevationCm: 2.4,  rfidUid: '',            state: {} },
    { id: 'h_6_5', x: 6, y: 5, type: 'ramp',           rotation: 0,   label: 'Ost-Steigung',          lengthCm: 15.8, elevationCm: 4.8,  rfidUid: '',            state: {} },
    { id: 'h_7_5', x: 7, y: 5, type: 'straight',       rotation: 0,   label: 'Felsen-Anstieg',        lengthCm: 21.6, elevationCm: 7.2,  rfidUid: '',            state: {} },
    { id: 'h_8_5', x: 8, y: 5, type: 'curve_45_right', rotation: 135, label: 'Bergkurve Südost',      lengthCm: 14.3, elevationCm: 8.8,  rfidUid: '',            state: {} },

    // East climb (x = 9)
    { id: 'h_9_4', x: 9, y: 4, type: 'curve_45_left',  rotation: 315, label: 'Auffahrt Ost',          lengthCm: 14.3, elevationCm: 9.6,  rfidUid: '',            state: {} },
    { id: 'h_9_3', x: 9, y: 3, type: 'straight',       rotation: 90,  label: 'Panorama-Stecke Ost',   lengthCm: 21.6, elevationCm: 10.2, rfidUid: '',            state: {} },
    { id: 'h_9_2', x: 9, y: 2, type: 'curve_45_right', rotation: 45,  label: 'Gipfelkurve Nordost',   lengthCm: 14.3, elevationCm: 10.5, rfidUid: '',            state: {} },

    // North alpine ridge (y = 1)
    { id: 'h_8_1', x: 8, y: 1, type: 'curve_45_left',  rotation: 225, label: 'Viadukt-Einfahrt',      lengthCm: 14.3, elevationCm: 10.5, rfidUid: '',            state: {} },
    { id: 'h_7_1', x: 7, y: 1, type: 'stone_viaduct',  rotation: 0,   label: 'Alpen-Steinviadukt',    lengthCm: 21.0, elevationCm: 10.5, rfidUid: '04:H1:01:04', state: {} },
    { id: 'h_6_1', x: 6, y: 1, type: 'steel_bridge',   rotation: 0,   label: 'Schlucht-Stahlbrücke',  lengthCm: 21.6, elevationCm: 10.5, rfidUid: '04:H1:01:05', state: {} },
    { id: 'h_5_1', x: 5, y: 1, type: 'tunnel',         rotation: 0,   label: 'Alpen-Tunnel',          lengthCm: 21.6, elevationCm: 10.0, rfidUid: '04:H1:01:06', state: {} },
    { id: 'h_4_1', x: 4, y: 1, type: 'ramp',           rotation: 0,   label: 'West-Abfahrt',          lengthCm: 15.8, elevationCm: 6.6,  rfidUid: '',            state: {} },
    { id: 'h_3_1', x: 3, y: 1, type: 'alpine_pass',    rotation: 0,   label: 'Bergwiesen-Pass',       lengthCm: 21.6, elevationCm: 3.4,  rfidUid: '',            state: {} },
    { id: 'h_2_1', x: 2, y: 1, type: 'straight',       rotation: 0,   label: 'See-Ufer Nord',         lengthCm: 21.6, elevationCm: 1.2,  rfidUid: '04:H1:01:07', state: {} },
    { id: 'h_1_1', x: 1, y: 1, type: 'curve_45_left',  rotation: 180, label: 'Talsenke Nordwest',     lengthCm: 14.3, elevationCm: 0,   rfidUid: '',            state: {} },

    // West valley (x = 0)
    { id: 'h_0_2', x: 0, y: 2, type: 'curve_45_left',  rotation: 135, label: 'Waldkurve West',        lengthCm: 14.3, elevationCm: 0,   rfidUid: '',            state: {} },
    { id: 'h_0_3', x: 0, y: 3, type: 'straight',       rotation: 90,  label: 'Tannen-Tal',            lengthCm: 21.6, elevationCm: 0,   rfidUid: '',            state: {} },
    { id: 'h_0_4', x: 0, y: 4, type: 'curve_45_right', rotation: 225, label: 'Bahnhofs-Zufahrt West', lengthCm: 14.3, elevationCm: 0,   rfidUid: '',            state: {} },
  ];

  const scenery = [
    { id: 'h_sc_peak_1',    x: 4, y: 2, type: 'abyss_peak',      label: 'Alpen-Hauptmassiv',   rotation: 0,   scale: 1.38, offsetX: 16,  offsetY: 10 },
    { id: 'h_sc_peak_2',    x: 7, y: 2, type: 'abyss_peak',      label: 'Ostwand-Gipfel',      rotation: 180, scale: 1.32, offsetX: 8,   offsetY: 12 },
    { id: 'h_sc_waterfall', x: 6, y: 3, type: 'waterfall_cliff', label: 'Schlucht-Wasserfall', rotation: 0,   scale: 1.30, offsetX: 0,   offsetY: 4 },
    { id: 'h_sc_lake',      x: 2, y: 2, type: 'lake_pond',       label: 'Kristall-Bergsee',    rotation: 0,   scale: 1.22, offsetX: 22,  offsetY: 8 },
    { id: 'h_sc_hill_1',    x: 2, y: 3, type: 'green_hill',      label: 'Sonnen-Terrasse',     rotation: 180, scale: 1.28, offsetX: 0,   offsetY: 6 },
    { id: 'h_sc_hill_2',    x: 4, y: 3, type: 'green_hill',      label: 'Gipfelkreuz-Hügel',   rotation: 270, scale: 1.24, offsetX: 8,   offsetY: 8 },
    { id: 'h_sc_hill_3',    x: 8, y: 4, type: 'green_hill',      label: 'Felsen-Alm Ost',      rotation: 90,  scale: 1.18, offsetX: -8,  offsetY: -6 },
    { id: 'h_sc_village_1', x: 3, y: 4, type: 'village',         label: 'Almdorf-Chalet',      rotation: 0,   scale: 1.14, offsetX: -8,  offsetY: -4 },
    { id: 'h_sc_village_2', x: 4, y: 4, type: 'village',         label: 'Bergkapelle & Hof',   rotation: 90,  scale: 1.08, offsetX: 10,  offsetY: -6 },
    { id: 'h_sc_windmill',  x: 7, y: 4, type: 'windmill',        label: 'Tal-Windmühle',       rotation: 0,   scale: 1.08, offsetX: -12, offsetY: -6 },
    { id: 'h_sc_forest_1',  x: 1, y: 2, type: 'forest',          label: 'Hochwald Nordwest',   rotation: 0,   scale: 1.18, offsetX: 4,   offsetY: 8 },
    { id: 'h_sc_oaks_w',    x: 1, y: 4, type: 'oak_trees',       label: 'Tal-Laubwald',        rotation: 0,   scale: 1.14, offsetX: 8,   offsetY: -4 },
    { id: 'h_sc_forest_2',  x: 8, y: 3, type: 'forest',          label: 'Steilwand-Tannen',    rotation: 90,  scale: 1.18, offsetX: -6,  offsetY: 2 },
  ];

  return {
    theme: 'alpine_hills',
    builtinRev: ALPINE_MAP_REV,
    gridWidth: 10,
    gridHeight: 7,
    tiles,
    scenery,
  };
}

export const BUILTIN_MAPS = [
  {
    id: 'demo_christmas_living_room',
    name: 'Weihnachtsbaum im Wohnzimmer (10×8)',
    builtin: true,
    createTrack: createChristmasLivingRoomTrack,
  },
  {
    id: 'demo_pirate_island',
    name: 'Piraten-Insel & Schatzbucht (11×7)',
    builtin: true,
    createTrack: createPirateIslandTrack,
  },
  {
    id: 'demo_knight_castle',
    name: 'Große Ritterburg & Wehrmauern (10×7)',
    builtin: true,
    createTrack: createKnightCastleTrack,
  },
  {
    id: 'demo_alpine_hills',
    name: 'Hügel- & Bergland (10×7)',
    builtin: true,
    createTrack: createAlpineHillsTrack,
  },
  {
    id: 'demo_ferris_mine',
    name: 'Riesenrad-Insel & Tiefenmine (10×7)',
    builtin: true,
    createTrack: createFerrisMineTrack,
  },
];

export function createDefaultState() {
  const track = createChristmasLivingRoomTrack();

  // Primary Demo Train: Our Physical 2-Wagon Coal Steam Train
  // (Red chassis & driving wheels, matte black boiler & cab, gleaming brass chimney & steam dome,
  //  articulated wired drawbar coupler, and matching black/red Coal Tender!)
  const trains = [
    {
      id: 'train_1',
      name: 'Kohlezug #1',
      type: 'coal_steam',
      color: '#D84B55',
      entityPrefix: 'lok_1',
      esphomeUrl: '',
      enabled: true,
      maxCmPerSec: 28,
      physicsModel: createDefaultPhysicsModel(28),
      features: {
        steam: true,
        light: true,
        sound: true,
        battery: true,
      },
      runtimeState: {
        online: true,
        speed: 0,
        actualCmPerSec: 0,
        predictedCmPerSec: 0,
        currentGradePct: 0,
        direction: 1,
        routingMode: 'auto',
        targetTileId: '',
        holdReason: null,
        blockedByTrainName: '',
        waitingForBridge: false,
        steamMode: 'sync',
        steamPuffing: false,
        steamBurstUntil: 0,
        lightOn: true,
        lightEffect: 'Warmes Fahrlicht',
        lightBrightness: 85,
        cabinLightOn: true,
        cabinLightEffect: 'Kesselfeuer',
        hornFlashUntil: 0,
        soundOn: false,
        hornSound: 'Dampfpfeife',
        soundVolume: 60,
        returnToCharge: false,
        batteryPct: 88,
        batteryVoltage: 4.08,
        isCharging: false,
        lastRfidUid: '04:43:D1:13:BD:2A:81',
        lastRfidTileId: 'x_4_7',
        lastRfidTime: null,
        position: {
          tileId: 'x_4_7',
          entryPort: PORT.W,
          exitPort: PORT.E,
          progress: 0.5,
        },
        visualOffset: { x: 0, y: 0 },
      },
    },
  ];

  return {
    version: 4,
    activeMapId: 'demo_christmas_living_room',
    savedMaps: [],
    selectedTrainId: 'train_1',
    bridgeOpen: false,
    mapEffects: {
      ferrisSpeed: 1,
      ferrisLights: true,
      carouselRunning: true,
      mineLights: true,
      parkLights: true,
      christmasLights: true,
    },
    trains,
    track,
    settings: {
      mode: 'simulation',
      hubUrl: '',
      haUrl: 'http://homeassistant.local:8123',
      haToken: '',
      bridgeEntityId: 'binary_sensor.klappbruecke_closed',
      railwayPower: true,
      autoMode: false,
      autoCruiseSpeed: 55,
      autoChargeEnabled: true,
      lowBatteryPct: 20,
      chargeResumePct: 95,
      sleep: {
        hubDisplaySleepMin: 5,
        hubSleepOnPowerOff: true,
        trainSleepEnabled: true,
        trainIdleMinutes: 5,
        trainWakeIntervalSec: 30,
        trainSleepOnPowerOff: true,
      },
      railwayPowerEntityId: 'input_boolean.eisenbahn_power',
      autoModeEntityId: 'input_boolean.eisenbahn_automatik',
      schedule: {
        enabled: false,
        preChargeMinutes: 45,
        minSpacingBlocks: 1,
        autoSwitches: true,
        windows: [
          { enabled: true, start: '08:00', end: '09:00', days: [1, 2, 3, 4, 5, 6, 0] },
          { enabled: false, start: '16:00', end: '17:00', days: [1, 2, 3, 4, 5, 6, 0] },
        ],
      },
    },
  };
}

class StateStore {
  constructor() {
    this.state = this.load();
    this.listeners = new Set();
    this._saveTimer = null;
    this._remoteSyncFn = null;
    this.hubStatus = {
      connected: false,
      railEnabled: false,
      railReason: 'standby',
      railFault: false,
      railVoltageV: 0,
      railCurrentMa: 0,
      displaySleeping: false,
      displayScreen: 'dashboard',
      pairing: { active: false, remainingSec: 0, lastPairedName: '', lastPairedPrefix: '' },
      chargingTrainId: null,
      ip: '',
      mdns: 'eisenbahn.local',
      apMode: false,
      hubTime: '--:--',
      timeSynced: false,
      autoPhase: 'manual',
      autoSummary: '',
      chargerSlotTrainId: null,
    };
  }

  setRemoteSync(fn) {
    this._remoteSyncFn = typeof fn === 'function' ? fn : null;
  }

  updateHubStatus(patch = {}) {
    this.hubStatus = { ...this.hubStatus, ...patch };
    this.emit('hub_status_changed', this.hubStatus);
  }

  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        return this._normalize(JSON.parse(raw));
      }

      // Non-destructive migration from ANY previous versioned storage key!
      // Dynamically find all legacy keys and sort newest-first (e.g. v2_3 > v2_2 > v1_19)
      const dynamicLegacyKeys = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || k === STORAGE_KEY || k === INTEGRATION_BACKUP_KEY) continue;
        if (k.startsWith('smart_railway_control_center')) {
          const m = k.match(/_v(\d+)(?:_(\d+))?/);
          const maj = m ? Number(m[1]) : 0;
          const min = m && m[2] ? Number(m[2]) : 0;
          dynamicLegacyKeys.push({ key: k, score: maj * 1000 + min });
        }
      }
      dynamicLegacyKeys.sort((a, b) => b.score - a.score);
      const candidateKeys = [
        ...dynamicLegacyKeys.map((d) => d.key),
        ...LEGACY_STORAGE_KEYS.filter((k) => !dynamicLegacyKeys.some((d) => d.key === k)),
      ];

      for (const lKey of candidateKeys) {
        const legacyRaw = localStorage.getItem(lKey);
        if (!legacyRaw) continue;
        try {
          const legacy = JSON.parse(legacyRaw);
          if (legacy && (legacy.settings || legacy.trains || legacy.track)) {
            const migrated = this._normalize(legacy);
            // Persist immediately under the permanent key so future updates never re-migrate or lose data
            localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
            this._saveIntegrationBackup(migrated);
            return migrated;
          }
        } catch {
          // try older candidate
        }
      }

      // Fallback: restore integration settings, trains & savedMaps from backup if main state was absent
      const def = createDefaultState();
      const backupRaw = localStorage.getItem(INTEGRATION_BACKUP_KEY);
      if (backupRaw) {
        try {
          const bkp = JSON.parse(backupRaw);
          if (bkp?.settings) def.settings = { ...def.settings, ...bkp.settings };
          if (Array.isArray(bkp?.trains) && bkp.trains.length > 0) def.trains = bkp.trains;
          if (Array.isArray(bkp?.savedMaps) && bkp.savedMaps.length > 0) def.savedMaps = bkp.savedMaps;
          return this._normalize(def);
        } catch {
          // ignore corrupted backup
        }
      }
      return def;
    } catch (err) {
      console.warn('Konnte gespeicherten Zustand nicht laden, nutze Demo-Zustand:', err);
      return createDefaultState();
    }
  }

  _saveIntegrationBackup(stateObj = this.state) {
    try {
      const backup = {
        updatedAt: new Date().toISOString(),
        settings: stateObj.settings,
        trains: stateObj.trains,
        savedMaps: stateObj.savedMaps || [],
      };
      localStorage.setItem(INTEGRATION_BACKUP_KEY, JSON.stringify(backup));
    } catch {
      // ignore storage quota errors
    }
  }

  _normalize(data) {
    const def = createDefaultState();
    if (!data || !data.track || !Array.isArray(data.track.tiles)) {
      if (data?.settings) def.settings = { ...def.settings, ...data.settings };
      if (Array.isArray(data?.trains) && data.trains.length > 0) def.trains = data.trains;
      if (Array.isArray(data?.savedMaps) && data.savedMaps.length > 0) def.savedMaps = data.savedMaps;
      if (!data?.settings && !data?.trains) return def;
      data = { ...def, ...data, track: def.track };
    }

    const validMapIds = new Set([
      ...BUILTIN_MAPS.map((b) => b.id),
      ...(Array.isArray(data.savedMaps) ? data.savedMaps.map((m) => m.id) : []),
    ]);
    const activeMapId = validMapIds.has(data.activeMapId) ? data.activeMapId : 'demo_christmas_living_room';

    const merged = {
      version: 5,
      activeMapId,
      savedMaps: Array.isArray(data.savedMaps) ? data.savedMaps : [],
      selectedTrainId: data.selectedTrainId || (data.trains?.[0]?.id ?? def.selectedTrainId),
      bridgeOpen: Boolean(data.bridgeOpen),
      mapEffects: {
        ...def.mapEffects,
        ...(data.mapEffects || {}),
      },
      trains: Array.isArray(data.trains) && data.trains.length > 0 ? data.trains : def.trains,
      track: {
        theme: data.track.theme || 'ferris_mine',
        builtinRev: Number(data.track.builtinRev) || 0,
        gridWidth: Math.max(8, Math.min(24, Number(data.track.gridWidth) || 10)),
        gridHeight: Math.max(5, Math.min(18, Number(data.track.gridHeight) || 7)),
        tiles: data.track.tiles,
        scenery: Array.isArray(data.track.scenery) ? data.track.scenery : def.track.scenery,
      },
      settings: {
        ...def.settings,
        ...(data.settings || {}),
        sleep: {
          ...def.settings.sleep,
          ...(data.settings?.sleep || {}),
        },
        schedule: {
          ...def.settings.schedule,
          ...(data.settings?.schedule || {}),
          windows:
            Array.isArray(data.settings?.schedule?.windows) && data.settings.schedule.windows.length > 0
              ? data.settings.schedule.windows.slice(0, 2).map((w, idx) => ({
                  enabled: Boolean(w?.enabled),
                  start: typeof w?.start === 'string' && /^\d{2}:\d{2}$/.test(w.start) ? w.start : idx === 0 ? '08:00' : '16:00',
                  end: typeof w?.end === 'string' && /^\d{2}:\d{2}$/.test(w.end) ? w.end : idx === 0 ? '09:00' : '17:00',
                  days: Array.isArray(w?.days)
                    ? w.days.map(Number).filter((d) => d >= 0 && d <= 6)
                    : [1, 2, 3, 4, 5, 6, 0],
                }))
              : def.settings.schedule.windows,
        },
      },
    };

    // Migrate legacy operating modes ('homeassistant', 'esphome') cleanly to 'simulation'
    if (merged.settings.mode !== 'hub') {
      merged.settings.mode = 'simulation';
    }

    // Upgrade stale built-in demo layouts without touching HA settings, tokens, trains, savedMaps, or custom entities!
    const upgradeBuiltin = (fresh, prefix) => {
      const oldTiles = merged.track.tiles;
      const hwTypes = ['charger', 'crossing', 'burgtor', 'bridge', 'switch_45_left', 'switch_45_right', 'switch_y_45', 'switch_left', 'switch_right', 'switch_y'];
      for (const hType of hwTypes) {
        const oldMatches = oldTiles.filter((t) => t.type === hType);
        const normType = hType === 'switch_left' ? 'switch_45_left' : hType === 'switch_right' ? 'switch_45_right' : hType === 'switch_y' ? 'switch_y_45' : hType;
        const newMatches = fresh.tiles.filter((t) => t.type === normType);
        oldMatches.forEach((oldT, idx) => {
          const targetT = newMatches[idx] || newMatches[0];
          if (!targetT) return;
          if (oldT.haEntityId) targetT.haEntityId = oldT.haEntityId;
          if (oldT.bridgeEntityId) targetT.bridgeEntityId = oldT.bridgeEntityId;
          if (oldT.esphomeUrl) targetT.esphomeUrl = oldT.esphomeUrl;
          if (oldT.rfidUid && !String(oldT.rfidUid).startsWith(prefix)) {
            targetT.rfidUid = oldT.rfidUid;
          }
        });
      }
      merged.track = fresh;
    };
    if (merged.activeMapId === 'demo_christmas_living_room' && (merged.track.builtinRev || 0) < CHRISTMAS_MAP_REV) {
      upgradeBuiltin(createChristmasLivingRoomTrack(), '04:X1:01:');
    } else if (merged.activeMapId === 'demo_ferris_mine' && (merged.track.builtinRev || 0) < FERRIS_MAP_REV) {
      upgradeBuiltin(createFerrisMineTrack(), '04:F1:M1:');
    } else if (merged.activeMapId === 'demo_pirate_island' && (merged.track.builtinRev || 0) < PIRATE_MAP_REV) {
      upgradeBuiltin(createPirateIslandTrack(), '04:P1:01:');
    } else if (merged.activeMapId === 'demo_knight_castle' && (merged.track.builtinRev || 0) < KNIGHT_MAP_REV) {
      upgradeBuiltin(createKnightCastleTrack(), '04:K1:01:');
    } else if (merged.activeMapId === 'demo_alpine_hills' && (merged.track.builtinRev || 0) < ALPINE_MAP_REV) {
      upgradeBuiltin(createAlpineHillsTrack(), '04:H1:01:');
    }

    // Ensure every train has complete runtimeState, physicsModel & features
    for (const train of merged.trains) {
      train.enabled = train.enabled !== undefined ? Boolean(train.enabled) : true;
      train.physicsModel = normalizePhysicsModel(train.physicsModel, train.maxCmPerSec);
      train.maxCmPerSec = train.physicsModel.vMaxCmPerSec;
      train.features = {
        steam: true,
        light: true,
        sound: true,
        battery: true,
        ...(train.features || {}),
      };
      train.runtimeState = {
        online: true,
        sleeping: false,
        speed: 0,
        actualCmPerSec: 0,
        predictedCmPerSec: 0,
        currentGradePct: 0,
        direction: 1,
        routingMode: 'auto',
        targetTileId: '',
        holdReason: null,
        blockedByTrainName: '',
        waitingForBridge: false,
        waitingForRfidTileId: '',
        waitingForRfidLabel: '',
        waitingForRfidSinceMs: 0,
        waitingForSwitchTileId: '',
        waitingForSwitchLabel: '',
        waitingForCrossingTileId: '',
        waitingForCrossingLabel: '',
        resumeSpeedAfterHold: 0,
        resumeDirAfterHold: 0,
        autoChargingTriggered: false,
        steamMode: 'off',
        steamPuffing: false,
        steamBurstUntil: 0,
        lightOn: false,
        lightEffect: 'Warmes Fahrlicht',
        lightBrightness: 85,
        cabinLightOn: false,
        cabinLightEffect: 'Kesselfeuer',
        hornFlashUntil: 0,
        soundOn: false,
        hornSound: 'Dampfpfeife',
        soundVolume: 60,
        returnToCharge: false,
        batteryPct: 80,
        batteryVoltage: 4.0,
        isCharging: false,
        lastRfidUid: null,
        lastRfidTileId: null,
        lastRfidTime: null,
        position: {
          tileId: merged.track.tiles[0]?.id || null,
          entryPort: PORT.W,
          exitPort: PORT.E,
          progress: 0.5,
        },
        visualOffset: { x: 0, y: 0 },
        ...(train.runtimeState || {}),
      };
      // Reset transient runtime holds on page reload
      train.runtimeState.holdReason = null;
      train.runtimeState.waitingForRfidTileId = '';
      train.runtimeState.waitingForRfidLabel = '';
      train.runtimeState.waitingForRfidSinceMs = 0;
      train.runtimeState.waitingForSwitchTileId = '';
      train.runtimeState.waitingForSwitchLabel = '';
      train.runtimeState.waitingForCrossingTileId = '';
      train.runtimeState.waitingForCrossingLabel = '';
      train.runtimeState.resumeSpeedAfterHold = 0;
      train.runtimeState.resumeDirAfterHold = 0;
      if (merged.settings.mode !== 'simulation') {
        train.runtimeState.speed = 0;
      }
      if (!train.runtimeState.visualOffset) {
        train.runtimeState.visualOffset = { x: 0, y: 0 };
      }
      if ((Number(data.version) || 0) < 5 && train.runtimeState.position) {
        const pos = train.runtimeState.position;
        if (typeof pos.entryPort === 'number' && pos.entryPort >= 0 && pos.entryPort <= 3) {
          pos.entryPort *= 2;
        }
        if (typeof pos.exitPort === 'number' && pos.exitPort >= 0 && pos.exitPort <= 3) {
          pos.exitPort *= 2;
        }
      }
      const posTile = merged.track.tiles.find((t) => t.id === train.runtimeState.position?.tileId);
      const validPorts = posTile ? getTileWorldPorts(posTile) : [];
      if (
        !posTile ||
        !validPorts.includes(train.runtimeState.position?.entryPort) ||
        (train.runtimeState.position?.exitPort !== null && !validPorts.includes(train.runtimeState.position?.exitPort))
      ) {
        const prefId = merged.track.theme === 'christmas_living_room' ? 'x_4_7' : null;
        train.runtimeState.position = getDefaultPlacement(merged.track.tiles, prefId);
      }
    }

    this._normalizeTrack(merged.track, merged.bridgeOpen);
    return merged;
  }

  _normalizeTrack(track, bridgeOpen = false) {
    if (!track.theme) {
      track.theme = 'ferris_mine';
    }
    const legacyTileMap = {
      straight_medium: 'straight',
      straight_mini: 'straight_short',
      curve_left: 'curve_short_left',
      curve_right: 'curve_short_right',
      switch_left: 'switch_45_left',
      switch_right: 'switch_45_right',
      switch_y: 'switch_y_45',
      double_curve: 'crossing_90',
    };
    for (const tile of track.tiles) {
      if (legacyTileMap[tile.type]) {
        tile.type = legacyTileMap[tile.type];
      }
      if (!tile.state) tile.state = {};
      if (tile.elevationCm === undefined || tile.elevationCm === null || Number.isNaN(Number(tile.elevationCm))) {
        tile.elevationCm = TILE_CATALOG[tile.type]?.defaultElevationCm ?? 0;
      } else {
        tile.elevationCm = Math.max(-8, Math.min(20, Number(tile.elevationCm)));
      }
      if (tile.type === 'overpass') {
        if (tile.lowerElevationCm !== undefined && tile.lowerElevationCm !== null && !Number.isNaN(Number(tile.lowerElevationCm))) {
          tile.lowerElevationCm = Math.max(-8, Math.min(4, Number(tile.lowerElevationCm)));
        }
      }
      if (tile.type === 'bridge') {
        tile.state.open = bridgeOpen;
      }
      if (TILE_CATALOG[tile.type]?.isSwitch) {
        const br = tile.state.branch === 'diverge' ? 'diverge' : 'straight';
        tile.state.branch = br;
        tile.state.confirmedBranch = br;
        tile.state.pendingBranch = null;
        tile.state.pendingSinceMs = 0;
      }
      if (isGateTile(tile)) {
        tile.state.active = Boolean(tile.state.active);
        tile.state.autoOpen = Boolean(tile.state.autoOpen);
        tile.state.manualOverride = false;
      }
    }
    for (const sc of track.scenery || []) {
      sc.rotation = Number(sc.rotation) || 0;
      sc.scale = Math.max(0.6, Math.min(2.2, Number(sc.scale) || 1));
      if (!sc.label) sc.label = 'Deko';
    }
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(topic = 'all', payload = null) {
    for (const fn of this.listeners) {
      try {
        fn(topic, payload, this.state);
      } catch (err) {
        console.error('State listener error:', err);
      }
    }
  }

  scheduleSave() {
    if (this._saveTimer) clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => {
      this.saveNow();
    }, 300);
  }

  saveNow() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      this._saveIntegrationBackup(this.state);
    } catch (err) {
      console.warn('Speichern im localStorage fehlgeschlagen:', err);
    }
    if (this._remoteSyncFn && this.state.settings.mode === 'hub') {
      try {
        this._remoteSyncFn(this.state);
      } catch (err) {
        console.warn('Hub-Sync fehlgeschlagen:', err);
      }
    }
  }

  getSelectedTrain() {
    return (
      this.state.trains.find((t) => t.id === this.state.selectedTrainId) ||
      this.state.trains[0] ||
      null
    );
  }

  selectTrain(trainId) {
    if (this.state.trains.some((t) => t.id === trainId)) {
      this.state.selectedTrainId = trainId;
      this.scheduleSave();
      this.emit('train_selected', trainId);
    }
  }

  // ==========================================================================
  // MAP PRESETS, SAVING & DYNAMIC GRID RESIZING
  // ==========================================================================

  getMapList() {
    const custom = (this.state.savedMaps || []).map((m) => ({
      id: m.id,
      name: `${m.name} (${m.track.gridWidth}×${m.track.gridHeight})`,
      rawName: m.name,
      builtin: false,
    }));
    return [
      ...BUILTIN_MAPS.map((b) => ({ id: b.id, name: b.name, rawName: b.name, builtin: true })),
      ...custom,
    ];
  }

  saveCurrentMapAs(name) {
    const cleanName = String(name || '').trim() || `Meine Strecke ${(this.state.savedMaps?.length || 0) + 1}`;
    const mapCopy = JSON.parse(JSON.stringify(this.state.track));
    if (!Array.isArray(this.state.savedMaps)) {
      this.state.savedMaps = [];
    }
    let existing = this.state.savedMaps.find((m) => m.name.toLowerCase() === cleanName.toLowerCase());
    if (existing) {
      existing.track = mapCopy;
      existing.updatedAt = new Date().toISOString();
      this.state.activeMapId = existing.id;
    } else {
      const newEntry = {
        id: `map_${Date.now().toString(36)}`,
        name: cleanName,
        updatedAt: new Date().toISOString(),
        track: mapCopy,
      };
      this.state.savedMaps.push(newEntry);
      this.state.activeMapId = newEntry.id;
      existing = newEntry;
    }
    this.saveNow();
    this.emit('track_changed');
    return existing;
  }

  loadMapById(mapId) {
    let targetTrack = null;
    const builtin = BUILTIN_MAPS.find((b) => b.id === mapId);
    if (builtin) {
      targetTrack = builtin.createTrack();
    } else {
      const saved = (this.state.savedMaps || []).find((m) => m.id === mapId);
      if (saved && saved.track) {
        targetTrack = JSON.parse(JSON.stringify(saved.track));
      }
    }
    if (!targetTrack) return false;

    this.state.activeMapId = mapId;
    this.state.bridgeOpen = false;
    this._normalizeTrack(targetTrack, false);
    this.state.track = targetTrack;

    // Place trains cleanly onto valid distinct tiles on the loaded map
    const chargerTile = targetTrack.tiles.find((t) => t.type === 'charger') || targetTrack.tiles[0];
    const secondTile =
      targetTrack.tiles.find(
        (t) =>
          t.id !== chargerTile?.id &&
          ((Number(t.elevationCm) || 0) >= 5 || t.type === 'elevated' || t.type === 'quarry_tunnel')
      ) ||
      targetTrack.tiles.find((t) => t.id !== chargerTile?.id) ||
      targetTrack.tiles[0];

    this.state.trains.forEach((train, idx) => {
      train.runtimeState.speed = 0;
      train.runtimeState.actualCmPerSec = 0;
      train.runtimeState.predictedCmPerSec = 0;
      train.runtimeState.waitingForBridge = false;
      train.runtimeState.holdReason = null;
      const pref = idx === 0 ? chargerTile?.id : secondTile?.id;
      train.runtimeState.position = getDefaultPlacement(targetTrack.tiles, pref);
    });

    this.saveNow();
    this.emit('track_changed');
    this.emit('trains_changed');
    return true;
  }

  deleteSavedMap(mapId) {
    if (!Array.isArray(this.state.savedMaps)) return false;
    const before = this.state.savedMaps.length;
    this.state.savedMaps = this.state.savedMaps.filter((m) => m.id !== mapId);
    if (this.state.savedMaps.length === before) return false;
    if (this.state.activeMapId === mapId) {
      this.loadMapById('demo_ferris_mine');
      return true;
    }
    this.saveNow();
    this.emit('track_changed');
    return true;
  }

  resizeGrid(newWidth, newHeight) {
    let minW = 8;
    let minH = 5;
    for (const t of this.state.track.tiles) {
      minW = Math.max(minW, t.x + 1);
      minH = Math.max(minH, t.y + 1);
    }
    for (const s of this.state.track.scenery || []) {
      minW = Math.max(minW, s.x + 1);
      minH = Math.max(minH, s.y + 1);
    }

    const w = Math.max(minW, Math.min(22, Math.round(Number(newWidth) || this.state.track.gridWidth)));
    const h = Math.max(minH, Math.min(16, Math.round(Number(newHeight) || this.state.track.gridHeight)));

    this.state.track.gridWidth = w;
    this.state.track.gridHeight = h;
    this.saveNow();
    this.emit('track_changed');
    return { width: w, height: h, clampedByItems: w > Number(newWidth) || h > Number(newHeight) };
  }

  resetDemoTrackOnly() {
    const isBuiltin = BUILTIN_MAPS.some((b) => b.id === this.state.activeMapId);
    this.loadMapById(isBuiltin ? this.state.activeMapId : 'demo_ferris_mine');
  }

  factoryReset() {
    this.state = createDefaultState();
    this.saveNow();
    this.emit('all');
  }

  exportJSON() {
    return JSON.stringify(this.state, null, 2);
  }

  exportMapJSON() {
    const activeEntry = this.getMapList().find((m) => m.id === this.state.activeMapId);
    const mapName = activeEntry?.rawName || 'Stellwerk-Karte';
    const bridgeTile = this.state.track.tiles.find((t) => t.type === 'bridge' && (t.haEntityId || t.bridgeEntityId));
    const payload = {
      format: 'stellwerk_map',
      appVersion: APP_VERSION,
      name: mapName,
      exportedAt: new Date().toISOString(),
      bridgeEntityId: bridgeTile?.haEntityId || bridgeTile?.bridgeEntityId || this.state.settings.bridgeEntityId || 'binary_sensor.klappbruecke_closed',
      track: JSON.parse(JSON.stringify(this.state.track)),
    };
    return {
      filename: `${mapName.toLowerCase().replace(/[^a-z0-9äöüß_-]+/gi, '-').replace(/^-+|-+$/g, '') || 'stellwerk-karte'}.json`,
      json: JSON.stringify(payload, null, 2),
    };
  }

  importMapJSON(jsonString, fallbackName = 'Importierte Karte') {
    const parsed = JSON.parse(jsonString);
    const rawTrack = parsed?.track && Array.isArray(parsed.track.tiles)
      ? parsed.track
      : Array.isArray(parsed?.tiles)
      ? parsed
      : null;

    if (!rawTrack) {
      throw new Error('Ungültiges Karten-Format (track.tiles fehlt).');
    }

    const cleanTrack = {
      theme: rawTrack.theme || 'ferris_mine',
      gridWidth: Math.max(8, Math.min(24, Number(rawTrack.gridWidth) || 10)),
      gridHeight: Math.max(5, Math.min(18, Number(rawTrack.gridHeight) || 7)),
      tiles: JSON.parse(JSON.stringify(rawTrack.tiles)),
      scenery: Array.isArray(rawTrack.scenery) ? JSON.parse(JSON.stringify(rawTrack.scenery)) : [],
    };

    if (parsed.bridgeEntityId) {
      this.state.settings.bridgeEntityId = String(parsed.bridgeEntityId).trim();
    } else {
      const bridgeWithId = cleanTrack.tiles.find((t) => t.type === 'bridge' && (t.haEntityId || t.bridgeEntityId));
      const foundId = bridgeWithId?.haEntityId || bridgeWithId?.bridgeEntityId;
      if (foundId) {
        this.state.settings.bridgeEntityId = String(foundId).trim();
      }
    }

    this._normalizeTrack(cleanTrack, false);
    this.state.bridgeOpen = false;
    this.state.track = cleanTrack;

    const mapName = String(parsed.name || fallbackName || 'Importierte Karte')
      .replace(/\.json$/i, '')
      .trim() || 'Importierte Karte';
    const saved = this.saveCurrentMapAs(mapName);

    // Place trains cleanly onto valid tiles on the imported map
    const chargerTile = cleanTrack.tiles.find((t) => t.type === 'charger') || cleanTrack.tiles[0];
    const secondTile =
      cleanTrack.tiles.find((t) => t.type === 'elevated' || t.type === 'quarry_tunnel') ||
      cleanTrack.tiles[Math.min(1, cleanTrack.tiles.length - 1)];

    this.state.trains.forEach((train, idx) => {
      train.runtimeState.speed = 0;
      train.runtimeState.actualCmPerSec = 0;
      train.runtimeState.predictedCmPerSec = 0;
      train.runtimeState.waitingForBridge = false;
      train.runtimeState.holdReason = null;
      const pref = idx === 0 ? chargerTile?.id : secondTile?.id;
      train.runtimeState.position = getDefaultPlacement(cleanTrack.tiles, pref);
    });

    this.saveNow();
    this.emit('track_changed');
    this.emit('trains_changed');
    return saved;
  }

  importJSON(jsonString) {
    const parsed = JSON.parse(jsonString);
    if (!parsed || !parsed.track || !Array.isArray(parsed.track.tiles)) {
      throw new Error('Ungültiges Strecken-Format (track.tiles fehlt).');
    }
    this.state = this._normalize(parsed);
    this.saveNow();
    this.emit('all');
  }
}

export const store = new StateStore();
