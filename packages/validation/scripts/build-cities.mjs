/**
 * node packages/validation/scripts/build-cities.mjs <folder>: writes src/book/cities-list.ts, the
 * cities a head office can be placed at (decision 0041, D22). Run it only to take in a newer
 * source; the app ships the list this script writes and never the sources.
 *
 * The folder holds, each downloaded by hand:
 *   ne_10m.geojson    https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_populated_places_simple.geojson
 *   places.txt        the text file of https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer/2024_Gaz_place_national.zip
 *   cousubs.txt       the text file of https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer/2024_Gaz_cousubs_national.zip
 *   sub-est2023.csv   https://www2.census.gov/programs-surveys/popest/datasets/2020-2023/cities/totals/sub-est2023.csv
 *   towns/*.csv       what https://query.wikidata.org/sparql answers, as CSV, to the queries this
 *                     script writes into a folder with `--queries <folder>`, one for each country
 *
 * All four sources are in the public domain (Natural Earth; the US Census Bureau, a federal
 * agency; Wikidata, CC0). No name and no coordinate is typed here: TOWNS and US_TOWNS below only
 * say which places to take from a source, and REGION_OF which of two places of one name is which.
 *
 * What is kept: of the world, Natural Earth's cities of 100,000 people and more, every national
 * capital, and in the countries a buyout portfolio is mostly in those of 15,000; there also the
 * business towns of TOWNS. Of the United States, every place and township of 10,000 people, and
 * US_TOWNS. A US city that Natural Earth has stands where Natural Earth draws it: the census gives
 * the middle of a city's land, which for San Francisco is out at sea.
 *
 * A name alone means a place when no other of that name in the country has a tenth of its people,
 * counted over the whole source and not only over what is kept. Any other place carries a "?":
 * its name needs its region.
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Countries where a smaller city is worth its line. */
const BUSINESS = new Set(
  (
    'GB IE FR DE NL BE LU CH AT IT ES PT SE NO DK FI IS PL CZ SK HU RO SI HR GR EE LV LT MT CY ' +
    'CA AU NZ JP KR SG HK TW IL AE'
  ).split(' '),
);
/** Countries whose regions are kept with every city, by the code people write after its name. */
const REGIONS = {
  US: 'Alabama AL,Alaska AK,Arizona AZ,Arkansas AR,California CA,Colorado CO,Connecticut CT,Delaware DE,District of Columbia DC,Florida FL,Georgia GA,Hawaii HI,Idaho ID,Illinois IL,Indiana IN,Iowa IA,Kansas KS,Kentucky KY,Louisiana LA,Maine ME,Maryland MD,Massachusetts MA,Michigan MI,Minnesota MN,Mississippi MS,Missouri MO,Montana MT,Nebraska NE,Nevada NV,New Hampshire NH,New Jersey NJ,New Mexico NM,New York NY,North Carolina NC,North Dakota ND,Ohio OH,Oklahoma OK,Oregon OR,Pennsylvania PA,Rhode Island RI,South Carolina SC,South Dakota SD,Tennessee TN,Texas TX,Utah UT,Vermont VT,Virginia VA,Washington WA,West Virginia WV,Wisconsin WI,Wyoming WY',
  CA: 'Alberta AB,British Columbia BC,Manitoba MB,New Brunswick NB,Newfoundland and Labrador NL,Nova Scotia NS,Northwest Territories NT,Nunavut NU,Ontario ON,Prince Edward Island PE,Québec QC,Saskatchewan SK,Yukon YT',
  AU: 'Australian Capital Territory ACT,New South Wales NSW,Northern Territory NT,Queensland QLD,South Australia SA,Tasmania TAS,Victoria VIC,Western Australia WA',
};
const regionCode = Object.fromEntries(
  Object.entries(REGIONS).map(([country, text]) => [
    country,
    new Map(
      text.split(',').map((entry) => {
        const at = entry.lastIndexOf(' ');
        return [entry.slice(0, at), entry.slice(at + 1)];
      }),
    ),
  ]),
);

/**
 * Business towns Natural Earth leaves out, by country (and by region where regions are kept), with
 * the country's item in Wikidata. The names are the ones Wikidata gives them in English.
 */
const TOWNS = {
  'GB Q145':
    "Milton Keynes,Guildford,Slough,Basingstoke,Swindon,Warrington,Derby,Watford,Maidenhead,Solihull,Cheltenham,Gloucester,Worcester,Northampton,Windsor,Woking,Stevenage,Bracknell,Wokingham,Crawley,Reigate,Redhill,Epsom,Leatherhead,Dorking,Farnborough,Farnham,Camberley,Fleet,Aldershot,Staines-upon-Thames,Egham,Weybridge,Walton-on-Thames,Kingston upon Thames,Croydon,Bromley,Uxbridge,Harrow,Wembley,Enfield,St Albans,Hemel Hempstead,Welwyn Garden City,Hatfield,Hertford,Harlow,Chelmsford,Colchester,Basildon,Brentwood,Southend-on-Sea,Bedford,Aylesbury,High Wycombe,Marlow,Henley-on-Thames,Newbury,Abingdon-on-Thames,Didcot,Bicester,Banbury,Winchester,Eastleigh,Fareham,Andover,Salisbury,Poole,Bournemouth,Taunton,Yeovil,Truro,Torquay,Stroud,Telford,Shrewsbury,Stafford,Stoke-on-Trent,Wolverhampton,Walsall,Dudley,West Bromwich,Redditch,Bromsgrove,Kidderminster,Leamington Spa,Warwick,Rugby,Nuneaton,Tamworth,Burton upon Trent,Loughborough,Hinckley,Kettering,Corby,Wellingborough,Grantham,Lincoln,Newark-on-Trent,Mansfield,Chesterfield,Rotherham,Doncaster,Barnsley,Wakefield,Huddersfield,Halifax,Bradford,Harrogate,Skipton,Keighley,Kingston upon Hull,Middlesbrough,Darlington,Durham,Sunderland,Gateshead,Carlisle,Kendal,Lancaster,Preston,Blackburn,Burnley,Blackpool,Bolton,Bury,Rochdale,Oldham,Stockport,Altrincham,Sale,Salford,Wigan,St Helens,Runcorn,Widnes,Macclesfield,Wilmslow,Knutsford,Crewe,Wrexham,Newport,Bridgend,Stirling,Perth,Inverness,Livingston,Falkirk,Kilmarnock,Paisley,East Kilbride,Royal Tunbridge Wells,Sevenoaks,Maidstone,Ashford,Canterbury,Folkestone,Dover,Dartford,Gravesend,Chatham,Horsham,Haywards Heath,Burgess Hill,Worthing,Eastbourne,Hastings,Chichester,Bury St Edmunds,Newmarket,Ely,Huntingdon,King's Lynn,Great Yarmouth,Lowestoft,Derry,Lisburn,Newry,Craigavon",
  'IE Q27':
    'Dún Laoghaire,Swords,Leixlip,Naas,Drogheda,Dundalk,Athlone,Kilkenny,Sligo,Shannon,Bray,Letterkenny,Wexford,Tralee,Ennis,Carlow,Mullingar,Navan',
  'FR Q142':
    "Boulogne-Billancourt,Courbevoie,Neuilly-sur-Seine,Nanterre,Levallois-Perret,Puteaux,Issy-les-Moulineaux,Saint-Denis,Montreuil,Vélizy-Villacoublay,Massy,Versailles,Rueil-Malmaison,Saint-Cloud,Clichy,Gennevilliers,Vincennes,Créteil,Cergy,Roissy-en-France,Villeurbanne,Aix-en-Provence,Antibes,Cannes,Valence,Saint-Étienne,Chambéry,Mulhouse,Colmar,Besançon,Troyes,Amiens,Caen,Le Mans,Le Havre,Brest,Quimper,Vannes,Saint-Nazaire,La Rochelle,Poitiers,Limoges,Pau,Bayonne,Biarritz,Perpignan,Nîmes,Avignon,Toulon,Laval,Cholet,Roubaix,Tourcoing,Villeneuve-d'Ascq,Dunkirk,Valenciennes,Arras,Suresnes,Montrouge,Malakoff,Meudon,Sèvres,Chartres,Blois,Niort,Angoulême,Agen,Castres,Albi,Montauban,Oyonnax",
  'DE Q183':
    'Darmstadt,Walldorf,Wolfsburg,Aachen,Leverkusen,Bochum,Ratingen,Neuss,Krefeld,Mönchengladbach,Wuppertal,Solingen,Remscheid,Hagen,Gelsenkirchen,Oberhausen,Mülheim an der Ruhr,Siegen,Paderborn,Gütersloh,Osnabrück,Oldenburg,Bremerhaven,Lüneburg,Lübeck,Flensburg,Rostock,Schwerin,Magdeburg,Halle,Chemnitz,Zwickau,Erfurt,Weimar,Kassel,Göttingen,Braunschweig,Hildesheim,Salzgitter,Fulda,Giessen,Marburg,Wetzlar,Hanau,Offenbach am Main,Eschborn,Bad Homburg vor der Höhe,Kronberg im Taunus,Koblenz,Trier,Kaiserslautern,Ludwigshafen,Saarbrücken,Heilbronn,Pforzheim,Reutlingen,Tübingen,Esslingen am Neckar,Göppingen,Böblingen,Sindelfingen,Ludwigsburg,Friedrichshafen,Konstanz,Ravensburg,Villingen-Schwenningen,Offenburg,Baden-Baden,Memmingen,Kempten,Rosenheim,Landshut,Passau,Erlangen,Fürth,Bamberg,Bayreuth,Würzburg,Schweinfurt,Aschaffenburg,Herzogenaurach,Garching bei München,Unterföhring,Ismaning,Grünwald,Starnberg,Dachau,Freising,Monheim am Rhein,Langenfeld,Düren,Bergisch Gladbach,Troisdorf,Recklinghausen,Bottrop,Hamm,Norderstedt,Cottbus,Görlitz',
  'NL Q55':
    "Breda,Tilburg,Nijmegen,Almere,Leiden,Delft,Hilversum,Amersfoort,Amstelveen,Hoofddorp,Zoetermeer,Dordrecht,'s-Hertogenbosch,Apeldoorn,Deventer,Enschede,Hengelo,Venlo,Roermond,Ede,Wageningen,Veenendaal,Nieuwegein,Houten,Capelle aan den IJssel,Rijswijk,Naarden,Bussum,Alkmaar,Zaandam,Leeuwarden,Assen,Emmen,Helmond,Oss,Veldhoven,Middelburg",
  'BE Q31':
    'Ghent,Leuven,Mechelen,Hasselt,Genk,Kortrijk,Roeselare,Aalst,Zaventem,Diegem,Waterloo,Wavre,Louvain-la-Neuve,Mons,Ostend,Turnhout,Sint-Niklaas',
  'CH Q39':
    'Winterthur,Lucerne,St. Gallen,Baar,Zug,Schaffhausen,Neuchâtel,Fribourg,Biel/Bienne,Thun,Aarau,Baden,Olten,Solothurn,Chur,Vevey,Montreux,Nyon,Sion,Freienbach,Rapperswil-Jona,Wil,Uster,Kloten,Dübendorf,Schlieren,Opfikon,Risch,Locarno,Bellinzona',
  'AT Q40':
    'Wels,Klagenfurt am Wörthersee,Villach,Dornbirn,Bregenz,St. Pölten,Steyr,Wiener Neustadt,Leoben',
  'IT Q38':
    'Padua,Brescia,Vicenza,Reggio Emilia,Monza,Como,Varese,Lecco,Pavia,Cremona,Mantua,Piacenza,Rimini,Ravenna,Forlì,Ferrara,Ancona,Pesaro,Perugia,Pisa,Lucca,Prato,Livorno,Siena,Arezzo,La Spezia,Novara,Biella,Cuneo,Asti,Alessandria,Udine,Pordenone,Trento,Bolzano,Belluno,Latina,Pescara,Salerno,Catania,Palermo,Cagliari,Sassuolo,Segrate,Assago,Sesto San Giovanni,Busto Arsizio,Gallarate,Legnano,Rho',
  'ES Q29':
    "Alcobendas,Las Rozas de Madrid,Pozuelo de Alarcón,San Sebastián de los Reyes,Getafe,Leganés,Móstoles,Alcalá de Henares,Toledo,Sant Cugat del Vallès,L'Hospitalet de Llobregat,Badalona,Sabadell,Terrassa,Girona,Tarragona,Reus,Lleida,Vitoria-Gasteiz,Logroño,Burgos,Valladolid,Santander,Gijón,Oviedo,A Coruña,Santiago de Compostela,Murcia,Elche,Castellón de la Plana,Almería,Granada,Córdoba,Cádiz,Huelva,Marbella,Las Palmas de Gran Canaria,Santa Cruz de Tenerife,Paterna,Mataró",
  'PT Q45':
    'Aveiro,Leiria,Guimarães,Matosinhos,Maia,Oeiras,Cascais,Sintra,Setúbal,Faro,Vila Nova de Gaia,Funchal',
  'SE Q34':
    'Lund,Solna,Sundbyberg,Södertälje,Norrköping,Jönköping,Borås,Halmstad,Växjö,Karlstad,Gävle,Umeå,Luleå,Mölndal,Kalmar,Trollhättan,Skövde,Eskilstuna,Nacka,Danderyd,Täby',
  'NO Q20':
    'Drammen,Sandnes,Kristiansand,Tromsø,Fredrikstad,Lysaker,Fornebu,Sandefjord,Ålesund,Bodø,Lillestrøm,Asker',
  'DK Q35':
    'Hellerup,Kongens Lyngby,Ballerup,Roskilde,Esbjerg,Kolding,Vejle,Horsens,Randers,Herning,Silkeborg,Hillerød,Glostrup,Hørsholm,Billund,Viborg',
  'FI Q33': 'Espoo,Vantaa,Lahti,Jyväskylä,Kuopio,Pori,Vaasa,Hämeenlinna,Joensuu,Lappeenranta,Salo',
  'PL Q36':
    'Gliwice,Bielsko-Biała,Rzeszów,Lublin,Szczecin,Bydgoszcz,Toruń,Białystok,Częstochowa,Kielce,Opole,Radom,Olsztyn,Sopot,Zielona Góra,Tychy',
  'CZ Q213':
    'Liberec,Olomouc,Pardubice,Hradec Králové,České Budějovice,Zlín,Mladá Boleslav,Jihlava',
  'HU Q28': 'Győr,Szeged,Pécs,Miskolc,Székesfehérvár,Kecskemét',
  'RO Q218': 'Brașov,Sibiu,Constanța,Craiova,Oradea,Ploiești,Arad,Pitești',
  'SK Q214': 'Košice,Žilina,Trnava,Nitra',
  'GR Q41': 'Piraeus,Patras,Heraklion,Marousi,Chalandri,Glyfada',
  'CA-ON Q16':
    'Mississauga,Waterloo,Markham,Vaughan,Oakville,Burlington,Richmond Hill,Brampton,Guelph,Cambridge,Barrie,St. Catharines,Windsor,Kingston,Pickering,Ajax,Whitby,Oshawa,Newmarket,Aurora,Milton,Kanata,Niagara Falls',
  'CA-BC Q16':
    'Burnaby,Richmond,Surrey,Langley,North Vancouver,West Vancouver,Coquitlam,Delta,Abbotsford,Nanaimo',
  'CA-QC Q16':
    'Laval,Longueuil,Brossard,Pointe-Claire,Boucherville,Terrebonne,Gatineau,Sherbrooke,Trois-Rivières,Lévis',
  'CA-AB Q16': 'Airdrie,Red Deer,Lethbridge,Medicine Hat,Grande Prairie',
  'CA-NB Q16': 'Fredericton,Moncton,Saint John',
  'AU-NSW Q408': 'North Sydney,Parramatta,Macquarie Park,Wollongong,Gosford',
  'AU-VIC Q408': 'Geelong,Ballarat,Bendigo',
  'AU-QLD Q408': 'Toowoomba,Cairns,Townsville,Southport,Sunshine Coast',
  'AU-NT Q408': 'Darwin',
  'AU-WA Q408': 'Fremantle',
  'AU-TAS Q408': 'Launceston',
  'NZ Q664': 'Hamilton,Tauranga,Dunedin,Napier,Nelson,Queenstown,Lower Hutt,Palmerston North',
  'IN Q668': 'Noida',
  'IL Q801':
    "Herzliya,Ra'anana,Petah Tikva,Ramat Gan,Netanya,Rehovot,Holon,Rishon LeZion,Caesarea,Hod HaSharon,Kfar Saba,Yokneam Illit",
  'CY Q229': 'Limassol,Larnaca',
  'JE Q785': 'Saint Helier',
  'GG Q25230': 'Saint Peter Port',
  'PH Q928': 'Taguig,Quezon City',
  'MY Q833': 'Petaling Jaya,George Town,Johor Bahru,Cyberjaya,Shah Alam',
  'ZA Q258': 'Sandton,Midrand,Centurion,Stellenbosch',
  'BR Q155':
    'Barueri,Osasco,Guarulhos,São Bernardo do Campo,Santo André,Joinville,Florianópolis,Ribeirão Preto,São José dos Campos,Sorocaba,Jundiaí,Caxias do Sul,Blumenau',
  'MX Q96':
    'San Pedro Garza García,Zapopan,Naucalpan,Tlalnepantla,Toluca,León,Saltillo,Ciudad Juárez,Cancún,Mérida,Aguascalientes,Apodaca,Reynosa,Hermosillo,Mexicali',
  'AE Q878': 'Sharjah',
  'SA Q851': 'Dammam,Khobar',
};

/** Where two towns of one name are too alike in size for the name alone, which region each is in. */
const REGION_OF = {
  Q19788: 'Hertfordshire',
  Q663350: 'South Yorkshire',
  Q547071: 'Hampshire',
  Q123229: 'Greater London',
  Q734696: 'Hampshire',
  Q5458375: 'Lincolnshire',
  Q5283458: 'Wales',
  Q985594: 'Isle of Wight',
  Q894074: 'Kent',
  Q725270: 'Surrey',
  Q385669: 'Lancashire',
  Q7241829: 'Greater London',
  Q1851095: 'Surrey',
  Q7305901: 'Nottinghamshire',
  Q209176: 'Cambridgeshire',
  Q5368392: 'Cardiff',
  Q22872: 'Baden-Württemberg',
  Q669004: 'Thuringia',
  Q3955: 'Thuringia',
  Q303753: 'Hesse',
  Q10006: 'Overijssel',
  Q1605184: 'Gelderland',
};
/** Items that are no town of their own: a parish, a statistical area, a place under another code. */
const LEFT_OUT = new Set(['Q21684633', 'Q5356042', 'Q235300', 'Q47045', 'Q15788526']);
/** What an item without a population has to be to count as a town. */
const TOWN_TYPES = new Set('Q515 Q3957 Q532 Q486972 Q2983893 Q2785216 Q42723927 Q35054'.split(' '));

/** Towns of the United States with fewer people, or that no government counts: names of the census. */
const US_TOWNS = {
  CA: 'Brisbane,Marina del Rey,Westlake Village,Industry,Irwindale,Vernon,Rancho Santa Fe,Portola Valley,Woodside',
  CO: 'Highlands Ranch',
  CT: 'Old Greenwich,Riverside',
  FL: 'Brandon,Palm Beach,Juno Beach,Medley,Kendall',
  GA: 'Vinings',
  HI: 'Honolulu',
  ID: 'Ketchum',
  IL: 'Oak Brook,Rosemont,Lincolnshire,Itasca,Bannockburn,Lake Bluff,Northfield',
  LA: 'Metairie',
  MA: 'Boxborough,Lincoln',
  MD: 'Bethesda,Columbia,Silver Spring,Towson,Owings Mills,Germantown,Potomac,Timonium,Chevy Chase,Ellicott City',
  MI: 'Bloomfield Hills,Plymouth',
  MN: 'Wayzata',
  NJ: 'Short Hills,Iselin,Somerset,Roseland,Woodcliff Lake,Basking Ridge,Bedminster,Lawrenceville,Marlton,Cranbury',
  NV: 'Paradise,Spring Valley,Incline Village',
  NY: 'Armonk,Rye Brook,Melville,Hauppauge,Great Neck,Lake Success,Uniondale,Bohemia,Ronkonkoma,Tarrytown,White Plains',
  OH: 'Independence',
  PA: 'King of Prussia,Exton,Blue Bell,Plymouth Meeting,Horsham,Fort Washington,Conshohocken,West Conshohocken,Malvern,Newtown,Ardmore,Bryn Mawr,Media,Doylestown,Audubon,Trevose,Langhorne,Canonsburg',
  TX: 'The Woodlands,Spring,Westlake,Trophy Club,Atascocita',
  UT: 'Park City',
  VA: 'Reston,McLean,Tysons,Arlington,Chantilly,Sterling,Ashburn,Glen Allen,Great Falls,Springfield,Annandale',
  WA: 'Medina',
};
/** Cities that govern a county too, whose census name is the government's. */
const PLAIN_NAME = {
  'Nashville-Davidson metropolitan government': 'Nashville',
  'Louisville/Jefferson County metro government': 'Louisville',
  'Lexington-Fayette urban county': 'Lexington',
  'Augusta-Richmond County consolidated government': 'Augusta',
  'Athens-Clarke County unified government': 'Athens',
  'Macon-Bibb County': 'Macon',
  'Butte-Silver Bow': 'Butte',
  'Anaconda-Deer Lodge County': 'Anaconda',
  'Urban Honolulu': 'Honolulu',
  'Boise City': 'Boise',
  'San Buenaventura (Ventura)': 'Ventura',
  'El Paso de Robles (Paso Robles)': 'Paso Robles',
};

/** Where a town or a township is a municipality that stands in an address, and not a line on a map. */
const TOWNSHIPS_IN = new Set('CT MA ME NH RI VT NY NJ PA MI'.split(' '));

/** Names people write for a city that no source gives beside its own, by country. */
const ALSO = {
  BE: { Brussels: ['Bruxelles', 'Brussel'] },
  CA: { Québec: ['Quebec City', 'Ville de Québec'] },
  CH: { Geneva: ['Genève', 'Genf'], Lucerne: ['Luzern'], Basel: ['Basle'] },
  DE: {
    Munich: ['München'],
    Cologne: ['Köln'],
    Frankfurt: ['Frankfurt a.M.'],
    'Bad Homburg vor der Höhe': ['Bad Homburg'],
  },
  ES: { Seville: ['Sevilla'] },
  GB: {
    'Kingston upon Hull': ['Hull'],
    'Royal Tunbridge Wells': ['Tunbridge Wells'],
    'Staines-upon-Thames': ['Staines'],
  },
  IN: { Gurgaon: ['Gurugram'] },
  IT: {
    Rome: ['Roma'],
    Florence: ['Firenze'],
    Venice: ['Venezia'],
    Genoa: ['Genova'],
    Padua: ['Padova'],
    Mantua: ['Mantova'],
  },
  NL: { 'The Hague': ['Den Haag', "'s-Gravenhage"], "'s-Hertogenbosch": ['Den Bosch'] },
  PL: { Kraków: ['Cracow'] },
  PT: { Porto: ['Oporto'] },
  US: { 'New York': ['New York City', 'NYC'], 'Parsippany-Troy Hills': ['Parsippany'] },
};

const WORLD_LEAST = 100_000;
const BUSINESS_LEAST = 15_000;
const US_LEAST = 10_000;
/** Two places of one name this close, in degrees, are one: a city and the municipality around it. */
const SAME_PLACE = 0.3;
/** A name alone means a place when no other has this share of its people. */
const RIVAL = 0.1;

/** The key two spellings of one name share; `placeKey` of src/book/countries.ts makes the same one. */
const keyOf = (name) =>
  name
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[øłđðþßæœı]/g, (c) => FOLDED[c] ?? c)
    .replace(/&/g, ' and ')
    .replace(/['’.]/g, '')
    .split(/[^\p{L}\p{Nd}]+/u)
    .filter((word) => word !== '')
    .map((word) => SHORT_FORMS.get(word) ?? word)
    .join(' ')
    .replace(/^the /, '');
const SHORT_FORMS = new Map([
  ['st', 'saint'],
  ['ste', 'saint'],
  ['ft', 'fort'],
  ['mt', 'mount'],
]);
const FOLDED = { ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ß: 'ss', æ: 'ae', œ: 'oe', ı: 'i' };

/** The query of each country: the items of its towns' names, with where they are and how many live there. */
function queries() {
  const byItem = new Map();
  for (const [head, names] of Object.entries(TOWNS)) {
    const [place, item] = head.split(' ');
    const country = place.split('-')[0];
    byItem.set(item, { country, names: [...(byItem.get(item)?.names ?? []), ...names.split(',')] });
  }
  return [...byItem].map(([item, { country, names }]) => {
    const labels = names.map((name) => `"${name}"@en`);
    return {
      country,
      text: `SELECT ("${country}" AS ?country) ?item ?name ?lat ?lon (MAX(?p) AS ?pop) (GROUP_CONCAT(DISTINCT ?t; separator=" ") AS ?types) WHERE {
  VALUES ?name { ${labels.join(' ')} }
  ?item rdfs:label ?name ; wdt:P17 wd:${item} ; p:P625/psv:P625 ?node ; wdt:P31 ?type .
  ?node wikibase:geoLatitude ?lat ; wikibase:geoLongitude ?lon .
  OPTIONAL { ?item wdt:P1082 ?p }
  FILTER NOT EXISTS { ?item wdt:P576 ?gone }
  BIND(STRAFTER(STR(?type), "entity/") AS ?t)
} GROUP BY ?item ?name ?lat ?lon`,
    };
  });
}

/** The lines of a CSV file as records; its fields hold no line break. */
function csvOf(text) {
  const rows = text
    .split(/\r?\n/)
    .filter((line) => line !== '')
    .map((line) => {
      const cells = [];
      let cell = '';
      let quoted = false;
      for (let i = 0; i < line.length; i += 1) {
        const c = line[i];
        if (quoted && c === '"' && line[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else if (c === '"') quoted = !quoted;
        else if (c === ',' && !quoted) {
          cells.push(cell);
          cell = '';
        } else cell += c;
      }
      return [...cells, cell];
    });
  const [head, ...lines] = rows;
  return lines.map((cells) => Object.fromEntries(head.map((name, i) => [name, cells[i] ?? ''])));
}

/** The lines of a census gazetteer: tab separated, its last column padded. */
function gazetteerOf(text) {
  const [head, ...lines] = text.split(/\r?\n/).filter((line) => line !== '');
  const names = head.split('\t').map((name) => name.trim());
  return lines.map((line) => {
    const cells = line.split('\t');
    return Object.fromEntries(names.map((name, i) => [name, (cells[i] ?? '').trim()]));
  });
}

/** @typedef {{ country: string, region: string|null, name: string, also?: string[], lat: number, lon: number, pop: number, keep: boolean, rank: number }} Candidate */

/** A name without the marks nobody sees: two of Natural Earth's end in one that turns the text. */
const seen = (name) => name.replace(/\p{Cf}/gu, '').trim();

/**
 * The other names Natural Earth gives a city, one by one: "Koln", "Antwerp/Anvers". A single letter
 * is what is left of a name whose other letters the source lost.
 */
const othersOf = (p) =>
  [p.namealt, p.namepar]
    .flatMap((text) => (text ?? '').split(/[/|]/))
    .map(seen)
    .filter((name) => name.length > 1 && /^[\p{L}\p{M}'’. -]+$/u.test(name));

function worldOf(geojson) {
  return geojson.features.flatMap(({ properties: p }) => {
    const country = p.iso_a2;
    if (country === '-99' || country === 'US' || country === 'AQ') return [];
    const capital = String(p.featurecla).startsWith('Admin-0');
    const least = BUSINESS.has(country) ? BUSINESS_LEAST : WORLD_LEAST;
    const known = regionCode[country];
    return [
      {
        country,
        region: known === undefined ? p.adm1name : (known.get(p.adm1name) ?? null),
        name: seen(p.name),
        also: othersOf(p),
        lat: p.latitude,
        lon: p.longitude,
        pop: p.pop_max,
        keep: capital || p.pop_max >= least,
        rank: 0,
      },
    ];
  });
}

function townsOf(csv) {
  const wanted = new Map();
  for (const [head, names] of Object.entries(TOWNS)) {
    const [country, region = null] = head.split(' ')[0].split('-');
    for (const name of names.split(',')) wanted.set(`${country}|${name}`, region);
  }
  const found = new Map();
  for (const row of csv) {
    const item = row.item.split('/').pop();
    const pop = Number(row.pop || 0);
    if (LEFT_OUT.has(item)) continue;
    if (pop === 0 && !row.types.split(' ').some((type) => TOWN_TYPES.has(type))) continue;
    const key = `${row.country}|${row.name}`;
    if (!wanted.has(key)) throw new Error(`a town nobody asked for: ${key}`);
    found.set(key, [
      ...(found.get(key) ?? []),
      {
        country: row.country,
        region: REGION_OF[item] ?? wanted.get(key),
        name: row.name,
        lat: Number(row.lat),
        lon: Number(row.lon),
        pop,
        keep: true,
        rank: 1,
      },
    ]);
  }
  const missing = [...wanted.keys()].filter((key) => !found.has(key));
  if (missing.length > 0) console.warn(`no town found for: ${missing.join(', ')}`);
  return [...found.values()].flatMap((towns) => {
    // The largest is the town that was meant; another counts only where it is a rival of its name.
    const [first, ...others] = [...towns].sort((a, b) => b.pop - a.pop);
    return [first, ...others.filter((town) => town.pop >= first.pop * RIVAL && town.pop > 0)];
  });
}

function statesOf(places, townships, counts, geojson) {
  const people = new Map();
  for (const row of counts) {
    if (row.SUMLEV === '162') people.set(`${row.STATE}${row.PLACE}`, Number(row.POPESTIMATE2023));
    if (row.SUMLEV === '061')
      people.set(`${row.STATE}${row.COUNTY}${row.COUSUB}`, Number(row.POPESTIMATE2023));
  }
  const drawn = new Map();
  for (const { properties: p } of geojson.features)
    if (p.iso_a2 === 'US')
      drawn.set(`${regionCode.US.get(p.adm1name) ?? ''}|${keyOf(p.name)}`, [
        p.latitude,
        p.longitude,
      ]);
  const asked = new Set(
    Object.entries(US_TOWNS).flatMap(([state, names]) =>
      names.split(',').map((name) => `${state}|${name}`),
    ),
  );
  const met = new Set();
  const plain = (row) => {
    // "Methuen Town city": what the towns of Massachusetts that became cities are called.
    const named = row.NAME.replace(/ \((?:balance|part)\)$/, '').replace(/ Town city$/, '');
    const name = named.replace(
      / (?:city and borough|consolidated government|unified government|metropolitan government|metro government|urban county|charter township|municipality|corporation|borough|village|township|town|city|CDP|zona urbana)$/,
      (suffix) => (PLAIN_NAME[named] === undefined ? '' : suffix),
    );
    return PLAIN_NAME[name] ?? name;
  };
  const of = (row, rank) => {
    if (!regionCode.US.has(row.USPS) && ![...regionCode.US.values()].includes(row.USPS)) return [];
    const name = plain(row);
    const wanted = asked.has(`${row.USPS}|${name}`);
    if (wanted) met.add(`${row.USPS}|${name}`);
    const counted = people.get(row.GEOID) ?? 0;
    // A place no government counts has no estimate; one asked for stands for a town of its size.
    const pop = counted === 0 && wanted ? US_LEAST : counted;
    if (pop === 0) return [];
    const [lat, lon] = drawn.get(`${row.USPS}|${keyOf(name)}`) ?? [
      Number(row.INTPTLAT),
      Number(row.INTPTLONG),
    ];
    return [
      {
        country: 'US',
        region: row.USPS,
        name,
        lat,
        lon,
        pop,
        keep: wanted || pop >= US_LEAST,
        rank,
      },
    ];
  };
  const all = [
    ...places.flatMap((row) => of(row, 0)),
    ...townships.filter((row) => TOWNSHIPS_IN.has(row.USPS)).flatMap((row) => of(row, 1)),
  ];
  const missing = [...asked].filter((key) => !met.has(key));
  if (missing.length > 0) console.warn(`not in the census: ${missing.join(', ')}`);
  return all;
}

const near = (a, b) =>
  Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180)) <= SAME_PLACE;

/** Every place that is kept, one for each city, and whether its name alone means it. */
function settle(candidates) {
  const groups = new Map();
  for (const place of candidates) {
    const key = `${place.country}|${keyOf(place.name)}`;
    groups.set(key, [...(groups.get(key) ?? []), place]);
  }
  return [...groups.values()].flatMap((group) => {
    const cities = [];
    for (const place of [...group].sort((a, b) => a.rank - b.rank || b.pop - a.pop)) {
      const same = cities.find((city) => near(city, place));
      if (same === undefined) cities.push({ ...place });
      else {
        same.pop = Math.max(same.pop, place.pop);
        same.keep ||= place.keep;
        same.region ??= place.region;
        same.also = [...(same.also ?? []), ...(place.also ?? [])];
      }
    }
    cities.sort((a, b) => b.pop - a.pop);
    const [first, second] = cities;
    const alone = second === undefined || second.pop < first.pop * RIVAL;
    return cities
      .map((city, i) => ({ ...city, alone: alone && i === 0 }))
      .filter((city) => city.keep);
  });
}

/** A city's own name and the others it goes by that no city of its country has as its own. */
function namesOf(place, taken) {
  const others = [...(ALSO[place.country]?.[place.name] ?? []), ...(place.also ?? [])];
  const names = [place.name];
  for (const other of others) {
    const key = `${place.country}|${keyOf(other)}`;
    if (taken.has(key)) continue;
    taken.add(key);
    names.push(other);
  }
  return names;
}

function textOf(places) {
  const taken = new Set(places.map((place) => `${place.country}|${keyOf(place.name)}`));
  const groups = new Map();
  for (const place of places) {
    // Outside the countries whose regions are kept, a region is said only where the name needs it.
    const region = regionCode[place.country] !== undefined || !place.alone ? place.region : null;
    const head = region === null ? place.country : `${place.country}-${region}`;
    groups.set(head, [...(groups.get(head) ?? []), place]);
  }
  const inOrder = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return [...groups.entries()]
    .sort(([a], [b]) => inOrder(a, b))
    .map(([head, list]) =>
      [
        head,
        ...list
          .sort((a, b) => inOrder(keyOf(a.name), keyOf(b.name)) || b.pop - a.pop)
          .map((place) => {
            const names = namesOf(place, taken);
            const at = [place.lat, place.lon].map((degrees) => Math.round(degrees * 100));
            return `${place.alone ? '' : '?'}${names.join('=')},${at.join(',')}`;
          }),
      ].join('|'),
    )
    .join('\n');
}

const [, , folder, queryFolder] = process.argv;
if (folder === undefined || (folder === '--queries' && queryFolder === undefined))
  throw new Error('name the folder of the downloads, or --queries and a folder to write them to');
if (folder === '--queries')
  for (const { country, text } of queries())
    writeFileSync(join(queryFolder, `${country}.rq`), text);
else {
  const files = {};
  const read = (name, encoding = 'utf8') => {
    const bytes = readFileSync(join(folder, name));
    files[name] = createHash('sha256').update(bytes).digest('hex');
    return bytes.toString(encoding);
  };
  const geojson = JSON.parse(read('ne_10m.geojson'));
  const places = settle([
    ...worldOf(geojson),
    ...townsOf(
      readdirSync(join(folder, 'towns'))
        .filter((name) => name.endsWith('.csv'))
        .sort()
        .flatMap((name) => csvOf(read(`towns/${name}`))),
    ),
    ...statesOf(
      gazetteerOf(read('places.txt')),
      gazetteerOf(read('cousubs.txt')),
      csvOf(read('sub-est2023.csv', 'latin1')),
      geojson,
    ),
  ]);
  const text = textOf(places);
  // The answers of the query service are many small files that differ from day to day: not named.
  const lines = Object.entries(files)
    .filter(([name]) => !name.startsWith('towns/'))
    .map(([name, sum]) => ` *   ${name.padEnd(16)} sha256 ${sum}`);
  const target = join(dirname(fileURLToPath(import.meta.url)), '../src/book/cities-list.ts');
  writeFileSync(
    target,
    `/*
 * Cities and where they are, for the head office of a company (decision 0041, D22). Written by
 * packages/validation/scripts/build-cities.mjs, which says where each source is and what of it is
 * kept: never edited by hand. All sources are in the public domain: Natural Earth 1:10m populated
 * places ("Made with Natural Earth"), the gazetteer and the population estimates of the US Census
 * Bureau, and Wikidata (CC0).
${lines.join('\n')}
 *
 * A line is a country, or a country and a region, and its cities: the name, with "=" before each
 * other name it goes by, and latitude and longitude in hundredths of a degree. A "?" before a name:
 * the name alone does not mean this city.
 */
export const CITIES_LIST = \`
${text}
\`;
`,
  );
  console.warn(`build-cities: ${places.length} cities, ${Buffer.byteLength(text)} bytes`);
}
