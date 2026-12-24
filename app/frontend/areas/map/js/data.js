/*
 Websocket / ATIS / Units reference (developer notes)

 Event types sent/received via the 24Data websocket:
    - "ACFT_DATA": AircraftData from the ATC 24 main server.
    - "EVENT_ACFT_DATA": AircraftData from the ATC 24 event server.
    - "FLIGHT_PLAN": Stream of submitted FlightPlan objects for ATC 24 main server.
    - "EVENT_FLIGHT_PLAN": Stream of submitted FlightPlan objects for the ATC 24 event server.
    - "CONTROLLERS": Position[] claimed by controllers in #online-atc.
    - "ATIS": ATIS object for an airport when it's been updated.

 ATIS payload notes (common fields the frontend expects):
    - `airport` (ICAO string), `letter` (designator), `content` (string),
        `lines` (array of strings), `editor` (username), and optional fields
        like `chart`, `chart_link`, `chart_url`, `link`, or `charts`.
    - The frontend `beautifyAtis()` looks for several of these keys and will
        render a "View Chart" link when `chart`, `chart_link`, `chart_url`,
        `chartlink`, `link` or `charts[0]` is present.

 Example ATIS object:
    {
        "airport": "ISAU",
        "letter": "T",
        "content": "ISAU ATIS INFO T TIME 1922Z\n...",
        "lines": ["ISAU ATIS INFO T TIME 1922Z", "DEP RWY 26 ARR RWY 26", "..."],
        "editor": "PTC_Helper"
    }

 Aircraft / game units reference:
    - In-game approximate: 1 knot = 0.5442765 studs/sec (note: not exact)
    - Alternate conversion used in parts of the codebase: 1 knot = 0.918650795 studs/sec
        (1 stud = 0.56 metres — use with caution; values in the repo contain approximations)
    - Conversion used to convert game knots to real knots: real_knots = game_knots * 0.592172785
    - Approximate: 3307.14286 studs = 1 Nautical Mile

 Additional notes:
    - `ACFT_DATA` messages from 24Data contain fields like `heading`, `altitude`,
        `playerName`, `position:{x,y}`, `speed`, `groundSpeed`, and `isOnGround`.
    - The server code occasionally applies a linear slow-down to aircraft
        dependent on altitude above 2,000 ft to increase cruise time; this
        affects reported `groundSpeed` but not the `speed` field uniformly.

 These comments are for developer convenience and should help when mapping
 websocket payloads to UI behaviors (e.g. showing chart links from ATIS).
*/

const airportList = [
  // Rockford
  {
    name: "IRFD",
    airport: "Greater Rockford Intl",
    island: "Greater Rockford",
    airspace: "Greater Rockford",
    px: 6844.02, py: 9947, size: 32, type: "aprt.serv.twr",
    runways: [
      {
        name: "25L/07R",
        aliases: ["25L", "07R"],
        // length: 2500,
        heading: "25_",
        elevation: 0,
        endpoints: [{ x: 1792.86, y: 2651.78 }, { x: 1868.15, y: 2619.48 }],
        ils: {
          sides: {
            "25L": {
              loc: {
                freq: 110.30,
                // areaDistance: how far back the LOC intercept area extends (set per runway)
                areaDistance: 3000,
                // coords: list of map points (x/y) to navigate to before the final lineup
                coords: [ { x: 1600, y: 2680 }, { x: 1700, y: 2660 } ]
              },
              gs: {
                // angle: 3.0, // glideslope angle kept as comment; use waypoints below instead
                decisionHeight: 200,
                selectable: true,
                // waypoints: array of points with altitude to define the glideslope path
                waypoints: [ { x: 1700, y: 2660, alt: 1200 }, { x: 1800, y: 2650, alt: 600 } ]
              }
            },
            "07R": {
              loc: {
                freq: 110.30,
                areaDistance: 3000,
                coords: [ { x: 1900, y: 2600 }, { x: 1850, y: 2620 } ]
              },
              gs: {
                decisionHeight: 200,
                selectable: false,
                waypoints: [ { x: 1850, y: 2620, alt: 1200 }, { x: 1790, y: 2630, alt: 600 } ]
              }
            }
          }
        }
      },
      {
        name: "25C/07C",
        aliases: ["25C", "07C"],
        // length: 2400,
        heading: "25_",
        elevation: 0,
        endpoints: [{ x: null, y: null }, { x: null, y: null }],
        ils: {
          sides: {
            "25C": {
              loc: { freq: 110.35, areaDistance: 3000, coords: [] },
              gs: { decisionHeight: 200, selectable: true, waypoints: [] }
            },
            "07C": {
              loc: { freq: 110.35, areaDistance: 3000, coords: [] },
              gs: { decisionHeight: 200, selectable: false, waypoints: [] }
            }
          }
        }
      },
      {
        name: "25R/07L",
        aliases: ["25R", "07L"],
        // length: 2300,
        heading: "25_",
        elevation: 0,
        endpoints: [{ x: null, y: null }, { x: null, y: null }],
        ils: {
          sides: {
            "25R": { loc: { freq: 110.40, areaDistance: 3000, coords: [] }, gs: { decisionHeight: 200, selectable: true, waypoints: [] } },
            "07L": { loc: { freq: 110.40, areaDistance: 3000, coords: [] }, gs: { decisionHeight: 200, selectable: false, waypoints: [] } }
          }
        }
      }
    ],
    taxiways: [
      { name: "A", nodes: [{ x: 6844, y: 9947 }, { x: 6900, y: 9950 }] },
      { name: "B", nodes: [{ x: 6788, y: 9944 }, { x: 6844, y: 9947 }] }
    ]
  },
  {
    name: "IMLR", airport: "Mellor Airport", island: "Rockford", airspace: "Greater Rockford", px: 4510.23, py: 9082.34, size: 32, type: "aprt.serv.twr",
    runways: [
      {
        name: "18/36",
        aliases: ["18", "36"],
        length: 1800,
        width: 30,
        heading: 180,
        elevation: 420,
        endpoints: [
          { x: null, y: null },
          { x: null, y: null }
        ],
        ils: {
          sides: {
            "18": {
              glideslope: 3.0,
              decisionHeight: 250,
              selectable: true,
              locFreq: 109.80,
              ilsCoord: { x: null, y: null }
            },
            "36": {
              glideslope: 3.0,
              decisionHeight: 250,
              selectable: false,
              locFreq: 109.80,
              ilsCoord: { x: null, y: null }
            }
          }
        }
      }
    ],
    taxiways: [
      { name: "A", nodes: [{ x: 4510, y: 9082 }, { x: 4510, y: 9182 }] }
    ]
  },
  {
    name: "ITRC", airport: "Training Centre", island: "Rockford", px: 7040.13, py: 11408.45, size: 32, type: "aprt",
    runways: [
      {
        name: "09/27",
        aliases: ["09", "27"],
        length: 1200,
        width: 25,
        heading: 90,
        elevation: 710,
        endpoints: [{ x: null, y: null }, { x: null, y: null }],
        ils: {
          sides: {
            "09": { glideslope: 3.0, decisionHeight: 250, selectable: false, locFreq: 111.10, ilsCoord: { x: null, y: null } },
            "27": { glideslope: 3.0, decisionHeight: 250, selectable: false, locFreq: 111.10, ilsCoord: { x: null, y: null } }
          }
        }
      }
    ],
    taxiways: []
  },
  {
    name: "IGAR", airport: "Air Base Garry", island: "Rockford", px: 5001.56, py: 10434.38, size: 32, type: "aprt.mltry.twr",
    runways: [
      {
        name: "09/27",
        aliases: ["09", "27"],
        length: 3200,
        width: 45,
        heading: 90,
        elevation: 680,
        endpoints: [{ x: null, y: null }, { x: null, y: null }],
        ils: {
          sides: {
            "09": { glideslope: 3.0, decisionHeight: 200, selectable: true, locFreq: 112.50, ilsCoord: { x: null, y: null } },
            "27": { glideslope: 3.0, decisionHeight: 200, selectable: false, locFreq: 112.50, ilsCoord: { x: null, y: null } }
          }
        }
      }
    ],
    taxiways: []
  },
  {
    name: "IBLT", airport: "Boltic Airfield", island: "Rockford", px: 5698.83, py: 9500.39, size: 32, type: "aprt.priv.twr",
    runways: [
      {
        name: "06/24",
        aliases: ["06", "24"],
        length: 900,
        width: 20,
        heading: 60,
        elevation: 450,
        endpoints: [{ x: null, y: null }, { x: null, y: null }],
        ils: { sides: {} }
      }
    ],
    taxiways: []
  },
  {
    name: "OWO", airport: "Waterloo", island: "greater rockford", px: 6375, py: 8871.88, size: 32, type: "aprt.seabase",
    runways: [],
    taxiways: []
  },
  {
    name: "RFDCG", airport: "Rockford Coast Guard", island: "greater rockford", px: 5574.54, py: 10166.87, size: 32, type: "aprt.seabase",
    runways: [],
    taxiways: []
  },
  {
    name: "RFDRB", airport: "Rockford Roadbase", island: "greater rockford", px: 6103.77, py: 9981.25, size: 32, type: "aprt.priv",
    runways: [],
    taxiways: []
  },

  // Grindavik
  { name: "IKFL", airport: "Keflavik Airport", island: "Grindavik", px: 876.56, py: 6682.62, size: 32, type: "aprt.serv.twr" },
  { name: "ITEY", airport: "Pingeyri Airport", island: "Grindavik", px: 1168.13, py: 5490.13, size: 32, type: "aprt.serv.twr" },
  { name: "TVO", airport: "Grindavik Seabase", island: "Grindavik", px: 1031.93, py: 6777.18, size: 32, type: "aprt.seabase" },
  { name: "GRVCG", airport: "Grindavik Coast Guard", island: "Grindavik", px: 1009.63, py: 6267.56, size: 32, type: "aprt.seabase" },

  // Sauthemptona
  { name: "ISAU", airport: "Sauthemptona Airport", island: "Sauthemptona", px: 622.66, py: 10986.33, size: 32, type: "aprt.serv.twr" },
  { name: "OILRIG", airport: "North Sea Oil Rig", island: "Sauthemptona", px: 1370.56, py: 9110.64, size: 32, type: "aprt.seabase" },

  // Cyprus
  { name: "IHEN", airport: "Henstridge Airfield", island: "Cyprus", px: 9957.5, py: 13120.7, size: 32, type: "aprt.priv" },
  { name: "IIAB", airport: "Island International Air Base", island: "Cyprus", px: 10857.81, py: 12953.13, size: 32, type: "aprt.mltry.twr" },
  { name: "ILAR", airport: "Larnaca International Airport", island: "Cyprus", px: 10651.9, py: 11682.73, size: 32, type: "aprt.serv.twr" },
  { name: "IPAP", airport: "Paphos International Airport", island: "Cyprus", px: 12044.53, py: 12087.11, size: 32, type: "aprt.serv.twr" },
  { name: "IBAR", airport: "Barra Airport", island: "Cyprus", px: 11507.42, py: 12550.39, size: 32, type: "aprt.serv.twr" },

  // Skopelos
  { name: "ISKP", airport: "Skopelos Airport", island: "Skopelos", px: 11196.59, py: 8865.9, size: 32, type: "aprt.serv.twr" },

  // Izolirani
  { name: "IZOL", airport: "Izolirani International Airport", island: "Izolirani", px: 14189.06, py: 7529.69, size: 32, type: "aprt.serv.twr" },
  { name: "ISCM", airport: "RAF Scampton", island: "Izolirani", px: 12846.88, py: 6234.38, size: 32, type: "aprt.mltry.twr" },
  { name: "IZOCG", airport: "Izolirani Coast Guard", island: "Izolirani", px: 13182.29, py: 7488.36, size: 32, type: "aprt.seabase" },
  { name: "IJAF", airport: "Al Najaf Airfield", island: "Izolirani", px: 14351.56, py: 6953.13, size: 32, type: "aprt.priv.twr" },
  { name: "IZORB", airport: "Izolirani Roadbase", island: "Izolirani", px: 13669.53, py: 6791.02, size: 32, type: "aprt.priv" },

  // Saint Barts
  { name: "IBTH", airport: "Saint Barthelemy Airport", island: "Saint Barts", px: 8238.9, py: 6231.38, size: 32, type: "aprt.serv.twr" },

  // Perth
  { name: "IPPH", airport: "Perth International Airport", island: "Perth", px: 9914.96, py: 3802.91, size: 32, type: "aprt.serv.twr" },
  { name: "ILKL", airport: "Lukla Airport", island: "Perth", px: 10748.02, py: 4428.26, size: 32, type: "aprt.serv.twr" },
  { name: "SHV", airport: "Perth Seabase", island: "Perth", px: 10942.48, py: 3763.13, size: 32, type: "aprt.seabase" },
  { name: "PERCG", airport: "Perth Coast Guard", island: "Perth", px: 10449.78, py: 4719.87, size: 32, type: "aprt.seabase" },

  // Orenji
  { name: "ITKO", airport: "Tokyo International Airport", island: "Orenji", px: 6266.73, py: 2127.95, size: 32, type: "aprt.serv.twr" },
  { name: "ORNCG", airport: "Tokyo Coast Guard", island: "Orenji", px: 5705.74, py: 1533.54, size: 32, type: "aprt.seabase" },
  { name: "ORNRB", airport: "Tokyo Roadbase", island: "Orenji", px: 5907.66, py: 967.85, size: 32, type: "aprt.priv" },
  { name: "IDCS", airport: "Saba Airport", island: "Orenji", px: 6651.22, py: 190.03, size: 32, type: "aprt.priv" },
  { name: "IBRD", airport: "Bird Island Airfield", island: "Orenji", px: 7145.6, py: 1015.5, size: 32, type: "aprt.twr" }
]

//EACH IS NOT MATHEMATICALL ACCURATE, ONLY USED BY INKSCAPE! + NOT ALL MAY BE ACCURATE - NEED TO CHECK IF THE SLOPES ACTUALLY LIKE MATH RIGHT FOR COORDS
const SECTOR_DEFS = [
  {
    id: "Rockford", //IRCC
    centerline: [
      { px: 3875.07, py: 14342.69 }, //inf
      { px: 3875.07, py: 11538.69 },
      { px: 2773.59, py: 10409.15 },
      { px: 2773.59, py: 7543.93 },
      { px: 3938.98, py: 6541 },
      { px: 8409.64, py: 7839.02 },
      { px: 9015.79, py: 9000.79 },
      { px: 9280.26, py: 9961.56 },
      { px: 9467.95, py: 11081.08 },
      { px: 7740.79, py: 11983.03 },
      { px: 7740.79, py: 14342.69 }, //inf
    ],
    width: 400,
    color: "#000000" // black
  },
  {
    id: "SAUTHEMPTONA", //ISCC
    centerline: [
      { px: 3875.07, py: 14342.69 }, //inf
      { px: 3875.07, py: 11538.69 },
      { px: 2773.59, py: 10409.15 },
      { px: 2773.59, py: 9882.96 },
      { px: 735.87, py: 9071.9 },
      { px: -1260.51, py: 8863.33 }, //inf
    ],
    width: 400,
    color: "#000000" // black
  },
  {
    id: "GRINDAVIK", //IGCC
    centerline: [
      { px: 3124.38, py: -107.58 }, //inf
      { px: 4607.06, py: 4953.17 },
      { px: 3938.98, py: 6541 },
      { px: 2773.59, py: 7543.93 },
      { px: 2773.59, py: 9882.96 },
      { px: 735.87, py: 9071.9 },
      { px: -1260.51, py: 8863.33 }, //inf
    ],
    width: 400,
    color: "#000000" // black
  },
  {
    id: "SAINT BARTHELEMY", //ISCC
    centerline: [
      { px: 3938.98, py: 6541 },
      { px: 8409.64, py: 7839.02 },
      { px: 9015.79, py: 9000.79 },
      { px: 9280.26, py: 9961.56 },
      { px: 9340.4, py: 10343.66 },
      { px: 12336.16, py: 9494.75 },
      { px: 12143.22, py: 9307.66 },
      { px: 12097.62, py: 8374.56 },
      { px: 12393.46, py: 8026.1 },
      { px: 12443.74, py: 7634.39 },
      { px: 11405.39, py: 7542.01 },
      { px: 10394.82, py: 7907.73 },
      { px: 10672.63, py: 6836.17 },
      { px: 9849.05, py: 6115.46 },
      { px: 9398.87, py: 4688.91 },
      { px: 8706.64, py: 4354.49 },
      { px: 4856.12, py: 4354.49 },
    ],
    width: 400,
    color: "#000000" // black
  },
  {
    id: "ORENJI", //IOCC
    centerline: [
      { px: 3124.38, py: -107.58 }, //inf
      { px: 4607.06, py: 4953.17 },
      { px: 4856.12, py: 4354.49 },
      { px: 8706.64, py: 4354.49 },
      { px: 8706.64, py: -107.58 }, //inf
    ],
    width: 400,
    color: "#000000" // black
  },
  {
    id: "PERTH", //IPCC
    centerline: [
      { px: 8706.64, py: -107.58 }, //inf
      { px: 8706.64, py: 4354.49 },
      { px: 9398.87, py: 4688.91 },
      { px: 9849.05, py: 6115.46 },
      { px: 10674.28, py: 5683.58 },
      { px: 11843.41, py: 5683.58 },
      { px: 13103.49, py: 4799.71 },
      { px: 14314.79, py: 4225.07 },
      { px: 16229.71, py: 4274.67 }, //inf
    ],
    width: 400,
    color: "#000000" // black
  },
  {
    id: "CYPRUS", // ICCC
    centerline: [
      { px: 16242.11, py: 10743.74 }, //inf
      { px: 12938.35, py: 10045.49 },
      { px: 12336.16, py: 9494.75 },
      { px: 9340.4, py: 10343.66 },
      { px: 9467.95, py: 11081.08 },
      { px: 7740.79, py: 11983.03 },
      { px: 7740.79, py: 14342.69 }, //inf
    ],
    width: 400,
    color: "#000000" // black
  },
  {
    id: "IZOLIRANI", //IZCC
    centerline: [
      { px: 16242.11, py: 10743.74 }, //inf
      { px: 12938.35, py: 10045.49 },
      { px: 12143.22, py: 9307.66 },
      { px: 12097.62, py: 8374.56 },
      { px: 12393.46, py: 8026.1 },
      { px: 12443.74, py: 7634.39 },
      { px: 11405.39, py: 7542.01 },
      { px: 10394.82, py: 7907.73 },
      { px: 10672.63, py: 6836.17 },
      { px: 9849.05, py: 6115.46 },
      { px: 10674.28, py: 5683.58 },
      { px: 11843.41, py: 5683.58 },
      { px: 13103.49, py: 4799.71 },
      { px: 14314.79, py: 4225.07 },
      { px: 16229.71, py: 4274.67 }, //inf
    ],
    width: 400,
    color: "#000000" // black
  }
];

window.SECTOR_DEFS = SECTOR_DEFS;

const AIRLINE_MAP = {
  'Aer Lingus': { icao: 'EIN', radio: 'Shamrock', ingame: 'Shamrock' },
  'Aeroflot': { icao: 'AFL', radio: 'Aeroflot', ingame: 'AEROFLOT' },
  'Air Canada': { icao: 'ACA', radio: 'Air Canada', ingame: 'Air Canadian' },
  'Air Baltic': { icao: 'BTI', radio: 'Air Baltic', ingame: 'AirBalistic' },
  'Air New Zealand': { icao: 'ANZ', radio: 'New Zealand', ingame: 'OldZealand' },
  'American Airlines': { icao: 'AAL', radio: 'American', ingame: 'Americano' },
  'Antonov Airlines': { icao: 'ADB', radio: 'Antonov Bureau', ingame: 'Antonov Bureau' },
  'Azul': { icao: 'AZU', radio: 'Azul', ingame: 'Azol' },
  'Delta': { icao: 'DAL', radio: 'Delta', ingame: 'Belta' },
  'Air France': { icao: 'AFR', radio: 'Air France', ingame: 'AirFrans' },
  'Yeti Airlines': { icao: 'NYT', radio: 'Yeti Airlines', ingame: 'BetiAirlines' },
  'Wizz Air': { icao: 'WZZ', radio: 'Wizz Air', ingame: 'BizzAir' },
  'Swiss': { icao: 'SWR', radio: 'Swiss', ingame: 'Bliss' },
  'British Airways': { icao: 'BAW', radio: 'Speedbird', ingame: 'Speedbird' },
  'Ryanair': { icao: 'RYR', radio: 'Ryanair', ingame: 'Byanair' },
  'Cathay Pacific': { icao: 'CPA', radio: 'Cathay', ingame: 'Cafey' },
  'Cebu Pacific': { icao: 'CEB', radio: 'Cebu Air', ingame: 'CEDU AIR' },
  'Pan Am': { icao: 'PAA', radio: 'Clipper', ingame: 'Clipper' },
  'Condor': { icao: 'CFG', radio: 'Condor', ingame: 'Doncor' },
  'Emirates': { icao: 'UAE', radio: 'Emirates', ingame: 'Emarates' },
  'Flybe': { icao: 'BEE', radio: 'Jersey', ingame: 'Flybee' },
  'EasyJet': { icao: 'EZY', radio: 'Easy', ingame: 'Hard' },
  'Iberia': { icao: 'IBE', radio: 'Iberia', ingame: 'Ideria' },
  'JetBlue': { icao: 'JBU', radio: 'Jet Blue', ingame: 'JetBloo' },
  'Jet2': { icao: 'EXS', radio: 'Channex', ingame: 'Channex' },
  'KLM': { icao: 'KLM', radio: 'KLM', ingame: 'KLN' },
  'Korean Air': { icao: 'KAL', radio: 'Korean Air', ingame: 'KoreenAir' },
  'Korean Air Cargo': { icao: 'KAL', radio: 'Korean Air', ingame: 'KoreenAir' },
  'LOT Polish Airlines': { icao: 'LOT', radio: 'LOT', ingame: 'PolKot' },
  'Lufthansa': { icao: 'DLH', radio: 'Lufthansa', ingame: 'Lifthansa' },
  'TUI': { icao: 'TOM', radio: 'Tomjet', ingame: 'Lui' },
  'Southwest': { icao: 'SWA', radio: 'Southwest', ingame: 'Northeast' },
  'Qantas': { icao: 'QFA', radio: 'Qantas', ingame: 'Oantas' },
  'Qatar': { icao: 'QTR', radio: 'Qatari', ingame: 'Oatar' },
  'United Airlines': { icao: 'UAL', radio: 'United', ingame: 'Reunited' },
  'Scandinavian Airlines': { icao: 'SAS', radio: 'Scandinavian', ingame: 'Scandialien' },
  'Singapore Airlines': { icao: 'SIA', radio: 'Singapore', ingame: 'Singadoor' },
  'Spirit': { icao: 'NKS', radio: 'Spirit Wings', ingame: 'Sprit Wings' },
  'UPS': { icao: 'UPS', radio: 'UPS', ingame: 'Sus' },
  'FedEx': { icao: 'FDX', radio: 'FedEx', ingame: 'Tedex' },
  'Thai Airways': { icao: 'THA', radio: 'Thai', ingame: 'Thay' },
  'Turkish Airlines': { icao: 'THY', radio: 'Turkish', ingame: 'Turkey' },
  'DHL': { icao: 'DHK', radio: 'DHL', ingame: 'Worldstar' },
};


// Expose AIRLINE_MAP globally for index.js and other scripts
window.AIRLINE_MAP = AIRLINE_MAP;

const Tiles = [
  { url: '/unified/images/map/tiles/tile_0_0.png', px: 0, py: 0 },
  { url: '/unified/images/map/tiles/tile_0_1.png', px: 1806, py: 0 },
  { url: '/unified/images/map/tiles/tile_0_2.png', px: 3612, py: 0 },
  { url: '/unified/images/map/tiles/tile_0_3.png', px: 5418, py: 0 },
  { url: '/unified/images/map/tiles/tile_0_4.png', px: 7224, py: 0 },
  { url: '/unified/images/map/tiles/tile_0_5.png', px: 9030, py: 0 },
  { url: '/unified/images/map/tiles/tile_0_6.png', px: 10836, py: 0 },
  { url: '/unified/images/map/tiles/tile_0_7.png', px: 12642, py: 0 },
  { url: '/unified/images/map/tiles/tile_1_0.png', px: 0, py: 1971 },
  { url: '/unified/images/map/tiles/tile_1_1.png', px: 1806, py: 1971 },
  { url: '/unified/images/map/tiles/tile_1_2.png', px: 3612, py: 1971 },
  { url: '/unified/images/map/tiles/tile_1_3.png', px: 5418, py: 1971 },
  { url: '/unified/images/map/tiles/tile_1_4.png', px: 7224, py: 1971 },
  { url: '/unified/images/map/tiles/tile_1_5.png', px: 9030, py: 1971 },
  { url: '/unified/images/map/tiles/tile_1_6.png', px: 10836, py: 1971 },
  { url: '/unified/images/map/tiles/tile_1_7.png', px: 12642, py: 1971 },
  { url: '/unified/images/map/tiles/tile_2_0.png', px: 0, py: 3942 },
  { url: '/unified/images/map/tiles/tile_2_1.png', px: 1806, py: 3942 },
  { url: '/unified/images/map/tiles/tile_2_2.png', px: 3612, py: 3942 },
  { url: '/unified/images/map/tiles/tile_2_3.png', px: 5418, py: 3942 },
  { url: '/unified/images/map/tiles/tile_2_4.png', px: 7224, py: 3942 },
  { url: '/unified/images/map/tiles/tile_2_5.png', px: 9030, py: 3942 },
  { url: '/unified/images/map/tiles/tile_2_6.png', px: 10836, py: 3942 },
  { url: '/unified/images/map/tiles/tile_2_7.png', px: 12642, py: 3942 },
  { url: '/unified/images/map/tiles/tile_3_0.png', px: 0, py: 5913 },
  { url: '/unified/images/map/tiles/tile_3_1.png', px: 1806, py: 5913 },
  { url: '/unified/images/map/tiles/tile_3_2.png', px: 3612, py: 5913 },
  { url: '/unified/images/map/tiles/tile_3_3.png', px: 5418, py: 5913 },
  { url: '/unified/images/map/tiles/tile_3_4.png', px: 7224, py: 5913 },
  { url: '/unified/images/map/tiles/tile_3_5.png', px: 9030, py: 5913 },
  { url: '/unified/images/map/tiles/tile_3_6.png', px: 10836, py: 5913 },
  { url: '/unified/images/map/tiles/tile_3_7.png', px: 12642, py: 5913 },
  { url: '/unified/images/map/tiles/tile_4_0.png', px: 0, py: 7884 },
  { url: '/unified/images/map/tiles/tile_4_1.png', px: 1806, py: 7884 },
  { url: '/unified/images/map/tiles/tile_4_2.png', px: 3612, py: 7884 },
  { url: '/unified/images/map/tiles/tile_4_3.png', px: 5418, py: 7884 },
  { url: '/unified/images/map/tiles/tile_4_4.png', px: 7224, py: 7884 },
  { url: '/unified/images/map/tiles/tile_4_5.png', px: 9030, py: 7884 },
  { url: '/unified/images/map/tiles/tile_4_6.png', px: 10836, py: 7884 },
  { url: '/unified/images/map/tiles/tile_4_7.png', px: 12642, py: 7884 },
  { url: '/unified/images/map/tiles/tile_5_0.png', px: 0, py: 9855 },
  { url: '/unified/images/map/tiles/tile_5_1.png', px: 1806, py: 9855 },
  { url: '/unified/images/map/tiles/tile_5_2.png', px: 3612, py: 9855 },
  { url: '/unified/images/map/tiles/tile_5_3.png', px: 5418, py: 9855 },
  { url: '/unified/images/map/tiles/tile_5_4.png', px: 7224, py: 9855 },
  { url: '/unified/images/map/tiles/tile_5_5.png', px: 9030, py: 9855 },
  { url: '/unified/images/map/tiles/tile_5_6.png', px: 10836, py: 9855 },
  { url: '/unified/images/map/tiles/tile_5_7.png', px: 12642, py: 9855 },
  { url: '/unified/images/map/tiles/tile_6_0.png', px: 0, py: 11826 },
  { url: '/unified/images/map/tiles/tile_6_1.png', px: 1806, py: 11826 },
  { url: '/unified/images/map/tiles/tile_6_2.png', px: 3612, py: 11826 },
  { url: '/unified/images/map/tiles/tile_6_3.png', px: 5418, py: 11826 },
  { url: '/unified/images/map/tiles/tile_6_4.png', px: 7224, py: 11826 },
  { url: '/unified/images/map/tiles/tile_6_5.png', px: 9030, py: 11826 },
  { url: '/unified/images/map/tiles/tile_6_6.png', px: 10836, py: 11826 },
  { url: '/unified/images/map/tiles/tile_6_7.png', px: 12642, py: 11826 },
];

// Ensure every airport entry carries an explicit airspace field (default to island)
try {
  if (Array.isArray(airportList)) {
    airportList.forEach(ap => { if (ap && ap.airspace === undefined) ap.airspace = ap.island; });
  }
} catch (e) { }

const Fixes = [
  //need to use other waypoints as reference and have paths be accurate w distance + degree
  //---------------------------------------INITIALIZATION------------------------------------------//
  // Waypoints relative to the top left of the map image

  // Top left corner
  // { name: "TOPLEFT", px: -14453*2, py: -13800*2, size: 32, type: "waypoint" }, // top left

  // Center of map
  // { name: "CENTER", px: imageWidth / 2, py: imageHeight / 2, size: 32, type: "waypoint" }, // center

  // Bottom right corner
  // { name: "BOTTOMRIGHT", px: imageWidth, py: imageHeight, size: 32, type: "waypoint" }, // bottom right

  //---------------------------------------MAJOR FIX------------------------------------------//
  //-------------EZY ENROUTE------------//
  // Grindavik

  { name: "BULLY", px: 2456.09, py: 2417.97, size: 32, type: "waypoint" }, //bully
  { name: "FROOT", px: 1503.71, py: 3544.37, size: 32, type: "waypoint" }, //fruit
  { name: "EURAD", px: 3402.95, py: 3875.30, size: 32, type: "waypoint" }, //Yurad
  { name: "BOBOS", px: 543.59, py: 4476.87, size: 32, type: "waypoint" }, //bowbows?
  { name: "THENR", px: 1496.88, py: 4987.5, size: 32, type: "waypoint" }, //thenner
  { name: "BLANK", px: 3790.63, py: 4756.25, size: 32, type: "waypoint" }, //blank
  { name: "ACRES", px: -146.88, py: 5275, size: 32, type: "waypoint" }, //acres
  { name: "YOUTH", px: 2587.5, py: 5571.88, size: 32, type: "waypoint" }, //youth
  { name: "UWAIS", px: -893.75, py: 6028.13, size: 32, type: "waypoint" }, //Eww Wais
  { name: "FRANK", px: -815.63, py: 7182.81, size: 32, type: "waypoint" }, //Frank
  { name: "CELAR", px: 1856.16, py: 7658.85, size: 32, type: "waypoint" }, //Sellar
  { name: "EZYDB", px: 3848.21, py: 6238.01, size: 32, type: "waypoint" }, //EasyDub
  { name: "THACC", px: -826.43, py: 8455.45, size: 32, type: "waypoint" }, //Thack
  { name: "SHREK", px: 513.28, py: 8585.94, size: 32, type: "waypoint" }, //Shrek
  { name: "SPACE", px: 1915.82, py: 8843.25, size: 32, type: "waypoint" }, //Space

  // Sauthemptona
  { name: "HACKE", px: -322.19, py: 9934.38, size: 32, type: "waypoint" }, //Hackee
  { name: "HECKS", px: -950.78, py: 11425.78, size: 32, type: "waypoint" }, //Hecks
  { name: "GEORG", px: 610.94, py: 10313.28, size: 32, type: "waypoint" }, //George
  { name: "SEEKS", px: 1923.44, py: 10763.28, size: 32, type: "waypoint" }, //Seeks
  { name: "PACKT", px: 117.19, py: 11721.88, size: 32, type: "waypoint" }, //Packet
  { name: "ALDER", px: 3212.92, py: 11899.28, size: 32, type: "waypoint" }, //Alder
  { name: "STACK", px: 1506.25, py: 12237.5, size: 32, type: "waypoint" }, //Stack
  { name: "WASTE", px: 23.44, py: 12975, size: 32, type: "waypoint" }, //Waste
  { name: "HOGGS", px: 3000.78, py: 12844.48, size: 32, type: "waypoint" }, //Hoggs
  { name: "ROBUX", px: 2358.86, py: 14075.84, size: 32, type: "waypoint" }, //Robux

  // Rockford
  { name: "ENDER", px: 4415, py: 7000.36, size: 32, type: "waypoint" }, //Ender
  { name: "SUNST", px: 3621.71, py: 7665.48, size: 32, type: "waypoint" }, //Sunset
  { name: "BUCFA", px: 4481.29, py: 8200.23, size: 32, type: "waypoint" }, //Buckfuh
  { name: "KENED", px: 5683.37, py: 7442.3, size: 32, type: "waypoint" }, //Keneddy? kened?
  { name: "SETHR", px: 7901.92, py: 8038.92, size: 32, type: "waypoint" }, //Sether
  { name: "KUNAV", px: 5685.58, py: 8315.13, size: 32, type: "waypoint" }, //Kunnov
  { name: "HAWFA", px: 6220.33, py: 8606.82, size: 32, type: "waypoint" }, //Haw Fuh
  { name: "SAWPE", px: 3277.34, py: 8505.47, size: 32, type: "waypoint" }, //Saw pee
  { name: "BEANS", px: 3355.44, py: 9736.53, size: 32, type: "waypoint" }, //Beans
  { name: "LOGAN", px: 4395.31, py: 9970.31, size: 32, type: "waypoint" }, //Logan
  { name: "EXMOR", px: 4577.41, py: 10896.63, size: 32, type: "waypoint" }, //exhmore
  { name: "QUEEN", px: 7062.23, py: 9241, size: 32, type: "waypoint" }, //queen
  { name: "MOGTA", px: 5718.73, py: 10398.89, size: 32, type: "waypoint" }, //moghtha
  { name: "LAVNO", px: 7721.88, py: 9537.1, size: 32, type: "waypoint" }, //lavno
  { name: "ICTAM", px: 5409.37, py: 8757.08, size: 32, type: "waypoint" }, //ichtham
  { name: "ATPEV", px: 8186.97, py: 9353.7, size: 32, type: "waypoint" }, //ath pev
  { name: "JAMSI", px: 8702.94, py: 10251.94, size: 32, type: "waypoint" }, //jam see
  { name: "GODLU", px: 7897.5, py: 10994.41, size: 32, type: "waypoint" }, //god loo
  { name: "LAZER", px: 8599.08, py: 11282.77, size: 32, type: "waypoint" }, //laser
  { name: "PEPUL", px: 6128.63, py: 11217.59, size: 32, type: "waypoint" }, //people
  { name: "EMJAY", px: 5184.38, py: 12296.88, size: 32, type: "waypoint" }, //MJ
  { name: "ODOKU", px: 6843.75, py: 12306.25, size: 32, type: "waypoint" }, //Odo ku
  { name: "REAPR", px: 7192.6, py: 13494.69, size: 32, type: "waypoint" }, //Reaper
  { name: "TRELN", px: 5875.62, py: 13722.29, size: 32, type: "waypoint" },
  { name: "DEATH", px: 4556.42, py: 14033.86, size: 32, type: "waypoint" },

  // Larnaca
  { name: "RENTS", px: 11320.34, py: 10213.27, size: 32, type: "waypoint" }, //Rents
  { name: "GRASS", px: 10182.34, py: 10739.18, size: 32, type: "waypoint" }, //Grass
  { name: "AQWRT", px: 9766.91, py: 12330.17, size: 32, type: "waypoint" }, //Aquirt
  { name: "FORIA", px: 8449.93, py: 13218.48, size: 32, type: "waypoint" }, //Forya
  { name: "FORCE", px: 10469.6, py: 14239.36, size: 32, type: "waypoint" }, //Force
  { name: "MASEV", px: 11592.13, py: 14279.14, size: 32, type: "waypoint" }, //Masiv
  { name: "ALTRS", px: 12811.89, py: 14252.62, size: 32, type: "waypoint" }, //Alters
  { name: "MUONE", px: 13267.09, py: 13214.06, size: 32, type: "waypoint" }, //Mew Own
  { name: "JAZZR", px: 14539.88, py: 13227.32, size: 32, type: "waypoint" }, //Jazzer
  { name: "NUBER", px: 15755.22, py: 12414.14, size: 32, type: "waypoint" }, //New ber
  { name: "BOBUX", px: 13457.13, py: 12188.75, size: 32, type: "waypoint" }, //Bobux
  { name: "DEBUG", px: 14557.56, py: 11318.13, size: 32, type: "waypoint" }, //Debug
  { name: "JACKI", px: 12599.76, py: 11304.87, size: 32, type: "waypoint" }, //Jacky

  // Skopelos
  { name: "CAWZE", px: 10343.65, py: 8030.08, size: 32, type: "waypoint" }, //Cawz ey
  { name: "ANYMS", px: 9669.69, py: 9324.53, size: 32, type: "waypoint" }, //Ay nims

  // Izolirani
  { name: "CAMEL", px: 10703.83, py: 5979.47, size: 32, type: "waypoint" }, //Camel
  { name: "CYRIL", px: 11512.58, py: 6995.94, size: 32, type: "waypoint" }, //S eye ril, sir il
  { name: "DUNKS", px: 11768.91, py: 6028.09, size: 32, type: "waypoint" }, //Dunks
  { name: "DOGGO", px: 12909.12, py: 8012.4, size: 32, type: "waypoint" }, //Dog Oh
  { name: "JUSTY", px: 13262.67, py: 9333.81, size: 32, type: "waypoint" }, //Justy
  { name: "CHAIN", px: 15732.06, py: 9766.91, size: 32, type: "waypoint" }, //Chain
  { name: "BILLO", px: 14557.56, py: 8586.93, size: 32, type: "waypoint" }, //Bill oh
  { name: "ABSRS", px: 15768.48, py: 7919.6, size: 32, type: "waypoint" }, //Abserse
  { name: "MORRD", px: 15087.89, py: 6624.71, size: 32, type: "waypoint" }, //Mord
  { name: "LLIME", px: 15538.67, py: 5670.11, size: 32, type: "waypoint" }, //Lime
  { name: "UDMUG", px: 15083.47, py: 4808.33, size: 32, type: "waypoint" }, //Uhd mug
  { name: "ROSMO", px: 13474.8, py: 5484.5, size: 32, type: "waypoint" }, //Ros moh

  // Saint Barts
  { name: "PROBE", px: 6306.51, py: 5351.91, size: 32, type: "waypoint" }, //Probe
  { name: "DINER", px: 8012.4, py: 5427.04, size: 32, type: "waypoint" }, //Diner
  { name: "INDEX", px: 6505.38, py: 6819.16, size: 32, type: "waypoint" }, //Index
  { name: "GAVIN", px: 8361.54, py: 7141.78, size: 32, type: "waypoint" }, //Gavin
  { name: "SILVA", px: 10018.82, py: 7159.46, size: 32, type: "waypoint" }, //Silva
  { name: "OCEEN", px: 9143.77, py: 7716.3, size: 32, type: "waypoint" }, //Oceen?
  { name: "GERLD", px: 5077.91, py: 4605.03, size: 32, type: "waypoint" }, //Gerald
  { name: "RENDR", px: 5687.79, py: 4772.97, size: 32, type: "waypoint" }, //Render
  { name: "WELSH", px: 5687.79, py: 6249.06, size: 32, type: "waypoint" }, //Whelsh
  { name: "JOOPY", px: 7115.26, py: 4631.55, size: 32, type: "waypoint" }, //Jhoophy

  // Perth
  { name: "CRAZY", px: 10279.56, py: 1327.34, size: 32, type: "waypoint" }, //crazy
  { name: "WOTAN", px: 12625, py: 1929.69, size: 32, type: "waypoint" }, //woah ton
  { name: "WAGON", px: 14049.33, py: 2417.42, size: 32, type: "waypoint" }, //wagon
  { name: "WELLS", px: 11223.11, py: 2978.69, size: 32, type: "waypoint" }, //wells
  { name: "SQUID", px: 12951.1, py: 3011.83, size: 32, type: "waypoint" }, //squid
  { name: "KELLA", px: 12639.06, py: 4100, size: 32, type: "waypoint" }, //kell uh
  { name: "ZESTA", px: 14448.44, py: 3410.94, size: 32, type: "waypoint" }, //zest uh
  { name: "NOONU", px: 11890.63, py: 4068.75, size: 32, type: "waypoint" }, //Newnew
  { name: "SISTA", px: 12350, py: 5018.75, size: 32, type: "waypoint" }, //Sistuh
  { name: "TALIS", px: 11375, py: 5168.75, size: 32, type: "waypoint" }, //Talis
  { name: "STRAX", px: 9336.57, py: 4321.32, size: 32, type: "waypoint" }, //Strax
  { name: "TINDR", px: 9083.59, py: 3561.72, size: 32, type: "waypoint" }, //Tinder

  // Tokyo
  { name: "SHELL", px: 3588.57, py: 866.21, size: 32, type: "waypoint" }, //Shell
  { name: "NIKON", px: 5716.52, py: 583.36, size: 32, type: "waypoint" }, //neekon
  { name: "CHILY", px: 8046.88, py: 828.13, size: 32, type: "waypoint" }, //chilly
  { name: "SHIBA", px: 4781.81, py: 1261.74, size: 32, type: "waypoint" }, //shee buh
  { name: "LETSE", px: 6815.63, py: 1653.13, size: 32, type: "waypoint" }, //lets see
  { name: "HONDA", px: 8478.13, py: 1653.13, size: 32, type: "waypoint" }, //Honda
  { name: "ASTRO", px: 5192.92, py: 2293.68, size: 32, type: "waypoint" }, //Astro
  { name: "GULEG", px: 4215.12, py: 3056.13, size: 32, type: "waypoint" }, //goo leg
  { name: "PIPER", px: 5508.8, py: 3155.46, size: 32, type: "waypoint" }, //Piper
  { name: "TUDEP", px: 5095.59, py: 4182.98, size: 32, type: "waypoint" }, //too dep
  { name: "ALLRY", px: 8449.93, py: 4191.82, size: 32, type: "waypoint" }, //all rey
  { name: "ONDER", px: 6653.43, py: 3462.61, size: 32, type: "waypoint" }, //Onder
  { name: "KNIFE", px: 7711.88, py: 3204.08, size: 32, type: "waypoint" }, //Knife

  //-------------ADVANCED ENROUTE------------//
  /*{ name: "PEMDA", px: -392.7, py: 8967.47, size: 32, type: "waypoint" },
  { name: "ATCAG", px: 670.12, py: 9085.28, size: 32, type: "waypoint" },
  { name: "HEMOS", px: 1867.22, py: 9552.72, size: 32, type: "waypoint" },
  { name: "BOLRO", px: 2775.01, py: 9915.87, size: 32, type: "waypoint" },
  { name: "LIZAD", px: 3512.76, py: 11174.19, size: 32, type: "waypoint" },
  { name: "BAKUR", px: 3875.05, py: 12139.47, size: 32, type: "waypoint" },
  { name: "XAMAB", px: 774.59, py: 12327.21, size: 32, type: "waypoint" },
  { name: "LEGOS", px: 13437.64, py: 10150.73, size: 32, type: "waypoint" },
  { name: "DOPLI", px: 12432.11, py: 9590.73, size: 32, type: "waypoint" },
  { name: "GURLU", px: 8630.63, py: 11524.66, size: 32, type: "waypoint" },
  { name: "EVRIN", px: 9417.58, py: 11112.48, size: 32, type: "waypoint" },
  { name: "BANBA", px: 9375.48, py: 10569.34, size: 32, type: "waypoint" },
  { name: "CYRUS", px: 9941.42, py: 10208.03, size: 32, type: "waypoint" },
  { name: "BAMOS", px: 10602.08, py: 9983.52, size: 32, type: "waypoint" },
  { name: "SIGFO", px: 11014.85, py: 9888.81, size: 32, type: "waypoint" },
  { name: "KAVEL", px: 11445.15, py: 9784.74, size: 32, type: "waypoint" },
  { name: "SIZZL", px: , py: , size: 32, type: "waypoint" },
  { name: "KALIN", px: 9008.24, py: 8980.12, size: 32, type: "waypoint" },
  { name: "MIKOS", px: , py: , size: 32, type: "waypoint" },
  { name: "MENOA", px: , py: , size: 32, type: "waypoint" },
  { name: "APRIL", px: , py: , size: 32, type: "waypoint" },
  { name: "TIDAR", px: , py: , size: 32, type: "waypoint" },
  { name: "KIGOB", px: , py: , size: 32, type: "waypoint" },
  { name: "TIDAR", px: , py: , size: 32, type: "waypoint" },
  { name: "HEMAN", px: , py: , size: 32, type: "waypoint" },
  { name: "OPADO", px: , py: , size: 32, type: "waypoint" },
  { name: "BENJA", px: , py: , size: 32, type: "waypoint" },
  { name: "TIKNE", px: , py: , size: 32, type: "waypoint" },
  { name: "APATE", px: , py: , size: 32, type: "waypoint" },
  { name: "GAIAS", px: , py: , size: 32, type: "waypoint" },
  { name: "AKUNO", px: , py: , size: 32, type: "waypoint" },
  { name: "RUNDA", px: , py: , size: 32, type: "waypoint" },
  { name: "SIGNA", px: , py: , size: 32, type: "waypoint" },
  { name: "GARDE", px: , py: , size: 32, type: "waypoint" },
  { name: "OLEPI", px: , py: , size: 32, type: "waypoint" },
  { name: "OLESA", px: , py: , size: 32, type: "waypoint" },
  { name: "BORDO", px: , py: , size: 32, type: "waypoint" },
  { name: "INABI", px: , py: , size: 32, type: "waypoint" },
  { name: "ELMAS", px: , py: , size: 32, type: "waypoint" },
  { name: "EMBED", px: , py: , size: 32, type: "waypoint" },
  { name: "AVBIT", px: , py: , size: 32, type: "waypoint" },
  { name: "MOTOX", px: , py: , size: 32, type: "waypoint" },
  { name: "GODOS", px: , py: , size: 32, type: "waypoint" },
  { name: "SLANY", px: , py: , size: 32, type: "waypoint" },
  { name: "BEREP", px: , py: , size: 32, type: "waypoint" },
  { name: "DESUL", px: , py: , size: 32, type: "waypoint" },
  { name: "IBALO", px: , py: , size: 32, type: "waypoint" },
  { name: "LUGIS", px: , py: , size: 32, type: "waypoint" },
  { name: "GODOS", px: , py: , size: 32, type: "waypoint" },
  { name: "WESEL", px: , py: , size: 32, type: "waypoint" },
  { name: "GAPLI", px: , py: , size: 32, type: "waypoint" },
   */
  //---------------------------------------AIRPORT------------------------------------------//
  //-------------EZY ENROUTE------------//

  //all airports are vor/dme
  // Rockford
  { name: "IRFD", px: 6844.02, py: 9947, size: 32, type: "aprt.serv.twr" }, //done
  { name: "IMLR", px: 4510.23, py: 9082.34, size: 32, type: "aprt.serv.twr" }, //done
  { name: "ITRC", px: 7040.13, py: 11408.45, size: 32, type: "aprt" }, //done
  { name: "IGAR", px: 5001.56, py: 10434.38, size: 32, type: "aprt.mltry.twr" }, //tacan btw called + shortened as IGAR
  { name: "IBLT", px: 5698.83, py: 9500.39, size: 32, type: "aprt.priv.twr" }, //done
  { name: "OWO", px: 6375, py: 8871.88, size: 32, type: "aprt.seabase" }, //done seabase
  { name: "RFDCG", px: 5574.54, py: 10166.87, size: 32, type: "aprt.seabase" }, //done seabase
  { name: "RFDRB", px: 6103.77, py: 9981.25, size: 32, type: "aprt.priv" }, //done seabase

  //Grindavik
  { name: "IKFL", px: 876.56, py: 6682.62, size: 32, type: "aprt.serv.twr" }, //done
  { name: "ITEY", px: 1168.13, py: 5490.13, size: 32, type: "aprt.serv.twr" }, //done
  { name: "TVO", px: 1031.93, py: 6777.18, size: 32, type: "aprt.seabase" }, //done seabase
  { name: "GRVCG", px: 1009.63, py: 6267.56, size: 32, type: "aprt.seabase" }, //done seabase

  //Sauthemptona
  { name: "ISAU", px: 622.66, py: 10986.33, size: 32, type: "aprt.serv.twr" }, //done
  { name: "OILRIG", px: 1370.56, py: 9110.64, size: 32, type: "aprt.seabase" }, //done

  //Larnaca
  { name: "IHEN", px: 9957.5, py: 13120.7, size: 32, type: "aprt.priv" }, //done private? airport?
  { name: "IIAB", px: 10857.81, py: 12953.13, size: 32, type: "aprt.mltry.twr" }, //done military w/ tower
  { name: "ILAR", px: 10651.9, py: 11682.73, size: 32, type: "aprt.serv.twr" }, //done
  { name: "IPAP", px: 12044.53, py: 12087.11, size: 32, type: "aprt.serv.twr" }, //done
  { name: "IBAR", px: 11507.42, py: 12550.39, size: 32, type: "aprt.serv.twr" }, //private w/ tower +services?

  //Skopelos
  { name: "ISKP", px: 11196.59, py: 8865.9, size: 32, type: "aprt.serv.twr" }, //airport? private?

  //Izolirani
  { name: "IZOL", px: 14189.06, py: 7529.69, size: 32, type: "aprt.serv.twr" }, //done
  { name: "ISCM", px: 12846.88, py: 6234.38, size: 32, type: "aprt.mltry.twr" }, //done military w/ a tower, is HOTDOG TACAN short HOT
  { name: "IZOCG", px: 13182.29, py: 7488.36, size: 32, type: "aprt.seabase" }, //done seabase
  { name: "IJAF", px: 14351.56, py: 6953.13, size: 32, type: "aprt.priv.twr" }, //done private? airport? tower?
  { name: "IZORB", px: 13669.53, py: 6791.02, size: 32, type: "aprt.priv" }, //done seabase

  //Saint Barts
  { name: "IBTH", px: 8238.9, py: 6231.38, size: 32, type: "aprt.serv.twr" }, //done

  //Perth
  { name: "IPPH", px: 9914.96, py: 3802.91, size: 32, type: "aprt.serv.twr" }, //done
  { name: "ILKL", px: 10748.02, py: 4428.26, size: 32, type: "aprt.serv.twr" }, //done private?
  { name: "SHV", px: 10942.48, py: 3763.13, size: 32, type: "aprt.seabase" }, //done seabase
  { name: "PERCG", px: 10449.78, py: 4719.87, size: 32, type: "aprt.seabase" }, //done seabase

  //Tokyo
  { name: "ITKO", px: 6266.73, py: 2127.95, size: 32, type: "aprt.serv.twr" }, //done
  { name: "ORNCG", px: 5705.74, py: 1533.54, size: 32, type: "aprt.seabase" }, //done seabase
  { name: "ORNRB", px: 5907.66, py: 967.85, size: 32, type: "aprt.priv" }, //done
  { name: "IDCS", px: 6651.22, py: 190.03, size: 32, type: "aprt.priv" }, //done private? airport?
  { name: "IBRD", px: 7145.6, py: 1015.5, size: 32, type: "aprt.twr" }, //done 

  //---------------------------------------MINOR/APPROACH FIXES------------------------------------------//
  //{ name: "", px: , py: , size: 16, type: "waypoint" },

  //---------------------------------------VORTAC/OTHER FIX------------------------------------------//
  //all have shortened name of 3 letters normally + need to make sure they cna't be "fixes" too
  //they're all waypoints as well...
  /*
  { name: "BAR", px: , py: , size: 32, type: "vortac" }, //Barnie
  { name: "HUT", px: , py: , size: 32, type: "vortac" }, //hunter
  { name: "GOL", px: , py: , size: 16, type: "vortac" }, //GOLDEN
  { name: "KRO", px: , py: , size: 16, type: "vortac" }, //KROTEN
  { name: "HAW", px: , py: , size: 16, type: "vortac" }, //hawkin
  { name: "BLA", px: , py: , size: 16, type: "vordme" }, //BLADES
  { name: "CAN", px: , py: , size: 16, type: "vortac" }, //CANDLE
  { name: "DIR", px: , py: , size: 16, type: "vortac" }, //DIRECTOR
  { name: "KIN", px: , py: , size: 16, type: "vortac" }, //KINDLE
  { name: "DET", px: , py: , size: 16, type: "vortac" }, //detox
  { name: "CLR", px: , py: , size: 16, type: "vortac" }, //CLEARANCE
  { name: "DEL", px: , py: , size: 16, type: "vortac" }, //DELIVERY
  { name: "DIZ", px: , py: , size: 16, type: "vortac" }, //DIZZIER
  { name: "TRE", px: , py: , size: 16, type: "vortac" }, //TRESIN
  { name: "ORG", px: , py: , size: 16, type: "vortac" }, //ORANGE
  { name: "BTM", px: , py: , size: 16, type: "vortac" }, //BRAINSTORM
  { name: "COC", px: , py: , size: 16, type: "vortac" }, //CROIS NOOB
  { name: "ROM", px: , py: , size: 16, type: "vortac" }, //ROMENS
  { name: "VOX", px: , py: , size: 16, type: "vortac" }, //VONARX
  { name: "RES", px: , py: , size: 16, type: "vortac" }, //RESURGE
  { name: "HOT", px: , py: , size: 16, type: "tacan" }, //at iscm
  { name: "IGAR", px: , py: , size: 16, type: "tacan" }
  // New waypoint placeholders (from SIDS/STARS) - fill coords later
  // { name: "BLADE", px: , py: , size: 32, type: "waypoint" }, // waypoint
  // { name: "FLUDO", px: , py: , size: 32, type: "waypoint" }, // waypoint
  // IBAR (Barra) waypoints
  { name: "BARRA", px: 11800, py: 12800, size: 32, type: "waypoint" }, // Near IBAR airport
  { name: "COAST", px: 12100, py: 13100, size: 32, type: "waypoint" }, // Coastal waypoint
  { name: "OCEAN", px: 12400, py: 13400, size: 32, type: "waypoint" }, // Ocean waypoint
  { name: "ISLAND", px: 12700, py: 13700, size: 32, type: "waypoint" }, // Island waypoint
  // ISKP (Skopelos) waypoints
  { name: "CLOUD", px: 11400, py: 9100, size: 32, type: "waypoint" }, // Near ISKP airport
  { name: "SUN", px: 11700, py: 9400, size: 32, type: "waypoint" }, // Sun waypoint
  { name: "MOON", px: 12000, py: 9700, size: 32, type: "waypoint" }, // Moon waypoint
  { name: "SKY", px: 11100, py: 8600, size: 32, type: "waypoint" }, // Sky waypoint
  */
];

const SIDS_STARS = [

  // --- LAZER Departures ---
  {
    name: "LAZER1R",
    type: "SID",
    airport: "IRFD",
    chartpack: "RFD Chart Pack (by p1anes)",
    waypoints: [
      { name: "RWY07R/07C", altitude: { max: 5000 }, speed: { max: 250 }, heading: 0 },
      { name: "ATPEV", altitude: { max: 5000 }, speed: { max: 250 }, heading: 170 },
      { name: "LAZER", altitude: { min: 4000, max: 6000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "LAZER1Y",
    type: "SID",
    airport: "IRFD",
    chartpack: "RFD Chart Pack (by p1anes)",
    waypoints: [
      { name: "RWY07R/07C", altitude: { max: 5000 }, speed: { max: 250 }, heading: 0 },
      { name: "ATPEV", altitude: { max: 5000 }, speed: { max: 250 }, heading: 170 },
      { name: "LAZER", altitude: { min: 4000, max: 6000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "LAZER1S",
    type: "SID",
    airport: "IRFD",
    chartpack: "RFD Chart Pack (by p1anes)",
    waypoints: [
      { name: "RWY25R/25C", altitude: { max: 5000 }, speed: { max: 250 }, heading: 0 },
      { name: "MOGTA", altitude: { exact: 1000 }, speed: { max: 250 }, heading: 150 },
      { name: "PEPUL", altitude: { max: 5000 }, speed: { max: 250 }, heading: 110 },
      { name: "TRN", altitude: { max: 5000 }, speed: { max: 250 }, heading: 95 },
      { name: "LAZER", altitude: { min: 4000, max: 6000 }, speed: { max: 250 }, heading: 0 }
    ]
  },

  // --- SETHR Departure ---
  {
    name: "SETHR1R",
    type: "SID",
    airport: "IRFD",
    chartpack: "RFD Chart Pack (by p1anes)",
    waypoints: [
      { name: "RWY07R/07C", altitude: { max: 5000 }, speed: { max: 250 }, heading: 0 },
      { name: "ATPEV", altitude: { max: 5000 }, speed: { max: 250 }, heading: 344 },
      { name: "SETHR", altitude: { min: 4000, max: 6000 }, speed: { max: 250 }, heading: 0 }
    ]
  },

  // --- HAWFA Departure ---
  {
    name: "HAWFA1S",
    type: "SID",
    airport: "IRFD",
    chartpack: "RFD Chart Pack (by p1anes)",
    waypoints: [
      { name: "RWY25R/25C", altitude: { max: 5000 }, speed: { max: 250 }, heading: 0 },
      { name: "MOGTA", altitude: { max: 5000 }, speed: { max: 250 }, heading: 15 },
      { name: "BLA", altitude: { min: 3500 }, speed: { max: 250 }, heading: 357 },
      { name: "HAWFA", altitude: { exact: 4000 }, speed: { max: 250 }, heading: 0 }
    ]
  },

  // --- BEANS Departures ---
  {
    name: "BEANS1R",
    type: "SID",
    airport: "IRFD",
    chartpack: "RFD Chart Pack (by p1anes)",
    waypoints: [
      { name: "RWY07R/07C", altitude: { max: 5000 }, speed: { max: 250 }, heading: 0 },
      { name: "ATPEV", altitude: { max: 5000 }, speed: { max: 250 }, heading: 290 },
      { name: "HAWFA", altitude: { exact: 4000 }, speed: { max: 250 }, heading: 250 },
      { name: "MLR", altitude: { min: 4000 }, speed: { max: 250 }, heading: 235 },
      { name: "BEANS", altitude: { max: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "BEANS1Y",
    type: "SID",
    airport: "IRFD",
    chartpack: "RFD Chart Pack (by p1anes)",
    waypoints: [
      { name: "RWY25R/25C", altitude: { max: 5000 }, speed: { max: 250 }, heading: 0 },
      { name: "MOGTA", altitude: { max: 5000 }, speed: { max: 250 }, heading: 17 },
      { name: "HAWFA", altitude: { exact: 4000 }, speed: { max: 250 }, heading: 250 },
      { name: "MLR", altitude: { min: 4000 }, speed: { max: 250 }, heading: 235 },
      { name: "BEANS", altitude: { max: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "BEANS1S",
    type: "SID",
    airport: "IRFD",
    chartpack: "RFD Chart Pack (by p1anes)",
    waypoints: [
      { name: "RWY07R/07C", altitude: { max: 5000 }, speed: { max: 250 }, heading: 0 },
      { name: "ATPEV", altitude: { max: 5000 }, speed: { max: 250 }, heading: 332 },
      { name: "SETHR", altitude: { max: 5000 }, speed: { max: 250 }, heading: 267 },
      { name: "BUCFA", altitude: { max: 5000 }, speed: { max: 250 }, heading: 328 },
      { name: "SUNST", altitude: { max: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },

  // --- SUNST Departures ---
  {
    name: "SUNST1R",
    type: "SID",
    airport: "IRFD",
    chartpack: "RFD Chart Pack (by p1anes)",
    waypoints: [
      { name: "RWY07R/07C", altitude: { max: 5000 }, speed: { max: 250 }, heading: 0 },
      { name: "ATPEV", altitude: { max: 5000 }, speed: { max: 250 }, heading: 290 },
      { name: "HAWFA", altitude: { exact: 4000 }, speed: { max: 250 }, heading: 250 },
      { name: "MLR", altitude: { min: 4000 }, speed: { max: 250 }, heading: 235 },
      { name: "BEANS", altitude: { max: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "SUNST1Y",
    type: "SID",
    airport: "IRFD",
    chartpack: "RFD Chart Pack (by p1anes)",
    waypoints: [
      { name: "RWY07R/07C", altitude: { max: 5000 }, speed: { max: 250 }, heading: 0 },
      { name: "ATPEV", altitude: { max: 5000 }, speed: { max: 250 }, heading: 332 },
      { name: "SETHR", altitude: { max: 5000 }, speed: { max: 250 }, heading: 267 },
      { name: "BUCFA", altitude: { max: 5000 }, speed: { max: 250 }, heading: 328 },
      { name: "SUNST", altitude: { max: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },

  // --- STARs ---
  {
    name: "BEANS1G",
    type: "STAR",
    airport: "IRFD",
    chartpack: "RFD Chart Pack (by p1anes)",
    waypoints: [
      { name: "BEANS", altitude: { exact: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "LOGAN", altitude: { exact: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "MOGTA", altitude: { max: 3000 }, speed: { max: 250 }, heading: 0 },
      { name: "PEPUL", altitude: { exact: 3000 }, speed: { max: 250 }, heading: 0 },
      { name: "TRN", altitude: { max: 3000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "LAZER1G",
    type: "STAR",
    airport: "IRFD",
    chartpack: "RFD Chart Pack (by p1anes)",
    waypoints: [
      { name: "LAZER", altitude: { exact: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "TRN", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "REAPR1G",
    type: "STAR",
    airport: "IRFD",
    chartpack: "RFD Chart Pack (by p1anes)",
    waypoints: [
      { name: "REAPR", altitude: { min: 1000, max: 5000 }, speed: { max: 250 }, heading: 0 },
      { name: "ODOKU", altitude: { exact: 3000 }, speed: { max: 250 }, heading: 0 },
      { name: "TRN", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "ENDER1J",
    type: "STAR",
    airport: "IRFD",
    chartpack: "RFD Chart Pack (by p1anes)",
    waypoints: [
      { name: "ENDER", altitude: { exact: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "KUNAV", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "BLADE", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "FLUDO", altitude: { exact: 4000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "SETHR1J",
    type: "STAR",
    airport: "IRFD",
    chartpack: "RFD Chart Pack (by p1anes)",
    waypoints: [
      { name: "SETHR", altitude: { exact: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "KUNAV", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "BLADE", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "FLUDO", altitude: { exact: 4000 }, speed: { max: 250 }, heading: 0 }
    ]
  }
  ,

  // === ISAU (Sauthemptona) Procedures ===
  {
    name: "GEORG1",
    type: "SID",
    airport: "ISAU",
    chartpack: "ISAU Charts - PlutonFordo",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "GEORG", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "PACKT", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "SEEKS", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "PACKT1",
    type: "SID",
    airport: "ISAU",
    chartpack: "ISAU Charts - PlutonFordo",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "PACKT", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "SEEKS", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "GOTAN", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "SEEKS1",
    type: "SID",
    airport: "ISAU",
    chartpack: "ISAU Charts - PlutonFordo",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "SEEKS", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "GOTAN", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "BADUM", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "GOTAN1",
    type: "STAR",
    airport: "ISAU",
    chartpack: "ISAU Charts - PlutonFordo",
    waypoints: [
      { name: "GOTAN", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "SEEKS", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "PACKT", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "GEORG", altitude: { max: 4000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  },
  {
    name: "BADUM1",
    type: "STAR",
    airport: "ISAU",
    chartpack: "ISAU Charts - PlutonFordo",
    waypoints: [
      { name: "BADUM", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "GOTAN", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "SEEKS", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "GEORG", altitude: { max: 4000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  }
  ,

  // === ILAR (Larnaca) Procedures ===
  {
    name: "GRASS1",
    type: "SID",
    airport: "ILAR",
    chartpack: "ILAR Chart (Aloha516)",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "GRASS", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "AQWRT", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "RENTS", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "AQWRT1",
    type: "SID",
    airport: "ILAR",
    chartpack: "ILAR Chart (Aloha516)",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "AQWRT", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "RENTS", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "CAWZE", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "RENTS1",
    type: "SID",
    airport: "ILAR",
    chartpack: "ILAR Chart (Aloha516)",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "RENTS", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "CAWZE", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "ANYMS", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "CAWZE1",
    type: "STAR",
    airport: "ILAR",
    chartpack: "ILAR Chart (Aloha516)",
    waypoints: [
      { name: "CAWZE", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "RENTS", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "AQWRT", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "GRASS", altitude: { max: 4000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  },
  {
    name: "ANYMS1",
    type: "STAR",
    airport: "ILAR",
    chartpack: "ILAR Chart (Aloha516)",
    waypoints: [
      { name: "ANYMS", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "CAWZE", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "RENTS", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "GRASS", altitude: { max: 4000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  }
  ,

  // === IPAP (Paphos) Procedures ===
  {
    name: "RENTS1A",
    type: "SID",
    airport: "IPAP",
    chartpack: "IPAP Charts - Paphos Aviation",
    waypoints: [
      { name: "RWY17", altitude: {}, speed: {}, heading: 170 },
      { name: "RWY35", altitude: {}, speed: {}, heading: 350 },
      { name: "RENTS", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "MASEV", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "FORIA", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "RENTS1B",
    type: "SID",
    airport: "IPAP",
    chartpack: "IPAP Charts - Paphos Aviation",
    waypoints: [
      { name: "RWY17", altitude: {}, speed: {}, heading: 170 },
      { name: "RWY35", altitude: {}, speed: {}, heading: 350 },
      { name: "RENTS", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "MASEV", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "ALTRS", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "RENTS1C",
    type: "SID",
    airport: "IPAP",
    chartpack: "IPAP Charts - Paphos Aviation",
    waypoints: [
      { name: "RWY17", altitude: {}, speed: {}, heading: 170 },
      { name: "RWY35", altitude: {}, speed: {}, heading: 350 },
      { name: "RENTS", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "MASEV", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "MUONE", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "FORIA1A",
    type: "STAR",
    airport: "IPAP",
    chartpack: "IPAP Charts - Paphos Aviation",
    waypoints: [
      { name: "FORIA", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "MASEV", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "RENTS", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY17", altitude: {}, speed: {}, heading: 170 },
      { name: "RWY35", altitude: {}, speed: {}, heading: 350 }
    ]
  },
  {
    name: "ALTRS1A",
    type: "STAR",
    airport: "IPAP",
    chartpack: "IPAP Charts - Paphos Aviation",
    waypoints: [
      { name: "ALTRS", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "MASEV", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "RENTS", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY17", altitude: {}, speed: {}, heading: 170 },
      { name: "RWY35", altitude: {}, speed: {}, heading: 350 }
    ]
  }
  ,

  // === IBAR (Barra) Procedures ===
  {
    name: "BARRA1",
    type: "SID",
    airport: "IBAR",
    chartpack: "Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "BARRA", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "COAST", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "OCEAN", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "COAST1",
    type: "SID",
    airport: "IBAR",
    chartpack: "Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "COAST", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "OCEAN", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "ISLAND", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "OCEAN1",
    type: "STAR",
    airport: "IBAR",
    chartpack: "Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21",
    waypoints: [
      { name: "OCEAN", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "COAST", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "BARRA", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  },
  {
    name: "ISLAND1",
    type: "STAR",
    airport: "IBAR",
    chartpack: "Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21",
    waypoints: [
      { name: "ISLAND", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "OCEAN", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "COAST", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "BARRA", altitude: { max: 4000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  }
  ,

  // === ISKP (Skopelos) Procedures ===
  {
    name: "SKY1",
    type: "SID",
    airport: "ISKP",
    chartpack: "ISKP Charts - Skopelos Aviation",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "SKY", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "CLOUD", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "SUN", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "CLOUD1",
    type: "SID",
    airport: "ISKP",
    chartpack: "ISKP Charts - Skopelos Aviation",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "CLOUD", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "SUN", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "MOON", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "SUN1",
    type: "STAR",
    airport: "ISKP",
    chartpack: "ISKP Charts - Skopelos Aviation",
    waypoints: [
      { name: "SUN", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "CLOUD", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "SKY", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  },
  {
    name: "MOON1",
    type: "STAR",
    airport: "ISKP",
    chartpack: "ISKP Charts - Skopelos Aviation",
    waypoints: [
      { name: "MOON", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "SUN", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "CLOUD", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "SKY", altitude: { max: 4000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  }
  ,

  // === ILAR (Larnaca) Procedures ===
  {
    name: "GRASS1",
    type: "SID",
    airport: "ILAR",
    chartpack: "ILAR Chart (Aloha516)",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "GRASS", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "AQWRT", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "RENTS", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "AQWRT1",
    type: "SID",
    airport: "ILAR",
    chartpack: "ILAR Chart (Aloha516)",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "AQWRT", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "RENTS", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "CAWZE", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "RENTS1",
    type: "SID",
    airport: "ILAR",
    chartpack: "ILAR Chart (Aloha516)",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "RENTS", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "CAWZE", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "ANYMS", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "CAWZE1",
    type: "STAR",
    airport: "ILAR",
    chartpack: "ILAR Chart (Aloha516)",
    waypoints: [
      { name: "CAWZE", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "RENTS", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "AQWRT", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "GRASS", altitude: { max: 4000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  },
  {
    name: "ANYMS1",
    type: "STAR",
    airport: "ILAR",
    chartpack: "ILAR Chart (Aloha516)",
    waypoints: [
      { name: "ANYMS", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "CAWZE", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "RENTS", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "GRASS", altitude: { max: 4000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  }
  ,

  // === IPAP (Paphos) Procedures ===
  {
    name: "RENTS1A",
    type: "SID",
    airport: "IPAP",
    chartpack: "IPAP Charts - Paphos Aviation",
    waypoints: [
      { name: "RWY17", altitude: {}, speed: {}, heading: 170 },
      { name: "RWY35", altitude: {}, speed: {}, heading: 350 },
      { name: "RENTS", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "MASEV", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "FORIA", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "RENTS1B",
    type: "SID",
    airport: "IPAP",
    chartpack: "IPAP Charts - Paphos Aviation",
    waypoints: [
      { name: "RWY17", altitude: {}, speed: {}, heading: 170 },
      { name: "RWY35", altitude: {}, speed: {}, heading: 350 },
      { name: "RENTS", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "MASEV", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "ALTRS", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "RENTS1C",
    type: "SID",
    airport: "IPAP",
    chartpack: "IPAP Charts - Paphos Aviation",
    waypoints: [
      { name: "RWY17", altitude: {}, speed: {}, heading: 170 },
      { name: "RWY35", altitude: {}, speed: {}, heading: 350 },
      { name: "RENTS", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "MASEV", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "MUONE", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "FORIA1A",
    type: "STAR",
    airport: "IPAP",
    chartpack: "IPAP Charts - Paphos Aviation",
    waypoints: [
      { name: "FORIA", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "MASEV", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "RENTS", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY17", altitude: {}, speed: {}, heading: 170 },
      { name: "RWY35", altitude: {}, speed: {}, heading: 350 }
    ]
  },
  {
    name: "ALTRS1A",
    type: "STAR",
    airport: "IPAP",
    chartpack: "IPAP Charts - Paphos Aviation",
    waypoints: [
      { name: "ALTRS", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "MASEV", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "RENTS", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY17", altitude: {}, speed: {}, heading: 170 },
      { name: "RWY35", altitude: {}, speed: {}, heading: 350 }
    ]
  }
  ,

  // === IBAR (Barra) Procedures ===
  {
    name: "BARRA1",
    type: "SID",
    airport: "IBAR",
    chartpack: "Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "BARRA", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "COAST", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "OCEAN", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "COAST1",
    type: "SID",
    airport: "IBAR",
    chartpack: "Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "COAST", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "OCEAN", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "ISLAND", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "OCEAN1",
    type: "STAR",
    airport: "IBAR",
    chartpack: "Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21",
    waypoints: [
      { name: "OCEAN", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "COAST", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "BARRA", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  },
  {
    name: "ISLAND1",
    type: "STAR",
    airport: "IBAR",
    chartpack: "Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21",
    waypoints: [
      { name: "ISLAND", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "OCEAN", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "COAST", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "BARRA", altitude: { max: 4000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  }
  ,

  // === ISKP (Skopelos) Procedures ===
  {
    name: "SKY1",
    type: "SID",
    airport: "ISKP",
    chartpack: "ISKP Charts - Skopelos Aviation",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "SKY", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "CLOUD", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "SUN", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "CLOUD1",
    type: "SID",
    airport: "ISKP",
    chartpack: "ISKP Charts - Skopelos Aviation",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "CLOUD", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "SUN", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "MOON", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "SUN1",
    type: "STAR",
    airport: "ISKP",
    chartpack: "ISKP Charts - Skopelos Aviation",
    waypoints: [
      { name: "SUN", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "CLOUD", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "SKY", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  },
  {
    name: "MOON1",
    type: "STAR",
    airport: "ISKP",
    chartpack: "ISKP Charts - Skopelos Aviation",
    waypoints: [
      { name: "MOON", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "SUN", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "CLOUD", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "SKY", altitude: { max: 4000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  }
  ,

  // === ISAU (Sauthemptona) Procedures ===
  {
    name: "GEORG1",
    type: "SID",
    airport: "ISAU",
    chartpack: "ISAU Charts - PlutonFordo",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "GEORG", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "PACKT", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "SEEKS", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "PACKT1",
    type: "SID",
    airport: "ISAU",
    chartpack: "ISAU Charts - PlutonFordo",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "PACKT", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "SEEKS", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "GOTAN", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "SEEKS1",
    type: "SID",
    airport: "ISAU",
    chartpack: "ISAU Charts - PlutonFordo",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "SEEKS", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "GOTAN", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "BADUM", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "GOTAN1",
    type: "STAR",
    airport: "ISAU",
    chartpack: "ISAU Charts - PlutonFordo",
    waypoints: [
      { name: "GOTAN", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "SEEKS", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "PACKT", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "GEORG", altitude: { max: 4000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  },
  {
    name: "BADUM1",
    type: "STAR",
    airport: "ISAU",
    chartpack: "ISAU Charts - PlutonFordo",
    waypoints: [
      { name: "BADUM", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "GOTAN", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "SEEKS", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "GEORG", altitude: { max: 4000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  }
,

  // === IBAR (Barra) Procedures ===
  {
    name: "BARRA1",
    type: "SID",
    airport: "IBAR",
    chartpack: "Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "BARRA", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "COAST", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "OCEAN", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "COAST1",
    type: "SID",
    airport: "IBAR",
    chartpack: "Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "COAST", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "OCEAN", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "ISLAND", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "OCEAN1",
    type: "STAR",
    airport: "IBAR",
    chartpack: "Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21",
    waypoints: [
      { name: "OCEAN", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "COAST", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "BARRA", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  },
  {
    name: "ISLAND1",
    type: "STAR",
    airport: "IBAR",
    chartpack: "Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21",
    waypoints: [
      { name: "ISLAND", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "OCEAN", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "COAST", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "BARRA", altitude: { max: 4000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  }
,

  // === ILAR (Larnaca) Procedures ===
  {
    name: "GRASS1",
    type: "SID",
    airport: "ILAR",
    chartpack: "ILAR Chart (Aloha516)",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "GRASS", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "AQWRT", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "RENTS", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "AQWRT1",
    type: "SID",
    airport: "ILAR",
    chartpack: "ILAR Chart (Aloha516)",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "AQWRT", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "RENTS", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "CAWZE", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "RENTS1",
    type: "SID",
    airport: "ILAR",
    chartpack: "ILAR Chart (Aloha516)",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "RENTS", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "CAWZE", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "ANYMS", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "CAWZE1",
    type: "STAR",
    airport: "ILAR",
    chartpack: "ILAR Chart (Aloha516)",
    waypoints: [
      { name: "CAWZE", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "RENTS", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "AQWRT", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "GRASS", altitude: { max: 4000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  },
  {
    name: "ANYMS1",
    type: "STAR",
    airport: "ILAR",
    chartpack: "ILAR Chart (Aloha516)",
    waypoints: [
      { name: "ANYMS", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "CAWZE", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "RENTS", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "GRASS", altitude: { max: 4000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  }
,

  // === IPAP (Paphos) Procedures ===
  {
    name: "RENTS1A",
    type: "SID",
    airport: "IPAP",
    chartpack: "IPAP Charts - Paphos Aviation",
    waypoints: [
      { name: "RWY17", altitude: {}, speed: {}, heading: 170 },
      { name: "RWY35", altitude: {}, speed: {}, heading: 350 },
      { name: "RENTS", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "MASEV", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "FORIA", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "RENTS1B",
    type: "SID",
    airport: "IPAP",
    chartpack: "IPAP Charts - Paphos Aviation",
    waypoints: [
      { name: "RWY17", altitude: {}, speed: {}, heading: 170 },
      { name: "RWY35", altitude: {}, speed: {}, heading: 350 },
      { name: "RENTS", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "MASEV", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "ALTRS", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "RENTS1C",
    type: "SID",
    airport: "IPAP",
    chartpack: "IPAP Charts - Paphos Aviation",
    waypoints: [
      { name: "RWY17", altitude: {}, speed: {}, heading: 170 },
      { name: "RWY35", altitude: {}, speed: {}, heading: 350 },
      { name: "RENTS", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "MASEV", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "MUONE", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "FORIA1A",
    type: "STAR",
    airport: "IPAP",
    chartpack: "IPAP Charts - Paphos Aviation",
    waypoints: [
      { name: "FORIA", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "MASEV", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "RENTS", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY17", altitude: {}, speed: {}, heading: 170 },
      { name: "RWY35", altitude: {}, speed: {}, heading: 350 }
    ]
  },
  {
    name: "ALTRS1A",
    type: "STAR",
    airport: "IPAP",
    chartpack: "IPAP Charts - Paphos Aviation",
    waypoints: [
      { name: "ALTRS", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "MASEV", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "RENTS", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY17", altitude: {}, speed: {}, heading: 170 },
      { name: "RWY35", altitude: {}, speed: {}, heading: 350 }
    ]
  }
,

  // === ISAU (Sauthemptona) Procedures ===
  {
    name: "GEORG1",
    type: "SID",
    airport: "ISAU",
    chartpack: "ISAU Charts - PlutonFordo",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "GEORG", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "PACKT", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "SEEKS", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "PACKT1",
    type: "SID",
    airport: "ISAU",
    chartpack: "ISAU Charts - PlutonFordo",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "PACKT", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "SEEKS", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "GOTAN", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "SEEKS1",
    type: "SID",
    airport: "ISAU",
    chartpack: "ISAU Charts - PlutonFordo",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "SEEKS", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "GOTAN", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "BADUM", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "GOTAN1",
    type: "STAR",
    airport: "ISAU",
    chartpack: "ISAU Charts - PlutonFordo",
    waypoints: [
      { name: "GOTAN", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "SEEKS", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "PACKT", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "GEORG", altitude: { max: 4000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  },
  {
    name: "BADUM1",
    type: "STAR",
    airport: "ISAU",
    chartpack: "ISAU Charts - PlutonFordo",
    waypoints: [
      { name: "BADUM", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "GOTAN", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "SEEKS", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "GEORG", altitude: { max: 4000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  }
,

  // === ISKP (Skopelos) Procedures ===
  {
    name: "SKY1",
    type: "SID",
    airport: "ISKP",
    chartpack: "ISKP Charts - Skopelos Aviation",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "SKY", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "CLOUD", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "SUN", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "CLOUD1",
    type: "SID",
    airport: "ISKP",
    chartpack: "ISKP Charts - Skopelos Aviation",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "CLOUD", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "SUN", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "MOON", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "SUN1",
    type: "STAR",
    airport: "ISKP",
    chartpack: "ISKP Charts - Skopelos Aviation",
    waypoints: [
      { name: "SUN", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "CLOUD", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "SKY", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  },
  {
    name: "MOON1",
    type: "STAR",
    airport: "ISKP",
    chartpack: "ISKP Charts - Skopelos Aviation",
    waypoints: [
      { name: "MOON", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "SUN", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "CLOUD", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "SKY", altitude: { max: 4000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  }
,

  // === IZOL (Izolirani) Procedures ===
  {
    name: "CAMEL1",
    type: "SID",
    airport: "IZOL",
    chartpack: "IZOL Charts - Izolirani Aviation",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "CAMEL", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "CYRIL", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "DUNKS", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "CYRIL1",
    type: "SID",
    airport: "IZOL",
    chartpack: "IZOL Charts - Izolirani Aviation",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "CYRIL", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "DUNKS", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "DOGGO", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "DUNKS1",
    type: "SID",
    airport: "IZOL",
    chartpack: "IZOL Charts - Izolirani Aviation",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "DUNKS", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "DOGGO", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "JUSTY", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "DOGGO1",
    type: "STAR",
    airport: "IZOL",
    chartpack: "IZOL Charts - Izolirani Aviation",
    waypoints: [
      { name: "DOGGO", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "JUSTY", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "CHAIN", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "BILLO", altitude: { max: 4000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  },
  {
    name: "JUSTY1",
    type: "STAR",
    airport: "IZOL",
    chartpack: "IZOL Charts - Izolirani Aviation",
    waypoints: [
      { name: "JUSTY", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "CHAIN", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "BILLO", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "ABSRS", altitude: { max: 4000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  }
,

  // === IPPH (Perth) Procedures ===
  {
    name: "SHV1",
    type: "SID",
    airport: "IPPH",
    chartpack: "IPPH Charts - Perth Aviation",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "SHV", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "PERCG", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "ILKL", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "PERCG1",
    type: "SID",
    airport: "IPPH",
    chartpack: "IPPH Charts - Perth Aviation",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "PERCG", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "ILKL", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "SHV", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "ILKL1",
    type: "STAR",
    airport: "IPPH",
    chartpack: "IPPH Charts - Perth Aviation",
    waypoints: [
      { name: "ILKL", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "SHV", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "PERCG", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  }
,

  // === ITKO (Tokyo) Procedures ===
  {
    name: "LETSE1",
    type: "SID",
    airport: "ITKO",
    chartpack: "ITKO Charts - Tokyo Aviation",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "LETSE", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "ONDER", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "KNIFE", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "ONDER1",
    type: "SID",
    airport: "ITKO",
    chartpack: "ITKO Charts - Tokyo Aviation",
    waypoints: [
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 },
      { name: "ONDER", altitude: { max: 4000 }, speed: { max: 250 }, heading: 0 },
      { name: "KNIFE", altitude: { max: 6000 }, speed: { max: 250 }, heading: 0 },
      { name: "LETSE", altitude: { min: 5000 }, speed: { max: 250 }, heading: 0 }
    ]
  },
  {
    name: "KNIFE2",
    type: "STAR",
    airport: "ITKO",
    chartpack: "ITKO Charts - Tokyo Aviation",
    waypoints: [
      { name: "KNIFE", altitude: { max: 15000 }, speed: { max: 250 }, heading: 0 },
      { name: "ONDER", altitude: { max: 10000 }, speed: { max: 250 }, heading: 0 },
      { name: "LETSE", altitude: { max: 6000 }, speed: { max: 220 }, heading: 0 },
      { name: "RWY09", altitude: {}, speed: {}, heading: 90 },
      { name: "RWY27", altitude: {}, speed: {}, heading: 270 }
    ]
  }
];

const charts = [{
    id: 1,
    name: "19-01 AIRPORT OVERVIEW",
    airport: "IBTH",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IBTH/Reference/19-01 AIRPORT OVERVIEW.png"
},
{
    id: 2,
    name: "19-02 OVERVIEW/WEATHER",
    airport: "IBTH",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IBTH/Reference/19-02 OVERVIEW_WEATHER.png"
},
{
    id: 3,
    name: "10-9 TAXI (AIRPORT INFO)",
    airport: "IBTH",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IBTH/Taxi/10-9 TAXI (AIRPORT INFO).png"
},
{
    id: 4,
    name: "10-3 BARTHELEMY 1 DEPARTURE",
    airport: "IBTH",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IBTH/SID/10-3 BARTHELEMY 1 DEPARTURE.png"
},
{
    id: 5,
    name: "10-3A MOUNTAIN 1 RNAV DEPARTURE",
    airport: "IBTH",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IBTH/SID/10-3A MOUNTAIN 1 RNAV DEPARTURE.png"
},
{
    id: 6,
    name: "10-3B OCEAN 1 RNAV DEPARTURE",
    airport: "IBTH",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IBTH/SID/10-3B OCEAN 1 RNAV DEPARTURE.png"
},
{
    id: 7,
    name: "10-3C RESURGE 1 RNAV DEPARTURE",
    airport: "IBTH",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IBTH/SID/10-3C RESURGE 1 RNAV DEPARTURE.png"
},
{
    id: 8,
    name: "10-3D VONARX 1 RNAV DEPARTURE",
    airport: "IBTH",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IBTH/SID/10-3D VONARX 1 RNAV DEPARTURE.png"
},
{
    id: 9,
    name: "10-2A DINER 1 RNAV ARRIVAL",
    airport: "IBTH",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IBTH/STAR/10-2A DINER 1 RNAV ARRIVAL.png"
},
{
    id: 10,
    name: "10-2B GAVIN 1 RNAV ARRIVAL",
    airport: "IBTH",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IBTH/STAR/10-2B GAVIN 1 RNAV ARRIVAL.png"
},
{
    id: 11,
    name: "10-2C ROMENS 1 RNAV ARRIVAL",
    airport: "IBTH",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IBTH/STAR/10-2C ROMENS 1 RNAV ARRIVAL.png"
},
{
    id: 12,
    name: "10-2D SILVA 1 RNAV ARRIVAL",
    airport: "IBTH",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IBTH/STAR/10-2D SILVA 1 RNAV ARRIVAL.png"
},
{
    id: 13,
    name: "10-2E WELSH 1 RNAV ARRIVAL",
    airport: "IBTH",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IBTH/STAR/10-2E WELSH 1 RNAV ARRIVAL.png"
},
{
    id: 14,
    name: "11-1 ILS RWY 9",
    airport: "IBTH",
    author: "Aeronav",
    category: "APP",
    runways: ["09"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IBTH/Approach/11-1 ILS RWY 9.png"
},
{
    id: 15,
    name: "11-2 ILS RWY 27",
    airport: "IBTH",
    author: "Aeronav",
    category: "APP",
    runways: ["27"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IBTH/Approach/11-2 ILS RWY 27.png"
},
{
    id: 16,
    name: "19-01 AIRPORT OVERVIEW",
    airport: "IGRV",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IGRV/Reference/19-01 AIRPORT OVERVIEW.png"
},
{
    id: 17,
    name: "19-02 OVERVIEW_WEATHER",
    airport: "IGRV",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IGRV/Reference/19-02 OVERVIEW_WEATHER.png"
},
{
    id: 18,
    name: "19-03 RWY 6",
    airport: "IGRV",
    author: "Aeronav",
    category: "GEN",
    runways: ["06"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IGRV/Reference/19-03 RWY 6.png"
},
{
    id: 19,
    name: "19-04 RWY 24",
    airport: "IGRV",
    author: "Aeronav",
    category: "GEN",
    runways: ["24"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IGRV/Reference/19-04 RWY 24.png"
},
{
    id: 20,
    name: "Grindavik ATCT_TRACON SOP",
    airport: "IGRV",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/SOPs/Grindavik ATCT_TRACON SOP.pdf"
},
{
    id: 21,
    name: "10-9 TAXI (AIRPORT INFO)",
    airport: "IGRV",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IGRV/Taxi/10-9 TAXI (AIRPORT INFO).pdf"
},
{
    id: 22,
    name: "10-9A TAKEOFF MINIMUMS",
    airport: "IGRV",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IGRV/Taxi/10-9A TAKEOFF MINIMUMS.pdf"
},
{
    id: 23,
    name: "10-9B PARKING GATES",
    airport: "IGRV",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IGRV/Taxi/10-9B PARKING GATES.pdf"
},
{
    id: 24,
    name: "10-3 CELAR 4 RNAV DEPARTURE",
    airport: "IGRV",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IGRV/SID/10-3 CELAR 4 RNAV DEPARTURE.png"
},
{
    id: 25,
    name: "10-3A GRINDAVIK 1 DEPARTURE",
    airport: "IGRV",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IGRV/SID/10-3A GRINDAVIK 1 DEPARTURE.pdf"
},
{
    id: 26,
    name: "10-3B HAWKN 1 RNAV DEPARTURE",
    airport: "IGRV",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IGRV/SID/10-3B HAWKN 1 RNAV DEPARTURE.png"
},
{
    id: 27,
    name: "10-3C THENR 3 RNAV DEPARTURE",
    airport: "IGRV",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IGRV/SID/10-3C THENR 3 RNAV DEPARTURE.png"
},
{
    id: 28,
    name: "10-3D YOUTH 4 RNAV DEPARTURE",
    airport: "IGRV",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IGRV/SID/10-3D YOUTH 4 RNAV DEPARTURE.png"
},
{
    id: 29,
    name: "10-2 GOLDN 1 RNAV ARRIVAL",
    airport: "IGRV",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IGRV/STAR/10-2 GOLDN 1 RNAV ARRIVAL.png"
},
{
    id: 30,
    name: "10-2A SPACE 1 RNAV ARRIVAL",
    airport: "IGRV",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IGRV/STAR/10-2A SPACE 1 RNAV ARRIVAL.png"
},
{
    id: 31,
    name: "12-1 RNAV (RNP) RWY 6",
    airport: "IGRV",
    author: "Aeronav",
    category: "APP",
    runways: ["06"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IGRV/Approach/12-1 RNAV (RNP) RWY 6.pdf"
},
{
    id: 32,
    name: "12-2 RNAV (RNP) RWY 24",
    airport: "IGRV",
    author: "Aeronav",
    category: "APP",
    runways: ["24"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IGRV/Approach/12-2 RNAV (RNP) RWY 24.png"
},
{
    id: 33,
    name: "39-01 AIRPORT OVERVIEW",
    airport: "IIAB",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IIAB/Reference/39-01 AIRPORT OVERVIEW.png"
},
{
    id: 34,
    name: "39-02 OVERVIEW/WEATHER",
    airport: "IIAB",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IIAB/Reference/39-02 OVERVIEW_WEATHER.png"
},
{
    id: 35,
    name: "30-9 TAXI (AIRPORT INFO)",
    airport: "IIAB",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IIAB/Taxi/30-9 TAXI (AIRPORT INFO).png"
},
{
    id: 36,
    name: "30-3 MCCONNELL 1 DEPARTURE",
    airport: "IIAB",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IIAB/SID/30-3 MCCONNELL 1 DEPARTURE.png"
},
{
    id: 37,
    name: "30-2 LARNACA 1 ARRIVAL",
    airport: "IIAB",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IIAB/STAR/30-2 LARNACA 1 ARRIVAL.png"
},
{
    id: 38,
    name: "31-1 ILS OR LOC RWY 9L",
    airport: "IIAB",
    author: "Aeronav",
    category: "APP",
    runways: ["09L"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IIAB/Approach/31-1 ILS OR LOC Rwy 9L.png"
},
{
    id: 39,
    name: "31-2 ILS OR LOC RWY 27R",
    airport: "IIAB",
    author: "Aeronav",
    category: "APP",
    runways: ["27R"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IIAB/Approach/31-2 ILS OR LOC Rwy 27R.png"
},
{
    id: 40,
    name: "19-01 AIRPORT OVERVIEW",
    airport: "IKFL",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IKFL/Reference/19-01 AIRPORT OVERVIEW.pdf"
},
{
    id: 41,
    name: "19-02 OVERVIEW/WEATHER",
    airport: "IKFL",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IKFL/Reference/19-02 OVERVIEW_WEATHER.pdf"
},
{
    id: 42,
    name: "19-03 RWY 7",
    airport: "IKFL",
    author: "Aeronav",
    category: "GEN",
    runways: ["07"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IKFL/Reference/19-03 RWY 7.pdf"
},
{
    id: 43,
    name: "19-04 RWY 16",
    airport: "IKFL",
    author: "Aeronav",
    category: "GEN",
    runways: ["16"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IKFL/Reference/19-04 RWY 16.pdf"
},
{
    id: 44,
    name: "19-05 RWY 25",
    airport: "IKFL",
    author: "Aeronav",
    category: "GEN",
    runways: ["25"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IKFL/Reference/19-05 RWY 25.pdf"
},
{
    id: 45,
    name: "19-06 RWY 34",
    airport: "IKFL",
    author: "Aeronav",
    category: "GEN",
    runways: ["34"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IKFL/Reference/19-06 RWY 34.pdf"
},
{
    id: 46,
    name: "IKFL VFR SECTIONAL - AeroNav",
    airport: "IKFL",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/VFR Sectionals (FAA style)/IKFL VFR SECTIONAL - AeroNav.pdf"
},
{
    id: 47,
    name: "SOP KEFLAVIK SOP",
    airport: "IKFL",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IKFL/Reference/Keflavik ATCT_TRACON SOP.pdf"
},
{
    id: 48,
    name: "10-9 TAXI (AIRPORT INFO)",
    airport: "IKFL",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IKFL/Taxi/10-9 TAXI (AIRPORT INFO).png"
},
{
    id: 49,
    name: "10-9A TAKEOFF MINIMUMS",
    airport: "IKFL",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IKFL/Taxi/10-9A TAKEOFF MINIMUMS.png"
},
{
    id: 50,
    name: "10-9B PARKING GATES",
    airport: "IKFL",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IKFL/Taxi/10-9B PARKING GATES.png"
},
{
    id: 51,
    name: "10-3 BLANK 1 DEPARTURE",
    airport: "IKFL",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IKFL/SID/10-3 BLANK 1 DEPARTURE.png"
},
{
    id: 52,
    name: "10-3A CELAR 5 RNAV DEPARTURE",
    airport: "IKFL",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IKFL/SID/10-3A CELAR 5 RNAV DEPARTURE .png"
},
{
    id: 53,
    name: "10-3B GRINDAVIK 2 DEPARTURE",
    airport: "IKFL",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IKFL/SID/10-3B GRINDAVIK 2 DEPARTURE.png"
},
{
    id: 54,
    name: "10-3C WILLG 1 RNAV DEPARTURE",
    airport: "IKFL",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IKFL/SID/10-3C WILLG 1 RNAV DEPARTURE.png"
},
{
    id: 55,
    name: "10-2 AWDEV 1 RNAV ARRIVAL",
    airport: "IKFL",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IKFL/STAR/10-2 AWDEV 1 RNAV ARRIVAL.png"
},
{
    id: 56,
    name: "10-2A SKKYE 1 RNAV ARRIVAL",
    airport: "IKFL",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IKFL/STAR/10-2A SKKYE 1 RNAV ARRIVAL.png"
},
{
    id: 57,
    name: "10-2B SPACE 2 RNAV ARRIVAL",
    airport: "IKFL",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IKFL/STAR/10-2B SPACE 2 RNAV ARRIVAL.png"
},
{
    id: 58,
    name: "11-1 ILS OR LOC RWY 7",
    airport: "IKFL",
    author: "Aeronav",
    category: "APP",
    runways: ["07"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IKFL/Approach/11-1 ILS OR LOC RWY 7 .png"
},
{
    id: 59,
    name: "11-2 ILS OR LOC RWY 25",
    airport: "IKFL",
    author: "Aeronav",
    category: "APP",
    runways: ["25"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IKFL/Approach/11-2 ILS OR LOC RWY 25.png"
},
{
    id: 60,
    name: "11-3 ILS OR LOC RWY 34",
    airport: "IKFL",
    author: "Aeronav",
    category: "APP",
    runways: ["34"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IKFL/Approach/11-3 ILS OR LOC RWY 34.png"
},
{
    id: 61,
    name: "12-20 RNAV (RNP) RWY 7",
    airport: "IKFL",
    author: "Aeronav",
    category: "APP",
    runways: ["07"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IKFL/Approach/12-20 RNAV (RNP) RWY 7.png"
},
{
    id: 62,
    name: "12-21 RNAV (RNP) RWY 16",
    airport: "IKFL",
    author: "Aeronav",
    category: "APP",
    runways: ["16"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IKFL/Approach/12-21 RNAV (RNP) RWY 16.png"
},
{
    id: 63,
    name: "12-22 RNAV (RNP) RWY 25",
    airport: "IKFL",
    author: "Aeronav",
    category: "APP",
    runways: ["25"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IKFL/Approach/12-22 RNAV (RNP) RWY 25.png"
},
{
    id: 64,
    name: "12-23 RNAV (RNP) RWY 34",
    airport: "IKFL",
    author: "Aeronav",
    category: "APP",
    runways: ["34"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IKFL/Approach/12-23 RNAV (RNP) RWY 34.png"
},
{
    id: 65,
    name: "13-1 VOR RWY 16",
    airport: "IKFL",
    author: "Aeronav",
    category: "APP",
    runways: ["16"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IKFL/Approach/13-1 VOR RWY 16.png"
},
{
    id: 66,
    name: "19-01 AIRPORT OVERVIEW",
    airport: "ILAR",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ILAR/Reference/19-01 AIRPORT OVERVIEW.png"
},
{
    id: 67,
    name: "19-02 OVERVIEW/WEATHER",
    airport: "ILAR",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ILAR/Reference/19-02 OVERVIEW_WEATHER.png"
},
{
    id: 68,
    name: "19-03 RWY 6",
    airport: "ILAR",
    author: "Aeronav",
    category: "GEN",
    runways: ["06"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ILAR/Reference/19-03 RWY 6.png"
},
{
    id: 69,
    name: "19-04 RWY 24",
    airport: "ILAR",
    author: "Aeronav",
    category: "GEN",
    runways: ["24"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ILAR/Reference/19-04 RWY 24.png"
},
{
    id: 70,
    name: "SOP LARNACA SOP",
    airport: "ILAR",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/SOPs/Larnaca ATCT_TRACON SOP.pdf"
},
{
    id: 71,
    name: "VFR ILAR VFR SECTIONAL",
    airport: "ILAR",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/VFR Sectionals (FAA style)/ILAR VFR SECTIONAL - AeroNav (sxelent).pdf"
},
{
    id: 72,
    name: "10-9 TAXI (AIRPORT INFO)",
    airport: "ILAR",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ILAR/Taxi/10-9 TAXI (AIRPORT INFO).png"
},
{
    id: 73,
    name: "10-9A TAKEOFF MINIMUMS",
    airport: "ILAR",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ILAR/Taxi/10-9A TAKEOFF MINIMUMS.png"
},
{
    id: 74,
    name: "10-9B PARKING GATES",
    airport: "ILAR",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ILAR/Taxi/10-9B PARKING GATES.png"
},
{
    id: 75,
    name: "10-3 GRASS 1 RNAV DEPARTURE",
    airport: "ILAR",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ILAR/SID/10-3 GRASS 1 RNAV DEPARTURE.png"
},
{
    id: 76,
    name: "10-3A LARNACA 1 DEPARTURE",
    airport: "ILAR",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ILAR/SID/10-3A LARNACA 1 DEPARTURE.png"
},
{
    id: 77,
    name: "10-3B ODOKU 1 RNAV DEPARTURE",
    airport: "ILAR",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ILAR/SID/10-3B ODOKU 1 RNAV DEPARTURE.png"
},
{
    id: 78,
    name: "10-3C RENTS 1 RNAV DEPARTURE",
    airport: "ILAR",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ILAR/SID/10-3C RENTS 1 RNAV DEPARTURE.png"
},
{
    id: 79,
    name: "10-2 LUBAN 1 RNAV ARRIVAL",
    airport: "ILAR",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ILAR/STAR/10-2 LUBAN 1 RNAV ARRIVAL.png"
},
{
    id: 80,
    name: "10-2A SOUTHERN 1 RNAV ARRIVAL",
    airport: "ILAR",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ILAR/STAR/10-2A SOUTHERN 1 RNAV ARRIVAL.png"
},
{
    id: 81,
    name: "10-2B WESTERN 1 RNAV ARRIVAL",
    airport: "ILAR",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ILAR/STAR/10-2B WESTERN 1 RNAV ARRIVAL.png"
},
{
    id: 82,
    name: "11-1 ILS OR LOC RWY 24",
    airport: "ILAR",
    author: "Aeronav",
    category: "APP",
    runways: ["24"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ILAR/Approach/11-1 ILS OR LOC RWY 24.png"
},
{
    id: 83,
    name: "12-1 RNAV (RNP) RWY 6",
    airport: "ILAR",
    author: "Aeronav",
    category: "APP",
    runways: ["06"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ILAR/Approach/12-1 RNAV (RNP) RWY 6.png"
},
{
    id: 84,
    name: "12-2 RNAV (RNP) RWY 24",
    airport: "ILAR",
    author: "Aeronav",
    category: "APP",
    runways: ["24"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ILAR/Approach/12-2 RNAV (RNP) RWY 24.png"
},
{
    id: 85,
    name: "13-1 VOR DME RWY 6",
    airport: "ILAR",
    author: "Aeronav",
    category: "APP",
    runways: ["06"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ILAR/Approach/13-1 VOR DME RWY 6.png"
},
{
    id: 86,
    name: "19-1 NORTH CYPRUS VISUAL",
    airport: "ILAR",
    author: "Aeronav",
    category: "APP",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ILAR/Approach/19-1 NORTH CYPRUS VISUAL.png"
},
{
    id: 87,
    name: "29-01 AIRPORT OVERVIEW",
    airport: "IMLR",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IMLR/Reference/29-01 AIRPORT OVERVIEW.png"
},
{
    id: 88,
    name: "29-02 OVERVIEW/WEATHER",
    airport: "IMLR",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IMLR/Reference/29-02 OVERVIEW_WEATHER.png"
},
{
    id: 89,
    name: "29-03 RWY 7",
    airport: "IMLR",
    author: "Aeronav",
    category: "GEN",
    runways: ["07"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IMLR/Reference/29-03 RWY 7.png"
},
{
    id: 90,
    name: "29-04 RWY 25",
    airport: "IMLR",
    author: "Aeronav",
    category: "GEN",
    runways: ["25"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IMLR/Reference/29-04 RWY 25.png"
},
{
    id: 91,
    name: "20-9 TAXI (AIRPORT INFO)",
    airport: "IMLR",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IMLR/Taxi/20-9 TAXI (AIRPORT INFO), TAKEOFF MINIMUMS, PARKING GATES.png"
},
{
    id: 92,
    name: "20-3 BEANS 3 RNAV DEPARTURE",
    airport: "IMLR",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IMLR/SID/20-3 BEANS 3 RNAV DEPARTURE.png"
},
{
    id: 93,
    name: "20-3A HAWFA 1 RNAV DEPARTURE",
    airport: "IMLR",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IMLR/SID/20-3A HAWFA 1 RNAV DEPARTURE.png"
},
{
    id: 94,
    name: "20-3B KENED 2 RNAV DEPARTURE",
    airport: "IMLR",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IMLR/SID/20-3B KENED 2 RNAV DEPARTURE.png"
},
{
    id: 95,
    name: "20-3C MELLOR 1 DEPARTURE",
    airport: "IMLR",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IMLR/SID/20-3C MELLOR 1 DEPARTURE.png"
},
{
    id: 96,
    name: "20-3D SAWPE 1 RNAV DEPARTURE",
    airport: "IMLR",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IMLR/SID/20-3D SAWPE 1 RNAV DEPARTURE.png"
},
{
    id: 97,
    name: "20-2 BIGDY 1 RNAV ARRIVAL",
    airport: "IMLR",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IMLR/STAR/20-2 BIGDY 1 RNAV ARRIVAL.png"
},
{
    id: 98,
    name: "20-2A BUCFA 1 RNAV ARRIVAL",
    airport: "IMLR",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IMLR/STAR/20-2A BUCFA 1 RNAV ARRIVAL.png"
},
{
    id: 99,
    name: "20-2B NORTHERN 1 RNAV ARRIVAL",
    airport: "IMLR",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IMLR/STAR/20-2B NORTHERN 1 RNAV ARRIVAL.png"
},
{
    id: 100,
    name: "20-2C URMOM 1 RNAV ARRIVAL",
    airport: "IMLR",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IMLR/STAR/20-2C URMOM 1 RNAV ARRIVAL.png"
},
{
    id: 101,
    name: "21-1 ILS OR LOC RWY 7",
    airport: "IMLR",
    author: "Aeronav",
    category: "APP",
    runways: ["07"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IMLR/Approach/21-1 ILS OR LOC RWY 7.png"
},
{
    id: 102,
    name: "21-2 ILS OR LOC RWY 25",
    airport: "IMLR",
    author: "Aeronav",
    category: "APP",
    runways: ["25"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IMLR/Approach/21-2 ILS OR LOC RWY 25.png"
},
{
    id: 103,
    name: "22-1 RNAV (GPS) RWY 7",
    airport: "IMLR",
    author: "Aeronav",
    category: "APP",
    runways: ["07"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IMLR/Approach/22-1 RNAV (GPS) RWY 7.png"
},
{
    id: 104,
    name: "22-2 RNAV (GPS) RWY 25",
    airport: "IMLR",
    author: "Aeronav",
    category: "APP",
    runways: ["25"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IMLR/Approach/22-2 RNAV (GPS) RWY 25.png"
},
{
    id: 105,
    name: "29-1 MELLOR BRIDGE VISUAL RWY 25",
    airport: "IMLR",
    author: "Aeronav",
    category: "APP",
    runways: ["25"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IMLR/Approach/29-1 MELLOR BRIDGE VISUAL RWY 7.png"
},
{
    id: 106,
    name: "29-01 AIRPORT OVERVIEW",
    airport: "IPAP",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPAP/Reference/29-01 AIRPORT OVERVIEW.png"
},
{
    id: 107,
    name: "29-02 OVERVIEW/WEATHER",
    airport: "IPAP",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPAP/Reference/29-02 OVERVIEW_WEATHER.png"
},
{
    id: 108,
    name: "20-9 TAXI (AIRPORT INFO)",
    airport: "IPAP",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPAP/Taxi/20-9 TAXI (AIRPORT INFO).png"
},
{
    id: 109,
    name: "20-9A TAKEOFF MINIMUMS",
    airport: "IPAP",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPAP/Taxi/20-9A TAKEOFF MINIMUMS.png"
},
{
    id: 110,
    name: "20-9B PARKING GATES",
    airport: "IPAP",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPAP/Taxi/20-9B PARKING GATES.png"
},
{
    id: 111,
    name: "20-3 KINDLE 1 RNAV DEPARTURE",
    airport: "IPAP",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPAP/SID/20-3 KINDLE 1 RNAV DEPARTURE.png"
},
{
    id: 112,
    name: "20-3A PAPHOS 1 DEPARTURE",
    airport: "IPAP",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPAP/SID/20-3A PAPHOS 1 DEPARTURE.png"
},
{
    id: 113,
    name: "20-2 JAMSI 1 RNAV ARRIVAL",
    airport: "IPAP",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPAP/STAR/20-2 JAMSI 1 RNAV ARRIVAL.png"
},
{
    id: 114,
    name: "20-2A JUSTY 1 RNAV ARRIVAL",
    airport: "IPAP",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPAP/STAR/20-2A JUSTY 1 RNAV ARRIVAL.png"
},
{
    id: 115,
    name: "21-1 ILS OR LOC RWY 17",
    airport: "IPAP",
    author: "Aeronav",
    category: "APP",
    runways: ["17"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPAP/Approach/21-1 ILS OR LOC RWY 17.png"
},
{
    id: 116,
    name: "21-2 ILS OR LOC RWY 35",
    airport: "IPAP",
    author: "Aeronav",
    category: "APP",
    runways: ["35"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPAP/Approach/21-2 ILS OR LOC RWY 35.png"
},
{
    id: 117,
    name: "19-01 AIRPORT OVERVIEW",
    airport: "IPPH",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPPH/Reference/19-01 AIRPORT OVERVIEW.png"
},
{
    id: 118,
    name: "19-02 OVERVIEW/WEATHER",
    airport: "IPPH",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPPH/Reference/19-02 OVERVIEW_WEATHER.png"
},
{
    id: 119,
    name: "19-03 RWY 11",
    airport: "IPPH",
    author: "Aeronav",
    category: "GEN",
    runways: ["11"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPPH/Reference/19-03 RWY 11.png"
},
{
    id: 120,
    name: "19-04 RWY 15",
    airport: "IPPH",
    author: "Aeronav",
    category: "GEN",
    runways: ["15"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPPH/Reference/19-04 RWY 15.png"
},
{
    id: 121,
    name: "19-05 RWY 29",
    airport: "IPPH",
    author: "Aeronav",
    category: "GEN",
    runways: ["29"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPPH/Reference/19-05 RWY 29.png"
},
{
    id: 122,
    name: "19-06 RWY 33",
    airport: "IPPH",
    author: "Aeronav",
    category: "GEN",
    runways: ["33"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPPH/Reference/19-06 RWY 33.png"
},
{
    id: 123,
    name: "LOA PER-ZLR LOA",
    airport: "IPPH",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/SOPs/PER-ZLR LOA.pdf"
},
{
    id: 124,
    name: "SOP PERTH SOP",
    airport: "IPPH",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/SOPs/Perth ATCT_TRACON SOP.pdf"
},
{
    id: 125,
    name: "10-9 TAXI (AIRPORT INFO)",
    airport: "IPPH",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPPH/Taxi/10-9 TAXI (AIRPORT INFO).png"
},
{
    id: 126,
    name: "10-9A TAKEOFF MINIMUMS",
    airport: "IPPH",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPPH/Taxi/10-9A TAKEOFF MINIMUMS.png"
},
{
    id: 127,
    name: "10-9A1 TAKEOFF OBSTACLE NOTES/NADP",
    airport: "IPPH",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPPH/Taxi/10-9A1 TAKEOFF OBSTACLE NOTES.png"
},
{
    id: 128,
    name: "10-9B PARKING GATES",
    airport: "IPPH",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPPH/Taxi/10-9B PARKING GATES.png"
},
{
    id: 129,
    name: "10-9C A380/B747 TAXI ROUTES",
    airport: "IPPH",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPPH/Taxi/10-9C A380_B747 TAXI ROUTES.png"
},
{
    id: 130,
    name: "10-9D A225 TAXI ROUTES",
    airport: "IPPH",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPPH/Taxi/10-9D A225 TAXI ROUTES.png"
},
{
    id: 131,
    name: "10-3 CAMEL 2 RNAV DEPARTURE",
    airport: "IPPH",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPPH/SID/10-3 CAMEL 2 RNAV DEPARTURE.png"
},
{
    id: 132,
    name: "10-3A DINER 2 RNAV DEPARTURE",
    airport: "IPPH",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPPH/SID/10-3A DINER 2 RNAV DEPARTURE.png"
},
{
    id: 133,
    name: "10-3B NARRX 1 RNAV DEPARTURE",
    airport: "IPPH",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPPH/SID/10-3B NARXX 1 RNAV DEPARTURE.png"
},
{
    id: 134,
    name: "10-3C PERTH 2 RNAV DEPARTURE",
    airport: "IPPH",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPPH/SID/10-3C PERTH 2 DEPARTURE.png"
},
{
    id: 135,
    name: "10-2 HONDA 2 RNAV ARRIVAL",
    airport: "IPPH",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPPH/STAR/10-2 HONDA 2 RNAV ARRIVAL.png"
},
{
    id: 136,
    name: "10-2A SISTA 2 RNAV ARRIVAL",
    airport: "IPPH",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPPH/STAR/10-2A SISTA 2 RNAV ARRIVAL.png"
},
{
    id: 137,
    name: "10-2B TALIS 2 RNAV ARRIVAL",
    airport: "IPPH",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPPH/STAR/10-2B TALIS 2 RNAV ARRIVAL.png"
},
{
    id: 138,
    name: "11-1 ILS OR LOC RWY 11",
    airport: "IPPH",
    author: "Aeronav",
    category: "APP",
    runways: ["11"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPPH/Approach/11-1 ILS OR LOC RWY 11.png"
},
{
    id: 139,
    name: "11-3 LDA Z RWY 29",
    airport: "IPPH",
    author: "Aeronav",
    category: "APP",
    runways: ["29"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPPH/Approach/11-3 LDA Z RWY 29.png"
},
{
    id: 140,
    name: "11-4 LDA Y RWY 29",
    airport: "IPPH",
    author: "Aeronav",
    category: "APP",
    runways: ["29"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPPH/Approach/11-4 LDA Y RWY 29.png"
},
{
    id: 141,
    name: "12-20 RNAV (RNP) Z RWY 29",
    airport: "IPPH",
    author: "Aeronav",
    category: "APP",
    runways: ["29"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPPH/Approach/12-20 RNAV (RNP) Z RWY 29.png"
},
{
    id: 142,
    name: "12-40 GLS RWY 33",
    airport: "IPPH",
    author: "Aeronav",
    category: "APP",
    runways: ["33"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPPH/Approach/12-40 GLS RWY 33.png"
},
{
    id: 143,
    name: "19-2 HAVEN ISLAND VISUAL RWYS 29/33",
    airport: "IPPH",
    author: "Aeronav",
    category: "APP",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPPH/Approach/19-2 HAVEN ISLAND VISUAL RWYS 29 33.png"
},
{
    id: 144,
    name: "19-3 HAVEN STACKS VISUAL RWYS 29/33",
    airport: "IPPH",
    author: "Aeronav",
    category: "APP",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IPPH/Approach/19-3 HAVEN STACKS VISUAL RWYS 29 33.png"
},
{
    id: 145,
    name: "10-1B CLASS B AIRSPACE",
    airport: "IRFD",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/Reference/10-1B CLASS B AIRSPACE.png"
},
{
    id: 146,
    name: "19-01 AIRPORT OVERVIEW",
    airport: "IRFD",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/Reference/19-01 AIRPORT OVERVIEW.png"
},
{
    id: 147,
    name: "19-02 OVERVIEW/WEATHER",
    airport: "IRFD",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/Reference/19-02 OVERVIEW_WEATHER.png"
},
{
    id: 148,
    name: "19-03 RWY 7L",
    airport: "IRFD",
    author: "Aeronav",
    category: "GEN",
    runways: ["07L"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/Reference/19-03 RWY 7L.png"
},
{
    id: 149,
    name: "19-04 RWY 7C/R",
    airport: "IRFD",
    author: "Aeronav",
    category: "GEN",
    runways: ["07C","07R"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/Reference/19-04 RWY 7C_R.png"
},
{
    id: 150,
    name: "19-05 RWY 25L/C",
    airport: "IRFD",
    author: "Aeronav",
    category: "GEN",
    runways: ["25L","25C"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/Reference/19-05 RWY 25L_C.png"
},
{
    id: 151,
    name: "19-06 RWY 25R",
    airport: "IRFD",
    author: "Aeronav",
    category: "GEN",
    runways: ["25R"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/Reference/19-06 RWY 25R.png"
},
{
    id: 152,
    name: "SOP ROCKFORD SOP",
    airport: "IRFD",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/SOPs/Greater Rockford ATCT_TRACON SOP.pdf"
},
{
    id: 153,
    name: "VFR IRFD VFR SECTIONAL",
    airport: "IRFD",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/VFR Sectionals (FAA style)/IRFD VFR SECTIONAL - AeroNav (sxelent).png"
},
{
    id: 154,
    name: "10-9 TAXI (AIRPORT INFO)",
    airport: "IRFD",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/Taxi/10-9 TAXI (AIRORT INFO).png"
},
{
    id: 155,
    name: "10-9A TAKEOFF MINIMUMS",
    airport: "IRFD",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/Taxi/10-9A TAKEOFF MINIMUMS.png"
},
{
    id: 156,
    name: "10-9A1 TAKEOFF OBSTACLE NOTES/NADP",
    airport: "IRFD",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/Taxi/10-9A1 TAKEOFF OBSTACLE NOTES.png"
},
{
    id: 157,
    name: "10-9B PARKING GATES",
    airport: "IRFD",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/Taxi/10-9B PARKING GATES.png"
},
{
    id: 158,
    name: "10-9C A380/B747 TAXI ROUTES",
    airport: "IRFD",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/Taxi/10-9C A380_B747 TAXI ROUTES.png"
},
{
    id: 159,
    name: "10-9D A225 TAXI ROUTES",
    airport: "IRFD",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/Taxi/10-9D A225 TAXI ROUTES.png"
},
{
    id: 160,
    name: "10-3 DARRK 3 RNAV DEPARTURE",
    airport: "IRFD",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/SID/10-3 DARRK 3 RNAV DEPARTURE.png"
},
{
    id: 161,
    name: "10-3A KENED 2 RNAV DEPARTURE",
    airport: "IRFD",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/SID/10-3A KENED 2 RNAV DEPARTURE.png"
},
{
    id: 162,
    name: "10-3B LOGAN 4 RNAV DEPARTURE",
    airport: "IRFD",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/SID/10-3B LOGAN 4 RNAV DEPARTURE.png"
},
{
    id: 163,
    name: "10-3C OSHNN 1 RNAV DEPARTURE",
    airport: "IRFD",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/SID/10-3C OSHNN 1 RNAV DEPARTURE.png"
},
{
    id: 164,
    name: "10-3D ROCKFORD 6 DEPARTURE",
    airport: "IRFD",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/SID/10-3D ROCKFORD 6 DEPARTURE.png"
},
{
    id: 165,
    name: "10-3E TRAINING 1 RNAV DEPARTURE",
    airport: "IRFD",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/SID/10-3E TRAINING 1 RNAV DEPARTURE.png"
},
{
    id: 166,
    name: "10-3F WNNDY 3 RNAV DEPARTURE",
    airport: "IRFD",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/SID/10-3F WNDDY 3 RNAV DEPARTURE.png"
},
{
    id: 167,
    name: "10-3OB1 TAKEOFF OBSTACLE NOTES",
    airport: "IRFD",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/SID/10-3OB1 TAKEOFF OBTACLE NOTES.png"
},
{
    id: 168,
    name: "10-2 BEANS 1 RNAV ARRIVAL",
    airport: "IRFD",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/STAR/10-2 IRFD BEANS 1 RNAV ARRIVAL.png"
},
{
    id: 169,
    name: "10-2A GORDO 1 ARRIVAL",
    airport: "IRFD",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/STAR/10-2A IRFD GORDO 1 ARRIVAL.png"
},
{
    id: 170,
    name: "10-2B JAMSI 1 RNAV ARRIVAL",
    airport: "IRFD",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/STAR/10-2B IRFD JAMSI 1 RNAV ARRIVAL.png"
},
{
    id: 171,
    name: "10-2C KUNAV 2 RNAV ARRIVAL",
    airport: "IRFD",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/STAR/10-2C IRFD KUNAV 2 RNAV ARRIVAL.png"
},
{
    id: 172,
    name: "10-2D MATRX 1 ARRIVAL",
    airport: "IRFD",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/STAR/10-2D IRFD MATRX 1 ARRIVAL.png"
},
{
    id: 173,
    name: "10-2E MELLOR 1 ARRIVAL",
    airport: "IRFD",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/STAR/10-2E IRFD MELLOR 1 ARRIVAL.png"
},
{
    id: 174,
    name: "10-2F POPPY 3 RNAV ARRIVAL",
    airport: "IRFD",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/STAR/10-2F IRFD POPPY 3 RNAV ARRIVAL.png"
},
{
    id: 175,
    name: "10-2G SUNST 3 RNAV ARRIVAL",
    airport: "IRFD",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/STAR/10-2G IRFD SUNST 3 RNAV ARRIVAL.png"
},
{
    id: 176,
    name: "10-2H WILEK 1 ARRIVAL",
    airport: "IRFD",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/STAR/10-2H IRFD WILEK 1 ARRIVAL.png"
},
{
    id: 177,
    name: "11-0 ILS PRM USER GUIDE",
    airport: "IRFD",
    author: "Aeronav",
    category: "APP",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/Approach/11-0 ILS PRM USER GUIDE.png"
},
{
    id: 178,
    name: "11-1 ILS OR LOC RWY 25L",
    airport: "IRFD",
    author: "Aeronav",
    category: "APP",
    runways: ["25L"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/Approach/11-1 ILS OR LOC RWY 25L.png"
},
{
    id: 179,
    name: "11-2 ILS OR LOC RWY 25C",
    airport: "IRFD",
    author: "Aeronav",
    category: "APP",
    runways: ["25C"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/Approach/11-2 ILS OR LOC RWY 25C.png"
},
{
    id: 180,
    name: "11-2A ILS PRM RWY 25C",
    airport: "IRFD",
    author: "Aeronav",
    category: "APP",
    runways: ["25C"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/Approach/11-2A ILS PRM RWY 25C.png"
},
{
    id: 181,
    name: "11-3 ILS OR LOC RWY 25R",
    airport: "IRFD",
    author: "Aeronav",
    category: "APP",
    runways: ["25R"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/Approach/11-3 ILS OR LOC RWY 25R.png"
},
{
    id: 182,
    name: "12-1 RNAV (RNP) RWY 7R",
    airport: "IRFD",
    author: "Aeronav",
    category: "APP",
    runways: ["07R"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/Approach/12-1 RNAV (RNP) RWY 7R.png"
},
{
    id: 183,
    name: "12-2 RNAV (RNP) RWY 7C",
    airport: "IRFD",
    author: "Aeronav",
    category: "APP",
    runways: ["07C"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/Approach/12-2 RNAV (RNP) RWY 7C.png"
},
{
    id: 184,
    name: "12-3 RNAV (RNP) RWY 7L",
    airport: "IRFD",
    author: "Aeronav",
    category: "APP",
    runways: ["07L"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/Approach/12-3 RNAV (RNP) RWY 7L.png"
},
{
    id: 185,
    name: "13-1 VOR GPS RWY 7L/C",
    airport: "IRFD",
    author: "Aeronav",
    category: "APP",
    runways: ["07L","07C"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/Approach/13-1 VOR GPS RWY 7L_C.png"
},
{
    id: 186,
    name: "19-1 RIVER PASS VISUAL RWY 7L/C/R",
    airport: "IRFD",
    author: "Aeronav",
    category: "APP",
    runways: ["07L","07C","07R"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/Approach/19-1 RIVER PASS VISUAL RWY 7L_C_R.png"
},
{
    id: 187,
    name: "19-2 DYNAMIX VALLEY VISUAL RWY 7L/C/R",
    airport: "IRFD",
    author: "Aeronav",
    category: "APP",
    runways: ["07L","07C","07R"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/Approach/19-2 DYNAMIX VALLEY VISUAL RWY 7L_C_R.png"
},
{
    id: 188,
    name: "19-3 SHORELINE VISUAL RWY 7L/C/R",
    airport: "IRFD",
    author: "Aeronav",
    category: "APP",
    runways: ["07L","07C","07R"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IRFD/Approach/19-3 SHORELINE VISUAL RWY 7L_C_R.png"
},
{
    id: 189,
    name: "19-01 AIRPORT OVERVIEW",
    airport: "ISAU",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ISAU/Reference/19-01 AIRPORT OVERVIEW.png"
},
{
    id: 190,
    name: "19-02 OVERVIEW/WEATHER",
    airport: "ISAU",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ISAU/Reference/19-02 OVERVIEW_WEATHER.png"
},
{
    id: 191,
    name: "19-03 RWY 8",
    airport: "ISAU",
    author: "Aeronav",
    category: "GEN",
    runways: ["08"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ISAU/Reference/19-03 RWY 8.png"
},
{
    id: 192,
    name: "19-04 RWY 26",
    airport: "ISAU",
    author: "Aeronav",
    category: "GEN",
    runways: ["26"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ISAU/Reference/19-04 RWY 26.png"
},
{
    id: 193,
    name: "10-9 TAXI (AIRPORT INFO)",
    airport: "ISAU",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ISAU/Taxi/10-9 TAXI (AIRPORT INFO), TAKEOFF MINIMUMS, PARKING GATES.png"
},
{
    id: 194,
    name: "10-9A DE-ICING",
    airport: "ISAU",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ISAU/Taxi/10-9A DE-ICING.png"
},
{
    id: 195,
    name: "10-3 BORDER 1 DEPARTURE",
    airport: "ISAU",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ISAU/SID/10-3 BORDER 1 DEPARTURE.pdf"
},
{
    id: 196,
    name: "10-3A ECHHO 1 RNAV DEPARTURE",
    airport: "ISAU",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ISAU/SID/10-3A ECHHO 1 RNAV DEPARTURE.png"
},
{
    id: 197,
    name: "10-3B SAUTHEMPTONA 1 DEPARTURE",
    airport: "ISAU",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ISAU/SID/10-3B SAUTHEMPTONA 1 DEPARTURE.png"
},
{
    id: 198,
    name: "10-3C SAYOW 1 RNAV DEPARTURE",
    airport: "ISAU",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ISAU/SID/10-3C SAYOW 1 RNAV DEPARTURE.png"
},
{
    id: 199,
    name: "10-3D ZZOOO 1 RNAV DEPARTURE",
    airport: "ISAU",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ISAU/SID/10-3D ZZOOO 1 RNAV DEPARTURE.png"
},
{
    id: 200,
    name: "10-2 ALDER 1 RNAV ARRIVAL",
    airport: "ISAU",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ISAU/STAR/10-2 ALDER 1 RNAV ARRIVAL.png"
},
{
    id: 201,
    name: "10-2A GEORG 1 RNAV ARRIVAL",
    airport: "ISAU",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ISAU/STAR/10-2A GEORG 1 RNAV ARRIVAL.png"
},
{
    id: 202,
    name: "10-2B VYDDA 1 RNAV ARRIVAL",
    airport: "ISAU",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ISAU/STAR/10-2B VYDDA 1 RNAV ARRIVAL.png"
},
{
    id: 203,
    name: "11-1 ILS OR LOC RWY 8",
    airport: "ISAU",
    author: "Aeronav",
    category: "APP",
    runways: ["08"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ISAU/Approach/11-1 ILS OR LOC RWY 8.png"
},
{
    id: 204,
    name: "11-2 ILS OR LOC RWY 26",
    airport: "ISAU",
    author: "Aeronav",
    category: "APP",
    runways: ["26"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ISAU/Approach/11-2 ILS OR LOC RWY 26.png"
},
{
    id: 205,
    name: "12-1 RNAV (GPS) RWY 8",
    airport: "ISAU",
    author: "Aeronav",
    category: "APP",
    runways: ["08"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ISAU/Approach/12-1 RNAV (GPS) RWY 8.png"
},
{
    id: 206,
    name: "12-2 RNAV (GPS) RWY 26",
    airport: "ISAU",
    author: "Aeronav",
    category: "APP",
    runways: ["26"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ISAU/Approach/12-2 RNAV (GPS) RWY 26.png"
},
{
    id: 207,
    name: "19-01 AIRPORT OVERVIEW",
    airport: "ITKO",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO/Reference/19-01 AIRPORT OVERVIEW.png"
},
{
    id: 208,
    name: "19-02 OVERVIEW/WEATHER",
    airport: "ITKO",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO/Reference/19-02 OVERVIEW_WEATHER.png"
},
{
    id: 209,
    name: "19-03 RWY 2",
    airport: "ITKO",
    author: "Aeronav",
    category: "GEN",
    runways: ["02"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO/Reference/19-03 RWY 2.png"
},
{
    id: 210,
    name: "19-04 RWY 20",
    airport: "ITKO",
    author: "Aeronav",
    category: "GEN",
    runways: ["20"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO/Reference/19-04 RWY 20.png"
},
{
    id: 211,
    name: "19-05 RWY 13",
    airport: "ITKO",
    author: "Aeronav",
    category: "GEN",
    runways: ["13"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO/Reference/19-05 RWY 13.png"
},
{
    id: 212,
    name: "19-06 RWY 31",
    airport: "ITKO",
    author: "Aeronav",
    category: "GEN",
    runways: ["31"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO/Reference/19-05 RWY 31.png"
},
{
    id: 213,
    name: "SOP TOKYO SOP",
    airport: "ITKO",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/SOPs/Tokyo ATCT_TRACON SOP.pdf"
},
{
    id: 214,
    name: "VFR ITKO VFR SECTIONAL",
    airport: "ITKO",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/VFR Sectionals (FAA style)/ITKO VFR SECTIONAL - AeroNav (sxelent).pdf"
},
{
    id: 215,
    name: "10-9 TAXI (AIRPORT INFO)",
    airport: "ITKO",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO/Taxi/10-9 TAXI (AIRPORT INFO).png"
},
{
    id: 216,
    name: "10-9A TAKEOFF MINIMUMS",
    airport: "ITKO",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO/Taxi/10-9A TAKEOFF MINIMUMS.png"
},
{
    id: 217,
    name: "10-9A1 TAKEOFF OBSTACLE NOTES",
    airport: "ITKO",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO/Taxi/10-9A1 TAKEOFF OBSTACLE NOTES.png"
},
{
    id: 218,
    name: "10-9B PARKING GATES",
    airport: "ITKO",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO/Taxi/10-9B PARKING GATES.png"
},
{
    id: 219,
    name: "10-9E DE-ICING",
    airport: "ITKO",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO/Taxi/10-9E DE-ICING.png"
},
{
    id: 220,
    name: "10-3 ASTRO 1 RNAV DEPARTURE (Obsolete)",
    airport: "ITKO",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO/SID OBSOLETE/10-3 ASTRO 1 RNAV DEPARTURE.png"
},
{
    id: 221,
    name: "10-3 GULEG 1 RNAV DEPARTURE",
    airport: "ITKO",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO New Charts/SIDs/10-3 GULEG 1 RNAV DEPARTURE.png"
},
{
    id: 222,
    name: "10-3A HONDA 1 RNAV DEPARTURE (Obsolete)",
    airport: "ITKO",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO/SID OBSOLETE/10-3A HONDA 1 RNAV DEPARTURE.png"
},
{
    id: 223,
    name: "10-3A HONDA 2 RNAV DEPARTURE",
    airport: "ITKO",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO New Charts/SIDs/10-3A HONDA 2 RNAV DEPARTURE.png"
},
{
    id: 224,
    name: "10-3B LETSE 1 RNAV DEPARTURE (Obsolete)",
    airport: "ITKO",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO/SID OBSOLETE/10-3B LETSE 1 RNAV DEPARTURE.png"
},
{
    id: 225,
    name: "10-3B ONDER 2 RNAV DEPARTURE",
    airport: "ITKO",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO New Charts/SIDs/10-3B ONDER 2 RNAV DEPARTURE.png"
},
{
    id: 226,
    name: "10-3C ONDER 1 RNAV DEPARTURE (Obsolete)",
    airport: "ITKO",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO/SID OBSOLETE/10-3C ONDER 1 RNAV DEPARTURE.png"
},
{
    id: 227,
    name: "10-3C RENDR 1 RNAV DEPARTURE",
    airport: "ITKO",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO New Charts/SIDs/10-3C RENDR 1 RNAV DEPARTURE.png"
},
{
    id: 228,
    name: "10-3D TOKYO 1 DEPARTURE (Obsolete)",
    airport: "ITKO",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO/SID OBSOLETE/10-3D TOKYO 1 DEPARTURE.png"
},
{
    id: 229,
    name: "10-3D TOKYO 2 DEPARTURE",
    airport: "ITKO",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO New Charts/SIDs/10-3D TOKYO 2 DEPARTURE.png"
},
{
    id: 230,
    name: "10-2 DNZIO 1 RNAV ARRIVAL",
    airport: "ITKO",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO New Charts/STARs/10-2 DNZIO 1 RNAV ARRIVAL.png"
},
{
    id: 231,
    name: "10-2 GULEG 1 RNAV ARRIVAL (Obsolete)",
    airport: "ITKO",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO/STAR OBSOLETE/10-2 GULEG 1 RNAV ARRIVAL.png"
},
{
    id: 232,
    name: "10-2A ISLAND 2 RNAV ARRIVAL (Obsolete)",
    airport: "ITKO",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO/STAR OBSOLETE/10-2A ISLAND 2 RNAV ARRIVAL.png"
},
{
    id: 233,
    name: "10-2A JOOPY 1 RNAV ARRIVAL",
    airport: "ITKO",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO New Charts/STARs/10-2A JOOPY 1 RNAV ARRIVAL.png"
},
{
    id: 234,
    name: "10-2B KNIFE 2 RNAV ARRIVAL (Obsolete)",
    airport: "ITKO",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO/STAR OBSOLETE/10-2B KNIFE 2 RNAV ARRIVAL.png"
},
{
    id: 235,
    name: "10-2B SAINT 1 RNAV ARRIVAL",
    airport: "ITKO",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO New Charts/STARs/10-2B SAINT 1 RNAV ARRIVAL.png"
},
{
    id: 236,
    name: "10-2C PIPER 2 RNAV ARRIVAL (Obsolete)",
    airport: "ITKO",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO/STAR OBSOLETE/10-2C PIPER 2 RNAV ARRIVAL.png"
},
{
    id: 237,
    name: "11-1 ILS OR LOC RWY 13",
    airport: "ITKO",
    author: "Aeronav",
    category: "APP",
    runways: ["13"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO/Approach/11-1 ILS OR LOC RWY 13.png"
},
{
    id: 238,
    name: "11-2 ILS OR LOC RWY 20",
    airport: "ITKO",
    author: "Aeronav",
    category: "APP",
    runways: ["20"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO/Approach/11-2 ILS OR LOC RWY 20.png"
},
{
    id: 239,
    name: "11-3 ILS OR LOC RWY 31",
    airport: "ITKO",
    author: "Aeronav",
    category: "APP",
    runways: ["31"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO/Approach/11-3 ILS OR LOC RWY 31.png"
},
{
    id: 240,
    name: "12-1 RNAV (RNP) RWY 13",
    airport: "ITKO",
    author: "Aeronav",
    category: "APP",
    runways: ["13"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO/Approach/12-1 RNAV (RNP) RWY 13.png"
},
{
    id: 241,
    name: "12-2 RNAV (RNP) RWY 20",
    airport: "ITKO",
    author: "Aeronav",
    category: "APP",
    runways: ["20"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO/Approach/12-2 RNAV (RNP) RWY 20.png"
},
{
    id: 242,
    name: "12-40 GLS RWY 31",
    airport: "ITKO",
    author: "Aeronav",
    category: "APP",
    runways: ["31"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/ITKO/Approach/12-40 GLS RWY 31.png"
},
{
    id: 243,
    name: "19-01 AIRPORT OVERVIEW",
    airport: "IZOL",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IZOL/Reference/19-01 AIRPORT OVERVIEW.pdf"
},
{
    id: 244,
    name: "19-02 OVERVIEW/WEATHER",
    airport: "IZOL",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IZOL/Reference/19-02 OVERVIEW_WEATHER.pdf"
},
{
    id: 245,
    name: "19-03 RWY 10",
    airport: "IZOL",
    author: "Aeronav",
    category: "GEN",
    runways: ["10"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IZOL/Reference/19-03 RWY 10.pdf"
},
{
    id: 246,
    name: "19-04 RWY 28",
    airport: "IZOL",
    author: "Aeronav",
    category: "GEN",
    runways: ["28"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IZOL/Reference/19-04 RWY 28.pdf"
},
{
    id: 247,
    name: "10-9 TAXI (AIRPORT INFO)",
    airport: "IZOL",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IZOL/Taxi/10-9 TAXI (AIRPORT INFO)_.pdf"
},
{
    id: 248,
    name: "10-9A TAKEOFF MINIMUMS",
    airport: "IZOL",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IZOL/Taxi/10-9A TAKEOFF MINIMUMS.pdf"
},
{
    id: 249,
    name: "10-9B PARKING GATES",
    airport: "IZOL",
    author: "Aeronav",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IZOL/Taxi/10-9B PARKING GATES.pdf"
},
{
    id: 250,
    name: "10-3 CYRIL 1 DEPARTURE",
    airport: "IZOL",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IZOL/SID/10-3 CYRIL 1 DEPARTURE.pdf"
},
{
    id: 251,
    name: "10-3A IZO 1 DEPARTURE",
    airport: "IZOL",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IZOL/SID/10-3A IZO 1 DEPARTURE.pdf"
},
{
    id: 252,
    name: "10-3B JUSTY 1 DEPARTURE",
    airport: "IZOL",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IZOL/SID/10-3B JUSTY 1 DEPARTURE.pdf"
},
{
    id: 253,
    name: "10-3C TALIS 1 DEPARTURE",
    airport: "IZOL",
    author: "Aeronav",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IZOL/SID/10-3C TALIS 1 DEPARTURE.pdf"
},
{
    id: 254,
    name: "10-2 FLUFF 1 RNAV ARRIVAL",
    airport: "IZOL",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IZOL/STAR/10-2 FLUFF 1 RNAV ARRIVAL.pdf"
},
{
    id: 255,
    name: "10-2A TOAST 1 RNAV ARRIVAL",
    airport: "IZOL",
    author: "Aeronav",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IZOL/STAR/10-2A TOAST 1 RNAV ARRIVAL.pdf"
},
{
    id: 256,
    name: "11-1 ILS OR LOC RWY 28",
    airport: "IZOL",
    author: "Aeronav",
    category: "APP",
    runways: ["28"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IZOL/Approach/11-1 ILS or LOC RWY 28.pdf"
},
{
    id: 257,
    name: "13-1 VOR RWY 10",
    airport: "IZOL",
    author: "Aeronav",
    category: "APP",
    runways: ["10"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IZOL/Approach/13-1 VOR RWY 10.pdf"
},
{
    id: 258,
    name: "19-1 INDUSTRY VISUAL RWY 10",
    airport: "IZOL",
    author: "Aeronav",
    category: "APP",
    runways: ["10"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IZOL/Approach/19-1 INDUSTRY VISUAL RWY 10.pdf"
},
{
    id: 259,
    name: "19-2 NAJAF VISUAL RWY 28",
    airport: "IZOL",
    author: "Aeronav",
    category: "APP",
    runways: ["28"],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/IZOL/Approach/19-2 NAJAF VISUAL RWY 28.pdf"
},
{
    id: 260,
    name: "Enroute Chart Website",
    airport: "WORLD",
    author: "Aeronav",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Aeronav Charts Data WEBSITE/Enroute Chart Website.pdf"
},
{
    id: 261,
    name: "Ground Chart",
    airport: "IRFD",
    author: "Official",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/Official/IRFD Ground Chart.png"
},
{
    id: 262,
    name: "Info 1",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-01.png"
},
{
    id: 263,
    name: "Info 2",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-02.png"
},
{
    id: 264,
    name: "Info 3",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-03.png"
},
{
    id: 265,
    name: "Info 4",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-04.png"
},
{
    id: 266,
    name: "Info 5",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-05.png"
},
{
    id: 267,
    name: "Info 6",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-06.png"
},
{
    id: 268,
    name: "Info 7",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-07.png"
},
{
    id: 269,
    name: "Info 8",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-08.png"
},
{
    id: 270,
    name: "Aerodrome Chart",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-10.png"
},
{
    id: 271,
    name: "Aerodrome Parking",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-11.png"
},
{
    id: 272,
    name: "LAZER 1R",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "SID",
    runways: ["07R","07C"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-12.png"
},
{
    id: 273,
    name: "LAZER 1Y",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "SID",
    runways: ["07R","07C"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-12.png"
},
{
    id: 274,
    name: "LAZER 1S",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "SID",
    runways: ["25R","25C"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-12.png"
},
{
    id: 275,
    name: "LAZER 1Z",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "SID",
    runways: ["25R","25C"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-12.png"
},
{
    id: 276,
    name: "SETHR 1R",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "SID",
    runways: ["07R","07C"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-12.png"
},
{
    id: 277,
    name: "SETHR 1Y",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "SID",
    runways: ["07R","07C"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-12.png"
},
{
    id: 278,
    name: "HAWFA 1S",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "SID",
    runways: ["25R","25C"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-12.png"
},
{
    id: 279,
    name: "HAWFA 1Z",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "SID",
    runways: ["25R","25C"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-12.png"
},
{
    id: 280,
    name: "BEANS 1R",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "SID",
    runways: ["07R","07C"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-13.png"
},
{
    id: 281,
    name: "BEANS 1Y",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "SID",
    runways: ["07R","07C"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-13.png"
},
{
    id: 282,
    name: "BEANS 1S",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "SID",
    runways: ["25R","25C"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-13.png"
},
{
    id: 283,
    name: "BEANS 1Z",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "SID",
    runways: ["25R","25C"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-13.png"
},
{
    id: 284,
    name: "SUNST 1R",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "SID",
    runways: ["07R","07C"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-13.png"
},
{
    id: 285,
    name: "SUNST 1Y",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "SID",
    runways: ["07R","07C"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-13.png"
},
{
    id: 286,
    name: "BEANS 1G RNAV1",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-14.png"
},
{
    id: 287,
    name: "LAZER 1G RNAV1",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-15.png"
},
{
    id: 288,
    name: "REAPR 1G RNAV1",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-15.png"
},
{
    id: 289,
    name: "ENDER 1J RNAV1",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-16.png"
},
{
    id: 290,
    name: "SETHR 1J RNAV1",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-16.png"
},
{
    id: 291,
    name: "ILS/DME",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "APP",
    runways: ["07R"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-17.png"
},
{
    id: 292,
    name: "ILS/DME",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "APP",
    runways: ["07C"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-18.png"
},
{
    id: 293,
    name: "ILS/DME",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "APP",
    runways: ["25L"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-19.png"
},
{
    id: 294,
    name: "ILS/DME",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "APP",
    runways: ["25C"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-20.png"
},
{
    id: 295,
    name: "ILS/DME",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "APP",
    runways: ["25R"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-22.png"
},
{
    id: 296,
    name: "RATS",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-24.png"
},
{
    id: 297,
    name: "RATS SAG",
    airport: "IRFD",
    author: "EzyDubbs AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-25.png"
},
{
    id: 298,
    name: "Radar MIN ALTS",
    airport: "IRFD",
    author: "RFD Charts (p1anes)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/RFD Chart Pack (by p1anes)/RFD Chart Pack (by p1anes)-02.png"
},
{
    id: 299,
    name: "Ground Chart",
    airport: "IRFD",
    author: "RFD Charts (p1anes)",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/RFD Chart Pack (by p1anes)/RFD Chart Pack (by p1anes)-03.png"
},
{
    id: 300,
    name: "ILS/LOC",
    airport: "IRFD",
    author: "RFD Charts (p1anes)",
    category: "APP",
    runways: ["25R"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/RFD Chart Pack (by p1anes)/RFD Chart Pack (by p1anes)-04.png"
},
{
    id: 301,
    name: "ILS/LOC",
    airport: "IRFD",
    author: "RFD Charts (p1anes)",
    category: "APP",
    runways: ["25C"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/RFD Chart Pack (by p1anes)/RFD Chart Pack (by p1anes)-05.png"
},
{
    id: 302,
    name: "ILS/LOC",
    airport: "IRFD",
    author: "RFD Charts (p1anes)",
    category: "APP",
    runways: ["25L"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/RFD Chart Pack (by p1anes)/RFD Chart Pack (by p1anes)-06.png"
},
{
    id: 303,
    name: "ILS/LOC",
    airport: "IRFD",
    author: "RFD Charts (p1anes)",
    category: "APP",
    runways: ["07L"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/RFD Chart Pack (by p1anes)/RFD Chart Pack (by p1anes)-07.png"
},
{
    id: 304,
    name: "ILS/LOC",
    airport: "IRFD",
    author: "RFD Charts (p1anes)",
    category: "APP",
    runways: ["07C"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/RFD Chart Pack (by p1anes)/RFD Chart Pack (by p1anes)-08.png"
},
{
    id: 305,
    name: "ILS/LOC",
    airport: "IRFD",
    author: "RFD Charts (p1anes)",
    category: "APP",
    runways: ["07R"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/RFD Chart Pack (by p1anes)/RFD Chart Pack (by p1anes)-09.png"
},
{
    id: 306,
    name: "ANYMS 1A RNAV RNP",
    airport: "IRFD",
    author: "RFD Charts (p1anes)",
    category: "SID",
    runways: ["07L","07C","07R"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/RFD Chart Pack (by p1anes)/RFD Chart Pack (by p1anes)-10.png"
},
{
    id: 307,
    name: "LAZER 1A RNAV RNP",
    airport: "IRFD",
    author: "RFD Charts (p1anes)",
    category: "SID",
    runways: ["07L","07C","07R"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/RFD Chart Pack (by p1anes)/RFD Chart Pack (by p1anes)-10.png"
},
{
    id: 308,
    name: "KENED 1A RNAV RNP",
    airport: "IRFD",
    author: "RFD Charts (p1anes)",
    category: "SID",
    runways: ["07L","07C","07R"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/RFD Chart Pack (by p1anes)/RFD Chart Pack (by p1anes)-11.png"
},
{
    id: 309,
    name: "BEANS 1A RNAV RNP",
    airport: "IRFD",
    author: "RFD Charts (p1anes)",
    category: "SID",
    runways: ["07L","07C","07R"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/RFD Chart Pack (by p1anes)/RFD Chart Pack (by p1anes)-12.png"
},
{
    id: 310,
    name: "LAZER 2A RNAV RNP",
    airport: "IRFD",
    author: "RFD Charts (p1anes)",
    category: "SID",
    runways: ["25L","25C","25R"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/RFD Chart Pack (by p1anes)/RFD Chart Pack (by p1anes)-13.png"
},
{
    id: 311,
    name: "ANYMS 2A RNAV RNP",
    airport: "IRFD",
    author: "RFD Charts (p1anes)",
    category: "SID",
    runways: ["25L","25C","25R"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/RFD Chart Pack (by p1anes)/RFD Chart Pack (by p1anes)-14.png"
},
{
    id: 312,
    name: "KENED 2A RNAV RNP",
    airport: "IRFD",
    author: "RFD Charts (p1anes)",
    category: "SID",
    runways: ["25L","25C","25R"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/RFD Chart Pack (by p1anes)/RFD Chart Pack (by p1anes)-15.png"
},
{
    id: 313,
    name: "BEANS 2A RNAV RNP",
    airport: "IRFD",
    author: "RFD Charts (p1anes)",
    category: "SID",
    runways: ["25L","25C","25R"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/RFD Chart Pack (by p1anes)/RFD Chart Pack (by p1anes)-15.png"
},
{
    id: 314,
    name: "INDEX 4A RNAV",
    airport: "IRFD",
    author: "RFD Charts (p1anes)",
    category: "STAR",
    runways: ["07L","07C","07R"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/RFD Chart Pack (by p1anes)/RFD Chart Pack (by p1anes)-16.png"
},
{
    id: 315,
    name: "CLEARANCE1 RNAV",
    airport: "IRFD",
    author: "RFD Charts (p1anes)",
    category: "STAR",
    runways: ["25L","25C","25R"],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/RFD Chart Pack (by p1anes)/RFD Chart Pack (by p1anes)-17.png"
},
{
    id: 316,
    name: "CTRL ZONE/CTRL AREA",
    airport: "IRFD",
    author: "RFD Charts (p1anes)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/RFD Chart Pack (by p1anes)/RFD Chart Pack (by p1anes)-18.png"
},
{
    id: 317,
    name: "Barra-1",
    airport: "IBAR",
    author: "Barra",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IBAR/Chart pack/Barra/Barra-1.png"
},
{
    id: 318,
    name: "Barra Charts [IBAR] - userwastaken [ryseaviation], din0 nuggies21-1",
    airport: "IBAR",
    author: "Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IBAR/Chart pack/Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21/Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21-1.png"
},
{
    id: 319,
    name: "Barra Charts [IBAR] - userwastaken [ryseaviation], din0 nuggies21-2",
    airport: "IBAR",
    author: "Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IBAR/Chart pack/Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21/Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21-2.png"
},
{
    id: 320,
    name: "Barra Charts [IBAR] - userwastaken [ryseaviation], din0 nuggies21-3",
    airport: "IBAR",
    author: "Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IBAR/Chart pack/Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21/Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21-3.png"
},
{
    id: 321,
    name: "Barra Charts [IBAR] - userwastaken [ryseaviation], din0 nuggies21-4",
    airport: "IBAR",
    author: "Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IBAR/Chart pack/Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21/Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21-4.png"
},
{
    id: 322,
    name: "Barra Charts [IBAR] - userwastaken [ryseaviation], din0 nuggies21-5",
    airport: "IBAR",
    author: "Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IBAR/Chart pack/Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21/Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21-5.png"
},
{
    id: 323,
    name: "Barra Charts [IBAR] - userwastaken [ryseaviation], din0 nuggies21-6",
    airport: "IBAR",
    author: "Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IBAR/Chart pack/Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21/Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21-6.png"
},
{
    id: 324,
    name: "Barra Charts [IBAR] - userwastaken [ryseaviation], din0 nuggies21-7",
    airport: "IBAR",
    author: "Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IBAR/Chart pack/Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21/Barra Charts [IBAR] - userwastaken [ryseaviation], din0_nuggies21-7.png"
},
{
    id: 325,
    name: "IBAR AIP-1",
    airport: "IBAR",
    author: "IBAR AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IBAR/Chart pack/IBAR AIP/IBAR AIP-1.png"
},
{
    id: 326,
    name: "IBAR AIP-2",
    airport: "IBAR",
    author: "IBAR AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IBAR/Chart pack/IBAR AIP/IBAR AIP-2.png"
},
{
    id: 327,
    name: "IBAR Ground Chart",
    airport: "IBAR",
    author: "Official",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Cyprus/IBAR/Chart pack/IBAR Ground Chart.svg"
},
{
    id: 328,
    name: "IBLT Chart-1",
    airport: "IBLT",
    author: "Bed",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Rockford/IBLT/Bed/IBLT Chart-1.png"
},
{
    id: 329,
    name: "IBLT Ground Chart",
    airport: "IBLT",
    author: "Official",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Rockford/IBLT/Official/IBLT Ground Chart.png"
},
{
    id: 330,
    name: "BTH VFR",
    airport: "IBTH",
    author: "Community",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/VFR/BTH VFR.png"
},
{
    id: 331,
    name: "Saint Barthelemy Control Zone - EzyDubbs",
    airport: "IBTH",
    author: "EzyDubbs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/VFR/Saint Barthelemy Control Zone - EzyDubbs.png"
},
{
    id: 332,
    name: "IBTH STB CHARTS {EkayDuhh}-1",
    airport: "IBTH",
    author: "IBTH _STB CHARTS {EkayDuhh}",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH _STB CHARTS {EkayDuhh}/IBTH _STB CHARTS {EkayDuhh}-1.png"
},
{
    id: 333,
    name: "IBTH STB CHARTS {EkayDuhh}-2",
    airport: "IBTH",
    author: "IBTH _STB CHARTS {EkayDuhh}",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH _STB CHARTS {EkayDuhh}/IBTH _STB CHARTS {EkayDuhh}-2.png"
},
{
    id: 334,
    name: "IBTH STB CHARTS {EkayDuhh}-3",
    airport: "IBTH",
    author: "IBTH _STB CHARTS {EkayDuhh}",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH _STB CHARTS {EkayDuhh}/IBTH _STB CHARTS {EkayDuhh}-3.png"
},
{
    id: 335,
    name: "IBTH STB CHARTS {EkayDuhh}-4",
    airport: "IBTH",
    author: "IBTH _STB CHARTS {EkayDuhh}",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH _STB CHARTS {EkayDuhh}/IBTH _STB CHARTS {EkayDuhh}-4.png"
},
{
    id: 336,
    name: "IBTH STB CHARTS {EkayDuhh}-5",
    airport: "IBTH",
    author: "IBTH _STB CHARTS {EkayDuhh}",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH _STB CHARTS {EkayDuhh}/IBTH _STB CHARTS {EkayDuhh}-5.png"
},
{
    id: 337,
    name: "IBTH STB CHARTS {EkayDuhh}-6",
    airport: "IBTH",
    author: "IBTH _STB CHARTS {EkayDuhh}",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH _STB CHARTS {EkayDuhh}/IBTH _STB CHARTS {EkayDuhh}-6.png"
},
{
    id: 338,
    name: "IBTH STB CHARTS {EkayDuhh}-7",
    airport: "IBTH",
    author: "IBTH _STB CHARTS {EkayDuhh}",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH _STB CHARTS {EkayDuhh}/IBTH _STB CHARTS {EkayDuhh}-7.png"
},
{
    id: 339,
    name: "IBTH STB CHARTS {EkayDuhh}-8",
    airport: "IBTH",
    author: "IBTH _STB CHARTS {EkayDuhh}",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH _STB CHARTS {EkayDuhh}/IBTH _STB CHARTS {EkayDuhh}-8.png"
},
{
    id: 340,
    name: "IBTH STB CHARTS {EkayDuhh}-9",
    airport: "IBTH",
    author: "IBTH _STB CHARTS {EkayDuhh}",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH _STB CHARTS {EkayDuhh}/IBTH _STB CHARTS {EkayDuhh}-9.png"
},
{
    id: 341,
    name: "IBTH Charts - playevator-2-1",
    airport: "IBTH",
    author: "IBTH Charts - playevator-2",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH Charts - playevator-2/IBTH Charts - playevator-2-1.png"
},
{
    id: 342,
    name: "IBTH Charts - playevator-2-2",
    airport: "IBTH",
    author: "IBTH Charts - playevator-2",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH Charts - playevator-2/IBTH Charts - playevator-2-2.png"
},
{
    id: 343,
    name: "IBTH Charts - playevator-2-3",
    airport: "IBTH",
    author: "IBTH Charts - playevator-2",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH Charts - playevator-2/IBTH Charts - playevator-2-3.png"
},
{
    id: 344,
    name: "IBTH Charts - playevator-2-4",
    airport: "IBTH",
    author: "IBTH Charts - playevator-2",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH Charts - playevator-2/IBTH Charts - playevator-2-4.png"
},
{
    id: 345,
    name: "IBTH Charts - playevator-2-5",
    airport: "IBTH",
    author: "IBTH Charts - playevator-2",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH Charts - playevator-2/IBTH Charts - playevator-2-5.png"
},
{
    id: 346,
    name: "IBTH Charts - playevator-2-6",
    airport: "IBTH",
    author: "IBTH Charts - playevator-2",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH Charts - playevator-2/IBTH Charts - playevator-2-6.png"
},
{
    id: 347,
    name: "IBTH Charts - playevator-2-7",
    airport: "IBTH",
    author: "IBTH Charts - playevator-2",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH Charts - playevator-2/IBTH Charts - playevator-2-7.png"
},
{
    id: 348,
    name: "IBTH Charts - playevator-2-8",
    airport: "IBTH",
    author: "IBTH Charts - playevator-2",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH Charts - playevator-2/IBTH Charts - playevator-2-8.png"
},
{
    id: 349,
    name: "IBTH Charts - playevator-2-9",
    airport: "IBTH",
    author: "IBTH Charts - playevator-2",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH Charts - playevator-2/IBTH Charts - playevator-2-9.png"
},
{
    id: 350,
    name: "IBTH Charts by Alisoe-1",
    airport: "IBTH",
    author: "IBTH Charts by Alisoe",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH Charts by Alisoe/IBTH Charts by Alisoe-1.png"
},
{
    id: 351,
    name: "IBTH Charts by Alisoe-2",
    airport: "IBTH",
    author: "IBTH Charts by Alisoe",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH Charts by Alisoe/IBTH Charts by Alisoe-2.png"
},
{
    id: 352,
    name: "IBTH Charts by Alisoe-3",
    airport: "IBTH",
    author: "IBTH Charts by Alisoe",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH Charts by Alisoe/IBTH Charts by Alisoe-3.png"
},
{
    id: 353,
    name: "IBTH Charts by Alisoe-4",
    airport: "IBTH",
    author: "IBTH Charts by Alisoe",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH Charts by Alisoe/IBTH Charts by Alisoe-4.png"
},
{
    id: 354,
    name: "IBTH Charts by Alisoe-5",
    airport: "IBTH",
    author: "IBTH Charts by Alisoe",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH Charts by Alisoe/IBTH Charts by Alisoe-5.png"
},
{
    id: 355,
    name: "IBTH Charts by Alisoe-6",
    airport: "IBTH",
    author: "IBTH Charts by Alisoe",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH Charts by Alisoe/IBTH Charts by Alisoe-6.png"
},
{
    id: 356,
    name: "IBTH Charts by Alisoe-7",
    airport: "IBTH",
    author: "IBTH Charts by Alisoe",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH Charts by Alisoe/IBTH Charts by Alisoe-7.png"
},
{
    id: 357,
    name: "IBTH CHARTS-1",
    airport: "IBTH",
    author: "IBTH_CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH_CHARTS/IBTH_CHARTS-1.png"
},
{
    id: 358,
    name: "IBTH CHARTS-2",
    airport: "IBTH",
    author: "IBTH_CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH_CHARTS/IBTH_CHARTS-2.png"
},
{
    id: 359,
    name: "IBTH CHARTS-3",
    airport: "IBTH",
    author: "IBTH_CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH_CHARTS/IBTH_CHARTS-3.png"
},
{
    id: 360,
    name: "IBTH CHARTS-4",
    airport: "IBTH",
    author: "IBTH_CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/IBTH_CHARTS/IBTH_CHARTS-4.png"
},
{
    id: 361,
    name: "IBTH Ground Chart",
    airport: "IBTH",
    author: "Official",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/Official/IBTH Ground Chart.png"
},
{
    id: 362,
    name: "IBTH RESURGE ONE RNAV",
    airport: "IBTH",
    author: "Official",
    category: "APP",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/Official/IBTH RESURGE ONE RNAV.png"
},
{
    id: 363,
    name: "IBTH VONARX ONE RNAV",
    airport: "IBTH",
    author: "Official",
    category: "APP",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IBTH/Chart pack/Official/IBTH VONARX ONE RNAV.png"
},
{
    id: 364,
    name: "IDCS Charts AIRAC 2205 Mr. GearZ-01",
    airport: "IDCS",
    author: "Community",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/IDCS/Chart pack/IDCS Charts AIRAC 2205 _ Mr. GearZ/IDCS Charts AIRAC 2205 _ Mr. GearZ-01.png"
},
{
    id: 365,
    name: "IDCS Charts AIRAC 2205 Mr. GearZ-02",
    airport: "IDCS",
    author: "Community",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/IDCS/Chart pack/IDCS Charts AIRAC 2205 _ Mr. GearZ/IDCS Charts AIRAC 2205 _ Mr. GearZ-02.png"
},
{
    id: 366,
    name: "IDCS Charts AIRAC 2205 Mr. GearZ-03",
    airport: "IDCS",
    author: "Community",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/IDCS/Chart pack/IDCS Charts AIRAC 2205 _ Mr. GearZ/IDCS Charts AIRAC 2205 _ Mr. GearZ-03.png"
},
{
    id: 367,
    name: "IDCS Charts AIRAC 2205 Mr. GearZ-04",
    airport: "IDCS",
    author: "Community",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/IDCS/Chart pack/IDCS Charts AIRAC 2205 _ Mr. GearZ/IDCS Charts AIRAC 2205 _ Mr. GearZ-04.png"
},
{
    id: 368,
    name: "IDCS Charts AIRAC 2205 Mr. GearZ-05",
    airport: "IDCS",
    author: "Community",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/IDCS/Chart pack/IDCS Charts AIRAC 2205 _ Mr. GearZ/IDCS Charts AIRAC 2205 _ Mr. GearZ-05.png"
},
{
    id: 369,
    name: "IDCS Charts AIRAC 2205 Mr. GearZ-06",
    airport: "IDCS",
    author: "Community",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/IDCS/Chart pack/IDCS Charts AIRAC 2205 _ Mr. GearZ/IDCS Charts AIRAC 2205 _ Mr. GearZ-06.png"
},
{
    id: 370,
    name: "IDCS Charts AIRAC 2205 Mr. GearZ-07",
    airport: "IDCS",
    author: "Community",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/IDCS/Chart pack/IDCS Charts AIRAC 2205 _ Mr. GearZ/IDCS Charts AIRAC 2205 _ Mr. GearZ-07.png"
},
{
    id: 371,
    name: "IDCS Charts AIRAC 2205 Mr. GearZ-08",
    airport: "IDCS",
    author: "Community",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/IDCS/Chart pack/IDCS Charts AIRAC 2205 _ Mr. GearZ/IDCS Charts AIRAC 2205 _ Mr. GearZ-08.png"
},
{
    id: 372,
    name: "IDCS Charts AIRAC 2205 Mr. GearZ-09",
    airport: "IDCS",
    author: "Community",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/IDCS/Chart pack/IDCS Charts AIRAC 2205 _ Mr. GearZ/IDCS Charts AIRAC 2205 _ Mr. GearZ-09.png"
},
{
    id: 373,
    name: "IDCS Charts AIRAC 2205 Mr. GearZ-10",
    airport: "IDCS",
    author: "Community",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/IDCS/Chart pack/IDCS Charts AIRAC 2205 _ Mr. GearZ/IDCS Charts AIRAC 2205 _ Mr. GearZ-10.png"
},
{
    id: 374,
    name: "IDCS Charts AIRAC 2205 Mr. GearZ-11",
    airport: "IDCS",
    author: "Community",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/IDCS/Chart pack/IDCS Charts AIRAC 2205 _ Mr. GearZ/IDCS Charts AIRAC 2205 _ Mr. GearZ-11.png"
},
{
    id: 375,
    name: "IDCS Ground Chart",
    airport: "IDCS",
    author: "Official",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Orenji/IDCS/Chart pack/Official/IDCS Ground Chart.png"
},
{
    id: 376,
    name: "IGAR AIP-01",
    airport: "IGAR",
    author: "IGAR AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IGAR/Chart pack/IGAR AIP/IGAR AIP-01.png"
},
{
    id: 377,
    name: "IGAR AIP-02",
    airport: "IGAR",
    author: "IGAR AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IGAR/Chart pack/IGAR AIP/IGAR AIP-02.png"
},
{
    id: 378,
    name: "IGAR AIP-03",
    airport: "IGAR",
    author: "IGAR AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IGAR/Chart pack/IGAR AIP/IGAR AIP-03.png"
},
{
    id: 379,
    name: "IGAR AIP-04",
    airport: "IGAR",
    author: "IGAR AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IGAR/Chart pack/IGAR AIP/IGAR AIP-04.png"
},
{
    id: 380,
    name: "IGAR AIP-05",
    airport: "IGAR",
    author: "IGAR AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IGAR/Chart pack/IGAR AIP/IGAR AIP-05.png"
},
{
    id: 381,
    name: "IGAR AIP-06",
    airport: "IGAR",
    author: "IGAR AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IGAR/Chart pack/IGAR AIP/IGAR AIP-06.png"
},
{
    id: 382,
    name: "IGAR AIP-07",
    airport: "IGAR",
    author: "IGAR AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IGAR/Chart pack/IGAR AIP/IGAR AIP-07.png"
},
{
    id: 383,
    name: "IGAR AIP-08",
    airport: "IGAR",
    author: "IGAR AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IGAR/Chart pack/IGAR AIP/IGAR AIP-08.png"
},
{
    id: 384,
    name: "IGAR AIP-09",
    airport: "IGAR",
    author: "IGAR AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IGAR/Chart pack/IGAR AIP/IGAR AIP-09.png"
},
{
    id: 385,
    name: "IGAR AIP-10",
    airport: "IGAR",
    author: "IGAR AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IGAR/Chart pack/IGAR AIP/IGAR AIP-10.png"
},
{
    id: 386,
    name: "IGAR AIP-11",
    airport: "IGAR",
    author: "IGAR AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IGAR/Chart pack/IGAR AIP/IGAR AIP-11.png"
},
{
    id: 387,
    name: "IGAR Ground Chart",
    airport: "IGAR",
    author: "Official",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Rockford/IGAR/Chart pack/Official/IGAR Ground Chart.png"
},
{
    id: 388,
    name: "Grindavik Control Zone and Control Area Chart - EzyDubbs",
    airport: "IGRV",
    author: "EzyDubbs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Grindavik/IGRV/VFR/Grindavik Control Zone and Control Area Chart - EzyDubbs.png"
},
{
    id: 389,
    name: "Grindavik AIP-1",
    airport: "IGRV",
    author: "Grindavik AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Grindavik/IGRV/Chart pack/Grindavik AIP/Grindavik AIP-1.png"
},
{
    id: 390,
    name: "Grindavik AIP-2",
    airport: "IGRV",
    author: "Grindavik AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Grindavik/IGRV/Chart pack/Grindavik AIP/Grindavik AIP-2.png"
},
{
    id: 391,
    name: "Grindavik AIP-3",
    airport: "IGRV",
    author: "Grindavik AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Grindavik/IGRV/Chart pack/Grindavik AIP/Grindavik AIP-3.png"
},
{
    id: 392,
    name: "IGRV AIP - FormicAcid-01",
    airport: "IGRV",
    author: "IGRV AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Grindavik/IGRV/Chart pack/IGRV AIP - FormicAcid/IGRV AIP - FormicAcid-01.png"
},
{
    id: 393,
    name: "IGRV AIP - FormicAcid-02",
    airport: "IGRV",
    author: "IGRV AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Grindavik/IGRV/Chart pack/IGRV AIP - FormicAcid/IGRV AIP - FormicAcid-02.png"
},
{
    id: 394,
    name: "IGRV AIP - FormicAcid-03",
    airport: "IGRV",
    author: "IGRV AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Grindavik/IGRV/Chart pack/IGRV AIP - FormicAcid/IGRV AIP - FormicAcid-03.png"
},
{
    id: 395,
    name: "IGRV AIP - FormicAcid-04",
    airport: "IGRV",
    author: "IGRV AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Grindavik/IGRV/Chart pack/IGRV AIP - FormicAcid/IGRV AIP - FormicAcid-04.png"
},
{
    id: 396,
    name: "IGRV AIP - FormicAcid-05",
    airport: "IGRV",
    author: "IGRV AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Grindavik/IGRV/Chart pack/IGRV AIP - FormicAcid/IGRV AIP - FormicAcid-05.png"
},
{
    id: 397,
    name: "IGRV AIP - FormicAcid-06",
    airport: "IGRV",
    author: "IGRV AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Grindavik/IGRV/Chart pack/IGRV AIP - FormicAcid/IGRV AIP - FormicAcid-06.png"
},
{
    id: 398,
    name: "IGRV AIP - FormicAcid-07",
    airport: "IGRV",
    author: "IGRV AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Grindavik/IGRV/Chart pack/IGRV AIP - FormicAcid/IGRV AIP - FormicAcid-07.png"
},
{
    id: 399,
    name: "IGRV AIP - FormicAcid-08",
    airport: "IGRV",
    author: "IGRV AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Grindavik/IGRV/Chart pack/IGRV AIP - FormicAcid/IGRV AIP - FormicAcid-08.png"
},
{
    id: 400,
    name: "IGRV AIP - FormicAcid-09",
    airport: "IGRV",
    author: "IGRV AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Grindavik/IGRV/Chart pack/IGRV AIP - FormicAcid/IGRV AIP - FormicAcid-09.png"
},
{
    id: 401,
    name: "IGRV AIP - FormicAcid-10",
    airport: "IGRV",
    author: "IGRV AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Grindavik/IGRV/Chart pack/IGRV AIP - FormicAcid/IGRV AIP - FormicAcid-10.png"
},
{
    id: 402,
    name: "IGRV AIP - FormicAcid-11",
    airport: "IGRV",
    author: "IGRV AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Grindavik/IGRV/Chart pack/IGRV AIP - FormicAcid/IGRV AIP - FormicAcid-11.png"
},
{
    id: 403,
    name: "IGRV AIP - FormicAcid-12",
    airport: "IGRV",
    author: "IGRV AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Grindavik/IGRV/Chart pack/IGRV AIP - FormicAcid/IGRV AIP - FormicAcid-12.png"
},
{
    id: 404,
    name: "IGRV AIP - FormicAcid-13",
    airport: "IGRV",
    author: "IGRV AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Grindavik/IGRV/Chart pack/IGRV AIP - FormicAcid/IGRV AIP - FormicAcid-13.png"
},
{
    id: 405,
    name: "Grindavik Aeronautical",
    airport: "IGRV",
    author: "Official",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Grindavik/IGRV/Chart pack/Official/Grindavik Aeronautical.png"
},
{
    id: 406,
    name: "IGRV Ground Chart",
    airport: "IGRV",
    author: "Official",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Grindavik/IGRV/Chart pack/Official/IGRV Ground Chart.png"
},
{
    id: 407,
    name: "IGRV SID (2)",
    airport: "IGRV",
    author: "Official",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Grindavik/IGRV/Chart pack/Official/IGRV SID (2).jpg"
},
{
    id: 408,
    name: "IGRV STAR (2)",
    airport: "IGRV",
    author: "Official",
    category: "STAR",
    runways: [],
    file: "/unified/images/charts/Grindavik/IGRV/Chart pack/Official/IGRV STAR (2).jpg"
},
{
    id: 409,
    name: "IGRV 06 ILS",
    airport: "IGRV",
    author: "Official",
    category: "APP",
    runways: [],
    file: "/unified/images/charts/Grindavik/IGRV/Chart pack/Official/IGRV 06 ILS.png"
},
{
    id: 410,
    name: "IGRV 24 ILS",
    airport: "IGRV",
    author: "Official",
    category: "APP",
    runways: [],
    file: "/unified/images/charts/Grindavik/IGRV/Chart pack/Official/IGRV 24 ILS.png"
},
{
    id: 411,
    name: "Henstridge Charts [IHEN] by StasON Topp-1",
    airport: "IHEN",
    author: "Henstridge Charts [IHEN] by StasON_Topp",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IHEN/Chart pack/Henstridge Charts [IHEN] by StasON_Topp/Henstridge Charts [IHEN] by StasON_Topp-1.png"
},
{
    id: 412,
    name: "Henstridge Charts [IHEN] by StasON Topp-2",
    airport: "IHEN",
    author: "Henstridge Charts [IHEN] by StasON_Topp",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IHEN/Chart pack/Henstridge Charts [IHEN] by StasON_Topp/Henstridge Charts [IHEN] by StasON_Topp-2.png"
},
{
    id: 413,
    name: "Henstridge Charts [IHEN] by StasON Topp-3",
    airport: "IHEN",
    author: "Henstridge Charts [IHEN] by StasON_Topp",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IHEN/Chart pack/Henstridge Charts [IHEN] by StasON_Topp/Henstridge Charts [IHEN] by StasON_Topp-3.png"
},
{
    id: 414,
    name: "Henstridge Charts [IHEN] by StasON Topp-4",
    airport: "IHEN",
    author: "Henstridge Charts [IHEN] by StasON_Topp",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IHEN/Chart pack/Henstridge Charts [IHEN] by StasON_Topp/Henstridge Charts [IHEN] by StasON_Topp-4.png"
},
{
    id: 415,
    name: "Henstridge Charts [IHEN] by StasON Topp-5",
    airport: "IHEN",
    author: "Henstridge Charts [IHEN] by StasON_Topp",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IHEN/Chart pack/Henstridge Charts [IHEN] by StasON_Topp/Henstridge Charts [IHEN] by StasON_Topp-5.png"
},
{
    id: 416,
    name: "Henstridge Charts [IHEN] by StasON Topp-6",
    airport: "IHEN",
    author: "Henstridge Charts [IHEN] by StasON_Topp",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IHEN/Chart pack/Henstridge Charts [IHEN] by StasON_Topp/Henstridge Charts [IHEN] by StasON_Topp-6.png"
},
{
    id: 417,
    name: "Henstridge Charts [IHEN] by StasON Topp-7",
    airport: "IHEN",
    author: "Henstridge Charts [IHEN] by StasON_Topp",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IHEN/Chart pack/Henstridge Charts [IHEN] by StasON_Topp/Henstridge Charts [IHEN] by StasON_Topp-7.png"
},
{
    id: 418,
    name: "Henstridge Charts [IHEN] by StasON Topp-8",
    airport: "IHEN",
    author: "Henstridge Charts [IHEN] by StasON_Topp",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IHEN/Chart pack/Henstridge Charts [IHEN] by StasON_Topp/Henstridge Charts [IHEN] by StasON_Topp-8.png"
},
{
    id: 419,
    name: "Henstridge Charts [IHEN] by StasON Topp-9",
    airport: "IHEN",
    author: "Henstridge Charts [IHEN] by StasON_Topp",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IHEN/Chart pack/Henstridge Charts [IHEN] by StasON_Topp/Henstridge Charts [IHEN] by StasON_Topp-9.png"
},
{
    id: 420,
    name: "IHEN Ground Chart",
    airport: "IHEN",
    author: "Official",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Cyprus/IHEN/Chart pack/IHEN Ground Chart.svg"
},
{
    id: 421,
    name: "McConnell Control Zone and Control Area Chart - EzyDubbs",
    airport: "IIAB",
    author: "EzyDubbs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/VFR/McConnell Control Zone and Control Area Chart - EzyDubbs.png"
},
{
    id: 422,
    name: "IAB Charts Docs-01",
    airport: "IIAB",
    author: "IAB Charts Docs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IAB Charts Docs/IAB Charts Docs-01.png"
},
{
    id: 423,
    name: "IAB Charts Docs-02",
    airport: "IIAB",
    author: "IAB Charts Docs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IAB Charts Docs/IAB Charts Docs-02.png"
},
{
    id: 424,
    name: "IAB Charts Docs-03",
    airport: "IIAB",
    author: "IAB Charts Docs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IAB Charts Docs/IAB Charts Docs-03.png"
},
{
    id: 425,
    name: "IAB Charts Docs-04",
    airport: "IIAB",
    author: "IAB Charts Docs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IAB Charts Docs/IAB Charts Docs-04.png"
},
{
    id: 426,
    name: "IAB Charts Docs-05",
    airport: "IIAB",
    author: "IAB Charts Docs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IAB Charts Docs/IAB Charts Docs-05.png"
},
{
    id: 427,
    name: "IAB Charts Docs-06",
    airport: "IIAB",
    author: "IAB Charts Docs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IAB Charts Docs/IAB Charts Docs-06.png"
},
{
    id: 428,
    name: "IAB Charts Docs-07",
    airport: "IIAB",
    author: "IAB Charts Docs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IAB Charts Docs/IAB Charts Docs-07.png"
},
{
    id: 429,
    name: "IAB Charts Docs-08",
    airport: "IIAB",
    author: "IAB Charts Docs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IAB Charts Docs/IAB Charts Docs-08.png"
},
{
    id: 430,
    name: "IAB Charts Docs-09",
    airport: "IIAB",
    author: "IAB Charts Docs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IAB Charts Docs/IAB Charts Docs-09.png"
},
{
    id: 431,
    name: "IAB Charts Docs-10",
    airport: "IIAB",
    author: "IAB Charts Docs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IAB Charts Docs/IAB Charts Docs-10.png"
},
{
    id: 432,
    name: "IAB Charts Docs-11",
    airport: "IIAB",
    author: "IAB Charts Docs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IAB Charts Docs/IAB Charts Docs-11.png"
},
{
    id: 433,
    name: "IAB Charts Docs-12",
    airport: "IIAB",
    author: "IAB Charts Docs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IAB Charts Docs/IAB Charts Docs-12.png"
},
{
    id: 434,
    name: "IAB Charts Docs-13",
    airport: "IIAB",
    author: "IAB Charts Docs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IAB Charts Docs/IAB Charts Docs-13.png"
},
{
    id: 435,
    name: "IAB Charts Docs-14",
    airport: "IIAB",
    author: "IAB Charts Docs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IAB Charts Docs/IAB Charts Docs-14.png"
},
{
    id: 436,
    name: "IAB Charts Docs-15",
    airport: "IIAB",
    author: "IAB Charts Docs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IAB Charts Docs/IAB Charts Docs-15.png"
},
{
    id: 437,
    name: "IAB Charts Docs-16",
    airport: "IIAB",
    author: "IAB Charts Docs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IAB Charts Docs/IAB Charts Docs-16.png"
},
{
    id: 438,
    name: "IAB Charts Docs-17",
    airport: "IIAB",
    author: "IAB Charts Docs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IAB Charts Docs/IAB Charts Docs-17.png"
},
{
    id: 439,
    name: "IAB Charts Docs-18",
    airport: "IIAB",
    author: "IAB Charts Docs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IAB Charts Docs/IAB Charts Docs-18.png"
},
{
    id: 440,
    name: "IAB Charts Docs-19",
    airport: "IIAB",
    author: "IAB Charts Docs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IAB Charts Docs/IAB Charts Docs-19.png"
},
{
    id: 441,
    name: "IAB Charts Docs-20",
    airport: "IIAB",
    author: "IAB Charts Docs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IAB Charts Docs/IAB Charts Docs-20.png"
},
{
    id: 442,
    name: "IAB Charts Docs-21",
    airport: "IIAB",
    author: "IAB Charts Docs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IAB Charts Docs/IAB Charts Docs-21.png"
},
{
    id: 443,
    name: "IIAB MIL AIP - EzyDubbs-01",
    airport: "IIAB",
    author: "IIAB MIL AIP - EzyDubbs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IIAB MIL AIP - EzyDubbs/IIAB MIL AIP - EzyDubbs-01.png"
},
{
    id: 444,
    name: "IIAB MIL AIP - EzyDubbs-02",
    airport: "IIAB",
    author: "IIAB MIL AIP - EzyDubbs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IIAB MIL AIP - EzyDubbs/IIAB MIL AIP - EzyDubbs-02.png"
},
{
    id: 445,
    name: "IIAB MIL AIP - EzyDubbs-03",
    airport: "IIAB",
    author: "IIAB MIL AIP - EzyDubbs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IIAB MIL AIP - EzyDubbs/IIAB MIL AIP - EzyDubbs-03.png"
},
{
    id: 446,
    name: "IIAB MIL AIP - EzyDubbs-04",
    airport: "IIAB",
    author: "IIAB MIL AIP - EzyDubbs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IIAB MIL AIP - EzyDubbs/IIAB MIL AIP - EzyDubbs-04.png"
},
{
    id: 447,
    name: "IIAB MIL AIP - EzyDubbs-05",
    airport: "IIAB",
    author: "IIAB MIL AIP - EzyDubbs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IIAB MIL AIP - EzyDubbs/IIAB MIL AIP - EzyDubbs-05.png"
},
{
    id: 448,
    name: "IIAB MIL AIP - EzyDubbs-06",
    airport: "IIAB",
    author: "IIAB MIL AIP - EzyDubbs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IIAB MIL AIP - EzyDubbs/IIAB MIL AIP - EzyDubbs-06.png"
},
{
    id: 449,
    name: "IIAB MIL AIP - EzyDubbs-07",
    airport: "IIAB",
    author: "IIAB MIL AIP - EzyDubbs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IIAB MIL AIP - EzyDubbs/IIAB MIL AIP - EzyDubbs-07.png"
},
{
    id: 450,
    name: "IIAB MIL AIP - EzyDubbs-08",
    airport: "IIAB",
    author: "IIAB MIL AIP - EzyDubbs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IIAB MIL AIP - EzyDubbs/IIAB MIL AIP - EzyDubbs-08.png"
},
{
    id: 451,
    name: "IIAB MIL AIP - EzyDubbs-09",
    airport: "IIAB",
    author: "IIAB MIL AIP - EzyDubbs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IIAB MIL AIP - EzyDubbs/IIAB MIL AIP - EzyDubbs-09.png"
},
{
    id: 452,
    name: "IIAB MIL AIP - EzyDubbs-10",
    airport: "IIAB",
    author: "IIAB MIL AIP - EzyDubbs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IIAB MIL AIP - EzyDubbs/IIAB MIL AIP - EzyDubbs-10.png"
},
{
    id: 453,
    name: "IIAB MIL AIP - EzyDubbs-11",
    airport: "IIAB",
    author: "IIAB MIL AIP - EzyDubbs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IIAB MIL AIP - EzyDubbs/IIAB MIL AIP - EzyDubbs-11.png"
},
{
    id: 454,
    name: "IIAB Ground Chart",
    airport: "IIAB",
    author: "Official",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Cyprus/IIAB/Chart pack/IIAB Ground Chart.svg"
},
{
    id: 455,
    name: "IJAF Airport Charts (Repessen) - Midwest Avgeek-01",
    airport: "IJAF",
    author: "IJAF Airport Charts (Repessen) - Midwest Avgeek",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IJAF/Chart pack/IJAF Airport Charts (Repessen) - Midwest Avgeek/IJAF Airport Charts (Repessen) - Midwest Avgeek-01.png"
},
{
    id: 456,
    name: "IJAF Airport Charts (Repessen) - Midwest Avgeek-02",
    airport: "IJAF",
    author: "IJAF Airport Charts (Repessen) - Midwest Avgeek",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IJAF/Chart pack/IJAF Airport Charts (Repessen) - Midwest Avgeek/IJAF Airport Charts (Repessen) - Midwest Avgeek-02.png"
},
{
    id: 457,
    name: "IJAF Airport Charts (Repessen) - Midwest Avgeek-03",
    airport: "IJAF",
    author: "IJAF Airport Charts (Repessen) - Midwest Avgeek",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IJAF/Chart pack/IJAF Airport Charts (Repessen) - Midwest Avgeek/IJAF Airport Charts (Repessen) - Midwest Avgeek-03.png"
},
{
    id: 458,
    name: "IJAF Airport Charts (Repessen) - Midwest Avgeek-04",
    airport: "IJAF",
    author: "IJAF Airport Charts (Repessen) - Midwest Avgeek",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IJAF/Chart pack/IJAF Airport Charts (Repessen) - Midwest Avgeek/IJAF Airport Charts (Repessen) - Midwest Avgeek-04.png"
},
{
    id: 459,
    name: "IJAF Airport Charts (Repessen) - Midwest Avgeek-05",
    airport: "IJAF",
    author: "IJAF Airport Charts (Repessen) - Midwest Avgeek",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IJAF/Chart pack/IJAF Airport Charts (Repessen) - Midwest Avgeek/IJAF Airport Charts (Repessen) - Midwest Avgeek-05.png"
},
{
    id: 460,
    name: "IJAF Airport Charts (Repessen) - Midwest Avgeek-06",
    airport: "IJAF",
    author: "IJAF Airport Charts (Repessen) - Midwest Avgeek",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IJAF/Chart pack/IJAF Airport Charts (Repessen) - Midwest Avgeek/IJAF Airport Charts (Repessen) - Midwest Avgeek-06.png"
},
{
    id: 461,
    name: "IJAF Airport Charts (Repessen) - Midwest Avgeek-07",
    airport: "IJAF",
    author: "IJAF Airport Charts (Repessen) - Midwest Avgeek",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IJAF/Chart pack/IJAF Airport Charts (Repessen) - Midwest Avgeek/IJAF Airport Charts (Repessen) - Midwest Avgeek-07.png"
},
{
    id: 462,
    name: "IJAF Airport Charts (Repessen) - Midwest Avgeek-08",
    airport: "IJAF",
    author: "IJAF Airport Charts (Repessen) - Midwest Avgeek",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IJAF/Chart pack/IJAF Airport Charts (Repessen) - Midwest Avgeek/IJAF Airport Charts (Repessen) - Midwest Avgeek-08.png"
},
{
    id: 463,
    name: "IJAF Airport Charts (Repessen) - Midwest Avgeek-09",
    airport: "IJAF",
    author: "IJAF Airport Charts (Repessen) - Midwest Avgeek",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IJAF/Chart pack/IJAF Airport Charts (Repessen) - Midwest Avgeek/IJAF Airport Charts (Repessen) - Midwest Avgeek-09.png"
},
{
    id: 464,
    name: "IJAF Airport Charts (Repessen) - Midwest Avgeek-10",
    airport: "IJAF",
    author: "IJAF Airport Charts (Repessen) - Midwest Avgeek",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IJAF/Chart pack/IJAF Airport Charts (Repessen) - Midwest Avgeek/IJAF Airport Charts (Repessen) - Midwest Avgeek-10.png"
},
{
    id: 465,
    name: "IJAF Airport Charts (Repessen) - Midwest Avgeek-11",
    airport: "IJAF",
    author: "IJAF Airport Charts (Repessen) - Midwest Avgeek",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IJAF/Chart pack/IJAF Airport Charts (Repessen) - Midwest Avgeek/IJAF Airport Charts (Repessen) - Midwest Avgeek-11.png"
},
{
    id: 466,
    name: "IJAF Airport Charts (Repessen) - Midwest Avgeek-12",
    airport: "IJAF",
    author: "IJAF Airport Charts (Repessen) - Midwest Avgeek",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IJAF/Chart pack/IJAF Airport Charts (Repessen) - Midwest Avgeek/IJAF Airport Charts (Repessen) - Midwest Avgeek-12.png"
},
{
    id: 467,
    name: "IJAF Airport Charts (Repessen) - Midwest Avgeek-13",
    airport: "IJAF",
    author: "IJAF Airport Charts (Repessen) - Midwest Avgeek",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IJAF/Chart pack/IJAF Airport Charts (Repessen) - Midwest Avgeek/IJAF Airport Charts (Repessen) - Midwest Avgeek-13.png"
},
{
    id: 468,
    name: "IJAF Airport Charts (Repessen) - Midwest Avgeek-14",
    airport: "IJAF",
    author: "IJAF Airport Charts (Repessen) - Midwest Avgeek",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IJAF/Chart pack/IJAF Airport Charts (Repessen) - Midwest Avgeek/IJAF Airport Charts (Repessen) - Midwest Avgeek-14.png"
},
{
    id: 469,
    name: "IJAF CYRIL 1A 1B",
    airport: "IJAF",
    author: "Official",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IJAF/Chart pack/Official/IJAF CYRIL 1A_1B.png"
},
{
    id: 470,
    name: "IJAF Ground Chart",
    airport: "IJAF",
    author: "Official",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Izolirani/IJAF/Chart pack/Official/IJAF Ground Chart.png"
},
{
    id: 471,
    name: "IJAF 07 ILS",
    airport: "IJAF",
    author: "Official",
    category: "APP",
    runways: [],
    file: "/unified/images/charts/Izolirani/IJAF/Chart pack/Official/IJAF 07 ILS.png"
},
{
    id: 472,
    name: "IJAF 25 ILS",
    airport: "IJAF",
    author: "Official",
    category: "APP",
    runways: [],
    file: "/unified/images/charts/Izolirani/IJAF/Chart pack/Official/IJAF 25 ILS.png"
},
{
    id: 473,
    name: "cyprusvfr-1",
    airport: "ILAR",
    author: "cyprusvfr",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/VFR/cyprusvfr/cyprusvfr-1.png"
},
{
    id: 474,
    name: "Larnaca Control Zone and Control Area Chart - EzyDubbs",
    airport: "ILAR",
    author: "EzyDubbs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/VFR/Larnaca Control Zone and Control Area Chart - EzyDubbs.png"
},
{
    id: 475,
    name: "ILAR Chart (Aloha516)-01",
    airport: "ILAR",
    author: "ILAR Chart (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Chart (Aloha516)/ILAR Chart (Aloha516)-01.png"
},
{
    id: 476,
    name: "ILAR Chart (Aloha516)-02",
    airport: "ILAR",
    author: "ILAR Chart (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Chart (Aloha516)/ILAR Chart (Aloha516)-02.png"
},
{
    id: 477,
    name: "ILAR Chart (Aloha516)-03",
    airport: "ILAR",
    author: "ILAR Chart (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Chart (Aloha516)/ILAR Chart (Aloha516)-03.png"
},
{
    id: 478,
    name: "ILAR Chart (Aloha516)-04",
    airport: "ILAR",
    author: "ILAR Chart (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Chart (Aloha516)/ILAR Chart (Aloha516)-04.png"
},
{
    id: 479,
    name: "ILAR Chart (Aloha516)-05",
    airport: "ILAR",
    author: "ILAR Chart (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Chart (Aloha516)/ILAR Chart (Aloha516)-05.png"
},
{
    id: 480,
    name: "ILAR Chart (Aloha516)-06",
    airport: "ILAR",
    author: "ILAR Chart (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Chart (Aloha516)/ILAR Chart (Aloha516)-06.png"
},
{
    id: 481,
    name: "ILAR Chart (Aloha516)-07",
    airport: "ILAR",
    author: "ILAR Chart (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Chart (Aloha516)/ILAR Chart (Aloha516)-07.png"
},
{
    id: 482,
    name: "ILAR Chart (Aloha516)-08",
    airport: "ILAR",
    author: "ILAR Chart (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Chart (Aloha516)/ILAR Chart (Aloha516)-08.png"
},
{
    id: 483,
    name: "ILAR Chart (Aloha516)-09",
    airport: "ILAR",
    author: "ILAR Chart (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Chart (Aloha516)/ILAR Chart (Aloha516)-09.png"
},
{
    id: 484,
    name: "ILAR Chart (Aloha516)-10",
    airport: "ILAR",
    author: "ILAR Chart (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Chart (Aloha516)/ILAR Chart (Aloha516)-10.png"
},
{
    id: 485,
    name: "ILAR Chart (Aloha516)-11",
    airport: "ILAR",
    author: "ILAR Chart (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Chart (Aloha516)/ILAR Chart (Aloha516)-11.png"
},
{
    id: 486,
    name: "ILAR Chart (Aloha516)-12",
    airport: "ILAR",
    author: "ILAR Chart (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Chart (Aloha516)/ILAR Chart (Aloha516)-12.png"
},
{
    id: 487,
    name: "ILAR Chart (Aloha516)-13",
    airport: "ILAR",
    author: "ILAR Chart (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Chart (Aloha516)/ILAR Chart (Aloha516)-13.png"
},
{
    id: 488,
    name: "ILAR Chart (Aloha516)-14",
    airport: "ILAR",
    author: "ILAR Chart (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Chart (Aloha516)/ILAR Chart (Aloha516)-14.png"
},
{
    id: 489,
    name: "ILAR Chart (Aloha516)-15",
    airport: "ILAR",
    author: "ILAR Chart (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Chart (Aloha516)/ILAR Chart (Aloha516)-15.png"
},
{
    id: 490,
    name: "ILAR Chart (Aloha516)-16",
    airport: "ILAR",
    author: "ILAR Chart (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Chart (Aloha516)/ILAR Chart (Aloha516)-16.png"
},
{
    id: 491,
    name: "ILAR Chart (Aloha516)-17",
    airport: "ILAR",
    author: "ILAR Chart (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Chart (Aloha516)/ILAR Chart (Aloha516)-17.png"
},
{
    id: 492,
    name: "ILAR Chart (Aloha516)-18",
    airport: "ILAR",
    author: "ILAR Chart (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Chart (Aloha516)/ILAR Chart (Aloha516)-18.png"
},
{
    id: 493,
    name: "ILAR Chart (Aloha516)-19",
    airport: "ILAR",
    author: "ILAR Chart (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Chart (Aloha516)/ILAR Chart (Aloha516)-19.png"
},
{
    id: 494,
    name: "ILAR Chart (Aloha516)-20",
    airport: "ILAR",
    author: "ILAR Chart (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Chart (Aloha516)/ILAR Chart (Aloha516)-20.png"
},
{
    id: 495,
    name: "ILAR Charts greek dutchman-1",
    airport: "ILAR",
    author: "ILAR Charts _ greek_dutchman",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Charts _ greek_dutchman/ILAR Charts _ greek_dutchman-1.png"
},
{
    id: 496,
    name: "ILAR Charts greek dutchman-2",
    airport: "ILAR",
    author: "ILAR Charts _ greek_dutchman",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Charts _ greek_dutchman/ILAR Charts _ greek_dutchman-2.png"
},
{
    id: 497,
    name: "ILAR Charts greek dutchman-3",
    airport: "ILAR",
    author: "ILAR Charts _ greek_dutchman",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Charts _ greek_dutchman/ILAR Charts _ greek_dutchman-3.png"
},
{
    id: 498,
    name: "ILAR Charts greek dutchman-4",
    airport: "ILAR",
    author: "ILAR Charts _ greek_dutchman",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Charts _ greek_dutchman/ILAR Charts _ greek_dutchman-4.png"
},
{
    id: 499,
    name: "ILAR Charts greek dutchman-5",
    airport: "ILAR",
    author: "ILAR Charts _ greek_dutchman",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Charts _ greek_dutchman/ILAR Charts _ greek_dutchman-5.png"
},
{
    id: 500,
    name: "ILAR Charts greek dutchman-6",
    airport: "ILAR",
    author: "ILAR Charts _ greek_dutchman",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Charts _ greek_dutchman/ILAR Charts _ greek_dutchman-6.png"
},
{
    id: 501,
    name: "ILAR Charts Pack - TUGACHARTS-01",
    airport: "ILAR",
    author: "ILAR Charts Pack - TUGACHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Charts Pack - TUGACHARTS/ILAR Charts Pack - TUGACHARTS-01.png"
},
{
    id: 502,
    name: "ILAR Charts Pack - TUGACHARTS-02",
    airport: "ILAR",
    author: "ILAR Charts Pack - TUGACHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Charts Pack - TUGACHARTS/ILAR Charts Pack - TUGACHARTS-02.png"
},
{
    id: 503,
    name: "ILAR Charts Pack - TUGACHARTS-03",
    airport: "ILAR",
    author: "ILAR Charts Pack - TUGACHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Charts Pack - TUGACHARTS/ILAR Charts Pack - TUGACHARTS-03.png"
},
{
    id: 504,
    name: "ILAR Charts Pack - TUGACHARTS-04",
    airport: "ILAR",
    author: "ILAR Charts Pack - TUGACHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Charts Pack - TUGACHARTS/ILAR Charts Pack - TUGACHARTS-04.png"
},
{
    id: 505,
    name: "ILAR Charts Pack - TUGACHARTS-05",
    airport: "ILAR",
    author: "ILAR Charts Pack - TUGACHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Charts Pack - TUGACHARTS/ILAR Charts Pack - TUGACHARTS-05.png"
},
{
    id: 506,
    name: "ILAR Charts Pack - TUGACHARTS-06",
    airport: "ILAR",
    author: "ILAR Charts Pack - TUGACHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Charts Pack - TUGACHARTS/ILAR Charts Pack - TUGACHARTS-06.png"
},
{
    id: 507,
    name: "ILAR Charts Pack - TUGACHARTS-07",
    airport: "ILAR",
    author: "ILAR Charts Pack - TUGACHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Charts Pack - TUGACHARTS/ILAR Charts Pack - TUGACHARTS-07.png"
},
{
    id: 508,
    name: "ILAR Charts Pack - TUGACHARTS-08",
    airport: "ILAR",
    author: "ILAR Charts Pack - TUGACHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Charts Pack - TUGACHARTS/ILAR Charts Pack - TUGACHARTS-08.png"
},
{
    id: 509,
    name: "ILAR Charts Pack - TUGACHARTS-09",
    airport: "ILAR",
    author: "ILAR Charts Pack - TUGACHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Charts Pack - TUGACHARTS/ILAR Charts Pack - TUGACHARTS-09.png"
},
{
    id: 510,
    name: "ILAR Charts Pack - TUGACHARTS-10",
    airport: "ILAR",
    author: "ILAR Charts Pack - TUGACHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Charts Pack - TUGACHARTS/ILAR Charts Pack - TUGACHARTS-10.png"
},
{
    id: 511,
    name: "ILAR Charts Pack - TUGACHARTS-11",
    airport: "ILAR",
    author: "ILAR Charts Pack - TUGACHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Charts Pack - TUGACHARTS/ILAR Charts Pack - TUGACHARTS-11.png"
},
{
    id: 512,
    name: "ILAR Charts Pack - TUGACHARTS-12",
    airport: "ILAR",
    author: "ILAR Charts Pack - TUGACHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Charts Pack - TUGACHARTS/ILAR Charts Pack - TUGACHARTS-12.png"
},
{
    id: 513,
    name: "ILAR Charts Pack - TUGACHARTS-13",
    airport: "ILAR",
    author: "ILAR Charts Pack - TUGACHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR Charts Pack - TUGACHARTS/ILAR Charts Pack - TUGACHARTS-13.png"
},
{
    id: 514,
    name: "ILAR SID Chart RWY 06 [V2]-1",
    airport: "ILAR",
    author: "ILAR SID Chart RWY 06 [V2]",
    category: "SID",
    runways: ["06"],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR SID Chart RWY 06 [V2]/ILAR SID Chart RWY 06 [V2]-1.png"
},
{
    id: 515,
    name: "ILAR SID Chart RWY 06 [V2]-2",
    airport: "ILAR",
    author: "ILAR SID Chart RWY 06 [V2]",
    category: "SID",
    runways: ["06"],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR SID Chart RWY 06 [V2]/ILAR SID Chart RWY 06 [V2]-2.png"
},
{
    id: 516,
    name: "ILAR SID Chart RWY 06 [V2]-3",
    airport: "ILAR",
    author: "ILAR SID Chart RWY 06 [V2]",
    category: "SID",
    runways: ["06"],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/ILAR SID Chart RWY 06 [V2]/ILAR SID Chart RWY 06 [V2]-3.png"
},
{
    id: 517,
    name: "ILAR VFR Area Map-1",
    airport: "ILAR",
    author: "ILAR VFR Area Map",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/VFR/ILAR VFR Area Map/ILAR VFR Area Map-1.png"
},
{
    id: 518,
    name: "Larnaca Charts [ILAR] - ATC24vACC-1",
    airport: "ILAR",
    author: "Larnaca Charts [ILAR] - ATC24vACC",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/Larnaca Charts [ILAR] - ATC24vACC/Larnaca Charts [ILAR] - ATC24vACC-1.png"
},
{
    id: 519,
    name: "Larnaca Charts [ILAR] - ATC24vACC-2",
    airport: "ILAR",
    author: "Larnaca Charts [ILAR] - ATC24vACC",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/Larnaca Charts [ILAR] - ATC24vACC/Larnaca Charts [ILAR] - ATC24vACC-2.png"
},
{
    id: 520,
    name: "Larnaca Charts [ILAR] - ATC24vACC-3",
    airport: "ILAR",
    author: "Larnaca Charts [ILAR] - ATC24vACC",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/Larnaca Charts [ILAR] - ATC24vACC/Larnaca Charts [ILAR] - ATC24vACC-3.png"
},
{
    id: 521,
    name: "Larnaca Charts [ILAR] - ATC24vACC-4",
    airport: "ILAR",
    author: "Larnaca Charts [ILAR] - ATC24vACC",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/Larnaca Charts [ILAR] - ATC24vACC/Larnaca Charts [ILAR] - ATC24vACC-4.png"
},
{
    id: 522,
    name: "Larnaca Charts [ILAR] - ATC24vACC-5",
    airport: "ILAR",
    author: "Larnaca Charts [ILAR] - ATC24vACC",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/Larnaca Charts [ILAR] - ATC24vACC/Larnaca Charts [ILAR] - ATC24vACC-5.png"
},
{
    id: 523,
    name: "Larnaca Charts [ILAR] - ATC24vACC-6",
    airport: "ILAR",
    author: "Larnaca Charts [ILAR] - ATC24vACC",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/Larnaca Charts [ILAR] - ATC24vACC/Larnaca Charts [ILAR] - ATC24vACC-6.png"
},
{
    id: 524,
    name: "Larnaca Charts [ILAR] - ATC24vACC-7",
    airport: "ILAR",
    author: "Larnaca Charts [ILAR] - ATC24vACC",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/Larnaca Charts [ILAR] - ATC24vACC/Larnaca Charts [ILAR] - ATC24vACC-7.png"
},
{
    id: 525,
    name: "Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer-01",
    airport: "ILAR",
    author: "Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer/Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer-01.png"
},
{
    id: 526,
    name: "Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer-02",
    airport: "ILAR",
    author: "Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer/Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer-02.png"
},
{
    id: 527,
    name: "Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer-03",
    airport: "ILAR",
    author: "Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer/Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer-03.png"
},
{
    id: 528,
    name: "Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer-04",
    airport: "ILAR",
    author: "Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer/Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer-04.png"
},
{
    id: 529,
    name: "Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer-05",
    airport: "ILAR",
    author: "Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer/Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer-05.png"
},
{
    id: 530,
    name: "Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer-06",
    airport: "ILAR",
    author: "Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer/Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer-06.png"
},
{
    id: 531,
    name: "Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer-07",
    airport: "ILAR",
    author: "Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer/Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer-07.png"
},
{
    id: 532,
    name: "Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer-08",
    airport: "ILAR",
    author: "Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer/Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer-08.png"
},
{
    id: 533,
    name: "Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer-09",
    airport: "ILAR",
    author: "Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer/Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer-09.png"
},
{
    id: 534,
    name: "Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer-10",
    airport: "ILAR",
    author: "Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer/Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer-10.png"
},
{
    id: 535,
    name: "Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer-11",
    airport: "ILAR",
    author: "Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer/Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer-11.png"
},
{
    id: 536,
    name: "Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer-12",
    airport: "ILAR",
    author: "Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer/Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer-12.png"
},
{
    id: 537,
    name: "Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer-13",
    airport: "ILAR",
    author: "Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer/Larnaca Charts [ILAR] - userwastaken [ryseaviation], Nikita39Gamer-13.png"
},
{
    id: 538,
    name: "ILAR AIRSPACE CHART",
    airport: "ILAR",
    author: "Official",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/Official/ILAR AIRSPACE CHART.svg"
},
{
    id: 539,
    name: "ILAR REAPR1A 1B 1C",
    airport: "ILAR",
    author: "Official",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/Official/ILAR REAPR1A_1B_1C.svg"
},
{
    id: 540,
    name: "ILAR RENTS1A 1B 1C",
    airport: "ILAR",
    author: "Official",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/Official/ILAR RENTS1A_1B_1C.svg"
},
{
    id: 541,
    name: "ILAR Ground Chart",
    airport: "ILAR",
    author: "Official",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/Official/ILAR Ground Chart.svg"
},
{
    id: 542,
    name: "ILAR 06 ILS",
    airport: "ILAR",
    author: "Official",
    category: "APP",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/Official/ILAR 06 ILS.svg"
},
{
    id: 543,
    name: "ILAR 24 ILS",
    airport: "ILAR",
    author: "Official",
    category: "APP",
    runways: [],
    file: "/unified/images/charts/Cyprus/ILAR/Chart pack/Official/ILAR 24 ILS.svg"
},
{
    id: 544,
    name: "ILKL Ground Chart",
    airport: "ILKL",
    author: "Official",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Perth/ILKL/Chart pack/Official/ILKL Ground Chart.png"
},
{
    id: 545,
    name: "Lukla ILKL CHART NAVPTFS-1",
    airport: "ILKL",
    author: "Various",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/ILKL/Chart pack/Various/Lukla _ ILKL CHART NAVPTFS-1.png"
},
{
    id: 546,
    name: "Lukla ILKL CHART NAVPTFS-2",
    airport: "ILKL",
    author: "Various",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/ILKL/Chart pack/Various/Lukla _ ILKL CHART NAVPTFS-2.png"
},
{
    id: 547,
    name: "Lukla ILKL CHART NAVPTFS-3",
    airport: "ILKL",
    author: "Various",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/ILKL/Chart pack/Various/Lukla _ ILKL CHART NAVPTFS-3.png"
},
{
    id: 548,
    name: "Lukla ILKL CHART NAVPTFS-4",
    airport: "ILKL",
    author: "Various",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/ILKL/Chart pack/Various/Lukla _ ILKL CHART NAVPTFS-4.png"
},
{
    id: 549,
    name: "Lukla ILKL CHART NAVPTFS-5",
    airport: "ILKL",
    author: "Various",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/ILKL/Chart pack/Various/Lukla _ ILKL CHART NAVPTFS-5.png"
},
{
    id: 550,
    name: "Lukla ILKL CHART NAVPTFS-6",
    airport: "ILKL",
    author: "Various",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/ILKL/Chart pack/Various/Lukla _ ILKL CHART NAVPTFS-6.png"
},
{
    id: 551,
    name: "Lukla ILKL CHART NAVPTFS-7",
    airport: "ILKL",
    author: "Various",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/ILKL/Chart pack/Various/Lukla _ ILKL CHART NAVPTFS-7.png"
},
{
    id: 552,
    name: "MLRCharts-1",
    airport: "IMLR",
    author: "Coolboy",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IMLR/Chart pack/Coolboy/MLRCharts-1.png"
},
{
    id: 553,
    name: "MLRCharts-2",
    airport: "IMLR",
    author: "Coolboy",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IMLR/Chart pack/Coolboy/MLRCharts-2.png"
},
{
    id: 554,
    name: "MLRCharts-3",
    airport: "IMLR",
    author: "Coolboy",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IMLR/Chart pack/Coolboy/MLRCharts-3.png"
},
{
    id: 555,
    name: "MLRCharts-4",
    airport: "IMLR",
    author: "Coolboy",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IMLR/Chart pack/Coolboy/MLRCharts-4.png"
},
{
    id: 556,
    name: "MLRCharts-5",
    airport: "IMLR",
    author: "Coolboy",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IMLR/Chart pack/Coolboy/MLRCharts-5.png"
},
{
    id: 557,
    name: "Mellor-1",
    airport: "IMLR",
    author: "Mellor",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IMLR/Chart pack/Mellor/Mellor-1.png"
},
{
    id: 558,
    name: "IMLR Ground Chart",
    airport: "IMLR",
    author: "Official",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Rockford/IMLR/Chart pack/Official/IMLR Ground Chart.png"
},
{
    id: 559,
    name: "IMLR Charts - VilleTheDude, Willek10-01",
    airport: "IMLR",
    author: "Williek10, ville",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IMLR/Chart pack/Williek10, ville/IMLR Charts - VilleTheDude, Willek10-01.png"
},
{
    id: 560,
    name: "IMLR Charts - VilleTheDude, Willek10-02",
    airport: "IMLR",
    author: "Williek10, ville",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IMLR/Chart pack/Williek10, ville/IMLR Charts - VilleTheDude, Willek10-02.png"
},
{
    id: 561,
    name: "IMLR Charts - VilleTheDude, Willek10-03",
    airport: "IMLR",
    author: "Williek10, ville",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IMLR/Chart pack/Williek10, ville/IMLR Charts - VilleTheDude, Willek10-03.png"
},
{
    id: 562,
    name: "IMLR Charts - VilleTheDude, Willek10-04",
    airport: "IMLR",
    author: "Williek10, ville",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IMLR/Chart pack/Williek10, ville/IMLR Charts - VilleTheDude, Willek10-04.png"
},
{
    id: 563,
    name: "IMLR Charts - VilleTheDude, Willek10-05",
    airport: "IMLR",
    author: "Williek10, ville",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IMLR/Chart pack/Williek10, ville/IMLR Charts - VilleTheDude, Willek10-05.png"
},
{
    id: 564,
    name: "IMLR Charts - VilleTheDude, Willek10-06",
    airport: "IMLR",
    author: "Williek10, ville",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IMLR/Chart pack/Williek10, ville/IMLR Charts - VilleTheDude, Willek10-06.png"
},
{
    id: 565,
    name: "IMLR Charts - VilleTheDude, Willek10-07",
    airport: "IMLR",
    author: "Williek10, ville",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IMLR/Chart pack/Williek10, ville/IMLR Charts - VilleTheDude, Willek10-07.png"
},
{
    id: 566,
    name: "IMLR Charts - VilleTheDude, Willek10-08",
    airport: "IMLR",
    author: "Williek10, ville",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IMLR/Chart pack/Williek10, ville/IMLR Charts - VilleTheDude, Willek10-08.png"
},
{
    id: 567,
    name: "IMLR Charts - VilleTheDude, Willek10-09",
    airport: "IMLR",
    author: "Williek10, ville",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IMLR/Chart pack/Williek10, ville/IMLR Charts - VilleTheDude, Willek10-09.png"
},
{
    id: 568,
    name: "IMLR Charts - VilleTheDude, Willek10-10",
    airport: "IMLR",
    author: "Williek10, ville",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IMLR/Chart pack/Williek10, ville/IMLR Charts - VilleTheDude, Willek10-10.png"
},
{
    id: 569,
    name: "IMLR Charts - VilleTheDude, Willek10-11",
    airport: "IMLR",
    author: "Williek10, ville",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IMLR/Chart pack/Williek10, ville/IMLR Charts - VilleTheDude, Willek10-11.png"
},
{
    id: 570,
    name: "IMLR Charts - VilleTheDude, Willek10-12",
    airport: "IMLR",
    author: "Williek10, ville",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IMLR/Chart pack/Williek10, ville/IMLR Charts - VilleTheDude, Willek10-12.png"
},
{
    id: 571,
    name: "IMLR Charts - VilleTheDude, Willek10-13",
    airport: "IMLR",
    author: "Williek10, ville",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IMLR/Chart pack/Williek10, ville/IMLR Charts - VilleTheDude, Willek10-13.png"
},
{
    id: 572,
    name: "Paphos Control Zone and Control Area Chart - EzyDubbs",
    airport: "IPAP",
    author: "EzyDubbs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/VFR/Paphos Control Zone and Control Area Chart - EzyDubbs.png"
},
{
    id: 573,
    name: "IPAP ATC24 CHARTS - PLAYEVATOR-1",
    airport: "IPAP",
    author: "IPAP ATC24 CHARTS - PLAYEVATOR",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP ATC24 CHARTS - PLAYEVATOR/IPAP ATC24 CHARTS - PLAYEVATOR-1.png"
},
{
    id: 574,
    name: "IPAP ATC24 CHARTS - PLAYEVATOR-2",
    airport: "IPAP",
    author: "IPAP ATC24 CHARTS - PLAYEVATOR",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP ATC24 CHARTS - PLAYEVATOR/IPAP ATC24 CHARTS - PLAYEVATOR-2.png"
},
{
    id: 575,
    name: "IPAP ATC24 CHARTS - PLAYEVATOR-3",
    airport: "IPAP",
    author: "IPAP ATC24 CHARTS - PLAYEVATOR",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP ATC24 CHARTS - PLAYEVATOR/IPAP ATC24 CHARTS - PLAYEVATOR-3.png"
},
{
    id: 576,
    name: "IPAP ATC24 CHARTS - PLAYEVATOR-4",
    airport: "IPAP",
    author: "IPAP ATC24 CHARTS - PLAYEVATOR",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP ATC24 CHARTS - PLAYEVATOR/IPAP ATC24 CHARTS - PLAYEVATOR-4.png"
},
{
    id: 577,
    name: "IPAP ATC24 CHARTS - PLAYEVATOR-5",
    airport: "IPAP",
    author: "IPAP ATC24 CHARTS - PLAYEVATOR",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP ATC24 CHARTS - PLAYEVATOR/IPAP ATC24 CHARTS - PLAYEVATOR-5.png"
},
{
    id: 578,
    name: "IPAP ATC24 CHARTS - PLAYEVATOR-6",
    airport: "IPAP",
    author: "IPAP ATC24 CHARTS - PLAYEVATOR",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP ATC24 CHARTS - PLAYEVATOR/IPAP ATC24 CHARTS - PLAYEVATOR-6.png"
},
{
    id: 579,
    name: "IPAP ATC24 CHARTS - PLAYEVATOR-7",
    airport: "IPAP",
    author: "IPAP ATC24 CHARTS - PLAYEVATOR",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP ATC24 CHARTS - PLAYEVATOR/IPAP ATC24 CHARTS - PLAYEVATOR-7.png"
},
{
    id: 580,
    name: "IPAP ATC24 CHARTS - PLAYEVATOR-8",
    airport: "IPAP",
    author: "IPAP ATC24 CHARTS - PLAYEVATOR",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP ATC24 CHARTS - PLAYEVATOR/IPAP ATC24 CHARTS - PLAYEVATOR-8.png"
},
{
    id: 581,
    name: "IPAP ATC24 CHARTS - PLAYEVATOR-9",
    airport: "IPAP",
    author: "IPAP ATC24 CHARTS - PLAYEVATOR",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP ATC24 CHARTS - PLAYEVATOR/IPAP ATC24 CHARTS - PLAYEVATOR-9.png"
},
{
    id: 582,
    name: "IPAP CHARTS-1",
    airport: "IPAP",
    author: "IPAP_CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP_CHARTS/IPAP_CHARTS-1.png"
},
{
    id: 583,
    name: "IPAP CHARTS-2",
    airport: "IPAP",
    author: "IPAP_CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP_CHARTS/IPAP_CHARTS-2.png"
},
{
    id: 584,
    name: "IPAP CHARTS-3",
    airport: "IPAP",
    author: "IPAP_CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP_CHARTS/IPAP_CHARTS-3.png"
},
{
    id: 585,
    name: "IPAP CHARTS-4",
    airport: "IPAP",
    author: "IPAP_CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP_CHARTS/IPAP_CHARTS-4.png"
},
{
    id: 586,
    name: "IPAP CHARTS-5",
    airport: "IPAP",
    author: "IPAP_CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP_CHARTS/IPAP_CHARTS-5.png"
},
{
    id: 587,
    name: "IPAP CHARTS-6",
    airport: "IPAP",
    author: "IPAP_CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP_CHARTS/IPAP_CHARTS-6.png"
},
{
    id: 588,
    name: "IPAP CHARTS-7",
    airport: "IPAP",
    author: "IPAP_CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP_CHARTS/IPAP_CHARTS-7.png"
},
{
    id: 589,
    name: "IPAP CHARTS-8",
    airport: "IPAP",
    author: "IPAP_CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP_CHARTS/IPAP_CHARTS-8.png"
},
{
    id: 590,
    name: "IPAP CHARTS-9",
    airport: "IPAP",
    author: "IPAP_CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP_CHARTS/IPAP_CHARTS-9.png"
},
{
    id: 591,
    name: "IPAP PFO Charts by GalaxyON 1 (2)-01",
    airport: "IPAP",
    author: "IPAP_PFO Charts by GalaxyON_1",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP_PFO Charts by GalaxyON_1 (2)/IPAP_PFO Charts by GalaxyON_1 (2)-01.png"
},
{
    id: 592,
    name: "IPAP PFO Charts by GalaxyON 1 (2)-02",
    airport: "IPAP",
    author: "IPAP_PFO Charts by GalaxyON_1",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP_PFO Charts by GalaxyON_1 (2)/IPAP_PFO Charts by GalaxyON_1 (2)-02.png"
},
{
    id: 593,
    name: "IPAP PFO Charts by GalaxyON 1 (2)-03",
    airport: "IPAP",
    author: "IPAP_PFO Charts by GalaxyON_1",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP_PFO Charts by GalaxyON_1 (2)/IPAP_PFO Charts by GalaxyON_1 (2)-03.png"
},
{
    id: 594,
    name: "IPAP PFO Charts by GalaxyON 1 (2)-04",
    airport: "IPAP",
    author: "IPAP_PFO Charts by GalaxyON_1",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP_PFO Charts by GalaxyON_1 (2)/IPAP_PFO Charts by GalaxyON_1 (2)-04.png"
},
{
    id: 595,
    name: "IPAP PFO Charts by GalaxyON 1 (2)-05",
    airport: "IPAP",
    author: "IPAP_PFO Charts by GalaxyON_1",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP_PFO Charts by GalaxyON_1 (2)/IPAP_PFO Charts by GalaxyON_1 (2)-05.png"
},
{
    id: 596,
    name: "IPAP PFO Charts by GalaxyON 1 (2)-06",
    airport: "IPAP",
    author: "IPAP_PFO Charts by GalaxyON_1",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP_PFO Charts by GalaxyON_1 (2)/IPAP_PFO Charts by GalaxyON_1 (2)-06.png"
},
{
    id: 597,
    name: "IPAP PFO Charts by GalaxyON 1 (2)-07",
    airport: "IPAP",
    author: "IPAP_PFO Charts by GalaxyON_1",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP_PFO Charts by GalaxyON_1 (2)/IPAP_PFO Charts by GalaxyON_1 (2)-07.png"
},
{
    id: 598,
    name: "IPAP PFO Charts by GalaxyON 1 (2)-08",
    airport: "IPAP",
    author: "IPAP_PFO Charts by GalaxyON_1",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP_PFO Charts by GalaxyON_1 (2)/IPAP_PFO Charts by GalaxyON_1 (2)-08.png"
},
{
    id: 599,
    name: "IPAP PFO Charts by GalaxyON 1 (2)-09",
    airport: "IPAP",
    author: "IPAP_PFO Charts by GalaxyON_1",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP_PFO Charts by GalaxyON_1 (2)/IPAP_PFO Charts by GalaxyON_1 (2)-09.png"
},
{
    id: 600,
    name: "IPAP PFO Charts by GalaxyON 1 (2)-10",
    airport: "IPAP",
    author: "IPAP_PFO Charts by GalaxyON_1",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP_PFO Charts by GalaxyON_1 (2)/IPAP_PFO Charts by GalaxyON_1 (2)-10.png"
},
{
    id: 601,
    name: "IPAP PFO Charts by GalaxyON 1 (2)-11",
    airport: "IPAP",
    author: "IPAP_PFO Charts by GalaxyON_1",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP_PFO Charts by GalaxyON_1 (2)/IPAP_PFO Charts by GalaxyON_1 (2)-11.png"
},
{
    id: 602,
    name: "IPAP PFO Charts by GalaxyON 1 (2)-12",
    airport: "IPAP",
    author: "IPAP_PFO Charts by GalaxyON_1",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/IPAP_PFO Charts by GalaxyON_1 (2)/IPAP_PFO Charts by GalaxyON_1 (2)-12.png"
},
{
    id: 603,
    name: "IPAP RENTS1A 1B",
    airport: "IPAP",
    author: "Official",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/Official/IPAP RENTS1A_1B.svg"
},
{
    id: 604,
    name: "IPAP Ground Chart",
    airport: "IPAP",
    author: "Official",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/Official/IPAP Ground Chart.svg"
},
{
    id: 605,
    name: "IPAP 17 ILS",
    airport: "IPAP",
    author: "Official",
    category: "APP",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/Official/IPAP 17 ILS.svg"
},
{
    id: 606,
    name: "IPAP 35 ILS",
    airport: "IPAP",
    author: "Official",
    category: "APP",
    runways: [],
    file: "/unified/images/charts/Cyprus/IPAP/Chart pack/Official/IPAP 35 ILS.svg"
},
{
    id: 607,
    name: "perthvfr-1",
    airport: "IPPH",
    author: "Community",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/VFR/perthvfr-1.png"
},
{
    id: 608,
    name: "Perth Control Zone and Control Area Chart - EzyDubbs",
    airport: "IPPH",
    author: "EzyDubbs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/VFR/Perth Control Zone and Control Area Chart - EzyDubbs.png"
},
{
    id: 609,
    name: "perthChartPack-1",
    airport: "IPPH",
    author: "gadget",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/gadget/perthChartPack-1.png"
},
{
    id: 610,
    name: "perthChartPack-2",
    airport: "IPPH",
    author: "gadget",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/gadget/perthChartPack-2.png"
},
{
    id: 611,
    name: "perthChartPack-3",
    airport: "IPPH",
    author: "gadget",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/gadget/perthChartPack-3.png"
},
{
    id: 612,
    name: "perthChartPack-4",
    airport: "IPPH",
    author: "gadget",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/gadget/perthChartPack-4.png"
},
{
    id: 613,
    name: "Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-01",
    airport: "IPPH",
    author: "Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Nikita39Gamer/Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-01.png"
},
{
    id: 614,
    name: "Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-02",
    airport: "IPPH",
    author: "Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Nikita39Gamer/Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-02.png"
},
{
    id: 615,
    name: "Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-03",
    airport: "IPPH",
    author: "Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Nikita39Gamer/Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-03.png"
},
{
    id: 616,
    name: "Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-04",
    airport: "IPPH",
    author: "Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Nikita39Gamer/Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-04.png"
},
{
    id: 617,
    name: "Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-05",
    airport: "IPPH",
    author: "Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Nikita39Gamer/Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-05.png"
},
{
    id: 618,
    name: "Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-06",
    airport: "IPPH",
    author: "Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Nikita39Gamer/Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-06.png"
},
{
    id: 619,
    name: "Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-07",
    airport: "IPPH",
    author: "Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Nikita39Gamer/Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-07.png"
},
{
    id: 620,
    name: "Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-08",
    airport: "IPPH",
    author: "Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Nikita39Gamer/Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-08.png"
},
{
    id: 621,
    name: "Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-09",
    airport: "IPPH",
    author: "Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Nikita39Gamer/Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-09.png"
},
{
    id: 622,
    name: "Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-10",
    airport: "IPPH",
    author: "Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Nikita39Gamer/Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-10.png"
},
{
    id: 623,
    name: "Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-11",
    airport: "IPPH",
    author: "Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Nikita39Gamer/Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-11.png"
},
{
    id: 624,
    name: "Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-12",
    airport: "IPPH",
    author: "Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Nikita39Gamer/Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-12.png"
},
{
    id: 625,
    name: "Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-13",
    airport: "IPPH",
    author: "Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Nikita39Gamer/Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-13.png"
},
{
    id: 626,
    name: "Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-14",
    airport: "IPPH",
    author: "Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Nikita39Gamer/Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-14.png"
},
{
    id: 627,
    name: "Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-15",
    airport: "IPPH",
    author: "Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Nikita39Gamer/Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-15.png"
},
{
    id: 628,
    name: "Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-16",
    airport: "IPPH",
    author: "Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Nikita39Gamer/Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-16.png"
},
{
    id: 629,
    name: "Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-17",
    airport: "IPPH",
    author: "Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Nikita39Gamer/Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-17.png"
},
{
    id: 630,
    name: "Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-18",
    airport: "IPPH",
    author: "Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Nikita39Gamer/Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-18.png"
},
{
    id: 631,
    name: "Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-19",
    airport: "IPPH",
    author: "Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Nikita39Gamer/Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-19.png"
},
{
    id: 632,
    name: "Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-20",
    airport: "IPPH",
    author: "Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Nikita39Gamer/Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-20.png"
},
{
    id: 633,
    name: "Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-21",
    airport: "IPPH",
    author: "Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Nikita39Gamer/Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-21.png"
},
{
    id: 634,
    name: "Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-22",
    airport: "IPPH",
    author: "Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Nikita39Gamer/Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-22.png"
},
{
    id: 635,
    name: "Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-23",
    airport: "IPPH",
    author: "Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Nikita39Gamer/Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-23.png"
},
{
    id: 636,
    name: "Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-24",
    airport: "IPPH",
    author: "Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Nikita39Gamer/Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-24.png"
},
{
    id: 637,
    name: "Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-25",
    airport: "IPPH",
    author: "Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Nikita39Gamer/Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-25.png"
},
{
    id: 638,
    name: "Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-26",
    airport: "IPPH",
    author: "Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Nikita39Gamer/Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-26.png"
},
{
    id: 639,
    name: "Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-27",
    airport: "IPPH",
    author: "Nikita39Gamer",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Nikita39Gamer/Perth Charts [IPPH] - Natto, ryseaviation, Nikita39Gamer-27.png"
},
{
    id: 640,
    name: "IPPH TALIS1A 1B 1C 1D",
    airport: "IPPH",
    author: "Official",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Official/IPPH TALIS1A_1B_1C_1D.png"
},
{
    id: 641,
    name: "IPPH Ground Chart",
    airport: "IPPH",
    author: "Official",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Official/IPPH Ground Chart.png"
},
{
    id: 642,
    name: "IPPH COC1A DEPARTURE",
    airport: "IPPH",
    author: "Official",
    category: "SID",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Official/IPPH COC1A DEPARTURE.png"
},
{
    id: 643,
    name: "IPPH 11 ILS",
    airport: "IPPH",
    author: "Official",
    category: "APP",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Official/IPPH 11 ILS.png"
},
{
    id: 644,
    name: "IPPH 15 ILS",
    airport: "IPPH",
    author: "Official",
    category: "APP",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Official/IPPH 15 ILS.png"
},
{
    id: 645,
    name: "IPPH 29 ILS",
    airport: "IPPH",
    author: "Official",
    category: "APP",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Official/IPPH 29 ILS.png"
},
{
    id: 646,
    name: "IPPH 33 ILS",
    airport: "IPPH",
    author: "Official",
    category: "APP",
    runways: [],
    file: "/unified/images/charts/Perth/IPPH/Chart pack/Official/IPPH 33 ILS.png"
},
{
    id: 647,
    name: "IRFD AIP - EzyDubbs, hayd3n 21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-09",
    airport: "IRFD",
    author: "EzyDubbs IRFD AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-09.png"
},
{
    id: 648,
    name: "IRFD AIP - EzyDubbs, hayd3n 21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-21",
    airport: "IRFD",
    author: "EzyDubbs IRFD AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-21.png"
},
{
    id: 649,
    name: "IRFD AIP - EzyDubbs, hayd3n 21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-23",
    airport: "IRFD",
    author: "EzyDubbs IRFD AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-23.png"
},
{
    id: 650,
    name: "IRFD AIP - EzyDubbs, hayd3n 21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-26",
    airport: "IRFD",
    author: "EzyDubbs IRFD AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/EzyDubbs IRFD AIP/IRFD AIP - EzyDubbs, hayd3n_21, AeroSD, somerandomperson9408, SunsetAviator and Laffey-26.png"
},
{
    id: 651,
    name: "IRFD AIP - FormicAcid-01",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-01.png"
},
{
    id: 652,
    name: "IRFD AIP - FormicAcid-02",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-02.png"
},
{
    id: 653,
    name: "IRFD AIP - FormicAcid-03",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-03.png"
},
{
    id: 654,
    name: "IRFD AIP - FormicAcid-04",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-04.png"
},
{
    id: 655,
    name: "IRFD AIP - FormicAcid-05",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-05.png"
},
{
    id: 656,
    name: "IRFD AIP - FormicAcid-06",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-06.png"
},
{
    id: 657,
    name: "IRFD AIP - FormicAcid-07",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-07.png"
},
{
    id: 658,
    name: "IRFD AIP - FormicAcid-08",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-08.png"
},
{
    id: 659,
    name: "IRFD AIP - FormicAcid-09",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-09.png"
},
{
    id: 660,
    name: "IRFD AIP - FormicAcid-10",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-10.png"
},
{
    id: 661,
    name: "IRFD AIP - FormicAcid-11",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-11.png"
},
{
    id: 662,
    name: "IRFD AIP - FormicAcid-12",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-12.png"
},
{
    id: 663,
    name: "IRFD AIP - FormicAcid-13",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-13.png"
},
{
    id: 664,
    name: "IRFD AIP - FormicAcid-14",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-14.png"
},
{
    id: 665,
    name: "IRFD AIP - FormicAcid-15",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-15.png"
},
{
    id: 666,
    name: "IRFD AIP - FormicAcid-16",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-16.png"
},
{
    id: 667,
    name: "IRFD AIP - FormicAcid-17",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-17.png"
},
{
    id: 668,
    name: "IRFD AIP - FormicAcid-18",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-18.png"
},
{
    id: 669,
    name: "IRFD AIP - FormicAcid-19",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-19.png"
},
{
    id: 670,
    name: "IRFD AIP - FormicAcid-20",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-20.png"
},
{
    id: 671,
    name: "IRFD AIP - FormicAcid-21",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-21.png"
},
{
    id: 672,
    name: "IRFD AIP - FormicAcid-22",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-22.png"
},
{
    id: 673,
    name: "IRFD AIP - FormicAcid-23",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-23.png"
},
{
    id: 674,
    name: "IRFD AIP - FormicAcid-24",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-24.png"
},
{
    id: 675,
    name: "IRFD AIP - FormicAcid-25",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-25.png"
},
{
    id: 676,
    name: "IRFD AIP - FormicAcid-26",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-26.png"
},
{
    id: 677,
    name: "IRFD AIP - FormicAcid-27",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-27.png"
},
{
    id: 678,
    name: "IRFD AIP - FormicAcid-28",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-28.png"
},
{
    id: 679,
    name: "IRFD AIP - FormicAcid-29",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-29.png"
},
{
    id: 680,
    name: "IRFD AIP - FormicAcid-30",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-30.png"
},
{
    id: 681,
    name: "IRFD AIP - FormicAcid-31",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-31.png"
},
{
    id: 682,
    name: "IRFD AIP - FormicAcid-32",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-32.png"
},
{
    id: 683,
    name: "IRFD AIP - FormicAcid-33",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-33.png"
},
{
    id: 684,
    name: "IRFD AIP - FormicAcid-34",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-34.png"
},
{
    id: 685,
    name: "IRFD AIP - FormicAcid-35",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-35.png"
},
{
    id: 686,
    name: "IRFD AIP - FormicAcid-36",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-36.png"
},
{
    id: 687,
    name: "IRFD AIP - FormicAcid-37",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-37.png"
},
{
    id: 688,
    name: "IRFD AIP - FormicAcid-38",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-38.png"
},
{
    id: 689,
    name: "IRFD AIP - FormicAcid-39",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-39.png"
},
{
    id: 690,
    name: "IRFD AIP - FormicAcid-40",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-40.png"
},
{
    id: 691,
    name: "IRFD AIP - FormicAcid-41",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-41.png"
},
{
    id: 692,
    name: "IRFD AIP - FormicAcid-42",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-42.png"
},
{
    id: 693,
    name: "IRFD AIP - FormicAcid-43",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-43.png"
},
{
    id: 694,
    name: "IRFD AIP - FormicAcid-44",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-44.png"
},
{
    id: 695,
    name: "IRFD AIP - FormicAcid-45",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-45.png"
},
{
    id: 696,
    name: "IRFD AIP - FormicAcid-46",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-46.png"
},
{
    id: 697,
    name: "IRFD AIP - FormicAcid-47",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-47.png"
},
{
    id: 698,
    name: "IRFD AIP - FormicAcid-48",
    airport: "IRFD",
    author: "IRFD AIP - FormicAcid",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD AIP - FormicAcid/IRFD AIP - FormicAcid-48.png"
},
{
    id: 699,
    name: "IRFD VFR Area Chart-1",
    airport: "IRFD",
    author: "IRFD VFR Area Chart",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/VFR/IRFD VFR Area Chart/IRFD VFR Area Chart-1.png"
},
{
    id: 700,
    name: "IRFD Charts (Aloha516)-01",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-01.png"
},
{
    id: 701,
    name: "IRFD Charts (Aloha516)-02",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-02.png"
},
{
    id: 702,
    name: "IRFD Charts (Aloha516)-03",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-03.png"
},
{
    id: 703,
    name: "IRFD Charts (Aloha516)-04",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-04.png"
},
{
    id: 704,
    name: "IRFD Charts (Aloha516)-05",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-05.png"
},
{
    id: 705,
    name: "IRFD Charts (Aloha516)-06",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-06.png"
},
{
    id: 706,
    name: "IRFD Charts (Aloha516)-07",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-07.png"
},
{
    id: 707,
    name: "IRFD Charts (Aloha516)-08",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-08.png"
},
{
    id: 708,
    name: "IRFD Charts (Aloha516)-09",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-09.png"
},
{
    id: 709,
    name: "IRFD Charts (Aloha516)-10",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-10.png"
},
{
    id: 710,
    name: "IRFD Charts (Aloha516)-11",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-11.png"
},
{
    id: 711,
    name: "IRFD Charts (Aloha516)-12",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-12.png"
},
{
    id: 712,
    name: "IRFD Charts (Aloha516)-13",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-13.png"
},
{
    id: 713,
    name: "IRFD Charts (Aloha516)-14",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-14.png"
},
{
    id: 714,
    name: "IRFD Charts (Aloha516)-15",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-15.png"
},
{
    id: 715,
    name: "IRFD Charts (Aloha516)-16",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-16.png"
},
{
    id: 716,
    name: "IRFD Charts (Aloha516)-17",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-17.png"
},
{
    id: 717,
    name: "IRFD Charts (Aloha516)-18",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-18.png"
},
{
    id: 718,
    name: "IRFD Charts (Aloha516)-19",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-19.png"
},
{
    id: 719,
    name: "IRFD Charts (Aloha516)-20",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-20.png"
},
{
    id: 720,
    name: "IRFD Charts (Aloha516)-21",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-21.png"
},
{
    id: 721,
    name: "IRFD Charts (Aloha516)-22",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-22.png"
},
{
    id: 722,
    name: "IRFD Charts (Aloha516)-23",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-23.png"
},
{
    id: 723,
    name: "IRFD Charts (Aloha516)-24",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-24.png"
},
{
    id: 724,
    name: "IRFD Charts (Aloha516)-25",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-25.png"
},
{
    id: 725,
    name: "IRFD Charts (Aloha516)-26",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-26.png"
},
{
    id: 726,
    name: "IRFD Charts (Aloha516)-27",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-27.png"
},
{
    id: 727,
    name: "IRFD Charts (Aloha516)-28",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-28.png"
},
{
    id: 728,
    name: "IRFD Charts (Aloha516)-29",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-29.png"
},
{
    id: 729,
    name: "IRFD Charts (Aloha516)-30",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-30.png"
},
{
    id: 730,
    name: "IRFD Charts (Aloha516)-31",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-31.png"
},
{
    id: 731,
    name: "IRFD Charts (Aloha516)-32",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-32.png"
},
{
    id: 732,
    name: "IRFD Charts (Aloha516)-33",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-33.png"
},
{
    id: 733,
    name: "IRFD Charts (Aloha516)-34",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-34.png"
},
{
    id: 734,
    name: "IRFD Charts (Aloha516)-35",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-35.png"
},
{
    id: 735,
    name: "IRFD Charts (Aloha516)-36",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-36.png"
},
{
    id: 736,
    name: "IRFD Charts (Aloha516)-37",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-37.png"
},
{
    id: 737,
    name: "IRFD Charts (Aloha516)-38",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-38.png"
},
{
    id: 738,
    name: "IRFD Charts (Aloha516)-39",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-39.png"
},
{
    id: 739,
    name: "IRFD Charts (Aloha516)-40",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-40.png"
},
{
    id: 740,
    name: "IRFD Charts (Aloha516)-41",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-41.png"
},
{
    id: 741,
    name: "IRFD Charts (Aloha516)-42",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-42.png"
},
{
    id: 742,
    name: "IRFD Charts (Aloha516)-43",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-43.png"
},
{
    id: 743,
    name: "IRFD Charts (Aloha516)-44",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-44.png"
},
{
    id: 744,
    name: "IRFD Charts (Aloha516)-45",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-45.png"
},
{
    id: 745,
    name: "IRFD Charts (Aloha516)-46",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-46.png"
},
{
    id: 746,
    name: "IRFD Charts (Aloha516)-47",
    airport: "IRFD",
    author: "IRFD_Charts (Aloha516)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/IRFD_Charts (Aloha516)/IRFD_Charts (Aloha516)-47.png"
},
{
    id: 747,
    name: "RFD Chart Pack (by p1anes)-01",
    airport: "IRFD",
    author: "RFD Chart Pack (by p1anes)",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/Chart pack/RFD Chart Pack (by p1anes)/RFD Chart Pack (by p1anes)-01.png"
},
{
    id: 748,
    name: "Rockford VFR (2)-1",
    airport: "IRFD",
    author: "Rockford VFR",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/VFR/Rockford VFR (2)/Rockford VFR (2)-1.png"
},
{
    id: 749,
    name: "Rockford VFR (2)-2",
    airport: "IRFD",
    author: "Rockford VFR",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/VFR/Rockford VFR (2)/Rockford VFR (2)-2.png"
},
{
    id: 750,
    name: "Rockford VFR (2)-3",
    airport: "IRFD",
    author: "Rockford VFR",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/VFR/Rockford VFR (2)/Rockford VFR (2)-3.png"
},
{
    id: 751,
    name: "Rockford VFR (2)-4",
    airport: "IRFD",
    author: "Rockford VFR",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/VFR/Rockford VFR (2)/Rockford VFR (2)-4.png"
},
{
    id: 752,
    name: "Rockford VFR (2)-5",
    airport: "IRFD",
    author: "Rockford VFR",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/VFR/Rockford VFR (2)/Rockford VFR (2)-5.png"
},
{
    id: 753,
    name: "Rockford VFR (2)-6",
    airport: "IRFD",
    author: "Rockford VFR",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/VFR/Rockford VFR (2)/Rockford VFR (2)-6.png"
},
{
    id: 754,
    name: "Rockford VFR (2)-7",
    airport: "IRFD",
    author: "Rockford VFR",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/VFR/Rockford VFR (2)/Rockford VFR (2)-7.png"
},
{
    id: 755,
    name: "rockfordvfr-1",
    airport: "IRFD",
    author: "rockfordvfr",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Rockford/IRFD/VFR/rockfordvfr/rockfordvfr-1.png"
},
{
    id: 756,
    name: "ISAU VFR CHART",
    airport: "ISAU",
    author: "Community",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/VFR/ISAU VFR CHART.png"
},
{
    id: 757,
    name: "Sauthemptona Control Zone - EzyDubbs",
    airport: "ISAU",
    author: "EzyDubbs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/VFR/Sauthemptona Control Zone - EzyDubbs.png"
},
{
    id: 758,
    name: "ISAU Charts - PlutonFordo-01",
    airport: "ISAU",
    author: "ISAU Charts - PlutonFordo",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/ISAU Charts - PlutonFordo/ISAU Charts - PlutonFordo-01.png"
},
{
    id: 759,
    name: "ISAU Charts - PlutonFordo-02",
    airport: "ISAU",
    author: "ISAU Charts - PlutonFordo",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/ISAU Charts - PlutonFordo/ISAU Charts - PlutonFordo-02.png"
},
{
    id: 760,
    name: "ISAU Charts - PlutonFordo-03",
    airport: "ISAU",
    author: "ISAU Charts - PlutonFordo",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/ISAU Charts - PlutonFordo/ISAU Charts - PlutonFordo-03.png"
},
{
    id: 761,
    name: "ISAU Charts - PlutonFordo-04",
    airport: "ISAU",
    author: "ISAU Charts - PlutonFordo",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/ISAU Charts - PlutonFordo/ISAU Charts - PlutonFordo-04.png"
},
{
    id: 762,
    name: "ISAU Charts - PlutonFordo-05",
    airport: "ISAU",
    author: "ISAU Charts - PlutonFordo",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/ISAU Charts - PlutonFordo/ISAU Charts - PlutonFordo-05.png"
},
{
    id: 763,
    name: "ISAU Charts - PlutonFordo-06",
    airport: "ISAU",
    author: "ISAU Charts - PlutonFordo",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/ISAU Charts - PlutonFordo/ISAU Charts - PlutonFordo-06.png"
},
{
    id: 764,
    name: "ISAU Charts - PlutonFordo-07",
    airport: "ISAU",
    author: "ISAU Charts - PlutonFordo",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/ISAU Charts - PlutonFordo/ISAU Charts - PlutonFordo-07.png"
},
{
    id: 765,
    name: "ISAU Charts - PlutonFordo-08",
    airport: "ISAU",
    author: "ISAU Charts - PlutonFordo",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/ISAU Charts - PlutonFordo/ISAU Charts - PlutonFordo-08.png"
},
{
    id: 766,
    name: "ISAU Charts - PlutonFordo-09",
    airport: "ISAU",
    author: "ISAU Charts - PlutonFordo",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/ISAU Charts - PlutonFordo/ISAU Charts - PlutonFordo-09.png"
},
{
    id: 767,
    name: "ISAU Charts - PlutonFordo-10",
    airport: "ISAU",
    author: "ISAU Charts - PlutonFordo",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/ISAU Charts - PlutonFordo/ISAU Charts - PlutonFordo-10.png"
},
{
    id: 768,
    name: "ISAU Charts - PlutonFordo-11",
    airport: "ISAU",
    author: "ISAU Charts - PlutonFordo",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/ISAU Charts - PlutonFordo/ISAU Charts - PlutonFordo-11.png"
},
{
    id: 769,
    name: "Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-01",
    airport: "ISAU",
    author: "Nikita, Ryse",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/Nikita, Ryse/Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-01.png"
},
{
    id: 770,
    name: "Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-02",
    airport: "ISAU",
    author: "Nikita, Ryse",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/Nikita, Ryse/Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-02.png"
},
{
    id: 771,
    name: "Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-03",
    airport: "ISAU",
    author: "Nikita, Ryse",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/Nikita, Ryse/Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-03.png"
},
{
    id: 772,
    name: "Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-04",
    airport: "ISAU",
    author: "Nikita, Ryse",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/Nikita, Ryse/Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-04.png"
},
{
    id: 773,
    name: "Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-05",
    airport: "ISAU",
    author: "Nikita, Ryse",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/Nikita, Ryse/Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-05.png"
},
{
    id: 774,
    name: "Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-06",
    airport: "ISAU",
    author: "Nikita, Ryse",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/Nikita, Ryse/Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-06.png"
},
{
    id: 775,
    name: "Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-07",
    airport: "ISAU",
    author: "Nikita, Ryse",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/Nikita, Ryse/Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-07.png"
},
{
    id: 776,
    name: "Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-08",
    airport: "ISAU",
    author: "Nikita, Ryse",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/Nikita, Ryse/Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-08.png"
},
{
    id: 777,
    name: "Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-09",
    airport: "ISAU",
    author: "Nikita, Ryse",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/Nikita, Ryse/Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-09.png"
},
{
    id: 778,
    name: "Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-10",
    airport: "ISAU",
    author: "Nikita, Ryse",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/Nikita, Ryse/Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-10.png"
},
{
    id: 779,
    name: "Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-11",
    airport: "ISAU",
    author: "Nikita, Ryse",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/Nikita, Ryse/Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-11.png"
},
{
    id: 780,
    name: "Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-12",
    airport: "ISAU",
    author: "Nikita, Ryse",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/Nikita, Ryse/Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-12.png"
},
{
    id: 781,
    name: "Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-13",
    airport: "ISAU",
    author: "Nikita, Ryse",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/Nikita, Ryse/Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-13.png"
},
{
    id: 782,
    name: "Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-14",
    airport: "ISAU",
    author: "Nikita, Ryse",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/Nikita, Ryse/Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-14.png"
},
{
    id: 783,
    name: "Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-15",
    airport: "ISAU",
    author: "Nikita, Ryse",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/Nikita, Ryse/Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-15.png"
},
{
    id: 784,
    name: "Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-16",
    airport: "ISAU",
    author: "Nikita, Ryse",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/Nikita, Ryse/Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-16.png"
},
{
    id: 785,
    name: "Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-17",
    airport: "ISAU",
    author: "Nikita, Ryse",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/Nikita, Ryse/Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-17.png"
},
{
    id: 786,
    name: "Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-18",
    airport: "ISAU",
    author: "Nikita, Ryse",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/Nikita, Ryse/Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-18.png"
},
{
    id: 787,
    name: "Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-19",
    airport: "ISAU",
    author: "Nikita, Ryse",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/Nikita, Ryse/Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-19.png"
},
{
    id: 788,
    name: "Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-20",
    airport: "ISAU",
    author: "Nikita, Ryse",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/Nikita, Ryse/Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-20.png"
},
{
    id: 789,
    name: "Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-21",
    airport: "ISAU",
    author: "Nikita, Ryse",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/Nikita, Ryse/Sauthemptona Charts [ISAU] - Nikita39Gamer, userwastaken [ryseaviation]-21.png"
},
{
    id: 790,
    name: "ISAU Ground Chart",
    airport: "ISAU",
    author: "Official",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Sauthemptona/ISAU/Chart pack/Official/ISAU Ground Chart.png"
},
{
    id: 791,
    name: "Scampton Control Zone and Control Area Chart - EzyDubbs",
    airport: "ISCM",
    author: "EzyDubbs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/ISCM/VFR/Scampton Control Zone and Control Area Chart - EzyDubbs.png"
},
{
    id: 792,
    name: "ISCM CAMEL1A CAMEL1B",
    airport: "ISCM",
    author: "Official",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/ISCM/Chart pack/Official/ISCM CAMEL1A_CAMEL1B.png"
},
{
    id: 793,
    name: "ISCM Ground Chart",
    airport: "ISCM",
    author: "Official",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Izolirani/ISCM/Chart pack/Official/ISCM Ground Chart.png"
},
{
    id: 794,
    name: "ISKP Chart Pack - AvCharts-1",
    airport: "ISKP",
    author: "AvCharts",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Skopelos/ISKP/Chart pack/AvCharts/ISKP Chart Pack - AvCharts-1.png"
},
{
    id: 795,
    name: "ISKP Chart Pack - AvCharts-2",
    airport: "ISKP",
    author: "AvCharts",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Skopelos/ISKP/Chart pack/AvCharts/ISKP Chart Pack - AvCharts-2.png"
},
{
    id: 796,
    name: "ISKP Chart Pack - AvCharts-3",
    airport: "ISKP",
    author: "AvCharts",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Skopelos/ISKP/Chart pack/AvCharts/ISKP Chart Pack - AvCharts-3.png"
},
{
    id: 797,
    name: "ISKP Chart Pack - AvCharts-4",
    airport: "ISKP",
    author: "AvCharts",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Skopelos/ISKP/Chart pack/AvCharts/ISKP Chart Pack - AvCharts-4.png"
},
{
    id: 798,
    name: "ISKP Chart Pack - AvCharts-5",
    airport: "ISKP",
    author: "AvCharts",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Skopelos/ISKP/Chart pack/AvCharts/ISKP Chart Pack - AvCharts-5.png"
},
{
    id: 799,
    name: "ISKP Chart Pack - AvCharts-6",
    airport: "ISKP",
    author: "AvCharts",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Skopelos/ISKP/Chart pack/AvCharts/ISKP Chart Pack - AvCharts-6.png"
},
{
    id: 800,
    name: "ISKP Chart Pack - AvCharts-7",
    airport: "ISKP",
    author: "AvCharts",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Skopelos/ISKP/Chart pack/AvCharts/ISKP Chart Pack - AvCharts-7.png"
},
{
    id: 801,
    name: "ISKP Chart Pack - AvCharts-8",
    airport: "ISKP",
    author: "AvCharts",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Skopelos/ISKP/Chart pack/AvCharts/ISKP Chart Pack - AvCharts-8.png"
},
{
    id: 802,
    name: "ISKP Charts by Alisoe-1",
    airport: "ISKP",
    author: "ISKP Charts by Alisoe",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Skopelos/ISKP/Chart pack/ISKP Charts by Alisoe/ISKP Charts by Alisoe-1.png"
},
{
    id: 803,
    name: "ISKP Charts by Alisoe-2",
    airport: "ISKP",
    author: "ISKP Charts by Alisoe",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Skopelos/ISKP/Chart pack/ISKP Charts by Alisoe/ISKP Charts by Alisoe-2.png"
},
{
    id: 804,
    name: "ISKP Charts by Alisoe-3",
    airport: "ISKP",
    author: "ISKP Charts by Alisoe",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Skopelos/ISKP/Chart pack/ISKP Charts by Alisoe/ISKP Charts by Alisoe-3.png"
},
{
    id: 805,
    name: "ISKP Charts by Alisoe-4",
    airport: "ISKP",
    author: "ISKP Charts by Alisoe",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Skopelos/ISKP/Chart pack/ISKP Charts by Alisoe/ISKP Charts by Alisoe-4.png"
},
{
    id: 806,
    name: "ISKP Charts by Alisoe-5",
    airport: "ISKP",
    author: "ISKP Charts by Alisoe",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Skopelos/ISKP/Chart pack/ISKP Charts by Alisoe/ISKP Charts by Alisoe-5.png"
},
{
    id: 807,
    name: "ISKP Charts by Alisoe-6",
    airport: "ISKP",
    author: "ISKP Charts by Alisoe",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Skopelos/ISKP/Chart pack/ISKP Charts by Alisoe/ISKP Charts by Alisoe-6.png"
},
{
    id: 808,
    name: "ISKP Charts by Alisoe-7",
    airport: "ISKP",
    author: "ISKP Charts by Alisoe",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Skopelos/ISKP/Chart pack/ISKP Charts by Alisoe/ISKP Charts by Alisoe-7.png"
},
{
    id: 809,
    name: "ISKP Charts by Alisoe-8",
    airport: "ISKP",
    author: "ISKP Charts by Alisoe",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Skopelos/ISKP/Chart pack/ISKP Charts by Alisoe/ISKP Charts by Alisoe-8.png"
},
{
    id: 810,
    name: "ISKP Charts Pack - tiaguinho 2009-1",
    airport: "ISKP",
    author: "ISKP Charts Pack - tiaguinho_2009",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Skopelos/ISKP/Chart pack/ISKP Charts Pack - tiaguinho_2009/ISKP Charts Pack - tiaguinho_2009-1.png"
},
{
    id: 811,
    name: "ISKP Charts Pack - tiaguinho 2009-2",
    airport: "ISKP",
    author: "ISKP Charts Pack - tiaguinho_2009",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Skopelos/ISKP/Chart pack/ISKP Charts Pack - tiaguinho_2009/ISKP Charts Pack - tiaguinho_2009-2.png"
},
{
    id: 812,
    name: "ISKP Charts Pack - tiaguinho 2009-3",
    airport: "ISKP",
    author: "ISKP Charts Pack - tiaguinho_2009",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Skopelos/ISKP/Chart pack/ISKP Charts Pack - tiaguinho_2009/ISKP Charts Pack - tiaguinho_2009-3.png"
},
{
    id: 813,
    name: "ISKP Charts Pack - tiaguinho 2009-4",
    airport: "ISKP",
    author: "ISKP Charts Pack - tiaguinho_2009",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Skopelos/ISKP/Chart pack/ISKP Charts Pack - tiaguinho_2009/ISKP Charts Pack - tiaguinho_2009-4.png"
},
{
    id: 814,
    name: "ISKP Charts Pack - tiaguinho 2009-5",
    airport: "ISKP",
    author: "ISKP Charts Pack - tiaguinho_2009",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Skopelos/ISKP/Chart pack/ISKP Charts Pack - tiaguinho_2009/ISKP Charts Pack - tiaguinho_2009-5.png"
},
{
    id: 815,
    name: "ISKP Charts Pack - tiaguinho 2009-6",
    airport: "ISKP",
    author: "ISKP Charts Pack - tiaguinho_2009",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Skopelos/ISKP/Chart pack/ISKP Charts Pack - tiaguinho_2009/ISKP Charts Pack - tiaguinho_2009-6.png"
},
{
    id: 816,
    name: "ISKP Charts Pack - tiaguinho 2009-7",
    airport: "ISKP",
    author: "ISKP Charts Pack - tiaguinho_2009",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Skopelos/ISKP/Chart pack/ISKP Charts Pack - tiaguinho_2009/ISKP Charts Pack - tiaguinho_2009-7.png"
},
{
    id: 817,
    name: "ISKP Charts Pack - tiaguinho 2009-8",
    airport: "ISKP",
    author: "ISKP Charts Pack - tiaguinho_2009",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Skopelos/ISKP/Chart pack/ISKP Charts Pack - tiaguinho_2009/ISKP Charts Pack - tiaguinho_2009-8.png"
},
{
    id: 818,
    name: "Github ISKP",
    airport: "ISKP",
    author: "Official",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Skopelos/ISKP/Chart pack/Official/Github ISKP.png"
},
{
    id: 819,
    name: "Skopelos Island VFR Sectional Chart - Tiaguinho 2009-1",
    airport: "ISKP",
    author: "Skopelos Island VFR Sectional Chart - Tiaguinho_2009",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Skopelos/ISKP/VFR/Skopelos Island VFR Sectional Chart - Tiaguinho_2009/Skopelos Island VFR Sectional Chart - Tiaguinho_2009-1.png"
},
{
    id: 820,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-01",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-01.png"
},
{
    id: 821,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-02",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-02.png"
},
{
    id: 822,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-03",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-03.png"
},
{
    id: 823,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-04",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-04.png"
},
{
    id: 824,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-05",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-05.png"
},
{
    id: 825,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-06",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-06.png"
},
{
    id: 826,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-07",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-07.png"
},
{
    id: 827,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-08",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-08.png"
},
{
    id: 828,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-09",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-09.png"
},
{
    id: 829,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-10",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-10.png"
},
{
    id: 830,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-11",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-11.png"
},
{
    id: 831,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-12",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-12.png"
},
{
    id: 832,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-13",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-13.png"
},
{
    id: 833,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-14",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-14.png"
},
{
    id: 834,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-15",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-15.png"
},
{
    id: 835,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-16",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-16.png"
},
{
    id: 836,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-17",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-17.png"
},
{
    id: 837,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-18",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-18.png"
},
{
    id: 838,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-19",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-19.png"
},
{
    id: 839,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-20",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-20.png"
},
{
    id: 840,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-21",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-21.png"
},
{
    id: 841,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-22",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-22.png"
},
{
    id: 842,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-23",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-23.png"
},
{
    id: 843,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-24",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-24.png"
},
{
    id: 844,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-25",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-25.png"
},
{
    id: 845,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-26",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-26.png"
},
{
    id: 846,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-27",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-27.png"
},
{
    id: 847,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-28",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-28.png"
},
{
    id: 848,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-29",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-29.png"
},
{
    id: 849,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-30",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-30.png"
},
{
    id: 850,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-31",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-31.png"
},
{
    id: 851,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-32",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-32.png"
},
{
    id: 852,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-33",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-33.png"
},
{
    id: 853,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-34",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-34.png"
},
{
    id: 854,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-35",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-35.png"
},
{
    id: 855,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-36",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-36.png"
},
{
    id: 856,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-37",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-37.png"
},
{
    id: 857,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-38",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-38.png"
},
{
    id: 858,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-39",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-39.png"
},
{
    id: 859,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-40",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-40.png"
},
{
    id: 860,
    name: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-41",
    airport: "ITKO",
    author: "[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO/[ITKO] Haneda Tokyo Intl - Nikita39Gamer & RyoboyRYO-41.png"
},
{
    id: 861,
    name: "Tokyo Control Zone and Control Area Chart - EzyDubbs",
    airport: "ITKO",
    author: "EzyDubbs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/VFR/Tokyo Control Zone and Control Area Chart - EzyDubbs.png"
},
{
    id: 862,
    name: "ITKO APP 13 (Aloha516)-1",
    airport: "ITKO",
    author: "ITKO APP 13 (Aloha516)",
    category: "APP",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/ITKO APP 13 (Aloha516)/ITKO APP 13 (Aloha516)-1.png"
},
{
    id: 863,
    name: "ITKO APP 13 (Aloha516)-2",
    airport: "ITKO",
    author: "ITKO APP 13 (Aloha516)",
    category: "APP",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/ITKO APP 13 (Aloha516)/ITKO APP 13 (Aloha516)-2.png"
},
{
    id: 864,
    name: "ITKO CHARTS-01",
    airport: "ITKO",
    author: "ITKO CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/ITKO CHARTS/ITKO CHARTS-01.png"
},
{
    id: 865,
    name: "ITKO CHARTS-02",
    airport: "ITKO",
    author: "ITKO CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/ITKO CHARTS/ITKO CHARTS-02.png"
},
{
    id: 866,
    name: "ITKO CHARTS-03",
    airport: "ITKO",
    author: "ITKO CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/ITKO CHARTS/ITKO CHARTS-03.png"
},
{
    id: 867,
    name: "ITKO CHARTS-04",
    airport: "ITKO",
    author: "ITKO CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/ITKO CHARTS/ITKO CHARTS-04.png"
},
{
    id: 868,
    name: "ITKO CHARTS-05",
    airport: "ITKO",
    author: "ITKO CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/ITKO CHARTS/ITKO CHARTS-05.png"
},
{
    id: 869,
    name: "ITKO CHARTS-06",
    airport: "ITKO",
    author: "ITKO CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/ITKO CHARTS/ITKO CHARTS-06.png"
},
{
    id: 870,
    name: "ITKO CHARTS-07",
    airport: "ITKO",
    author: "ITKO CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/ITKO CHARTS/ITKO CHARTS-07.png"
},
{
    id: 871,
    name: "ITKO CHARTS-08",
    airport: "ITKO",
    author: "ITKO CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/ITKO CHARTS/ITKO CHARTS-08.png"
},
{
    id: 872,
    name: "ITKO CHARTS-09",
    airport: "ITKO",
    author: "ITKO CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/ITKO CHARTS/ITKO CHARTS-09.png"
},
{
    id: 873,
    name: "ITKO CHARTS-10",
    airport: "ITKO",
    author: "ITKO CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/ITKO CHARTS/ITKO CHARTS-10.png"
},
{
    id: 874,
    name: "ITKO CHARTS-11",
    airport: "ITKO",
    author: "ITKO CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/ITKO CHARTS/ITKO CHARTS-11.png"
},
{
    id: 875,
    name: "ITKO CHARTS-12",
    airport: "ITKO",
    author: "ITKO CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/ITKO CHARTS/ITKO CHARTS-12.png"
},
{
    id: 876,
    name: "ITKO CHARTS-13",
    airport: "ITKO",
    author: "ITKO CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/ITKO CHARTS/ITKO CHARTS-13.png"
},
{
    id: 877,
    name: "ITKO CHARTS-14",
    airport: "ITKO",
    author: "ITKO CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/ITKO CHARTS/ITKO CHARTS-14.png"
},
{
    id: 878,
    name: "ITKO TMA-TIA CHART TOKYO TMA",
    airport: "ITKO",
    author: "Official",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/Official/ITKO TMA-TIA CHART TOKYO TMA.png"
},
{
    id: 879,
    name: "ITKO Ground Chart",
    airport: "ITKO",
    author: "Official",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/Official/ITKO Ground Chart.png"
},
{
    id: 880,
    name: "ITKO RNAV RNP RWY 13 - FAA",
    airport: "ITKO",
    author: "Official",
    category: "APP",
    runways: ["13"],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/Official/ITKO RNAV RNP RWY 13 - FAA.png"
},
{
    id: 881,
    name: "ITKO Visual Approach Chart - ICAO",
    airport: "ITKO",
    author: "Official",
    category: "APP",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/Official/ITKO Visual Approach Chart - ICAO.png"
},
{
    id: 882,
    name: "Tokyo Charts UK AIP-1",
    airport: "ITKO",
    author: "Tokyo Charts UK AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/Tokyo Charts UK AIP/Tokyo Charts UK AIP-1.png"
},
{
    id: 883,
    name: "Tokyo Charts UK AIP-2",
    airport: "ITKO",
    author: "Tokyo Charts UK AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/Tokyo Charts UK AIP/Tokyo Charts UK AIP-2.png"
},
{
    id: 884,
    name: "Tokyo Charts UK AIP-3",
    airport: "ITKO",
    author: "Tokyo Charts UK AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/Tokyo Charts UK AIP/Tokyo Charts UK AIP-3.png"
},
{
    id: 885,
    name: "Tokyo Charts UK AIP-4",
    airport: "ITKO",
    author: "Tokyo Charts UK AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/Tokyo Charts UK AIP/Tokyo Charts UK AIP-4.png"
},
{
    id: 886,
    name: "Tokyo Charts UK AIP-5",
    airport: "ITKO",
    author: "Tokyo Charts UK AIP",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Orenji/ITKO/Chart pack/Tokyo Charts UK AIP/Tokyo Charts UK AIP-5.png"
},
{
    id: 887,
    name: "ITRC Ground Chart",
    airport: "ITRC",
    author: "Official",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Rockford/ITRC/ITRC Ground Chart.png"
},
{
    id: 888,
    name: "IUFO Ground Chart",
    airport: "IUFO",
    author: "Official",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Saint Barthelemy/IUFO/Chart pack/Official/IUFO Ground Chart.png"
},
{
    id: 889,
    name: "Izolirani Control Zone and Control Area Chart - EzyDubbs",
    airport: "IZOL",
    author: "EzyDubbs",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/VFR/Izolirani Control Zone and Control Area Chart - EzyDubbs.png"
},
{
    id: 890,
    name: "IZOL CHARTS-01",
    airport: "IZOL",
    author: "IZOL CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL CHARTS/IZOL CHARTS-01.png"
},
{
    id: 891,
    name: "IZOL CHARTS-02",
    airport: "IZOL",
    author: "IZOL CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL CHARTS/IZOL CHARTS-02.png"
},
{
    id: 892,
    name: "IZOL CHARTS-03",
    airport: "IZOL",
    author: "IZOL CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL CHARTS/IZOL CHARTS-03.png"
},
{
    id: 893,
    name: "IZOL CHARTS-04",
    airport: "IZOL",
    author: "IZOL CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL CHARTS/IZOL CHARTS-04.png"
},
{
    id: 894,
    name: "IZOL CHARTS-05",
    airport: "IZOL",
    author: "IZOL CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL CHARTS/IZOL CHARTS-05.png"
},
{
    id: 895,
    name: "IZOL CHARTS-06",
    airport: "IZOL",
    author: "IZOL CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL CHARTS/IZOL CHARTS-06.png"
},
{
    id: 896,
    name: "IZOL CHARTS-07",
    airport: "IZOL",
    author: "IZOL CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL CHARTS/IZOL CHARTS-07.png"
},
{
    id: 897,
    name: "IZOL CHARTS-08",
    airport: "IZOL",
    author: "IZOL CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL CHARTS/IZOL CHARTS-08.png"
},
{
    id: 898,
    name: "IZOL CHARTS-09",
    airport: "IZOL",
    author: "IZOL CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL CHARTS/IZOL CHARTS-09.png"
},
{
    id: 899,
    name: "IZOL CHARTS-10",
    airport: "IZOL",
    author: "IZOL CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL CHARTS/IZOL CHARTS-10.png"
},
{
    id: 900,
    name: "IZOL CHARTS-11",
    airport: "IZOL",
    author: "IZOL CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL CHARTS/IZOL CHARTS-11.png"
},
{
    id: 901,
    name: "IZOL CHARTS-12",
    airport: "IZOL",
    author: "IZOL CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL CHARTS/IZOL CHARTS-12.png"
},
{
    id: 902,
    name: "IZOL CHARTS-13",
    airport: "IZOL",
    author: "IZOL CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL CHARTS/IZOL CHARTS-13.png"
},
{
    id: 903,
    name: "IZOL CHARTS-14",
    airport: "IZOL",
    author: "IZOL CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL CHARTS/IZOL CHARTS-14.png"
},
{
    id: 904,
    name: "IZOL CHARTS-15",
    airport: "IZOL",
    author: "IZOL CHARTS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL CHARTS/IZOL CHARTS-15.png"
},
{
    id: 905,
    name: "IZOL Charts - Midwest AvMaps-01",
    airport: "IZOL",
    author: "IZOL Charts - Midwest AvMaps",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL Charts - Midwest AvMaps/IZOL Charts - Midwest AvMaps-01.png"
},
{
    id: 906,
    name: "IZOL Charts - Midwest AvMaps-02",
    airport: "IZOL",
    author: "IZOL Charts - Midwest AvMaps",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL Charts - Midwest AvMaps/IZOL Charts - Midwest AvMaps-02.png"
},
{
    id: 907,
    name: "IZOL Charts - Midwest AvMaps-03",
    airport: "IZOL",
    author: "IZOL Charts - Midwest AvMaps",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL Charts - Midwest AvMaps/IZOL Charts - Midwest AvMaps-03.png"
},
{
    id: 908,
    name: "IZOL Charts - Midwest AvMaps-04",
    airport: "IZOL",
    author: "IZOL Charts - Midwest AvMaps",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL Charts - Midwest AvMaps/IZOL Charts - Midwest AvMaps-04.png"
},
{
    id: 909,
    name: "IZOL Charts - Midwest AvMaps-05",
    airport: "IZOL",
    author: "IZOL Charts - Midwest AvMaps",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL Charts - Midwest AvMaps/IZOL Charts - Midwest AvMaps-05.png"
},
{
    id: 910,
    name: "IZOL Charts - Midwest AvMaps-06",
    airport: "IZOL",
    author: "IZOL Charts - Midwest AvMaps",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL Charts - Midwest AvMaps/IZOL Charts - Midwest AvMaps-06.png"
},
{
    id: 911,
    name: "IZOL Charts - Midwest AvMaps-07",
    airport: "IZOL",
    author: "IZOL Charts - Midwest AvMaps",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL Charts - Midwest AvMaps/IZOL Charts - Midwest AvMaps-07.png"
},
{
    id: 912,
    name: "IZOL Charts - Midwest AvMaps-08",
    airport: "IZOL",
    author: "IZOL Charts - Midwest AvMaps",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL Charts - Midwest AvMaps/IZOL Charts - Midwest AvMaps-08.png"
},
{
    id: 913,
    name: "IZOL Charts - Midwest AvMaps-09",
    airport: "IZOL",
    author: "IZOL Charts - Midwest AvMaps",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL Charts - Midwest AvMaps/IZOL Charts - Midwest AvMaps-09.png"
},
{
    id: 914,
    name: "IZOL Charts - Midwest AvMaps-10",
    airport: "IZOL",
    author: "IZOL Charts - Midwest AvMaps",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL Charts - Midwest AvMaps/IZOL Charts - Midwest AvMaps-10.png"
},
{
    id: 915,
    name: "IZOL Charts - Midwest AvMaps-11",
    airport: "IZOL",
    author: "IZOL Charts - Midwest AvMaps",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL Charts - Midwest AvMaps/IZOL Charts - Midwest AvMaps-11.png"
},
{
    id: 916,
    name: "IZOL Charts - Midwest AvMaps-12",
    airport: "IZOL",
    author: "IZOL Charts - Midwest AvMaps",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL Charts - Midwest AvMaps/IZOL Charts - Midwest AvMaps-12.png"
},
{
    id: 917,
    name: "IZOL Charts - Midwest AvMaps-13",
    airport: "IZOL",
    author: "IZOL Charts - Midwest AvMaps",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL Charts - Midwest AvMaps/IZOL Charts - Midwest AvMaps-13.png"
},
{
    id: 918,
    name: "IZOL Charts - Midwest AvMaps-14",
    airport: "IZOL",
    author: "IZOL Charts - Midwest AvMaps",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL Charts - Midwest AvMaps/IZOL Charts - Midwest AvMaps-14.png"
},
{
    id: 919,
    name: "IZOL Charts - Midwest AvMaps-15",
    airport: "IZOL",
    author: "IZOL Charts - Midwest AvMaps",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL Charts - Midwest AvMaps/IZOL Charts - Midwest AvMaps-15.png"
},
{
    id: 920,
    name: "IZOL Charts - Midwest AvMaps-16",
    airport: "IZOL",
    author: "IZOL Charts - Midwest AvMaps",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL Charts - Midwest AvMaps/IZOL Charts - Midwest AvMaps-16.png"
},
{
    id: 921,
    name: "IZOL Charts - Midwest AvMaps-17",
    airport: "IZOL",
    author: "IZOL Charts - Midwest AvMaps",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL Charts - Midwest AvMaps/IZOL Charts - Midwest AvMaps-17.png"
},
{
    id: 922,
    name: "IZOL Charts - Midwest AvMaps-18",
    airport: "IZOL",
    author: "IZOL Charts - Midwest AvMaps",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL Charts - Midwest AvMaps/IZOL Charts - Midwest AvMaps-18.png"
},
{
    id: 923,
    name: "IZOL Charts - Midwest AvMaps-19",
    airport: "IZOL",
    author: "IZOL Charts - Midwest AvMaps",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL Charts - Midwest AvMaps/IZOL Charts - Midwest AvMaps-19.png"
},
{
    id: 924,
    name: "IZOL Charts - Midwest AvMaps-20",
    airport: "IZOL",
    author: "IZOL Charts - Midwest AvMaps",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL Charts - Midwest AvMaps/IZOL Charts - Midwest AvMaps-20.png"
},
{
    id: 925,
    name: "IZOL CHARTS MAJUKI-01",
    airport: "IZOL",
    author: "IZOL_CHARTS_MAJUKI",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL_CHARTS_MAJUKI/IZOL_CHARTS_MAJUKI-01.png"
},
{
    id: 926,
    name: "IZOL CHARTS MAJUKI-02",
    airport: "IZOL",
    author: "IZOL_CHARTS_MAJUKI",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL_CHARTS_MAJUKI/IZOL_CHARTS_MAJUKI-02.png"
},
{
    id: 927,
    name: "IZOL CHARTS MAJUKI-03",
    airport: "IZOL",
    author: "IZOL_CHARTS_MAJUKI",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL_CHARTS_MAJUKI/IZOL_CHARTS_MAJUKI-03.png"
},
{
    id: 928,
    name: "IZOL CHARTS MAJUKI-04",
    airport: "IZOL",
    author: "IZOL_CHARTS_MAJUKI",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL_CHARTS_MAJUKI/IZOL_CHARTS_MAJUKI-04.png"
},
{
    id: 929,
    name: "IZOL CHARTS MAJUKI-05",
    airport: "IZOL",
    author: "IZOL_CHARTS_MAJUKI",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL_CHARTS_MAJUKI/IZOL_CHARTS_MAJUKI-05.png"
},
{
    id: 930,
    name: "IZOL CHARTS MAJUKI-06",
    airport: "IZOL",
    author: "IZOL_CHARTS_MAJUKI",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL_CHARTS_MAJUKI/IZOL_CHARTS_MAJUKI-06.png"
},
{
    id: 931,
    name: "IZOL CHARTS MAJUKI-07",
    airport: "IZOL",
    author: "IZOL_CHARTS_MAJUKI",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL_CHARTS_MAJUKI/IZOL_CHARTS_MAJUKI-07.png"
},
{
    id: 932,
    name: "IZOL CHARTS MAJUKI-08",
    airport: "IZOL",
    author: "IZOL_CHARTS_MAJUKI",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL_CHARTS_MAJUKI/IZOL_CHARTS_MAJUKI-08.png"
},
{
    id: 933,
    name: "IZOL CHARTS MAJUKI-09",
    airport: "IZOL",
    author: "IZOL_CHARTS_MAJUKI",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL_CHARTS_MAJUKI/IZOL_CHARTS_MAJUKI-09.png"
},
{
    id: 934,
    name: "IZOL CHARTS MAJUKI-10",
    airport: "IZOL",
    author: "IZOL_CHARTS_MAJUKI",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL_CHARTS_MAJUKI/IZOL_CHARTS_MAJUKI-10.png"
},
{
    id: 935,
    name: "IZOL CHARTS MAJUKI-11",
    airport: "IZOL",
    author: "IZOL_CHARTS_MAJUKI",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL_CHARTS_MAJUKI/IZOL_CHARTS_MAJUKI-11.png"
},
{
    id: 936,
    name: "IZOL CHARTS MAJUKI-12",
    airport: "IZOL",
    author: "IZOL_CHARTS_MAJUKI",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/IZOL_CHARTS_MAJUKI/IZOL_CHARTS_MAJUKI-12.png"
},
{
    id: 937,
    name: "Izolirani Charts [IZOL] - userwastaken [ryseaviation]-01",
    airport: "IZOL",
    author: "Izolirani Charts [IZOL] - userwastaken [ryseaviation]",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/Izolirani Charts [IZOL] - userwastaken [ryseaviation]/Izolirani Charts [IZOL] - userwastaken [ryseaviation]-01.png"
},
{
    id: 938,
    name: "Izolirani Charts [IZOL] - userwastaken [ryseaviation]-02",
    airport: "IZOL",
    author: "Izolirani Charts [IZOL] - userwastaken [ryseaviation]",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/Izolirani Charts [IZOL] - userwastaken [ryseaviation]/Izolirani Charts [IZOL] - userwastaken [ryseaviation]-02.png"
},
{
    id: 939,
    name: "Izolirani Charts [IZOL] - userwastaken [ryseaviation]-03",
    airport: "IZOL",
    author: "Izolirani Charts [IZOL] - userwastaken [ryseaviation]",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/Izolirani Charts [IZOL] - userwastaken [ryseaviation]/Izolirani Charts [IZOL] - userwastaken [ryseaviation]-03.png"
},
{
    id: 940,
    name: "Izolirani Charts [IZOL] - userwastaken [ryseaviation]-04",
    airport: "IZOL",
    author: "Izolirani Charts [IZOL] - userwastaken [ryseaviation]",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/Izolirani Charts [IZOL] - userwastaken [ryseaviation]/Izolirani Charts [IZOL] - userwastaken [ryseaviation]-04.png"
},
{
    id: 941,
    name: "Izolirani Charts [IZOL] - userwastaken [ryseaviation]-05",
    airport: "IZOL",
    author: "Izolirani Charts [IZOL] - userwastaken [ryseaviation]",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/Izolirani Charts [IZOL] - userwastaken [ryseaviation]/Izolirani Charts [IZOL] - userwastaken [ryseaviation]-05.png"
},
{
    id: 942,
    name: "Izolirani Charts [IZOL] - userwastaken [ryseaviation]-06",
    airport: "IZOL",
    author: "Izolirani Charts [IZOL] - userwastaken [ryseaviation]",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/Izolirani Charts [IZOL] - userwastaken [ryseaviation]/Izolirani Charts [IZOL] - userwastaken [ryseaviation]-06.png"
},
{
    id: 943,
    name: "Izolirani Charts [IZOL] - userwastaken [ryseaviation]-07",
    airport: "IZOL",
    author: "Izolirani Charts [IZOL] - userwastaken [ryseaviation]",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/Izolirani Charts [IZOL] - userwastaken [ryseaviation]/Izolirani Charts [IZOL] - userwastaken [ryseaviation]-07.png"
},
{
    id: 944,
    name: "Izolirani Charts [IZOL] - userwastaken [ryseaviation]-08",
    airport: "IZOL",
    author: "Izolirani Charts [IZOL] - userwastaken [ryseaviation]",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/Izolirani Charts [IZOL] - userwastaken [ryseaviation]/Izolirani Charts [IZOL] - userwastaken [ryseaviation]-08.png"
},
{
    id: 945,
    name: "Izolirani Charts [IZOL] - userwastaken [ryseaviation]-09",
    airport: "IZOL",
    author: "Izolirani Charts [IZOL] - userwastaken [ryseaviation]",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/Izolirani Charts [IZOL] - userwastaken [ryseaviation]/Izolirani Charts [IZOL] - userwastaken [ryseaviation]-09.png"
},
{
    id: 946,
    name: "Izolirani Charts [IZOL] - userwastaken [ryseaviation]-10",
    airport: "IZOL",
    author: "Izolirani Charts [IZOL] - userwastaken [ryseaviation]",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/Izolirani Charts [IZOL] - userwastaken [ryseaviation]/Izolirani Charts [IZOL] - userwastaken [ryseaviation]-10.png"
},
{
    id: 947,
    name: "Izolirani Charts [IZOL] - userwastaken [ryseaviation]-11",
    airport: "IZOL",
    author: "Izolirani Charts [IZOL] - userwastaken [ryseaviation]",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/Izolirani Charts [IZOL] - userwastaken [ryseaviation]/Izolirani Charts [IZOL] - userwastaken [ryseaviation]-11.png"
},
{
    id: 948,
    name: "Izolirani Charts [IZOL] - userwastaken [ryseaviation]-12",
    airport: "IZOL",
    author: "Izolirani Charts [IZOL] - userwastaken [ryseaviation]",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/Izolirani Charts [IZOL] - userwastaken [ryseaviation]/Izolirani Charts [IZOL] - userwastaken [ryseaviation]-12.png"
},
{
    id: 949,
    name: "Izolirani Charts [IZOL] - userwastaken [ryseaviation]-13",
    airport: "IZOL",
    author: "Izolirani Charts [IZOL] - userwastaken [ryseaviation]",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/Izolirani Charts [IZOL] - userwastaken [ryseaviation]/Izolirani Charts [IZOL] - userwastaken [ryseaviation]-13.png"
},
{
    id: 950,
    name: "IZOL Aeronautical Chart",
    airport: "IZOL",
    author: "Official",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/Official/IZOL Aeronautical Chart.png"
},
{
    id: 951,
    name: "IZOL BILLO 1A 1B 1C",
    airport: "IZOL",
    author: "Official",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/Official/IZOL BILLO 1A_1B_1C.png"
},
{
    id: 952,
    name: "IZOL CYRIL1A 1B",
    airport: "IZOL",
    author: "Official",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/Official/IZOL CYRIL1A_1B.png"
},
{
    id: 953,
    name: "IZOL Ground Chart",
    airport: "IZOL",
    author: "Official",
    category: "GND",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/Official/IZOL Ground Chart.png"
},
{
    id: 954,
    name: "IZOL 10 ILS",
    airport: "IZOL",
    author: "Official",
    category: "APP",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/Official/IZOL 10 ILS.png"
},
{
    id: 955,
    name: "IZOL 28 ILS",
    airport: "IZOL",
    author: "Official",
    category: "APP",
    runways: [],
    file: "/unified/images/charts/Izolirani/IZOL/Chart pack/Official/IZOL 28 ILS.png"
},
{
    id: 956,
    name: "ATC24AdvancedERC 19JAN25 PUBLISHED-1",
    airport: "WORLD",
    author: "ATC24AdvancedERC_19JAN25_PUBLISHED",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Worldwide/Airspace/ATC24AdvancedERC_19JAN25_PUBLISHED/ATC24AdvancedERC_19JAN25_PUBLISHED-1.png"
},
{
    id: 957,
    name: "ATC24AdvancedERC 19JAN25 PUBLISHED-2",
    airport: "WORLD",
    author: "ATC24AdvancedERC_19JAN25_PUBLISHED",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Worldwide/Airspace/ATC24AdvancedERC_19JAN25_PUBLISHED/ATC24AdvancedERC_19JAN25_PUBLISHED-2.png"
},
{
    id: 958,
    name: "ATC24AdvancedERC 19JAN25 PUBLISHED-3",
    airport: "WORLD",
    author: "ATC24AdvancedERC_19JAN25_PUBLISHED",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Worldwide/Airspace/ATC24AdvancedERC_19JAN25_PUBLISHED/ATC24AdvancedERC_19JAN25_PUBLISHED-3.png"
},
{
    id: 959,
    name: "Enroute Chart Viewing (1)-1",
    airport: "WORLD",
    author: "Official",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Worldwide/Airspace/Official Enroute Chart/Enroute Chart Viewing (1)-1.png"
},
{
    id: 960,
    name: "Enroute Chart PTFS-1",
    airport: "WORLD",
    author: "PTFS",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Worldwide/Airspace/Enroute Chart PTFS/Enroute Chart PTFS-1.png"
},
{
    id: 961,
    name: "Oceanic Airspace - tiaguinho 2009-1",
    airport: "WORLD",
    author: "tiaguinho_2009",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Worldwide/Airspace/Oceanic Airspace - tiaguinho_2009/Oceanic Airspace - tiaguinho_2009-1.png"
},
{
    id: 962,
    name: "VFR Airspace - Tiaguinho 2009-1",
    airport: "WORLD",
    author: "tiaguinho_2009",
    category: "GEN",
    runways: [],
    file: "/unified/images/charts/Worldwide/Airspace/VFR Airspace - Tiaguinho_2009/VFR Airspace - Tiaguinho_2009-1.png"
}
];

const guides = [
    {
        id: 1,
        name: "ATIS, METAR, & TAF",
        category: "Pilots & ATC",
        author: "atc_24_official",
        thumbnail: "https://img.youtube.com/vi/6Y-c7-oF1zM/mqdefault.jpg",
        url: "https://www.youtube.com/watch?v=6Y-c7-oF1zM"
    },
    {
        id: 2,
        name: "Flight Plan Creation",
        category: "Pilots",
        author: "atc_24_official",
        thumbnail: "https://img.youtube.com/vi/UbIaw9NeKOU/mqdefault.jpg",
        url: "https://www.youtube.com/watch?v=UbIaw9NeKOU"
    },
    {
        id: 3,
        name: "ATC Claiming",
        category: "ATC",
        author: "atc_24_official",
        thumbnail: "https://img.youtube.com/vi/JSC6aKCJJiY/mqdefault.jpg",
        url: "https://www.youtube.com/watch?v=JSC6aKCJJiY"
    },
    {
        id: 4,
        name: "Setting a Tag",
        category: "Discord",
        author: "atc_24_official",
        thumbnail: "https://img.youtube.com/vi/FN8KWXkZl2A/mqdefault.jpg",
        url: "https://www.youtube.com/watch?v=FN8KWXkZl2A"
    },
    {
        id: 5,
        name: "Push to Talk (PTT) Setup",
        category: "Discord",
        author: "atc_24_official",
        thumbnail: "https://img.youtube.com/vi/DcK6WfS9Kfk/mqdefault.jpg",
        url: "https://www.youtube.com/watch?v=DcK6WfS9Kfk"
    },
    {
        id: 6,
        name: "Change Roblox Accounts",
        category: "Discord",
        author: "atc_24_official",
        thumbnail: "https://img.youtube.com/vi/SeHzQ0rjz9o/mqdefault.jpg",
        url: "https://www.youtube.com/watch?v=SeHzQ0rjz9o"
    },
    {
        id: 7,
        name: "Radiotelephony Basics",
        category: "Pilots & ATC",
        author: "atc_24_official",
        thumbnail: "https://img.youtube.com/vi/3Lm9MuD_whE/mqdefault.jpg",
        url: "https://www.youtube.com/watch?v=3Lm9MuD_whE"
    },
    {
        id: 8,
        name: "Event ATC Applications",
        category: "ATC",
        author: "atc_24_official",
        thumbnail: "https://img.youtube.com/vi/RD15GeV05qc/mqdefault.jpg",
        url: "https://www.youtube.com/watch?v=RD15GeV05qc"
    },
    {   id: 9,
        name: "ATIS Updates",
        category: "ATC",
        author: "atc_24_official",
        thumbnail: "https://img.youtube.com/vi/0cLo5I-8LG4/mqdefault.jpg",
        url: "https://www.youtube.com/watch?v=0cLo5I-8LG4"
    },
    {
        id: 11,
        name: "Flight Level vs. Altitude",
        category: "ATC",
        author: "atc_24_official",
        thumbnail: "https://img.youtube.com/vi/RWYupK8qH3A/mqdefault.jpg",
        url: "https://www.youtube.com/watch?v=RWYupK8qH3A"
    }
];

const checklists = [
    {
        id: 1,
        name: "Cessna 172",
        file: "/unified/docs/checklists/C172.pdf",
        image: "/unified/images/checklists/C172_preview.png"
    },
    {
        id: 2,
        name: "Boeing 737",
        file: "/unified/docs/checklists/B737.pdf",
        image: "/unified/images/checklists/B737_preview.png"
    },
    {
        id: 3,
        name: "Airbus A320",
        file: "/unified/docs/checklists/A320.pdf",
        image: "/unified/images/checklists/A320_preview.png"
    }
];

charts.forEach(c => {
  if (!c) return;
  if (typeof c.px === 'undefined') c.px = 0;
  if (typeof c.py === 'undefined') c.py = 0;
  if (typeof c.width === 'undefined') c.width = 48;
  if (typeof c.height === 'undefined') c.height = 48;
});

/*
 * Parse FLPN (Flight Plan) route string
 * Format: DEPARTURE_ICAO SID.Transition WAYPOINTS STAR.Transition ARRIVAL_ICAO
 * @param {string} flpnString - The FLPN route string to parse
 * @returns {Array} Array of waypoint objects with name, type, and coordinates
 */

const aircraftDefinitions = {
  "Airbus A220": { short: "A220", category: "Airliner", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Airbus A320": { short: "A320", category: "Airliner", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Airbus A330": { short: "A330", category: "Airliner", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Airbus A330F": { short: "A330", category: "Cargo", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Airbus A340": { short: "A340", category: "Airliner", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Airbus A350": { short: "A350", category: "Airliner", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Airbus A380": { short: "A380", category: "Airliner", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Airbus Beluga XL": { short: "A337", category: "Cargo", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Antonov An-22": { short: "AN22", category: "Cargo", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Antonov An-225": { short: "AN225", category: "Cargo", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "ATR-72": { short: "ATR72", category: "Airliner", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "ATR-72 Cargo": { short: "ATR72", category: "Cargo", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Boeing 727": { short: "B727", category: "Airliner", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Boeing 727 Cargo": { short: "B727", category: "Cargo", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Boeing 737": { short: "B737", category: "Airliner", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Boeing 737 Cargo": { short: "B737", category: "Cargo", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Boeing 747": { short: "B747", category: "Airliner", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Boeing 747 Cargo": { short: "B747", category: "Cargo", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Boeing 757": { short: "B757", category: "Airliner", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Boeing 757 Cargo": { short: "B757", category: "Cargo", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Boeing 767": { short: "B767", category: "Airliner", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Boeing 767 Cargo": { short: "B767", category: "Cargo", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Boeing 777": { short: "B777", category: "Airliner", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Boeing 777 Cargo": { short: "B777", category: "Cargo", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Boeing 787": { short: "B787", category: "Airliner", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Boeing Dreamlifter": { short: "DLF", category: "Cargo", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Bombardier CRJ700": { short: "CRJ7", category: "Airliner", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Bombardier Q400": { short: "Q400", category: "Airliner", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Bombardier Learjet 45": { short: "LJ45", category: "Airliner", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Cessna Caravan Cargo": { short: "C208", category: "Cargo", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Concorde": { short: "CONC", category: "Airliner", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "DC-10": { short: "DC10", category: "Airliner", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "DC-10F": { short: "DC10", category: "Airliner", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Embraer E190": { short: "E190", category: "Airliner", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Lockheed Tristar": { short: "L101", category: "Airliner", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Douglas MD11": { short: "MD11", category: "Airliner", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Douglas MD11 Cargo": { short: "MD11", category: "Cargo", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "Douglas MD90": { short: "MD90", category: "Airliner", group: "Airliner & Cargo", notes: "Permitted wherever spawnable" },
  "A330 MRTT": { short: "A330", category: "Tanker", group: "De-Restricted Military", notes: "Permitted wherever spawnable" },
  "A6M Zero": { short: "A6M", category: "Old Military", group: "De-Restricted Military", notes: "Permitted wherever spawnable" },
  "Avro Vulcan": { short: "VULC", category: "Old Military", group: "De-Restricted Military", notes: "Permitted wherever spawnable" },
  "B29": { short: "B29", category: "Old Military", group: "De-Restricted Military", notes: "Permitted wherever spawnable" },
  "Boeing 707 AF1": { short: "B707", category: "Airliner", group: "De-Restricted Military", notes: "Permitted wherever spawnable" },
  "Boeing 737 AF1": { short: "B737", category: "Airliner", group: "De-Restricted Military", notes: "Permitted wherever spawnable" },
  "Boeing 747 AF1": { short: "B747", category: "Airliner", group: "De-Restricted Military", notes: "Permitted wherever spawnable" },
  "Boeing C17 Globemaster III": { short: "C17", category: "Modern Military", group: "De-Restricted Military", notes: "Permitted wherever spawnable" },
  "Boeing P8 Poseidon": { short: "P8", category: "Modern Military", group: "De-Restricted Military", notes: "Permitted wherever spawnable" },
  "C130 Hercules": { short: "C130", category: "Old Military", group: "De-Restricted Military", notes: "Permitted wherever spawnable" },
  "E3 Sentry": { short: "E3TF", category: "Modern Military", group: "De-Restricted Military", notes: "Permitted wherever spawnable" },
  "EC-18B": { short: "C135", category: "Modern Military", group: "De-Restricted Military", notes: "Permitted wherever spawnable" },
  "F4U Corsair": { short: "CORS", category: "Old Military", group: "De-Restricted Military", notes: "Permitted wherever spawnable" },
  "Fokker Dr1": { short: "DR1", category: "Old Military", group: "De-Restricted Military", notes: "Permitted wherever spawnable" },
  "Hawker Hurricane": { short: "HURI", category: "Old Military", group: "De-Restricted Military", notes: "Permitted wherever spawnable" },
  "KC1": { short: "L101", category: "Tanker", group: "De-Restricted Military", notes: "Permitted wherever spawnable" },
  "KC130": { short: "KC130", category: "Tanker", group: "De-Restricted Military", notes: "Permitted wherever spawnable" },
  "KC707": { short: "B707", category: "Tanker", group: "De-Restricted Military", notes: "Permitted wherever spawnable" },
  "KC767": { short: "B767", category: "Tanker", group: "De-Restricted Military", notes: "Permitted wherever spawnable" },
  "P-51 Mustang": { short: "P51", category: "Old Military", group: "De-Restricted Military", notes: "Permitted wherever spawnable" },
  "P38 Lightning": { short: "P38", category: "Old Military", group: "De-Restricted Military", notes: "Permitted wherever spawnable" },
  // Helicopters / light
  "Airbus H135": { short: "H135", category: "Helicopter", group: "Light & Amphibous & Helicopter", notes: "Permitted wherever spawnable" },
  "Bell 412": { short: "B412", category: "Helicopter", group: "Light & Amphibous & Helicopter", notes: "Permitted wherever spawnable" },
  "Blimp": { short: "SHIP", category: "Random", group: "Light & Amphibous & Helicopter", notes: "Permitted wherever spawnable" },
  "Bombardier Learjet": { short: "LJ45", category: "Light", group: "Light & Amphibous & Helicopter", notes: "Permitted wherever spawnable" },
  "Cessna 172": { short: "C172", category: "Light", group: "Light & Amphibous & Helicopter", notes: "Permitted wherever spawnable" },
  "Cessna 172 (Amphibious)": { short: "C172", category: "Amphibious", group: "Light & Amphibous & Helicopter", notes: "Permitted wherever spawnable" },
  "Cessna 182": { short: "C182", category: "Light", group: "Light & Amphibous & Helicopter", notes: "Permitted wherever spawnable" },
  "Cessna 182 (Amphibious)": { short: "C182", category: "Amphibious", group: "Light & Amphibous & Helicopter", notes: "Permitted wherever spawnable" },
  "Cessna 402": { short: "C402", category: "Light", group: "Light & Amphibous & Helicopter", notes: "Permitted wherever spawnable" },
  "Cessna Caravan": { short: "C208", category: "Light", group: "Light & Amphibous & Helicopter", notes: "Permitted wherever spawnable" },
  "DHC-6 Twin Otter": { short: "DHC6", category: "Light", group: "Light & Amphibous & Helicopter", notes: "Permitted wherever spawnable" },
  "Extra 300s": { short: "E300", category: "Light", group: "Light & Amphibous & Helicopter", notes: "Permitted wherever spawnable" },
  "Sikorsky S92": { short: "S92", category: "Helicopter", group: "Light & Amphibous & Helicopter", notes: "Permitted wherever spawnable" },
  "B1 Lancer": { short: "B1", category: "Military", group: "De-Restricted Military", notes: "Permitted wherever spawnable" },
  // Misc/Not permitted
  "Caproni Stipa": { short: "STIPA", category: "Random", group: "N/A", notes: "Not permitted on ATC24" },
  "Derek's Creation": { short: "ULAC", category: "Random", group: "N/A", notes: "Not permitted on ATC24" },
  "Hot Air Balloon": { short: "BALL", category: "Random", group: "N/A", notes: "Not permitted on ATC24" },
  "Military UFO": { short: "UFO", category: "Random", group: "N/A", notes: "Not permitted on ATC24" }
};

const aircraftNames = {};
const aircraftCodes = {};
Object.entries(aircraftDefinitions).forEach(([fullName, def]) => {
  const short = def && def.short ? def.short : (fullName.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 5));
  aircraftNames[fullName] = short;
  // Avoid overwriting if short already exists; keep first mapping
  if (!aircraftCodes[short]) aircraftCodes[short] = fullName;
});

const MANUAL_HEIGHTMAP = {
  '-49222.1,-45890.8': { altitude: 0, radius: 8000 },
  '0,0': { altitude: 0, radius: 8000 },
  '47132.9,46139.2': { altitude: 0, radius: 8000 },

  // Rockford
  '-7538.6,14882.0': { altitude: 2954, radius: 2500 },
  '-6383.2,15504.2': { altitude: 0, radius: 100 },
  '-6159.0,13496': { altitude: 0, radius: 100 },
  '-6679.8,13382.6': { altitude: 0, radius: 100 },
  '-12481.0,17396.7': { altitude: 1800, radius: 2000 },
  '-14550.2,24640.4': { altitude: 1800, radius: 2000 },
  '-8350.5,16030.2': { altitude: 2300, radius: 2500 },
  '-12921.2,21129.8': { altitude: 1600, radius: 2000 },
  '-10365.6,16378.6': { altitude: 0, radius: 5000 },
  '-8264.4,19455.1': { altitude: 700, radius: 2000 },
  '-8745.4,21014.6': { altitude: 1200, radius: 2500 },
  '-9631.6,20172.8': { altitude: 1800, radius: 2000 },

  //Sotaf
  '': { altitude: 0, radius: 10 },

  // Perth
  '21400,-16529.8': { altitude: 2100, radius: 2000 },
  '22987.7,-16517.4': { altitude: 1300, radius: 1500 },
  '22574.3,-16505.0': { altitude: 1300, radius: 1500 },
  '20348.9,-17411.6': { altitude: 1100, radius: 2000 },
  '26253.7,-16895.1': { altitude: 1700, radius: 2000 },

  // orenji
  '-10556.9,-35820.9': { altitude: 700, radius: 1000 },
  '-9627.7,-34765.7': { altitude: 800, radius: 1000 },
  '-8753.9,-39257.4': { altitude: 800, radius: 2000 },
  '-7122.7,-42169.0': { altitude: 1100, radius: 2000 },
  '-3745.2,-43752.7': { altitude: 900, radius: 1500 },
  '-9027.0,-36731.3': { altitude: 600, radius: 2000 },

  // Cyprus
  '25055.5,32189.0': { altitude: 1400, radius: 2000 },
  '28040.5,34213.2': { altitude: 1200, radius: 2000 },
  '26546.4,33205.0': { altitude: 700, radius: 2000 },
  '17889.7,35367.6': { altitude: 400, radius: 2000 },
  '28689.2,31021.8': { altitude: 200, radius: 2000 },
  
  // grindavik
  '-43377.5,-7754.0': { altitude: 1900, radius: 3250 },

  // sauthemptona
  '-46980.1,26510.3': { altitude: 500, radius: 1250 },

  // izolirani
  '39888.7,694.3': { altitude: 1400, radius: 2000 },
  '': { altitude: 0, radius: 10 },
  '': { altitude: 0, radius: 10 },
  '': { altitude: 0, radius: 10 },
  '': { altitude: 0, radius: 10 },
  '': { altitude: 0, radius: 10 },
  '': { altitude: 0, radius: 10 },
  '': { altitude: 0, radius: 10 },
};

const AIRPORT_TO_CMD = {
  "IRFD": "Greater Rockford",
  "IPPH": "Perth",
  "IZOL": "Izolirani",
  "ITKO": "Tokyo",
  "IBRD": "Bird Island Airfield",
  "ILAR": "Larnaca",
  "IIAB": "McConnell AFB",
  "IKFL": "Keflavik",
  "ITEY": "Pingeyri",
  "IPAP": "Paphos",
  "ISAU": "Sauthemptona",
  "IMLR": "Mellor",
  "IBTH": "Saint Barthélemy",
  "IDCS": "Saba",
  "ITRC": "Training Centre",
  "ILKL": "Lukla",
  "IJAF": "Al Najaf",
  "IGAR": "Airbase Garry",
  "ISCM": "RAF Scampton",
  "IHEN": "Hentsridge Airfield",
  "ISKP": "Skopelos",
  "IBLT": "Boltic Airfield",
  "IBAR": "Barra"
}

// Ground vehicle area permissions (inside window check block)
if (typeof window !== 'undefined') {
  // Expose to browser window if available (browser context)
  window.airportList = airportList;
  window.aircraftNames = aircraftNames;
  window.aircraftCodes = aircraftCodes;
  window.AIRLINE_MAP = AIRLINE_MAP;
  window.Tiles = Tiles;
  window.Fixes = Fixes;
  window.SIDS_STARS = SIDS_STARS;
  window.MANUAL_HEIGHTMAP = MANUAL_HEIGHTMAP;
  window.AIRPORT_TO_CMD = AIRPORT_TO_CMD;

  const vehicleAreas = [
    { name: "737 Stair Truck", category: "Ground Crew Vehicle", class: "Category 1", notes: "Only permitted on GC service roads and aircraft stands" },
    { name: "Baggage Truck", category: "Ground Crew Vehicle", class: "Category 1", notes: "Only permitted on GC service roads and aircraft stands" },
    { name: "Catering Truck", category: "Ground Crew Vehicle", class: "Category 1", notes: "Only permitted on GC service roads and aircraft stands" },
    { name: "Pickup (Airfield Operations)", category: "Ground Crew Vehicle", class: "Category 1", notes: "Only permitted on GC service roads and aircraft stands" },
    { name: "Pickup (White)", category: "Ground Crew Vehicle", class: "Category 1", notes: "Only permitted on GC service roads and aircraft stands" },
    { name: "Small Baggage Truck", category: "Ground Crew Vehicle", class: "Category 1", notes: "Only permitted on GC service roads and aircraft stands" },
    { name: "Stair Truck", category: "Ground Crew Vehicle", class: "Category 1", notes: "Only permitted on GC service roads and aircraft stands" },
    { name: "Terminal Bus", category: "Ground Crew Vehicle", class: "Category 1", notes: "Only permitted on GC service roads and aircraft stands" },
    { name: "Fire Engine", category: "Ground Crew Vehicle", class: "Category 2", notes: "Only permitted on GC service roads and aircraft stands - permitted on taxiways and runways during emergencies" },
    { name: "Fuel Truck (Green)", category: "Ground Crew Vehicle", class: "Category 2", notes: "Only permitted on GC service roads and aircraft stands - permitted on taxiways and runways during emergencies" },
    { name: "Fuel Truck (Orange)", category: "Ground Crew Vehicle", class: "Category 2", notes: "Only permitted on GC service roads and aircraft stands - permitted on taxiways and runways during emergencies" },
    { name: "Fuel Truck (White)", category: "Ground Crew Vehicle", class: "Category 2", notes: "Only permitted on GC service roads and aircraft stands - permitted on taxiways and runways during emergencies" },
    { name: "Fuel Truck Small (Green)", category: "Ground Crew Vehicle", class: "Category 2", notes: "Only permitted on GC service roads and aircraft stands - permitted on taxiways and runways during emergencies" },
    { name: "Large Fire Engine", category: "Ground Crew Vehicle", class: "Category 2", notes: "Only permitted on GC service roads and aircraft stands - permitted on taxiways and runways during emergencies" },
    { name: "Long Bar Pushback Tug", category: "Ground Crew Vehicle", class: "Category 2", notes: "Only permitted on GC service roads and aircraft stands - permitted on taxiways and runways during emergencies" },
    { name: "Pickup (Police)", category: "Ground Crew Vehicle", class: "Category 2", notes: "Only permitted on GC service roads and aircraft stands - permitted on taxiways and runways during emergencies" },
    { name: "Pushback Tug", category: "Ground Crew Vehicle", class: "Category 2", notes: "Only permitted on GC service roads and aircraft stands - permitted on taxiways and runways during emergencies" },
    { name: "Pushback Tug Small", category: "Ground Crew Vehicle", class: "Category 2", notes: "Only permitted on GC service roads and aircraft stands - permitted on taxiways and runways during emergencies" },
    { name: "Pickup (Follow Me)", category: "Ground Crew Vehicle", class: "Category 3", notes: "Permitted on GC service roads, aircraft stands, and taxiways" },
    { name: "RHIB Rescue Boat", category: "Coast Guard Vehicle", class: "N/A", notes: "Not Permitted on ATC 24" }
  ];

  // Expose new data structures to the window for frontend use
  window.aircraftDefinitions = aircraftDefinitions;
  window.vehicleAreas = vehicleAreas;
  // Build useful chart indexes for quick lookups and grouping
  const chartsByAirport = {};
  const chartsByCategory = {};
  const chartNameMap = {};
  charts.forEach(c => {
    if (!c || !c.airport) return;
    chartsByAirport[c.airport] = chartsByAirport[c.airport] || [];
    chartsByAirport[c.airport].push(c);
    chartsByCategory[c.category] = chartsByCategory[c.category] || [];
    chartsByCategory[c.category].push(c);
    if (c.name) chartNameMap[c.name.toLowerCase()] = c;
    if (c.file) chartNameMap[c.file.toLowerCase()] = c;
  });
  window.charts = charts;
  window.chartsByAirport = chartsByAirport;
  window.chartsByCategory = chartsByCategory;
  window.chartNameMap = chartNameMap;

  // Helper to find a chart for a given procedure name and airport
  window.findChartForProcedure = function (airport, procedureName) {
    if (!procedureName) return null;
    const needle = procedureName.toLowerCase();
    const list = chartsByAirport[airport] || charts;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (!c) continue;
      if ((c.name && c.name.toLowerCase().includes(needle)) || (c.file && c.file.toLowerCase().includes(needle))) return c;
    }
    return null;
  };

  window.guides = guides;
  window.checklists = checklists;

  console.log("Data exposed");
}
console.log("Data JS Loaded");