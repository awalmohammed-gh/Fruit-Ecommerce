/**
 * The towns GreenFarm can give their own delivery price, and where they are.
 *
 * Module: configuration, used by services/deliveryFees.ts (which town an address is in, and how far apart two towns are)
 * and controllers/deliveryRateController.ts (the choices on the admin page). Regions are those of config/regions.ts.
 * Each town: its name, its latitude and longitude, then other ways people write it. The region's main town comes first: it
 * stands for the whole region when a town isn't on the list. Positions are town centres from OpenStreetMap
 * (openstreetmap.org/copyright), to about 100 metres.
 *
 * To add a town, add a line to its region. Don't rename or remove one that has a price: the price is saved under its name
 * (models/DeliveryRate.ts); add the new spelling as another way to write it instead.
 */
export interface Town { name: string; region: string; lat: number; lng: number; /** How it may be written, made simple by plain(). */ written: string[] }

type Line = [name: string, lat: number, lng: number, ...also: string[]];
const LIST: Record<string, Line[]> = {
  'Ahafo': [
    ['Goaso', 6.804, -2.517], ['Bechem', 7.088, -2.025], ['Duayaw Nkwanta', 7.172, -2.103],
    ['Kenyasi', 6.978, -2.384], ['Hwidiem', 6.934, -2.36],
  ],
  'Ashanti': [
    ['Kumasi', 6.699, -1.623], ['Obuasi', 6.212, -1.689], ['Ejisu', 6.714, -1.467],
    ['Mampong', 7.056, -1.404, 'Asante Mampong', 'Mampong Ashanti'], ['Konongo', 6.623, -1.215],
    ['Bekwai', 6.457, -1.584], ['Tafo', 6.734, -1.609], ['Suame', 6.716, -1.637], ['Bantama', 6.705, -1.635],
    ['Asokwa', 6.674, -1.603], ['Oforikrom', 6.689, -1.593], ['Kwadaso', 6.695, -1.655], ['Santasi', 6.655, -1.647],
    ['Tanoso', 6.697, -1.691], ['Ayeduase', 6.675, -1.557, 'KNUST'], ['Offinso', 6.931, -1.667],
    ['Ejura', 7.385, -1.356], ['Agogo', 6.801, -1.085], ['Tepa', 7.005, -2.164], ['Juaben', 6.816, -1.422],
  ],
  'Bono': [
    ['Sunyani', 7.338, -2.331], ['Berekum', 7.45, -2.582], ['Dormaa Ahenkro', 7.271, -2.873, 'Dormaa'],
    ['Wenchi', 7.738, -2.104], ['Sampa', 7.947, -2.695], ['Drobo', 7.585, -2.786],
  ],
  'Bono East': [
    ['Techiman', 7.585, -1.936], ['Kintampo', 8.054, -1.729], ['Nkoranza', 7.562, -1.704],
    ['Atebubu', 7.754, -0.988], ['Yeji', 8.229, -0.649],
  ],
  'Central': [
    ['Cape Coast', 5.108, -1.242], ['Kasoa', 5.533, -0.437], ['Winneba', 5.35, -0.621], ['Elmina', 5.086, -1.351],
    ['Mankessim', 5.267, -1.018], ['Swedru', 5.534, -0.701, 'Agona Swedru'],
    ['Dunkwa', 5.968, -1.787, 'Dunkwa-on-Offin'], ['Saltpond', 5.203, -1.057],
    ['Assin Fosu', 5.7, -1.277, 'Assin Foso'], ['Twifo Praso', 5.612, -1.55], ['Bawjiase', 5.684, -0.556],
    ['Budumburam', 5.522, -0.477],
  ],
  'Eastern': [
    ['Koforidua', 6.1, -0.261], ['Nsawam', 5.814, -0.346], ['Nkawkaw', 6.553, -0.77], ['Suhum', 6.036, -0.455],
    ['Aburi', 5.847, -0.175], ['Akosombo', 6.27, 0.051], ['Somanya', 6.105, -0.015],
    ['Oda', 5.903, -0.996, 'Akim Oda'], ['Kade', 6.1, -0.838], ['Begoro', 6.385, -0.376],
    ['Asamankese', 5.861, -0.658], ['Kibi', 6.166, -0.55, 'Kyebi'], ['Mpraeso', 6.597, -0.733],
    ['Krobo Odumase', 6.152, 0.019, 'Odumase Krobo'],
  ],
  'Greater Accra': [
    ['Accra', 5.557, -0.201], ['Accra Central', 5.546, -0.207, 'Makola', 'Tudu', 'Central Accra'],
    ['Tema', 5.66, -0.01, 'Tema Community'],
    ['Spintex / East Airport', 5.629, -0.09, 'Spintex', 'East Airport', 'Spintex Road', 'Baatsona'],
    ['Madina', 5.686, -0.168], ['East Legon', 5.635, -0.162],
    ['Adenta', 5.704, -0.169, 'Adentan', 'Adenta Municipality'], ['Ashaiman', 5.694, -0.03], ['Osu', 5.561, -0.182],
    ['Labone', 5.57, -0.172], ['Cantonments', 5.584, -0.169],
    ['Airport Residential', 5.605, -0.183, 'Airport Residential Area', 'Airport'], ['Achimota', 5.624, -0.228],
    ['Dansoman', 5.545, -0.268], ['Kaneshie', 5.567, -0.234], ['Lapaz', 5.607, -0.249, 'La Paz', 'Abeka Lapaz'],
    ['Teshie', 5.582, -0.114], ['Nungua', 5.601, -0.07], ['La', 5.56, -0.158, 'Labadi'], ['Sakumono', 5.625, -0.057],
    ['Haatso', 5.671, -0.203], ['Dome', 5.655, -0.233], ['Legon', 5.648, -0.196, 'University of Ghana'],
    ['Kwabenya', 5.689, -0.246], ['Ashongman', 5.703, -0.21], ['Dzorwulu', 5.612, -0.204],
    ['North Kaneshie', 5.582, -0.235], ['Weija', 5.579, -0.331], ['Gbawe', 5.585, -0.313], ['Mallam', 5.574, -0.289],
    ['Odorkor', 5.574, -0.268], ['Tesano', 5.601, -0.226], ['Amasaman', 5.703, -0.299], ['Pokuase', 5.689, -0.283],
    ['Oyarifa', 5.744, -0.176], ['Dodowa', 5.88, -0.105], ['Prampram', 5.715, 0.106],
    ['Ada Foah', 5.782, 0.633, 'Ada'], ['Kpone', 5.69, 0.057], ['Afienya', 5.798, 0.005], ['Ofankor', 5.664, -0.265],
    ['Circle', 5.569, -0.215, 'Kwame Nkrumah Circle'], ['Nima', 5.582, -0.199], ['Asylum Down', 5.568, -0.208],
    ['Ridge', 5.557, -0.196], ['Mamprobi', 5.535, -0.243], ['Korle Bu', 5.542, -0.232], ['Bortianor', 5.508, -0.336],
    ['McCarthy Hill', 5.565, -0.299, 'Mccarthy Hill'],
  ],
  'North East': [
    ['Nalerigu', 10.526, -0.37], ['Walewale', 10.348, -0.802], ['Gambaga', 10.531, -0.438],
    ['Chereponi', 10.139, 0.29], ['Bunkpurugu', 10.519, 0.096],
  ],
  'Northern': [
    ['Tamale', 9.405, -0.842], ['Yendi', 9.447, -0.004], ['Savelugu', 9.626, -0.826], ['Bimbilla', 8.859, 0.056],
    ['Tolon', 9.432, -1.067], ['Gushegu', 9.919, -0.216], ['Karaga', 9.927, -0.432],
  ],
  'Oti': [
    ['Dambai', 8.068, 0.179], ['Nkwanta', 8.263, 0.521], ['Jasikan', 7.411, 0.471], ['Kadjebi', 7.526, 0.476],
    ['Kete Krachi', 7.798, -0.049, 'Kete-Krachi'],
  ],
  'Savannah': [
    ['Damongo', 9.085, -1.82], ['Bole', 9.032, -2.49], ['Salaga', 8.551, -0.52], ['Buipe', 8.789, -1.468],
    ['Sawla', 9.273, -2.414],
  ],
  'Upper East': [
    ['Bolgatanga', 10.785, -0.849, 'Bolga'], ['Bawku', 11.061, -0.242], ['Navrongo', 10.893, -1.088],
    ['Paga', 10.97, -1.102], ['Zebilla', 10.94, -0.483], ['Sandema', 10.735, -1.287],
  ],
  'Upper West': [
    ['Wa', 10.062, -2.505], ['Lawra', 10.643, -2.893], ['Tumu', 10.913, -1.914], ['Nandom', 10.852, -2.76],
    ['Jirapa', 10.537, -2.701],
  ],
  'Volta': [
    ['Ho', 6.613, 0.469], ['Hohoe', 7.153, 0.478], ['Keta', 5.922, 0.991], ['Aflao', 6.116, 1.191],
    ['Kpando', 6.997, 0.294], ['Sogakope', 5.999, 0.595], ['Anloga', 5.794, 0.898], ['Akatsi', 6.131, 0.798],
    ['Denu', 6.101, 1.148], ['Peki', 6.523, 0.227],
  ],
  'Western': [
    ['Takoradi', 4.898, -1.76, 'Sekondi-Takoradi'], ['Sekondi', 4.934, -1.714], ['Tarkwa', 5.311, -1.992],
    ['Axim', 4.865, -2.242], ['Prestea', 5.434, -2.142], ['Half Assini', 5.051, -2.885], ['Elubo', 5.289, -2.773],
    ['Shama', 5.01, -1.629], ['Bogoso', 5.569, -2.005],
  ],
  'Western North': [
    ['Sefwi Wiawso', 6.205, -2.488, 'Wiawso'], ['Bibiani', 6.453, -2.315], ['Enchi', 5.823, -2.824],
    ['Juaboso', 6.342, -2.824], ['Sefwi Bekwai', 6.195, -2.323],
  ],
};

/** A place name without capitals, dots or extra spaces, so "  MADINA. " and "Madina" are the same. */
const plain = (text: string) => text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();
/** The parts of what someone typed: "Madina, Accra" is Madina and Accra; "Spintex / East Airport" is both names. */
const parts = (text: string) => text.split(/[,;/()]|\s-\s/).map(plain).filter(Boolean);

const towns: Record<string, Town[]> = Object.fromEntries(Object.entries(LIST).map(([region, lines]) => [region,
  lines.map(([name, lat, lng, ...also]) => ({ name, region, lat, lng, written: [name, ...also].flatMap((text) => [plain(text), ...parts(text)]) }))]));

/** The names of each region's towns, the main one first and the others from A to Z, for the admin page's choices. */
export const townNames: Record<string, string[]> = Object.fromEntries(Object.entries(towns).map(([region, [main, ...others]]) =>
  [region, [main!.name, ...others.map((town) => town.name).sort((a, b) => a.localeCompare(b))]]));

/** The region's main town. Every region has one. */
export const mainTown = (region: string): Town => towns[region]![0]!;
/** The town with exactly this name on the list, or null. */
export const townNamed = (region: string, name: string): Town | null => towns[region]?.find((town) => town.name === name) ?? null;

/**
 * The town an address is in, from what the customer typed as their town; null when it isn't on the list. Only whole names
 * count. When several are named ("Madina, Accra"), the main town is the last choice, because people add it to be clear.
 */
export function townOf(region: string, typed: string | null | undefined): Town | null {
  const names = typed ? [plain(typed), ...parts(typed)] : [];
  const found = names.map((name) => towns[region]?.find((town) => town.written.includes(name))).filter((town) => !!town);
  return found.find((town) => town !== mainTown(region)) ?? found[0] ?? null;
}

/** Roads are longer than a straight line: about a third, a usual figure. */
const ROAD = 1.3;
const EARTH_KM = 6371;
/** About how many whole kilometres it is by road between two towns, at least 1. An estimate, not a planned route. */
export function roadKm(from: Town, to: Town) {
  const angle = (degrees: number) => degrees * Math.PI / 180;
  const [north, east] = [angle(to.lat - from.lat), angle(to.lng - from.lng)];
  const half = Math.sin(north / 2) ** 2 + Math.cos(angle(from.lat)) * Math.cos(angle(to.lat)) * Math.sin(east / 2) ** 2;
  return Math.max(1, Math.round(2 * EARTH_KM * Math.asin(Math.sqrt(half)) * ROAD));
}
