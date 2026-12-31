// Lists that the engine and the window share.
// The language packs of tinyasr. `code` is what the transcriber calls the language, `file` the pack that knows it best.
const pack = (file, mb, langs) => Object.entries(langs).map(([code, name]) => ({ code, name, file, mb }));
export const SPEECH_LANGS = [
  ...pack('en-fa', 30, { en: 'English' }), ...pack('fa', 36, { fa: 'Persian' }), ...pack('ar', 31, { ar: 'Arabic', 'ar-IQ': 'Arabic (Iraq)', 'ar-EG': 'Arabic (Egypt)', 'ar-Levantine': 'Arabic (Levant)', 'ar-Gulf': 'Arabic (Gulf)', 'ar-MA': 'Arabic (Morocco)' }),
  ...pack('ku', 37, { 'ku-Sorani': 'Kurdish (Sorani)', 'ku-Kurmanji': 'Kurdish (Kurmanji)' }), ...pack('fr-de', 32, { fr: 'French', de: 'German' }), ...pack('en-es-it-pt', 32, { es: 'Spanish', it: 'Italian', pt: 'Portuguese' }),
  ...pack('tr-az', 31, { tr: 'Turkish', az: 'Azerbaijani' }), ...pack('en-ru-uk', 33, { ru: 'Russian', uk: 'Ukrainian' }), ...pack('hi-mr-ur', 32, { hi: 'Hindi', ur: 'Urdu', mr: 'Marathi' }), ...pack('zh', 37, { zh: 'Chinese' }), ...pack('ja', 39, { ja: 'Japanese' }), ...pack('ko', 38, { ko: 'Korean' }),
  ...pack('nl-sv-no-da-is-af', 38, { nl: 'Dutch', sv: 'Swedish', no: 'Norwegian', da: 'Danish' }), ...pack('pl-cs-sk', 32, { pl: 'Polish', cs: 'Czech', sk: 'Slovak' }), ...pack('ro-sq', 37, { ro: 'Romanian', sq: 'Albanian' }), ...pack('hu-fi-et', 38, { hu: 'Hungarian', fi: 'Finnish', et: 'Estonian' }),
  ...pack('el', 36, { el: 'Greek' }), ...pack('he', 38, { he: 'Hebrew' }), ...pack('id-ms', 31, { id: 'Indonesian', ms: 'Malay' }), ...pack('vi', 37, { vi: 'Vietnamese' }), ...pack('th-lo', 37, { th: 'Thai' }), ...pack('tg', 37, { tg: 'Tajik' }), ...pack('ka-hy', 37, { ka: 'Georgian', hy: 'Armenian' }), ...pack('uz', 34, { uz: 'Uzbek' }), ...pack('kk-ky', 38, { kk: 'Kazakh', ky: 'Kyrgyz' }), ...pack('bn', 36, { bn: 'Bengali' })
];
export const EQ_BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const EQ_PRESETS = { flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], bass: [8, 7, 5, 3, 1, 0, 0, 0, 0, 0], treble: [0, 0, 0, 0, 0, 1, 3, 5, 7, 8], voice: [-8, -6, -3, 0, 3, 5, 5, 3, 0, -3], rock: [5, 4, 2, -1, -2, 0, 2, 4, 5, 5], pop: [-1, 1, 3, 4, 3, 0, -1, -1, 1, 2], classical: [4, 3, 2, 1, 0, 0, 0, 1, 2, 3], loudness: [6, 4, 1, 0, -1, 0, 1, 3, 5, 4] };
