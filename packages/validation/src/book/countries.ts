import { foldAccents } from '../linking.js';

/*
 * The countries of ISO 3166-1, for the head office of a company (decision 0041, D22). A country is
 * read from its name, its code or one of the other names written here, and from nothing else: a
 * word that is no country stays a gap with a word about it. Pages and forms show the same names.
 */

/** The two-letter code, which is what is kept, the three-letter one and the name. */
const COUNTRIES = `
AD AND Andorra|AE ARE United Arab Emirates|AF AFG Afghanistan|AG ATG Antigua and Barbuda
AI AIA Anguilla|AL ALB Albania|AM ARM Armenia|AO AGO Angola|AQ ATA Antarctica|AR ARG Argentina
AS ASM American Samoa|AT AUT Austria|AU AUS Australia|AW ABW Aruba|AX ALA Åland Islands
AZ AZE Azerbaijan|BA BIH Bosnia and Herzegovina|BB BRB Barbados|BD BGD Bangladesh
BE BEL Belgium|BF BFA Burkina Faso|BG BGR Bulgaria|BH BHR Bahrain|BI BDI Burundi|BJ BEN Benin
BL BLM St. Barthélemy|BM BMU Bermuda|BN BRN Brunei|BO BOL Bolivia|BQ BES Caribbean Netherlands
BR BRA Brazil|BS BHS Bahamas|BT BTN Bhutan|BV BVT Bouvet Island|BW BWA Botswana|BY BLR Belarus
BZ BLZ Belize|CA CAN Canada|CC CCK Cocos (Keeling) Islands|CD COD Congo (Kinshasa)
CF CAF Central African Republic|CG COG Congo (Brazzaville)|CH CHE Switzerland
CI CIV Côte d'Ivoire|CK COK Cook Islands|CL CHL Chile|CM CMR Cameroon|CN CHN China
CO COL Colombia|CR CRI Costa Rica|CU CUB Cuba|CV CPV Cape Verde|CW CUW Curaçao
CX CXR Christmas Island|CY CYP Cyprus|CZ CZE Czechia|DE DEU Germany|DJ DJI Djibouti
DK DNK Denmark|DM DMA Dominica|DO DOM Dominican Republic|DZ DZA Algeria|EC ECU Ecuador
EE EST Estonia|EG EGY Egypt|EH ESH Western Sahara|ER ERI Eritrea|ES ESP Spain|ET ETH Ethiopia
FI FIN Finland|FJ FJI Fiji|FK FLK Falkland Islands|FM FSM Micronesia|FO FRO Faroe Islands
FR FRA France|GA GAB Gabon|GB GBR United Kingdom|GD GRD Grenada|GE GEO Georgia
GF GUF French Guiana|GG GGY Guernsey|GH GHA Ghana|GI GIB Gibraltar|GL GRL Greenland
GM GMB Gambia|GN GIN Guinea|GP GLP Guadeloupe|GQ GNQ Equatorial Guinea|GR GRC Greece
GS SGS South Georgia and South Sandwich Islands|GT GTM Guatemala|GU GUM Guam
GW GNB Guinea-Bissau|GY GUY Guyana|HK HKG Hong Kong|HM HMD Heard and McDonald Islands
HN HND Honduras|HR HRV Croatia|HT HTI Haiti|HU HUN Hungary|ID IDN Indonesia|IE IRL Ireland
IL ISR Israel|IM IMN Isle of Man|IN IND India|IO IOT British Indian Ocean Territory
IQ IRQ Iraq|IR IRN Iran|IS ISL Iceland|IT ITA Italy|JE JEY Jersey|JM JAM Jamaica|JO JOR Jordan
JP JPN Japan|KE KEN Kenya|KG KGZ Kyrgyzstan|KH KHM Cambodia|KI KIR Kiribati|KM COM Comoros
KN KNA St. Kitts and Nevis|KP PRK North Korea|KR KOR South Korea|KW KWT Kuwait
KY CYM Cayman Islands|KZ KAZ Kazakhstan|LA LAO Laos|LB LBN Lebanon|LC LCA St. Lucia
LI LIE Liechtenstein|LK LKA Sri Lanka|LR LBR Liberia|LS LSO Lesotho|LT LTU Lithuania
LU LUX Luxembourg|LV LVA Latvia|LY LBY Libya|MA MAR Morocco|MC MCO Monaco|MD MDA Moldova
ME MNE Montenegro|MF MAF St. Martin|MG MDG Madagascar|MH MHL Marshall Islands
MK MKD North Macedonia|ML MLI Mali|MM MMR Myanmar|MN MNG Mongolia|MO MAC Macao
MP MNP Northern Mariana Islands|MQ MTQ Martinique|MR MRT Mauritania|MS MSR Montserrat
MT MLT Malta|MU MUS Mauritius|MV MDV Maldives|MW MWI Malawi|MX MEX Mexico|MY MYS Malaysia
MZ MOZ Mozambique|NA NAM Namibia|NC NCL New Caledonia|NE NER Niger|NF NFK Norfolk Island
NG NGA Nigeria|NI NIC Nicaragua|NL NLD Netherlands|NO NOR Norway|NP NPL Nepal|NR NRU Nauru
NU NIU Niue|NZ NZL New Zealand|OM OMN Oman|PA PAN Panama|PE PER Peru|PF PYF French Polynesia
PG PNG Papua New Guinea|PH PHL Philippines|PK PAK Pakistan|PL POL Poland
PM SPM St. Pierre and Miquelon|PN PCN Pitcairn Islands|PR PRI Puerto Rico
PS PSE Palestinian Territories|PT PRT Portugal|PW PLW Palau|PY PRY Paraguay|QA QAT Qatar
RE REU Réunion|RO ROU Romania|RS SRB Serbia|RU RUS Russia|RW RWA Rwanda|SA SAU Saudi Arabia
SB SLB Solomon Islands|SC SYC Seychelles|SD SDN Sudan|SE SWE Sweden|SG SGP Singapore
SH SHN St. Helena|SI SVN Slovenia|SJ SJM Svalbard and Jan Mayen|SK SVK Slovakia
SL SLE Sierra Leone|SM SMR San Marino|SN SEN Senegal|SO SOM Somalia|SR SUR Suriname
SS SSD South Sudan|ST STP São Tomé and Príncipe|SV SLV El Salvador|SX SXM Sint Maarten
SY SYR Syria|SZ SWZ Eswatini|TC TCA Turks and Caicos Islands|TD TCD Chad
TF ATF French Southern Territories|TG TGO Togo|TH THA Thailand|TJ TJK Tajikistan
TK TKL Tokelau|TL TLS Timor-Leste|TM TKM Turkmenistan|TN TUN Tunisia|TO TON Tonga
TR TUR Türkiye|TT TTO Trinidad and Tobago|TV TUV Tuvalu|TW TWN Taiwan|TZ TZA Tanzania
UA UKR Ukraine|UG UGA Uganda|UM UMI U.S. Outlying Islands|US USA United States|UY URY Uruguay
UZ UZB Uzbekistan|VA VAT Vatican City|VC VCT St. Vincent and Grenadines|VE VEN Venezuela
VG VGB British Virgin Islands|VI VIR U.S. Virgin Islands|VN VNM Vietnam|VU VUT Vanuatu
WF WLF Wallis and Futuna|WS WSM Samoa|YE YEM Yemen|YT MYT Mayotte|ZA ZAF South Africa
ZM ZMB Zambia|ZW ZWE Zimbabwe
`;

/** Other names people write for a country, by its code. "Congo" alone is two countries. */
const ALSO = `
AE UAE|AE Emirates|AT Österreich|AT Oesterreich|BE Belgique|BE België|BE Belgien
BN Brunei Darussalam|BO Plurinational State of Bolivia|CD Democratic Republic of the Congo
CD DR Congo|CD DRC|CG Republic of the Congo|CH Schweiz|CH Suisse|CH Svizzera|CI Ivory Coast
CN People's Republic of China|CN PRC|CN Mainland China|CV Cabo Verde|CZ Czech Republic
DE Deutschland|DE Federal Republic of Germany|DE Allemagne|DK Danmark|ES España|FI Suomi
FM Federated States of Micronesia|GB UK|GB Great Britain|GB Britain|GB England|GB Scotland
GB Wales|GB Northern Ireland|GB United Kingdom of Great Britain and Northern Ireland
GR Hellas|HK Hong Kong SAR|HK Hong Kong SAR China|HK Hong Kong, China|HK Hongkong
IE Republic of Ireland|IE Éire|IR Islamic Republic of Iran|IT Italia|KP DPRK
KP Democratic People's Republic of Korea|KR Republic of Korea|KR Korea, Republic of|KR Korea
KR Korea, South|KR ROK|KY Cayman|LA Lao People's Democratic Republic|LA Lao PDR
LU Luxemburg|MD Republic of Moldova|MK Macedonia|MM Burma|MM Myanmar (Burma)|MO Macau
MO Macao SAR|MO Macao SAR China|NL Holland|NL Nederland|NO Norge|PL Polska|PS Palestine
PS State of Palestine|RU Russian Federation|SA KSA|SA Kingdom of Saudi Arabia|SE Sverige
SY Syrian Arab Republic|SZ Swaziland|TL East Timor|TR Turkey|TW Chinese Taipei
TZ United Republic of Tanzania|US United States of America|US America|US Vereinigte Staaten
US États-Unis|US Estados Unidos|VA Holy See|VA Vatican|VE Bolivarian Republic of Venezuela
VG BVI|VI USVI|VI US Virgin Islands|VN Viet Nam|ZA RSA
`;

/** The short forms names of places are written with. */
const SHORT_FORMS = new Map([
  ['st', 'saint'],
  ['ste', 'saint'],
  ['ft', 'fort'],
  ['mt', 'mount'],
]);

/** The key two spellings of the name of a place share: "St. Louis" and "SAINT LOUIS". */
export const placeKey = (name: string): string =>
  foldAccents(name)
    .replace(/&/g, ' and ')
    .replace(/['\u2019.]/g, '')
    .split(/[^\p{L}\p{Nd}]+/u)
    .filter((word) => word !== '')
    .map((word) => SHORT_FORMS.get(word) ?? word)
    .join(' ')
    .replace(/^the /, '');

const entriesOf = (text: string): string[] => text.trim().split(/[|\n]/);
const names = new Map(
  entriesOf(COUNTRIES).map((entry): [string, string] => [entry.slice(0, 2), entry.slice(7)]),
);
const codes = new Map([
  ...entriesOf(COUNTRIES).flatMap((entry) => {
    const [two, three, name] = [entry.slice(0, 2), entry.slice(3, 6), entry.slice(7)];
    return [two, three, name].map((word): [string, string] => [placeKey(word), two]);
  }),
  ...entriesOf(ALSO).map((entry): [string, string] => [
    placeKey(entry.slice(3)),
    entry.slice(0, 2),
  ]),
]);

/** The two-letter code of a country written by its name or a code, or null when it is none. */
export const countryOf = (text: string): string | null => codes.get(placeKey(text)) ?? null;

/** "United States" for US; the code itself where the list has no such country. */
export const countryNameOf = (code: string): string => names.get(code) ?? code;

/** Every country by name, for a form to offer. */
export const COUNTRY_NAMES: readonly string[] = [...names.values()].sort((a, b) =>
  placeKey(a) < placeKey(b) ? -1 : 1,
);
